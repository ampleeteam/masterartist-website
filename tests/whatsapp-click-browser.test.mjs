/* Browser test: a WhatsApp click on the real built pages sends GA4 whatsapp_click with the right audience.
   Python Playwright drives Chromium against `python3 -m http.server` on 127.0.0.1. The site is opened as
   http://staging.masterartist.test:<port>/ (mapped to 127.0.0.1 with --host-resolver-rules) because ma.js
   skips GA4 on localhost, 127.x and *.localhost.

   Nothing leaves the machine: every request that is not to the local server is aborted, except
   - googletagmanager.com/gtag/js, answered with a local stub that turns gtag('event', ...) calls into
     google-analytics.com/g/collect requests (the real gtag.js wire format is NOT exercised), and
   - google-analytics.com/g/collect, recorded and answered with 204.
   WhatsApp never opens: clicks on wa.me links are default-prevented and window.open is stubbed.
   Skips if Python Playwright or its Chromium is not installed. */
import test from 'node:test';
import assert from 'node:assert/strict';
import { spawn, spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import path from 'node:path';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const HOST = 'staging.masterartist.test';

const PY = String.raw`
import json, os, sys
from urllib.parse import urlsplit, parse_qsl
from playwright.sync_api import sync_playwright

PORT = os.environ['PORT']; HOST = os.environ['HOST']
BASE = 'http://%s:%s' % (HOST, PORT)
LOCAL = {HOST, '127.0.0.1'}

GTAG_STUB = r'''
(function () {
  var dl = window.dataLayer = window.dataLayer || [];
  function send(a) {
    if (!a || Object.prototype.toString.call(a) !== '[object Arguments]' || a[0] !== 'event') return;
    var p = a[2] || {}, q = new URLSearchParams({ v: '2', tid: 'G-STUB', en: String(a[1]) }), body = new URLSearchParams({ en: String(a[1]) });
    Object.keys(p).forEach(function (k) {
      var v = p[k]; if (v === undefined || v === null || typeof v === 'object') return;
      var key = (typeof v === 'number' ? 'epn.' : 'ep.') + k; q.set(key, String(v)); body.set(key, String(v));
    });
    fetch('https://www.google-analytics.com/g/collect?' + q.toString(), { method: 'POST', mode: 'no-cors', body: body.toString() }).catch(function () {});
  }
  dl.forEach(send);
  var push = dl.push;
  dl.push = function () { [].forEach.call(arguments, send); return push.apply(dl, arguments); };
})();
'''

INIT = r'''
window.open = function () { window.__waOpened = (window.__waOpened || 0) + 1; return null; };
window.addEventListener('click', function (e) {
  var a = e.target.closest && e.target.closest('a[href*="wa.me/"], a[href*="api.whatsapp.com/"]');
  if (a) { e.preventDefault(); window.__waClicked = (window.__waClicked || 0) + 1; }
});
'''

def run_case(browser, case):
    ctx = browser.new_context()
    hits, blocked = [], []
    def route(r):
        u = urlsplit(r.request.url)
        if u.hostname in LOCAL:
            return r.continue_()
        if u.hostname and u.hostname.endswith('google-analytics.com') and u.path.endswith('/g/collect'):
            hits.append(u.query + '&' + (r.request.post_data or ''))
            return r.fulfill(status=204, body='')
        if u.hostname and u.hostname.endswith('googletagmanager.com') and u.path == '/gtag/js':
            return r.fulfill(status=200, content_type='application/javascript', body=GTAG_STUB)
        blocked.append(u.hostname)
        return r.abort()
    ctx.route('**/*', route)
    ctx.add_init_script(INIT)
    page = ctx.new_page()
    errors = []
    page.on('pageerror', lambda e: errors.append(str(e)))
    out = {'name': case['name'], 'steps': []}
    for step in case['steps']:
        page.goto(BASE + step['url'], wait_until='load')
        page.wait_for_function('() => document.documentElement.classList.contains("js")')
        before = len(hits)
        if step.get('form'):
            page.evaluate('''(sel) => {
              const f = document.querySelector(sel);
              f.querySelectorAll('input[required], textarea[required], select[required]').forEach((el) => {
                if (el.tagName === 'SELECT') { if (!el.value) el.selectedIndex = el.options.length - 1; return; }
                if (el.type === 'checkbox' || el.type === 'radio') { el.checked = true; return; }
                el.value = el.type === 'date' ? '2027-02-14' : el.type === 'number' ? String(el.min || 10) : el.type === 'email' ? 'test@example.com' : el.type === 'tel' ? '0123456789' : 'Test';
              });
              f.requestSubmit();
            }''', step['form'])
        else:
            ok = page.evaluate('''(sel) => {
              const a = [...document.querySelectorAll(sel)].find((x) => !x.hasAttribute('data-trial'));
              if (!a) return false; a.click(); return true;
            }''', step.get('link', 'a[href*="wa.me/"]'))
            assert ok, 'no WhatsApp link on ' + step['url']
        page.wait_for_timeout(400)
        gtag_calls = page.evaluate('''() => (window.dataLayer || [])
          .filter((x) => Object.prototype.toString.call(x) === '[object Arguments]' && x[0] === 'event')
          .map((x) => [x[1], x[2] || {}])''')
        fbq_calls = page.evaluate('''() => ((window.fbq && window.fbq.queue) || [])
          .map((x) => [...x]).filter((x) => x[0] === 'track' || x[0] === 'trackCustom')''')
        out['steps'].append({
            'url': step['url'], 'expect': step['expect'], 'utm': step.get('utm'),
            'hits': hits[before:],
            'gtag': [c for c in gtag_calls if c[0] in ('whatsapp_click', 'conversion')],
            'fbq': fbq_calls,
            'session_audience': page.evaluate('() => sessionStorage.getItem("ma_audience")'),
            'wa_clicked': page.evaluate('() => window.__waClicked || 0'),
            'wa_opened': page.evaluate('() => window.__waOpened || 0'),
            'url_after': page.url,
        })
    out['blocked'] = sorted(set(h for h in blocked if h))
    out['errors'] = errors
    ctx.close()
    return out

cases = json.loads(os.environ['CASES'])
with sync_playwright() as p:
    browser = p.chromium.launch(args=['--host-resolver-rules=MAP %s 127.0.0.1' % HOST])
    results = [run_case(browser, c) for c in cases]
    browser.close()
print('RESULT ' + json.dumps(results))
`;

const CASES = [
  { name: 'BD birthdays', steps: [{ url: '/birthdays/', expect: 'BD' }] },
  { name: 'TB groups', steps: [{ url: '/groups/', expect: 'TB' }] },
  { name: 'EV date night', steps: [{ url: '/date-night-kl/', expect: 'EV' }] },
  { name: 'MM via ?audience= persists to a later page', steps: [
    { url: '/workshops/?audience=mm', expect: 'MM' },
    { url: '/prices/', expect: 'MM' },
  ] },
  { name: 'KC holiday camps', steps: [{ url: '/holiday-camps/', expect: 'KC' }] },
  { name: 'KC kids workshops', steps: [{ url: '/workshops/kids/', expect: 'KC' }] },
  { name: 'WK workshops', steps: [{ url: '/workshops/', expect: 'WK' }] },
  { name: 'WK via utm_content language suffix, utm_* added', steps: [
    { url: '/?utm_source=facebook&utm_medium=paid_social&utm_campaign=xmas26&utm_content=WK-ZH', expect: 'WK',
      utm: { utm_source: 'facebook', utm_medium: 'paid_social', utm_campaign: 'xmas26', utm_content: 'WK-ZH' } },
  ] },
  { name: 'unknown on home', steps: [{ url: '/', expect: 'unknown' }] },
  { name: 'unknown on prices', steps: [{ url: '/prices/', expect: 'unknown' }] },
  { name: 'TB groups quote form (form.wa-form)', steps: [{ url: '/groups/', expect: 'TB', form: 'form.wa-form' }] },
  { name: 'BD birthday form (form.wa-form)', steps: [{ url: '/birthdays/', expect: 'BD', form: 'form.wa-form' }] },
];

function havePlaywright() {
  const r = spawnSync('python3', ['-c', 'from playwright.sync_api import sync_playwright\nwith sync_playwright() as p:\n  p.chromium.launch().close()'], { encoding: 'utf8' });
  return r.status === 0;
}

function startServer() {
  return new Promise((resolve, reject) => {
    const srv = spawn('python3', ['-u', '-m', 'http.server', '0', '--bind', '127.0.0.1', '--directory', ROOT], { stdio: ['ignore', 'pipe', 'pipe'] });
    let buf = '';
    const onData = (d) => {
      buf += d;
      const m = /port (\d+)/.exec(buf);
      if (m) resolve({ srv, port: m[1] });
    };
    srv.stdout.on('data', onData);
    srv.stderr.on('data', onData);
    srv.on('exit', (c) => reject(new Error('http.server exited ' + c + ': ' + buf)));
    setTimeout(() => reject(new Error('http.server did not start: ' + buf)), 10000);
  });
}

function runPython(port) {
  return new Promise((resolve, reject) => {
    const py = spawn('python3', ['-'], { env: Object.assign({}, process.env, { PORT: port, HOST, CASES: JSON.stringify(CASES) }), stdio: ['pipe', 'pipe', 'pipe'] });
    let out = '', err = '';
    py.stdout.on('data', (d) => { out += d; });
    py.stderr.on('data', (d) => { err += d; });
    py.on('close', (code) => {
      const line = out.split('\n').find((l) => l.startsWith('RESULT '));
      if (code !== 0 || !line) return reject(new Error('playwright run failed (' + code + '):\n' + err + out));
      resolve(JSON.parse(line.slice(7)));
    });
    py.stdin.end(PY);
  });
}

function parse(hit) {
  const out = {};
  for (const [k, v] of new URLSearchParams(hit)) out[k] = v;
  return out;
}

test('GA4 whatsapp_click carries the audience on real pages', { skip: !havePlaywright() && 'Python Playwright/Chromium not installed', timeout: 180000 }, async (t) => {
  const { srv, port } = await startServer();
  let results;
  try { results = await runPython(port); } finally { srv.kill(); }

  for (const r of results) {
    await t.test(r.name, () => {
      // nothing went anywhere but the local server and the stubbed Google endpoints
      for (const h of r.blocked) assert.ok(!/^(127\.0\.0\.1|staging\.masterartist\.test)$/.test(h));
      assert.deepEqual(r.errors, [], 'page errors');
      for (const s of r.steps) {
        const wa = s.gtag.filter((c) => c[0] === 'whatsapp_click');
        assert.equal(wa.length, 1, s.url + ': one gtag whatsapp_click');
        assert.equal(wa[0][1].audience, s.expect, s.url + ': gtag audience');
        // the GA4 hit (via the gtag stub) carries en=whatsapp_click and ep.audience
        const hits = s.hits.map(parse).filter((h) => h.en === 'whatsapp_click');
        assert.equal(hits.length, 1, s.url + ': one /g/collect whatsapp_click hit');
        assert.equal(hits[0]['ep.audience'], s.expect, s.url + ': ep.audience');
        assert.match(s.hits.find((h) => /en=whatsapp_click/.test(h)), new RegExp('ep\\.audience=' + s.expect));
        // existing params are untouched
        assert.ok('voice' in wa[0][1] && 'format' in wa[0][1] && 'source' in wa[0][1]);
        if (s.utm) for (const [k, v] of Object.entries(s.utm)) assert.equal(wa[0][1][k], v, s.url + ': ' + k);
        else for (const k of ['utm_source', 'utm_medium', 'utm_campaign', 'utm_content']) assert.ok(!(k in wa[0][1]), s.url + ': no ' + k);
        // Google Ads whatsapp conversion still fires with its label
        const conv = s.gtag.filter((c) => c[0] === 'conversion');
        assert.equal(conv.length, 1, s.url + ': one Ads conversion');
        assert.equal(conv[0][1].send_to, 'AW-18457946758/3h9QCIHwkp8dEIbVt-FE');
        // Meta pixel params unchanged: no audience / utm_* added
        const contact = s.fbq.filter((c) => c[1] === 'Contact' || c[1] === 'whatsapp_click');
        assert.equal(contact.length, 2, s.url + ': fbq trackCustom + Contact');
        for (const c of contact) assert.ok(!('audience' in c[2]) && !('utm_content' in c[2]), s.url + ': fbq params unchanged');
        // WhatsApp did not open, the page did not navigate
        assert.ok(s.wa_clicked + s.wa_opened >= 1);
        assert.ok(s.url_after.startsWith('http://' + HOST));
      }
    });
  }
  const mm = results.find((r) => r.name.startsWith('MM'));
  assert.equal(mm.steps[0].session_audience, 'MM');
  assert.equal(mm.steps[1].session_audience, 'MM');
});

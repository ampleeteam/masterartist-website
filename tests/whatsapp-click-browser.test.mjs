/* Browser test: a WhatsApp click on the real built pages sends GA4 whatsapp_click with the right audience.
   Python Playwright drives Chromium against `python3 -m http.server` on 127.0.0.1. The site is opened as
   http://staging.masterartist.test:<port>/ (mapped to 127.0.0.1 with --host-resolver-rules) because ma.js
   skips GA4 on localhost, 127.x and *.localhost.

   The REAL gtag.js is used when it can be downloaded:
   - Every HTML document from the local server has the site's GA4 id (G-2X9E7MWMWM) replaced with G-TESTONLY
     before the browser sees it, so gtag is configured for a dummy property.
   - googletagmanager.com/gtag/js is the one download allowed out: it is fetched once (with id=G-TESTONLY)
     and served from that copy for every page.
   - GA4 hits to *.google-analytics.com/*collect and *.analytics.google.com/*collect are recorded (query
     string and POST body) and answered locally with 204. They are never continued, so nothing reaches Google.
   - Every other outbound request (gtm.js, Google Ads, doubleclick, facebook, supabase, ahrefs, ryze, ...) is
     aborted and recorded.
   If gtag.js cannot be downloaded (no internet), a local stub that turns gtag('event', ...) calls into
   /g/collect requests is served instead and the test reports "stub" mode (the real wire format is then NOT
   exercised). Set GTAG_MODE=stub to force the stub.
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
REAL_ID = 'G-2X9E7MWMWM'; TEST_ID = 'G-TESTONLY'
GTAG_URL = 'https://www.googletagmanager.com/gtag/js?id=' + TEST_ID
GTAG = {'mode': os.environ.get('GTAG_MODE') or None, 'body': None, 'error': None}

GTAG_STUB = r'''
(function () {
  var dl = window.dataLayer = window.dataLayer || [];
  function send(a) {
    if (!a || Object.prototype.toString.call(a) !== '[object Arguments]' || a[0] !== 'event') return;
    var p = a[2] || {}, q = new URLSearchParams({ v: '2', tid: 'G-TESTONLY', en: String(a[1]) }), body = new URLSearchParams({ en: String(a[1]) });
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

def gtag_body(r):
    """Real gtag.js, downloaded once; the stub if that is impossible."""
    if GTAG['mode'] is None:
        try:
            resp = r.fetch(url=GTAG_URL, timeout=15000)
            if resp.status != 200 or b'google-analytics' not in resp.body():
                raise Exception('HTTP %s, %d bytes' % (resp.status, len(resp.body())))
            GTAG['mode'], GTAG['body'] = 'real', resp.body()
        except Exception as e:
            GTAG['mode'], GTAG['error'] = 'stub', str(e)[:300]
    return GTAG['body'] if GTAG['mode'] == 'real' else GTAG_STUB

def is_collect(u):
    h = u.hostname or ''
    return (h == 'google-analytics.com' or h.endswith('.google-analytics.com') or
            h == 'analytics.google.com' or h.endswith('.analytics.google.com')) and u.path.endswith('collect')

def run_case(browser, case):
    ctx = browser.new_context()
    hits, blocked, outbound = [], [], []
    def route(r):
        u = urlsplit(r.request.url)
        if u.hostname in LOCAL:
            # Every local request is fetched by the driver (from 127.0.0.1: it cannot resolve HOST) and fulfilled,
            # so the page and its subresources share one address space (Chromium's Private Network Access blocks
            # loopback subresources of a fulfilled document). HTML documents get the dummy GA4 id.
            resp = r.fetch(url=r.request.url.replace('//' + HOST + ':', '//127.0.0.1:', 1))
            if r.request.resource_type == 'document':
                return r.fulfill(response=resp, body=resp.text().replace(REAL_ID, TEST_ID))
            return r.fulfill(response=resp)
        outbound.append(r.request.url + ' ' + (r.request.post_data or ''))
        if is_collect(u):
            hits.append({'host': u.hostname, 'path': u.path, 'query': u.query, 'body': r.request.post_data or ''})
            return r.fulfill(status=204, body='')
        if u.hostname == 'www.googletagmanager.com' and u.path == '/gtag/js' and TEST_ID in u.query:
            return r.fulfill(status=200, content_type='application/javascript', body=gtag_body(r))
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
        for _ in range(40):   # real gtag.js batches hits; give it up to 8 s
            if any('whatsapp_click' in (h['query'] + h['body']) for h in hits[before:]): break
            page.wait_for_timeout(200)
        page.wait_for_timeout(300)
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
    out['outbound'] = outbound
    out['errors'] = errors
    ctx.close()
    return out

cases = json.loads(os.environ['CASES'])
with sync_playwright() as p:
    browser = p.chromium.launch(args=['--host-resolver-rules=MAP %s 127.0.0.1' % HOST])
    results = [run_case(browser, c) for c in cases]
    browser.close()
print('RESULT ' + json.dumps({'gtag': {'mode': GTAG['mode'], 'error': GTAG['error']}, 'cases': results}))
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
  { name: 'BD birthdays with non-code utm_content, utm_* added', steps: [
    { url: '/birthdays/?utm_source=google&utm_medium=cpc&utm_campaign=bday26&utm_content=carousel_2', expect: 'BD',
      utm: { utm_source: 'google', utm_medium: 'cpc', utm_campaign: 'bday26', utm_content: 'carousel_2' } },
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

/* A GA4 hit: shared params in the query string; the POST body holds zero or more events, one per line
   (gtag.js batches). Returns one flat param object per event. */
function events(hit) {
  const shared = Object.fromEntries(new URLSearchParams(hit.query));
  const lines = hit.body.split(/\r?\n/).filter(Boolean);
  if (!lines.length) return [shared];
  return lines.map((l) => Object.assign({}, shared, Object.fromEntries(new URLSearchParams(l))));
}

test('GA4 whatsapp_click carries the audience on real pages', { skip: !havePlaywright() && 'Python Playwright/Chromium not installed', timeout: 180000 }, async (t) => {
  const { srv, port } = await startServer();
  let run;
  try { run = await runPython(port); } finally { srv.kill(); }
  const results = run.cases;
  t.diagnostic('gtag.js mode: ' + run.gtag.mode + (run.gtag.error ? ' (download failed: ' + run.gtag.error + ')' : ''));
  if (process.env.GTAG_MODE !== 'stub' && run.gtag.mode !== 'real') console.warn('WARNING: real gtag.js could not be downloaded; ran against the local stub');

  for (const r of results) {
    await t.test(r.name, () => {
      // nothing went anywhere but the local server, the one gtag.js download and the locally answered collects
      for (const h of r.blocked) assert.ok(!/^(127\.0\.0\.1|staging\.masterartist\.test)$/.test(h));
      for (const host of ['facebook', 'supabase', 'ahrefs', 'ryze']) {
        for (const u of r.outbound) if (u.includes(host)) assert.ok(r.blocked.some((b) => b.includes(host)), host + ' was not blocked');
      }
      // the site's real GA4 property never appears in anything sent out; hits go to the dummy id only
      for (const u of r.outbound) assert.ok(!u.includes('G-2X9E7MWMWM'), 'real GA4 id sent out: ' + u.slice(0, 200));
      assert.deepEqual(r.errors, [], 'page errors');
      for (const s of r.steps) {
        const wa = s.gtag.filter((c) => c[0] === 'whatsapp_click');
        assert.equal(wa.length, 1, s.url + ': one gtag whatsapp_click');
        assert.equal(wa[0][1].audience, s.expect, s.url + ': gtag audience');
        // the GA4 hit carries en=whatsapp_click, ep.audience and the visit's ep.utm_*
        for (const h of s.hits) assert.equal(new URLSearchParams(h.query).get('tid'), 'G-TESTONLY', s.url + ': tid');
        const evs = s.hits.flatMap(events).filter((e) => e.en === 'whatsapp_click');
        assert.equal(evs.length, 1, s.url + ': one GA4 whatsapp_click event; hits=' + JSON.stringify(s.hits).slice(0, 600));
        assert.equal(evs[0]['ep.audience'], s.expect, s.url + ': ep.audience');
        if (s.utm) for (const [k, v] of Object.entries(s.utm)) assert.equal(evs[0]['ep.' + k], v, s.url + ': ep.' + k);
        else for (const k of ['utm_source', 'utm_medium', 'utm_campaign', 'utm_content']) assert.ok(!(('ep.' + k) in evs[0]), s.url + ': no ep.' + k);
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
  // all six codes were seen on the wire
  const seen = new Set(results.flatMap((r) => r.steps.flatMap((s) => s.hits.flatMap(events)))
    .filter((e) => e.en === 'whatsapp_click').map((e) => e['ep.audience']));
  for (const code of ['MM', 'KC', 'WK', 'EV', 'BD', 'TB']) assert.ok(seen.has(code), 'GA4 hit with ep.audience=' + code);
  const mm = results.find((r) => r.name.startsWith('MM'));
  assert.equal(mm.steps[0].session_audience, 'MM');
  assert.equal(mm.steps[1].session_audience, 'MM');
});

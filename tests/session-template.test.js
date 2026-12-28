const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const path = require('path');
const { execFileSync } = require('child_process');

const root = path.join(__dirname, '..');

// Runs a snippet against scripts/build_site.py's helpers. Importing build_site only reads data/*.json.
function py(code, args = []) {
  return JSON.parse(execFileSync('python3', ['-c', code, ...args], {
    cwd: root, encoding: 'utf8', env: { ...process.env, PYTHONDONTWRITEBYTECODE: '1' },
  }));
}

const text = (rel) => fs.readFileSync(path.join(root, rel), 'utf8');
const sessionPages = () => fs.readdirSync(path.join(root, 'workshops'), { withFileTypes: true })
  .filter((d) => d.isDirectory())
  .flatMap((d) => fs.readdirSync(path.join(root, 'workshops', d.name), { withFileTypes: true })
    .filter((x) => x.isDirectory() && /^\d{4}-\d{2}-\d{2}$/.test(x.name))
    .map((x) => `workshops/${d.name}/${x.name}/index.html`))
  .filter((rel) => !text(rel).includes('http-equiv="refresh"') && !text(rel).includes('name="robots" content="noindex'));
const metaDescription = (html) => html.match(/<meta name="description" content="([^"]*)"/)[1]
  .replace(/&amp;/g, '&').replace(/&#x27;/g, "'");
const jsonLd = (html) => [...html.matchAll(/<script type="application\/ld\+json">(.*?)<\/script>/gs)].map((m) => JSON.parse(m[1]));

// (a) meta description ---------------------------------------------------------------------------

test('session meta description: a missing price, summary or hook never leaves an empty sentence', () => {
  const out = py(`
import sys
sys.path.insert(0, 'scripts')
import build_site as b
f = dict(b.FORMATS['candle-making'])
base = {'date': '2026-12-20', 'time': '15:00', 'end': '17:30', 'format': 'candle-making', 'theme': 'Candle Making',
        'name': 'Candle Making', 'room': 'L1 front room (Savor)', 'id': 'x-1', 'seats_left': 16}
res = {}
res['no_price_hook'] = b.session_description(f, [dict(base, confirm=True)], f['summary'])
res['no_price_no_hook'] = b.session_description(dict(f, meta_hook=None), [dict(base, confirm=True)], '')
res['priced'] = b.session_description(dict(f, meta_hook=None), [dict(base, price=89)], 'Pour a candle.')
res['two_slots'] = b.session_description(dict(f, meta_hook=None), [dict(base, price=89), dict(base, time='19:00', end='21:00', price=89, id='x-2')], 'Pour a candle.')
res['long_blurb'] = b.session_description(dict(f, meta_hook=None), [dict(base, price=89)], 'x' * 60 + ' ' + 'y' * 60 + '.')
print(__import__('json').dumps(res))
`);
  for (const [name, desc] of Object.entries(out)) {
    assert.ok(desc.length <= 155, `${name} is ${desc.length} characters: ${desc}`);
    assert.ok(!desc.includes('. .') && !desc.includes('..'), `${name}: ${desc}`);
    assert.ok(!/(^|\s)\.(\s|$)/.test(desc), `${name} has a lone full stop: ${desc}`);
    assert.ok(desc.endsWith('Book on WhatsApp.'), `${name}: ${desc}`);
  }
  assert.match(out.no_price_hook, /^Candle Making on S(un|unday) 20 (Dec|December), 3–5:30pm, Desa Sri Hartamas, KL\. Pour and scent your own candles; a drink and all materials included\. Book on WhatsApp\.$/);
  assert.equal(out.no_price_no_hook, 'Candle Making on Sunday 20 December, 3–5:30pm, Desa Sri Hartamas, KL. Book on WhatsApp.');
  assert.match(out.priced, /RM89 a person\. Book on WhatsApp\.$/);
  assert.match(out.two_slots, /on Sunday 20 December, 3pm or 7pm, Desa Sri Hartamas/);
});

test('every built session page has a clean meta description of 155 characters or fewer', () => {
  const pages = sessionPages();
  assert.ok(pages.length > 5, 'session pages found');
  for (const rel of pages) {
    const desc = metaDescription(text(rel));
    assert.ok(desc.length > 40 && desc.length <= 155, `${rel}: ${desc.length} characters: ${desc}`);
    assert.ok(!desc.includes('. .') && !desc.includes('..') && !/\s\.(\s|$)/.test(desc), `${rel}: ${desc}`);
    assert.ok(!/book online|academy|plant-based|vegan|cheaper than|HRDC/i.test(desc), `${rel}: ${desc}`);
  }
});

// (b) the empty-calendar sentence ----------------------------------------------------------------

const NONE = 'New dates are coming soon';

// Format pages under /workshops/<format>/, redirect stubs skipped. Which formats have dates changes as the
// schedule rolls, so the checks below follow each page's own dates instead of naming December formats.
const formatPages = () => fs.readdirSync(path.join(root, 'workshops'), { withFileTypes: true })
  .filter((d) => d.isDirectory() && fs.existsSync(path.join(root, 'workshops', d.name, 'index.html')))
  .map((d) => 'workshops/' + d.name + '/index.html')
  .filter((rel) => !text(rel).includes('http-equiv="refresh"') && !text(rel).includes('name="robots" content="noindex'));

test('the empty-calendar sentence is not in the page text while dates are listed', () => {
  const pages = ['index.html', 'workshops/index.html', ...formatPages()];
  const listed = pages.filter((rel) => text(rel).includes('data-start='));
  assert.ok(listed.length >= 2, 'pages listing dates found');
  for (const rel of listed) {
    assert.ok(!text(rel).includes(NONE), rel + ' lists dates but still carries the empty-calendar sentence');
  }
  // A session page is itself a listed date (it may have no other dates to list), so it never carries
  // the empty-calendar sentence.
  for (const rel of sessionPages()) {
    assert.ok(!text(rel).includes(NONE), rel + ' still carries the empty-calendar sentence');
  }
});

test('a format with no dates keeps the sentence in its HTML, and ma.js writes it for passed dates', () => {
  const formats = formatPages();
  assert.ok(formats.length > 3, 'format pages found');
  const empty = formats.filter((rel) => !text(rel).includes('data-start='));
  for (const rel of empty) {
    const html = text(rel);
    assert.ok(html.includes(NONE), rel + ' lists no dates: the sentence stays visible');
    assert.match(html, /<p data-none-text>[^<]*New dates are coming soon/, rel + ': the sentence sits in the data-none-text paragraph');
  }
  for (const rel of formats.filter((r) => text(r).includes('data-start='))) {
    assert.match(text(rel), /<p data-none-text><\/p>/, rel + ' lists dates: the data-none-text paragraph stays empty');
  }
  const js = text('assets/ma.js');
  const py = text('scripts/build_site.py');
  const sentence = py.match(/NO_DATES_TEXT = '([^']+)'/)[1];
  assert.ok(js.includes("NONE_TEXT = '" + sentence + "'"), 'ma.js wording matches NO_DATES_TEXT');
  assert.ok(js.includes('[data-none-text]'), 'ma.js fills the empty paragraph');
});

// (c) real session length ------------------------------------------------------------------------

function minutes(range) {
  const [a, b] = range.split('-').map((x) => x.split(':').map(Number));
  return (b[0] * 60 + b[1]) - (a[0] * 60 + a[1]);
}
const words = (m) => { const h = Math.floor(m / 60); const r = m % 60; return r === 30 ? `${h}.5 hours` : `${h} hour${h === 1 ? '' : 's'}`; };

test('each session page shows a length that matches its own start and end time', () => {
  for (const rel of sessionPages()) {
    const html = text(rel);
    const blocks = [...html.matchAll(/<dt>Time<\/dt><dd>([^<]+)<\/dd><\/div><div><dt>Length<\/dt><dd>([^<]+)<\/dd>/g)];
    assert.ok(blocks.length > 0, `${rel} has a time and length`);
    for (const [, time, length] of blocks) {
      const [s, e] = time.split('–');
      const clock = (t) => { const m = t.match(/^(\d+)(?::(\d+))?(am|pm)$/); let h = Number(m[1]) % 12; if (m[3] === 'pm') h += 12; return `${h}:${m[2] || '00'}`; };
      assert.equal(length, words(minutes(`${clock(s)}-${clock(e)}`)), `${rel}: ${time} shows ${length}`);
    }
  }
});

test('20 Dec candle making left the schedule sheet: its date page redirects to the candle hub, which lists no 20 Dec date', () => {
  const page = text('workshops/candle-making/2026-12-20/index.html');
  assert.match(page, /http-equiv="refresh" content="0; url=\/workshops\/candle-making\/"/);
  assert.equal(jsonLd(page).find((x) => x['@type'] === 'Event'), undefined);
  const hub = text('workshops/candle-making/index.html');
  assert.doesNotMatch(hub, /20 Dec|2026-12-20/);
  // With no dates the hub shows the format length.
  assert.ok(hub.includes('<span>2 hours</span>'), 'hub names the format length');
});

test('listed_length: one shared length is used as is, mixed lengths read as a range, no dates keep the format length', () => {
  const out = py(`
import sys, json
sys.path.insert(0, 'scripts')
import build_site as b
f = b.FORMATS['candle-making']
mk = lambda t, e: {'time': t, 'end': e, 'format': 'candle-making'}
print(json.dumps({'one': b.listed_length(f, [mk('15:00', '17:30')]), 'two': b.listed_length(f, [mk('15:00', '17:00'), mk('19:00', '21:00')]),
                  'mixed': b.listed_length(f, [mk('15:00', '17:30'), mk('19:00', '21:00')]),
                  'half': b.listed_length(f, [mk('10:00', '11:30'), mk('15:00', '17:00')]), 'none': b.listed_length(f, [])}))
`);
  assert.deepEqual(out, { one: '2.5 hours', two: '2 hours', mixed: '2 to 2.5 hours', half: '1.5 to 2 hours', none: '2 hours' });
});

// Prices and Offers ------------------------------------------------------------------------------

test('a session page shows a price and an Offer together, or neither: never an Offer for "Ask us"', () => {
  for (const rel of sessionPages()) {
    const html = text(rel);
    const events = jsonLd(html).filter((x) => x['@type'] === 'Event');
    const asks = [...html.matchAll(/<p class="price-line"[^>]*>([^<]*)/g)].map((m) => m[1]);
    assert.ok(events.length > 0 && asks.length > 0, rel);
    for (const ev of events) {
      const anyAsk = asks.some((a) => a.startsWith('Ask us'));
      const offers = [].concat(ev.offers || []);
      if (!anyAsk) {
        assert.ok(offers.length > 0, `${rel} shows a price but its Event has no Offer`);
      }
      for (const o of offers) {
        assert.equal(o.priceCurrency, 'MYR', rel);
        assert.ok(o.price > 0 && /^https:\/\/schema\.org\/(InStock|SoldOut)$/.test(o.availability) && o.url.startsWith('https://masterartist.co/workshops/'), `${rel}: ${JSON.stringify(o)}`);
      }
    }
    if (asks.every((a) => a.startsWith('Ask us'))) {
      assert.ok(events.every((ev) => !ev.offers), `${rel} says "Ask us" but its Event carries an Offer`);
    }
    for (const ev of events) {
      assert.ok(!('image' in ev) || ev.image.length > 0, `${rel}: empty image list`);
      const parts = ev.name.split(' · ');
      assert.equal(new Set(parts).size, parts.length, `${rel}: repeated words in "${ev.name}"`);
    }
  }
});

// (d) home page schedule -------------------------------------------------------------------------

test('every home-page schedule card shows its session price, or "Ask us on WhatsApp" when there is none', () => {
  const home = text('index.html');
  // Two sessions can start at the same time (e.g. Bake Lab and Chunky Yarn, Sun 10 Jan 3pm), so each card is
  // matched to its own session by its link (/workshops/<format>/<date>/) and start time, not by start time alone.
  const sessions = py(`
import sys, json
sys.path.insert(0, 'scripts')
import build_site as b
print(json.dumps([{'date': s['date'], 'time': s['time'], 'path': f"/workshops/{s['format']}/{s['date']}/", 'confirm': bool(s.get('confirm')), 'price': b.charge_price(b.listed(s)) if not s.get('confirm') else None} for s in b.PUB]))
`);
  const cards = [...home.matchAll(/<article class="card v-studio" data-start="([^"]+)">(.*?)<\/article>/gs)];
  assert.ok(cards.length > 0, 'home page has schedule cards');
  let checked = 0;
  for (const [, start, body] of cards) {
    const hrefs = [...body.matchAll(/href="(\/workshops\/[a-z0-9-]+\/\d{4}-\d{2}-\d{2}\/)"/g)].map((m) => m[1]);
    const match = sessions.filter((s) => `${s.date}T${s.time}:00+08:00` === start && hrefs.includes(s.path));
    if (match.length === 0) continue;
    assert.equal(match.length, 1, `${start} ${hrefs.join(' ')}: card matched to one session`);
    const price = body.match(/<div class="price">(.*?)<\/div>/s)[1];
    for (const s of match) {
      if (s.price) assert.ok(price.includes(`RM${s.price}`), `${start}: card says "${price}", session price is RM${s.price}`);
      else assert.ok(price.startsWith('Ask us on WhatsApp'), `${start}: card says "${price}" with no session price`);
      checked++;
    }
  }
  assert.ok(checked >= cards.length / 2, `${checked} of ${cards.length} home cards matched to sessions`);
});

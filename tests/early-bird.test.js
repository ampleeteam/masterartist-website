const test = require('node:test');
const assert = require('node:assert/strict');
const path = require('path');
const { execFileSync } = require('child_process');

const root = path.join(__dirname, '..');

// Runs scripts/build_site.py's price helpers with "now" frozen at a UTC instant.
// Importing build_site only reads data/*.json; it writes nothing.
// Book & Dine checkout keeps the early price while the KL date is <= early_until.
function priceAt(utcIso, id) {
  const py = `
import datetime as dt, json, sys
sys.path.insert(0, 'scripts')
import build_site as b
now = dt.datetime.fromisoformat(sys.argv[1].replace('Z', '+00:00'))
real = b.kl_today
b.kl_today = lambda: real(now)
s = next(x for x in b.WS['sessions'] if x['id'] == sys.argv[2])
print(json.dumps({'today': b.kl_today().isoformat(), 'open': b.early_bird_open(s),
                  'charge': b.charge_price(s), 'line': b.shown_price_html(s),
                  'offer': b.session_offers(s, '/x/')['price'], 'offers': b.session_offer_list(s, '/x/'),
                  'pair': s.get('pair_price'), 'form': b.BookingEmbed(s)}))
`;
  return JSON.parse(execFileSync('python3', ['-c', py, utcIso, id], {
    cwd: root, encoding: 'utf8', env: { ...process.env, PYTHONDONTWRITEBYTECODE: '1' },
  }));
}

const CUPCAKE = 'bake-lab-2026-12-17-1000';   // early_price 120, price 140, early_until 2026-12-11

test('early bird shows before the cutoff day', () => {
  for (const when of ['2026-12-02T02:00:00Z', '2026-12-10T15:59:59Z']) {
    const r = priceAt(when, CUPCAKE);
    assert.equal(r.open, true, when);
    assert.equal(r.charge, 120, when);
    assert.equal(r.offer, 120, when);
    assert.equal(r.line, 'RM120 early bird until 11 Dec · RM140 regular <small>per person · 2 pax RM230 early bird · RM270 regular</small>', when);
  }
});

test('early bird still applies all of early_until in Kuala Lumpur (inclusive)', () => {
  for (const when of ['2026-12-10T16:00:00Z', '2026-12-11T04:00:00Z', '2026-12-11T15:59:59Z']) {
    const r = priceAt(when, CUPCAKE);
    assert.equal(r.today, '2026-12-11', when);
    assert.equal(r.open, true, when);
    assert.equal(r.charge, 120, when);
    assert.equal(r.offer, 120, when);
    assert.equal(r.line, 'RM120 early bird until 11 Dec · RM140 regular <small>per person · 2 pax RM230 early bird · RM270 regular</small>', when);
  }
});

test('regular price from 00:00 KL the day after early_until', () => {
  for (const when of ['2026-12-11T16:00:00Z', '2026-12-12T08:00:00Z']) {
    const r = priceAt(when, CUPCAKE);
    assert.equal(r.today, '2026-12-12', when);
    assert.equal(r.open, false, when);
    assert.equal(r.charge, 140, when);
    assert.equal(r.offer, 140, when);
    assert.equal(r.line, 'RM140 <small>per person · 2 pax RM270 (save RM10)</small>', when);
    assert.doesNotMatch(r.line, /early bird/i, when);
  }
});

// 15 Dec posters: seat-based early bird (early_seats 10 / 15, David 12:12 KL; CRM docs/early-seats.md).
// Whether early seats are left is live data (public-sessions), so the built page shows the LISTED price and the
// "Early bird for the first N people" promise with no early amount; ma.js shows the early price once the live
// count confirms it (tests/early-seats.test.js). early_until stays 2026-12-15 in the seed and sessions.json.
const DEC15 = {
  'acrylic-canvas-2026-12-15-1500': {
    early: 85, earlyPair: 160, price: 99, pair: 188, n: 10,
    line: 'RM99 <small>per person · 2 pax RM188 (save RM10)</small> <small class="first-n">· Early bird for the first 10 people</small>',
  },
  'textured-canvas-2026-12-15-1900': {
    early: 89, earlyPair: 168, price: 109, pair: 208, n: 15,
    line: 'RM109 <small>per person · 2 pax RM208 (save RM10)</small> <small class="first-n">· Early bird for the first 15 people</small>',
  },
};

test('15 Dec sessions: static page is the listed price with the first-N promise, on any date', () => {
  for (const [id, exp] of Object.entries(DEC15)) {
    for (const when of ['2026-12-02T02:00:00Z', '2026-12-08T16:00:00Z', '2026-12-14T15:00:00Z', '2026-12-15T15:59:59Z']) {
      const r = priceAt(when, id);
      assert.equal(r.open, false, `${id} ${when}`);
      assert.equal(r.charge, exp.price, `${id} ${when}`);
      assert.equal(r.offer, exp.price, `${id} ${when}`);
      assert.equal(r.line, exp.line, `${id} ${when}`);
      assert.doesNotMatch(r.line, new RegExp(`RM${exp.early}\\b`), `${id} ${when}`);
      assert.doesNotMatch(r.line, /until|Dec|before/i, `${id} ${when}`);
      assert.match(r.form, new RegExp(`data-price="${exp.price}" data-pair="${exp.pair}" data-early-seats="${exp.n}" data-early-price="${exp.early}" data-early-pair="${exp.earlyPair}"`), `${id} ${when}`);
      assert.match(r.form, new RegExp(`1 person · RM${exp.price}</option><option value="pair">2 pax · RM${exp.pair} \\(save RM10\\)`), `${id} ${when}`);
      assert.match(r.form, new RegExp(`data-early-seats-left="${id}" hidden`), `${id} ${when}`);
    }
  }
});

test('15 Dec sessions: static schema is one Offer at the listed price, no validThrough', () => {
  for (const [id, exp] of Object.entries(DEC15)) {
    const r = priceAt('2026-12-09T08:00:00Z', id);
    assert.equal(Array.isArray(r.offers), false, id);
    assert.equal(r.offers.price, exp.price, id);
    assert.equal('name' in r.offers, false, id);
    assert.equal('validThrough' in r.offers, false, id);
    assert.equal('validFrom' in r.offers, false, id);
  }
});

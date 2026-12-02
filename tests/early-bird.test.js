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

// 15 Dec posters (2 Dec, David 12:12 KL): the early bird has no end date on the page. It is for the first 10 people
// (Ornament) and the first 15 (Christmas Tree), then the poster's regular price. The seed keeps early_until
// 2026-12-15 (the session day) because live checkout reads a missing early_until as full price, and early_note
// is display only: it is not in assets/sessions.json. Both book on the WhatsApp form; the pair price follows.
const DEC15 = {
  'acrylic-canvas-2026-12-15-1500': {
    early: 85, earlyPair: 160, price: 99, pair: 188, save: 10, note: 'First 10 people',
    line: 'RM85 early bird · First 10 people · RM99 regular <small>per person · 2 pax RM160 early bird · RM188 regular</small>',
  },
  'textured-canvas-2026-12-15-1900': {
    early: 89, earlyPair: 168, price: 109, pair: 208, save: 10, note: 'First 15 people',
    line: 'RM89 early bird · First 15 people · RM109 regular <small>per person · 2 pax RM168 early bird · RM208 regular</small>',
  },
};

test('15 Dec sessions: early price with "First N people" and no end date, through the session day', () => {
  for (const [id, exp] of Object.entries(DEC15)) {
    // Includes 8 Dec and 9 Dec, which used to switch these sessions to the regular price.
    for (const when of ['2026-12-02T02:00:00Z', '2026-12-08T16:00:00Z', '2026-12-09T08:00:00Z', '2026-12-14T15:00:00Z', '2026-12-15T15:59:59Z']) {
      const r = priceAt(when, id);
      assert.equal(r.open, true, `${id} ${when}`);
      assert.equal(r.charge, exp.early, `${id} ${when}`);
      assert.equal(r.offer, exp.early, `${id} ${when}`);
      assert.equal(r.line, exp.line, `${id} ${when}`);
      assert.doesNotMatch(r.line, /until|Dec|before/i, `${id} ${when}`);
      assert.equal(r.pair, exp.pair, `${id} ${when}`);
      assert.match(r.form, new RegExp(`data-price="${exp.early}" data-pair="${exp.earlyPair}"`), `${id} ${when}`);
      assert.match(r.form, new RegExp(`1 person · RM${exp.early}</option><option value="pair">2 pax · RM${exp.earlyPair} \\(save RM${exp.save}\\)`), `${id} ${when}`);
    }
  }
});

test('15 Dec sessions: schema is one Offer at the early price, no validThrough, no regular Offer', () => {
  for (const [id, exp] of Object.entries(DEC15)) {
    const r = priceAt('2026-12-09T08:00:00Z', id);
    assert.equal(Array.isArray(r.offers), false, id);
    assert.equal(r.offers.price, exp.early, id);
    assert.equal(r.offers.name, 'Early bird', id);
    assert.equal('validThrough' in r.offers, false, id);
    assert.equal('validFrom' in r.offers, false, id);
  }
});

test('15 Dec sessions: early_note stays out of the checkout feed, and early_seats is not in the seed or feed', () => {
  const fs = require('fs');
  const feed = JSON.parse(fs.readFileSync(path.join(root, 'assets', 'sessions.json'), 'utf8'));
  const seed = fs.readFileSync(path.join(root, 'data', 'workshops-seed.json'), 'utf8');
  assert.doesNotMatch(seed, /early_seats/);
  for (const [id, exp] of Object.entries(DEC15)) {
    const s = feed.sessions.find((x) => x.id === id);
    if (!s) continue;   // rolled off the feed after the day
    assert.equal(s.early_until, '2026-12-15', id);
    assert.equal(s.early_price, exp.early, id);
    assert.equal(s.early_pair_price, exp.earlyPair, id);
    assert.equal(s.price, exp.price, id);
    assert.equal(s.pair_price, exp.pair, id);
    assert.equal('early_note' in s, false, id);
    assert.equal('early_seats' in s, false, id);
    assert.equal('price_step' in s, false, id);
  }
});

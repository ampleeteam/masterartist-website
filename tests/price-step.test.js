const test = require('node:test');
const assert = require('node:assert/strict');
const path = require('path');
const { execFileSync } = require('child_process');

const root = path.join(__dirname, '..');
const env = { ...process.env, PYTHONDONTWRITEBYTECODE: '1' };

// Two early bird modes (David Ng, 2 Dec 2026):
// - date-based (early_until, set by a live ad): unchanged. Early price through early_until, then price.
// - price_step "after_early_minus_10" (new sessions): early price shown as "limited seats" (no seat
//   cutoff), then standard_price = price - RM10 (pair - RM20). With no early_until it has no end date.
// Runs scripts/build_site.py's helpers with "now" frozen; importing it writes nothing.
function at(utcIso, id, patch) {
  const py = `
import datetime as dt, json, sys
sys.path.insert(0, 'scripts')
import build_site as b
now = dt.datetime.fromisoformat(sys.argv[1].replace('Z', '+00:00'))
real = b.kl_today
b.kl_today = lambda: real(now)
s = next(x for x in b.WS['sessions'] if x['id'] == sys.argv[2])
s = dict(s, **json.loads(sys.argv[3]))
for k in [k for k, v in list(s.items()) if v is None]:
    del s[k]
print(json.dumps({'open': b.early_bird_open(s), 'stepped': b.stepped(s), 'charge': b.charge_price(s),
                  'pair': b.charge_pair_price(s), 'line': b.shown_price_html(s),
                  'offers': b.session_offer_list(s, '/x/'), 'form': b.BookingEmbed(s)}))
`;
  return JSON.parse(execFileSync('python3', ['-c', py, utcIso, id, JSON.stringify(patch || {})], { cwd: root, encoding: 'utf8', env }));
}

const BROWNIES = 'bake-lab-2026-12-17-1500';   // price_step: RM150 / RM290 through the class (early_until 17 Dec), then standard RM170 / RM330; listed regular RM170 / RM330 too (David Ng, 3 Dec 2026)
const CUPCAKE = 'bake-lab-2026-12-17-1000';   // still date-based: RM120 / RM230 until 11 Dec, then RM140 / RM270
const STEP = { price_step: 'after_early_minus_10', standard_price: 170, standard_pair_price: 330, early_until: '2026-12-11' };   // a mid-run cutoff, to exercise the step
const OPEN = { ...STEP, early_until: null };    // no end date

test('price_step, early bird open: "limited seats" line, early and early pair price charged', () => {
  const r = at('2026-12-05T02:00:00Z', BROWNIES, STEP);
  assert.equal(r.stepped, true);
  assert.equal(r.charge, 150);
  assert.equal(r.pair, 290);
  assert.equal(r.line, 'RM150 early bird (limited seats) until 11 Dec · RM170 regular <small>per person · 2 pax RM290 early bird · RM330 regular</small>');
  assert.match(r.form, /data-price="150"/);
  assert.match(r.form, /data-pair="290"/);
});

test('price_step, no early_until: the early price never ends', () => {
  for (const when of ['2026-12-02T02:00:00Z', '2026-12-12T02:00:00Z', '2026-12-16T15:00:00Z']) {
    const r = at(when, BROWNIES, OPEN);
    assert.equal(r.open, true, when);
    assert.equal(r.charge, 150, when);
    assert.equal(r.pair, 290, when);
    assert.equal(r.line, 'RM150 early bird (limited seats) · RM170 regular <small>per person · 2 pax RM290 early bird · RM330 regular</small>', when);
  }
});

test('price_step: one Offer at the price charged, no validThrough, no full-price Offer', () => {
  const r = at('2026-12-05T02:00:00Z', BROWNIES, STEP);
  assert.equal(Array.isArray(r.offers), false);
  assert.equal(r.offers.price, 150);
  assert.equal(r.offers.name, 'Early bird');
  assert.equal('validThrough' in r.offers, false);
  const after = at('2026-12-12T02:00:00Z', BROWNIES, STEP);
  assert.equal(Array.isArray(after.offers), false);
  assert.equal(after.offers.price, 170);
  assert.equal('validThrough' in after.offers, false);
});

test('price_step after early_until: the standard price is charged (Brownies sets RM170 / RM330 explicitly)', () => {
  const r = at('2026-12-11T16:00:00Z', BROWNIES, STEP);
  assert.equal(r.open, false);
  assert.equal(r.charge, 170);
  assert.equal(r.pair, 330);
  assert.equal(r.line, 'RM170 <small>per person · 2 pax RM330 (save RM10)</small>');
  assert.match(r.form, /data-price="170"/);
  assert.match(r.form, /data-pair="330"/);
  assert.doesNotMatch(r.form, /RM180|RM350/);
});

test('price_step sessions carry a hidden "last few seats" line; date-based ones do not', () => {
  assert.match(at('2026-12-05T02:00:00Z', BROWNIES).form, /<p class="seats nearly" data-seats-few="bake-lab-2026-12-17-1500" hidden><\/p>/);
  assert.doesNotMatch(at('2026-12-05T02:00:00Z', CUPCAKE).form, /data-seats-few/);
});

test('live Brownies seed is price_step held to the class: RM150 / RM290 through 17 Dec, no regular price or expiry shown', () => {
  for (const when of ['2026-12-05T02:00:00Z', '2026-12-12T02:00:00Z', '2026-12-17T15:59:59Z']) {
    const r = at(when, BROWNIES);
    assert.equal(r.stepped, true, when);
    assert.equal(r.open, true, when);
    assert.equal(r.charge, 150, when);
    assert.equal(r.pair, 290, when);
    assert.equal(r.line, 'RM150 early bird (limited seats) <small>per person · 2 pax RM290 early bird</small>', when);
    assert.doesNotMatch(r.line, /regular|until|RM170|RM330/, when);
    assert.equal(Array.isArray(r.offers), false, when);
    assert.equal(r.offers.price, 150, when);
    assert.equal(r.offers.name, 'Early bird', when);
    assert.equal('validThrough' in r.offers, false, when);
    assert.match(r.form, /data-price="150"/, when);
    assert.match(r.form, /data-pair="290"/, when);
  }
  const after = at('2026-12-17T16:00:00Z', BROWNIES);
  assert.equal(after.charge, 170);
  assert.equal(after.pair, 330);
  assert.match(after.form, /data-price="170"/);
  assert.match(after.form, /data-pair="330"/);
});

test('date-based sessions are unchanged: two Offers, then the full price the day after early_until', () => {
  // A mid-run cutoff (patched: the live Wood Slices row is held to its class date) keeps the dated early bird.
  const slices = 'wood-slices-2026-12-14-1500';
  const cutoff = { early_until: '2026-12-08' };
  const before = at('2026-12-08T04:00:00Z', slices, cutoff);
  assert.equal(before.stepped, false);
  assert.equal(before.line, 'RM89 early bird until 8 Dec · RM109 regular <small>per person · 2 pax RM168 early bird · RM208 regular</small>');
  assert.equal(before.offers.length, 2);
  assert.equal(before.offers[0].validThrough, '2026-12-08T23:59:59+08:00');
  assert.equal(before.offers[1].price, 109);
  const after = at('2026-12-08T16:00:00Z', slices, cutoff);
  assert.equal(after.charge, 109);
  assert.equal(after.pair, 208);
  assert.match(after.form, /data-price="109"/);
  assert.doesNotMatch(after.form, /data-seats-few/);
});

test('early bird held to the class date (Wood Slices 14 Dec): early price only, no regular price or expiry, one Offer', () => {
  const slices = 'wood-slices-2026-12-14-1500';
  for (const when of ['2026-12-07T02:00:00Z', '2026-12-09T02:00:00Z', '2026-12-14T15:59:59Z']) {
    const r = at(when, slices);
    assert.equal(r.stepped, false, when);
    assert.equal(r.open, true, when);
    assert.equal(r.charge, 89, when);
    assert.equal(r.pair, 168, when);
    assert.equal(r.line, 'RM89 early bird <small>per person · 2 pax RM168 early bird</small>', when);
    assert.doesNotMatch(r.line, /regular|until|RM109|RM208/, when);
    assert.equal(Array.isArray(r.offers), false, when);
    assert.equal(r.offers.price, 89, when);
    assert.equal('validThrough' in r.offers, false, when);
    assert.equal('validFrom' in r.offers, false, when);
    assert.match(r.form, /data-price="89"/, when);
    assert.match(r.form, /data-pair="168"/, when);
  }
  const after = at('2026-12-14T16:00:00Z', slices);
  assert.equal(after.charge, 109);
  assert.equal(after.pair, 208);
});

// expand_sessions.py: fields reach workshops.json / sessions.json, standard prices are filled, bad rows fail.
function expandWith(row, today) {
  const py = `
import datetime as dt, json, sys
sys.path.insert(0, 'scripts')
import expand_sessions as x
seed = json.loads((x.DATA / 'workshops-seed.json').read_text())
seed['schedule']['sessions'].append(json.loads(sys.argv[1]))
try:
    sessions, _ = x.expand(seed, {}, {}, [], dt.date.fromisoformat(sys.argv[2]), 42)
except SystemExit as e:
    print(json.dumps({'error': str(e)})); sys.exit(0)
s = next(s for s in sessions if s['id'] == 'bake-lab-2027-01-07-1500')
keys = ('price', 'pair_price', 'early_price', 'early_pair_price', 'early_until', 'price_step', 'standard_price', 'standard_pair_price')
print(json.dumps({k: s.get(k) for k in keys}))
`;
  return JSON.parse(execFileSync('python3', ['-c', py, JSON.stringify(row), today], { cwd: root, encoding: 'utf8', env }));
}
const ROW = { date: '2027-01-07', time: '15:00', end: '17:00', format: 'bake-lab', theme: 'Test Bake', price: 180, pair_price: 350,
  early_price: 150, early_pair_price: 290, price_step: 'after_early_minus_10' };

test('expand: price_step fills standard prices (minus RM10, pair minus RM20) and never switches with no early_until', () => {
  for (const today of ['2026-12-02', '2026-12-20', '2027-01-06']) {
    assert.deepEqual(expandWith(ROW, today), { price: 180, pair_price: 350, early_price: 150, early_pair_price: 290, early_until: null,
      price_step: 'after_early_minus_10', standard_price: 170, standard_pair_price: 330 }, today);
  }
});

test('expand: a row may set its own standard prices; bad values fail loudly', () => {
  assert.equal(expandWith({ ...ROW, standard_price: 175, standard_pair_price: 340 }, '2026-12-02').standard_price, 175);
  assert.match(expandWith({ ...ROW, price_step: 'minus_20' }, '2026-12-02').error, /price_step must be/);
  assert.match(expandWith({ ...ROW, early_price: null }, '2026-12-02').error, /needs an early_price/);
  assert.match(expandWith({ ...ROW, standard_price: 140 }, '2026-12-02').error, /standard_price 140/);
  assert.match(expandWith({ ...ROW, standard_price: 190 }, '2026-12-02').error, /standard_price 190/);
  // standard_price may equal the listed price (Brownies 17 Dec: RM170 listed, RM170 after the early bird).
  const same = expandWith({ ...ROW, price: 170, pair_price: 330, standard_price: 170, standard_pair_price: 330 }, '2026-12-02');
  assert.equal(same.error, undefined);
  assert.equal(same.standard_price, 170);
  assert.equal(same.standard_pair_price, 330);
});

test('expand: price_step fails if price is missing', () => {
  // confirm: true is how a dated row is stored when the sheet has no price yet.
  assert.match(expandWith({ ...ROW, confirm: true }, '2026-12-02').error, /needs a price/);
});

test('expand: price_step with a pair_price fails if early_pair_price is missing', () => {
  // Without this, the page would fall back to the standard pair price and the CRM would charge 2 × early_price (crm#56).
  assert.match(expandWith({ ...ROW, early_pair_price: null }, '2026-12-02').error, /needs an early_pair_price/);
  const noPair = expandWith({ date: '2027-01-07', time: '15:00', end: '17:00', format: 'bake-lab', theme: 'Test Bake',
    price: 180, early_price: 150, price_step: 'after_early_minus_10' }, '2026-12-02');
  assert.equal(noPair.error, undefined);
  assert.equal(noPair.pair_price, null);
  assert.equal(noPair.early_pair_price, null);
  assert.equal(noPair.standard_pair_price, null);
  assert.equal(noPair.standard_price, 170);
});

test('sessions.json carries the price_step fields', () => {
  const py = `
import sys; sys.path.insert(0, 'scripts')
import inspect, build_site as b
src = inspect.getsource(b.build_sessions_feed)
print(all(k in src for k in ("'price_step'", "'standard_price'", "'standard_pair_price'", "'early_until'", "'early_pair_price'")))
`;
  assert.equal(execFileSync('python3', ['-c', py], { cwd: root, encoding: 'utf8', env }).trim(), 'True');
});

test('seats-left: "last few seats" only for 1 to 5, hidden for missing, 0, over 5 or bad answers', async () => {
  const { seatsLeftFrom, seatsFewText } = await import('../seats-left.mjs');
  assert.equal(seatsLeftFrom({ session: { seats_left: 5 } }), 5);
  assert.equal(seatsLeftFrom({ session: { seats_left: 1 } }), 1);
  for (const j of [null, {}, { session: {} }, { session: { seats_left: 0 } }, { session: { seats_left: 6 } },
    { session: { seats_left: '3' } }, { session: { seats_left: 2.5 } }, { error: 'not found' }]) {
    assert.equal(seatsLeftFrom(j), null, JSON.stringify(j));
  }
  assert.equal(seatsFewText(3), 'Last few seats · only 3 left');
  assert.equal(seatsFewText(null), '');
});

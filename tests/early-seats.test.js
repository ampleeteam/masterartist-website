const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const path = require('path');
const { pathToFileURL } = require('url');
const { execFileSync } = require('child_process');

const root = path.join(__dirname, '..');
const env = { ...process.env, PYTHONDONTWRITEBYTECODE: '1' };
const mod = () => import(pathToFileURL(path.join(root, 'early-seats.mjs')).href);
const read = (rel) => fs.readFileSync(path.join(root, rel), 'utf8');

// Seat-based early bird on the 15 Dec sessions (David 12:12 KL; CRM docs/early-seats.md, create-checkout and
// public-sessions v16). The page reads public-sessions in the browser; these cover the switch, the fallback and the schema.
const ORNAMENT = { early: 85, earlyPair: 160, price: 99, pair: 188 };
const TREE = { early: 89, earlyPair: 168, price: 109, pair: 208 };
const answer = (o) => ({ session: { seats_left: 18, early_seats: 10, ...o } });

test('earlyFrom: the confirmed state, or null for anything it cannot trust (listed prices stay)', async () => {
  const { earlyFrom } = await mod();
  assert.deepEqual(earlyFrom(answer({ price: 85, pair_price: 160, early_seats_left: 7 })), { price: 85, pair: 160, left: 7, seatsLeft: 18 });
  assert.deepEqual(earlyFrom(answer({ price: 99, pair_price: 188, early_seats_left: 0 })), { price: 99, pair: 188, left: 0, seatsLeft: 18 });
  assert.equal(earlyFrom(answer({ price: 99, pair_price: null, early_seats_left: null })).pair, null);
  assert.equal(earlyFrom(answer({ price: 99, early_seats_left: null })).left, 0);
  // junk early_seats_left never opens the early price
  for (const v of ['5', -1, 2.5, true, undefined, NaN]) assert.equal(earlyFrom(answer({ price: 85, pair_price: 160, early_seats_left: v })).left, 0, String(v));
  // no usable price: null (unreachable, error body, wrong shape)
  for (const j of [null, undefined, {}, { session: null }, { error: 'x' }, answer({ price: 'x' }), answer({ price: 0 }), answer({ price: -5 }), answer({})]) assert.equal(earlyFrom(j), null, JSON.stringify(j));
});

test('seats line: "Only X early bird seats left", "1 early bird seat left", hidden for 0, null or junk', async () => {
  const { earlySeatsText } = await mod();
  assert.equal(earlySeatsText(10), 'Only 10 early bird seats left');
  assert.equal(earlySeatsText(2), 'Only 2 early bird seats left');
  assert.equal(earlySeatsText(1), '1 early bird seat left');
  for (const v of [0, null, undefined, -1, 1.5, '3', NaN]) assert.equal(earlySeatsText(v), '', String(v));
});

test('price line: early price, First N people and the listed price crossed out while seats are left', async () => {
  const { priceLineHtml } = await mod();
  const list = { price: 99, pair: 188, pairWord: '2 pax', first: 'First 10 people' };
  assert.equal(priceLineHtml({ price: 85, pair: 160, left: 10 }, list),
    'RM85 early bird · First 10 people · <s>RM99</s> regular <small>per person · 2 pax RM160 early bird · <s>RM188</s> regular</small>');
  // one early seat left: the pair is one early + one regular seat (RM184), not the early pair price
  assert.equal(priceLineHtml({ price: 85, pair: 184, left: 1 }, list),
    'RM85 early bird · First 10 people · <s>RM99</s> regular <small>per person · 2 pax RM184 (1 early bird seat + 1 regular) · <s>RM188</s> regular</small>');
  assert.equal(priceLineHtml({ price: 89, pair: 198, left: 1 }, { price: 109, pair: 208, pairWord: '2 pax', first: 'First 15 people' }),
    'RM89 early bird · First 15 people · <s>RM109</s> regular <small>per person · 2 pax RM198 (1 early bird seat + 1 regular) · <s>RM208</s> regular</small>');
});

test('price line: no early seats left shows just the price charged now, with no crossed-out price', async () => {
  const { priceLineHtml } = await mod();
  const list = { price: 99, pair: 188, pairWord: '2 pax', first: 'First 10 people' };
  assert.equal(priceLineHtml({ price: 99, pair: 188, left: 0 }, list), 'RM99 <small>per person · 2 pax RM188 (save RM10)</small>');
  assert.doesNotMatch(priceLineHtml({ price: 99, pair: 188, left: 0 }, list), /<s>|early|First/i);
  assert.equal(priceLineHtml({ price: 99, pair: null, left: 0 }, list), 'RM99');
});

test('form total: the first people pay the early tier, a straddling booking splits (same as create-checkout)', async () => {
  const { formTotal } = await mod();
  // 1 early seat left: a pair is 1 early + 1 regular (Ornament RM184, Tree RM198)
  assert.equal(formTotal('pair', 1, 1, ORNAMENT), 184);
  assert.equal(formTotal('pair', 1, 1, TREE), 198);
  // 2 or more early seats left: the early pair price (RM160 / RM168)
  assert.equal(formTotal('pair', 1, 2, ORNAMENT), 160);
  assert.equal(formTotal('pair', 1, 2, TREE), 168);
  assert.equal(formTotal('pair', 3, 10, ORNAMENT), 480);
  // no early seats left: the listed prices (RM99 / RM188, RM109 / RM208)
  assert.equal(formTotal('pair', 1, 0, ORNAMENT), 188);
  assert.equal(formTotal('pair', 1, 0, TREE), 208);
  assert.equal(formTotal('single', 4, 0, ORNAMENT), 396);
  // single seats are per person: 2 early + 1 regular
  assert.equal(formTotal('single', 3, 2, ORNAMENT), 85 * 2 + 99);
  assert.equal(formTotal('single', 1, 10, TREE), 89);
  // 2 pairs (4 people) with 3 early seats: early pair 160 + 1 early single 85 + 1 regular single 99
  assert.equal(formTotal('pair', 2, 3, ORNAMENT), 160 + 85 + 99);
  // pair, 3 pairs, 1 early seat: 85 + 5 regular people = 2 regular pairs + 1 regular single
  assert.equal(formTotal('pair', 3, 1, ORNAMENT), 85 + 2 * 188 + 99);
});

test('JSON-LD: early Offer then listed Offer while seats are left (no priceValidUntil), else one Offer at the price now', async () => {
  const { offersFor } = await mod();
  const url = 'https://masterartist.co/workshops/acrylic-canvas/2026-12-15/';
  const two = offersFor({ price: 85, pair: 160, left: 4, seatsLeft: 12 }, 99, url);
  assert.equal(two.length, 2);
  assert.deepEqual(two.map((o) => [o.name, o.price]), [['Early bird', 85], ['Regular price', 99]]);
  for (const o of two) {
    assert.equal(o.priceCurrency, 'MYR');
    assert.equal(o.availability, 'https://schema.org/InStock');
    assert.equal('priceValidUntil' in o, false);
    assert.equal('validThrough' in o, false);
  }
  for (const state of [{ price: 99, pair: 188, left: 0, seatsLeft: 12 }, { price: 99, pair: null, left: 0, seatsLeft: null }]) {
    const one = offersFor(state, 99, url);
    assert.equal(Array.isArray(one), false);
    assert.equal(one.price, 99);
    assert.equal(one.availability, 'https://schema.org/InStock');
  }
  assert.equal(offersFor({ price: 99, pair: 188, left: 0, seatsLeft: 0 }, 99, url).availability, 'https://schema.org/SoldOut');
});

test('sessions.json: early_seats 10 / 15 added, early tier and early_until kept, after prices are price / pair_price', () => {
  const feed = JSON.parse(read('assets/sessions.json'));
  const byId = Object.fromEntries(feed.sessions.map((s) => [s.id, s]));
  const want = {
    'acrylic-canvas-2026-12-15-1500': { early_seats: 10, early_price: 85, early_pair_price: 160, early_until: '2026-12-15', price: 99, pair_price: 188 },
    'textured-canvas-2026-12-15-1900': { early_seats: 15, early_price: 89, early_pair_price: 168, early_until: '2026-12-15', price: 109, pair_price: 208 },
  };
  for (const [id, fields] of Object.entries(want)) {
    const s = byId[id];
    if (!s) continue;   // rolled off the feed after the day
    for (const [k, v] of Object.entries(fields)) assert.equal(s[k], v, `${id} ${k}`);
    assert.equal('price_step' in s, false, id);
    assert.equal('early_note' in s, false, id);
  }
  // only these two carry early_seats
  assert.deepEqual(feed.sessions.filter((s) => 'early_seats' in s).map((s) => s.id).sort(),
    Object.keys(want).filter((id) => byId[id]).sort());
  assert.doesNotMatch(read('data/workshops-seed.json'), /early_note/);
});

test('Brownies and the date-based sessions are unchanged by early_seats', () => {
  const feed = JSON.parse(read('assets/sessions.json'));
  const bro = feed.sessions.find((s) => s.id === 'bake-lab-2026-12-17-1500');
  if (bro) {
    assert.equal(bro.price_step, 'after_early_minus_10');
    assert.equal('early_seats' in bro, false);
    assert.equal(bro.early_price, 150);
  }
  const html = read('workshops/bake-lab/2026-12-17/index.html');
  assert.doesNotMatch(html, /data-early-seats|data-live-price/);
});

// expand_sessions.py: early_seats reaches the feed and bad values fail the build.
function expandWith(row) {
  const py = `
import datetime as dt, json, sys
sys.path.insert(0, 'scripts')
import expand_sessions as x
seed = json.loads((x.DATA / 'workshops-seed.json').read_text())
seed['schedule']['sessions'].append(json.loads(sys.argv[1]))
try:
    sessions, _ = x.expand(seed, {}, {}, [], dt.date(2026, 12, 2), 42)
except SystemExit as e:
    print(json.dumps({'error': str(e)})); sys.exit(0)
s = next(s for s in sessions if s['id'] == 'acrylic-canvas-2027-01-07-1500')
print(json.dumps({k: s.get(k) for k in ('price', 'pair_price', 'early_price', 'early_pair_price', 'early_until', 'early_seats')}))
`;
  return JSON.parse(execFileSync('python3', ['-c', py, JSON.stringify(row)], { cwd: root, encoding: 'utf8', env }));
}
const ROW = { date: '2027-01-07', time: '15:00', end: '17:00', format: 'acrylic-canvas', theme: 'Test', price: 99, pair_price: 188,
  early_price: 85, early_pair_price: 160, early_until: '2027-01-07', early_seats: 10 };

test('expand: early_seats passes through with early_until; bad values fail the build', () => {
  assert.deepEqual(expandWith(ROW), { price: 99, pair_price: 188, early_price: 85, early_pair_price: 160, early_until: '2027-01-07', early_seats: 10 });
  assert.equal(expandWith({ ...ROW, early_until: null }).early_until, null);   // optional: both together is allowed
  for (const bad of ['ten', true, -1, 1.5, '10']) assert.match(expandWith({ ...ROW, early_seats: bad }).error, /early_seats must be a whole number/, String(bad));
  assert.match(expandWith({ ...ROW, early_price: null }).error, /needs an early_price/);
  assert.match(expandWith({ ...ROW, early_price: 99 }).error, /needs an early_price below the price/);
  assert.match(expandWith({ ...ROW, early_pair_price: null }).error, /needs an early_pair_price/);
  assert.match(expandWith({ ...ROW, price_step: 'after_early_minus_10' }).error, /not supported with price_step|price_step/);
});

test('ma.js: reads public-sessions, falls back silently, and wires the price, form, seats line and Event offers', () => {
  const js = read('assets/ma.js');
  assert.match(js, /import \{ earlyFrom, earlySeatsText, formTotal, offersFor, priceLineHtml \} from '\.\.\/early-seats\.mjs'/);
  assert.match(js, /form\.booking\[data-early-seats\]/);
  assert.match(js, /public-sessions\?id=/);
  assert.match(js, /catch\(function \(\) \{ return null; \}\)/);          // an unreachable function is not an error
  assert.match(js, /if \(!st \|\| !form\.setLiveEarly\) return;/);        // nothing changes without a confirmed price
  assert.match(js, /form\.dataset\.price = String\(st\.price\)/);
  assert.match(js, /form\.dataset\.pair = String\(nowPair\)/);
  assert.match(js, /ev\.identifier === id/);
});

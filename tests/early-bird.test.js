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
                  'offer': b.session_offers(s, '/x/')['price']}))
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

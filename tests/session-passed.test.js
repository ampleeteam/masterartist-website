const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const path = require('path');
const { pathToFileURL } = require('url');

const root = path.join(__dirname, '..');
const mod = () => import(pathToFileURL(path.join(root, 'session-passed.mjs')).href);
const at = (iso) => Date.parse(iso);

test('sessionDateFromPath: only dated workshop pages', async () => {
  const { sessionDateFromPath } = await mod();
  assert.equal(sessionDateFromPath('/workshops/acrylic-canvas/2026-12-10/'), '2026-12-10');
  assert.equal(sessionDateFromPath('/workshops/acrylic-canvas/2026-12-10'), '2026-12-10');
  assert.equal(sessionDateFromPath('/workshops/acrylic-canvas/'), null);
  assert.equal(sessionDateFromPath('/workshops/'), null);
  assert.equal(sessionDateFromPath('/christmas-workshops-kl/'), null);
});

test('slotPassed: a time closes at its start in Kuala Lumpur, whatever the visitor clock zone', async () => {
  const { slotPassed } = await mod();
  // Thu 10 Dec 10am Winter Berry Cardinal: open at 9:59am KL, closed from 10am KL
  assert.equal(slotPassed('2026-12-10', 't1000', at('2026-12-10T01:59:00Z')), false);
  assert.equal(slotPassed('2026-12-10', 't1000', at('2026-12-10T02:00:00Z')), true);
  // 7:30pm slot the same day is still open at 3pm KL
  assert.equal(slotPassed('2026-12-10', 't1930', at('2026-12-10T07:00:00Z')), false);
  // The next morning at 6am KL (the reported case) every time is closed
  assert.equal(slotPassed('2026-12-10', 't1930', at('2026-12-10T22:00:00Z')), true);
});

test('dayPassed and an unreadable slot id follow the build rule (KL date after the session date)', async () => {
  const { dayPassed, slotPassed } = await mod();
  assert.equal(dayPassed('2026-12-10', at('2026-12-10T15:59:59Z')), false);   // 23:59:59 KL on the 10th
  assert.equal(dayPassed('2026-12-10', at('2026-12-10T16:00:00Z')), true);    // 00:00 KL on the 11th
  assert.equal(slotPassed('2026-12-10', 'slot', at('2026-12-10T10:00:00Z')), false);
  assert.equal(slotPassed('2026-12-10', 'slot', at('2026-12-10T16:00:00Z')), true);
});

test('passed note links to /workshops/ and the replacement WhatsApp message books nothing', async () => {
  const { PASSED_HTML, NEXT_DATE_MSG } = await mod();
  assert.match(PASSED_HTML, /This session has passed\./);
  assert.match(PASSED_HTML, /href="\/workshops\/"/);
  assert.doesNotMatch(PASSED_HTML, /wa\.me|whatsapp/i);
  assert.doesNotMatch(NEXT_DATE_MSG, /book/i);
});

test('ma.js closes past session pages and the roll runs from 00:05 KL', () => {
  const js = fs.readFileSync(path.join(root, 'assets/ma.js'), 'utf8');
  assert.match(js, /from '\.\.\/session-passed\.mjs'/);
  assert.match(js, /closePastSessionPage/);
  // runs before the booking forms are wired up, so a closed slot never fires booking_started
  assert.ok(js.indexOf('closePastSessionPage') < js.indexOf('booking embed (WhatsApp fallback'));
  const wf = fs.readFileSync(path.join(root, '.github/workflows/sessions.yml'), 'utf8');
  assert.match(wf, /cron: '5 16 \* \* \*'/);
  assert.match(wf, /workflow_dispatch:/);
  assert.ok((wf.match(/cron: /g) || []).length >= 2, 'a safety run after the midnight one');
});

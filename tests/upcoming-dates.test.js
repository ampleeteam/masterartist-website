const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const path = require('path');

const root = path.join(__dirname, '..');
const read = (rel) => fs.readFileSync(path.join(root, rel), 'utf8');

// The sessions feed drops a date once it is past (06:05 Kuala Lumpur roll), so a
// session id with a date in its name is only expected while that date is today or later.
const todayKL = new Date().toLocaleDateString('en-CA', { timeZone: 'Asia/Kuala_Lumpur' });
const stillListed = (id) => id.match(/(\d{4}-\d{2}-\d{2})/)[1] >= todayKL;

test('schedule csv maps columns and skips a private row', () => {
  const { execFileSync } = require('child_process');
  const out = execFileSync('python3', [
    'scripts/sync_schedule.py', '--csv', 'tests/fixtures/schedule.csv', '--dry-run',
  ], { cwd: root, encoding: 'utf8' });
  const doc = JSON.parse(out);
  assert.ok(doc.columns.includes('Date'));
  assert.ok(doc.columns.includes('Price'));
  assert.equal(fs.existsSync(path.join(root, 'data/schedule-import.json')), false);
  const floral = doc.sessions.find((s) => s.theme === 'Floral Impasto');
  assert.equal(floral.format, 'textured-canvas');
  assert.equal(floral.date, '2026-12-06');
  assert.equal(floral.time, '15:00');
  assert.equal(floral.price, 109);
  assert.equal(floral.pair_price, 196);
  const bread = doc.sessions.find((s) => s.theme === 'Bread');
  assert.equal(bread.price, 95);
  assert.equal(bread.format, 'bake-lab');
  assert.equal(doc.sessions.some((s) => s.theme === 'Koi'), false);
  const kids = doc.sessions.find((s) => s.format === 'kids');
  assert.equal(kids.time, '15:00');
  assert.equal(kids.end, '17:00');
  assert.equal(kids.price, 109);
});

test('sessions feed keeps checkout prices in ringgit', () => {
  const feed = JSON.parse(read('assets/sessions.json'));
  const byId = Object.fromEntries(feed.sessions.map((s) => [s.id, s]));
  assert.equal(byId['textured-canvas-2026-11-26-1930'], undefined);
  assert.equal(byId['bake-lab-2026-12-02-1500'], undefined);
  assert.equal(byId['kids-2026-12-06-1500'], undefined);
  const expectSession = (id, fields) => {
    if (!stillListed(id)) return;
    assert.ok(byId[id], id);
    for (const [k, v] of Object.entries(fields)) assert.equal(byId[id][k], v, id + ' ' + k);
  };
  expectSession('textured-canvas-2026-12-06-1000', { theme: 'Floral Impasto', price: 89, pair_price: 168 });
  expectSession('textured-canvas-2026-12-06-1500', { price: 89 });
  expectSession('watercolour-botanicals-2026-12-01-1500', { price: 80 });
  // Brownies moved from Wed 16 Dec to Thu 17 Dec 3-5pm (sheet prices, David 2 Dec).
  assert.equal(byId['bake-lab-2026-12-16-1500'], undefined);
  expectSession('bake-lab-2026-12-17-1500', { theme: 'Brownies', time: '15:00', end: '17:00', price: 120, pair_price: 225 });
  // December posters (Sabrina and Alysha) and the Book & Dine links: ids are the event page slugs.
  const posters = {
    'glow-canvas-2026-12-01-1900': ['Galaxy Night Glow', 89],
    'acrylic-canvas-2026-12-02-1500': ['Silhouette Reindeer', 80],
    'acrylic-canvas-2026-12-02-1900': ['Silhouette Reindeer', 80],
    'bake-lab-2026-12-09-1500': ['Gift Box & Royal Icing Cookies', 120],
    'acrylic-canvas-2026-12-10-1000': ['Winter Berry Cardinal', 85],
    'bake-lab-2026-12-13-1500': ['Cranberry Rolls', 120],
    'wood-slices-2026-12-14-1500': ['Winter Wood Slices', 89],
    'acrylic-canvas-2026-12-16-1500': ['Beary Christmas Tree', 97],
    'acrylic-canvas-2026-12-16-1900': ['Winter Berry Cardinal', 85],
    'watercolour-botanicals-2026-12-03-1900': ['Watercolour Christmas Tree', 80],
    'bake-lab-2026-12-17-1000': ['Vanilla Cupcake Decorating Workshop', 120],
  };
  for (const [id, [theme, price]] of Object.entries(posters)) {
    expectSession(id, { theme, price });
  }
  expectSession('acrylic-canvas-2026-12-16-1500', { name: 'Pipe Cleaner Craft', format: 'acrylic-canvas', type: 'workshop' });
  assert.equal(byId['kids-slime-2026-12-17-1000'], undefined);
  // Cancelled and past sessions removed from the schedule.
  for (const gone of ['bake-lab-2026-12-08-1000', 'acrylic-canvas-2026-12-03-1500', 'acrylic-canvas-2026-12-04-1400', 'acrylic-canvas-2026-12-07-1900', 'textured-canvas-2026-12-06-1000']) {
    assert.equal(byId[gone], undefined, gone);
  }
  expectSession('bake-lab-2026-12-17-1000', { end: '11:30', time: '10:00', cap: 20, price: 120, pair_price: 230 });
  if (stillListed('bake-lab-2026-12-17-1000')) {
    const cupcakeRow = byId['bake-lab-2026-12-17-1000'];
    for (const k of ['early_price', 'early_until', 'early_pair_price', 'early_seats', 'price_step', 'standard_price', 'standard_pair_price', 'pair_word']) {
      assert.equal(k in cupcakeRow, false, k);
    }
  }
  // 9 Dec 3pm Gift Box & Royal Icing: one price, RM120 a person and RM225 for 2. No early bird.
  if (stillListed('bake-lab-2026-12-09-1500')) {
    const royal = byId['bake-lab-2026-12-09-1500'];
    assert.equal(royal.price, 120);
    assert.equal(royal.pair_price, 225);
    for (const k of ['early_price', 'early_until', 'early_pair_price', 'early_seats', 'price_step', 'standard_price', 'standard_pair_price']) {
      assert.equal(k in royal, false, k);
    }
  }
  // One permanent price per session from 8 Dec on: price and pair_price are the former early-bird amounts, no early fields.
  const single = {
    'bake-lab-2026-12-13-1500': [120, 225],
    'wood-slices-2026-12-14-1500': [89, 168],
    'acrylic-canvas-2026-12-15-1500': [85, 160],
    'textured-canvas-2026-12-15-1900': [89, 168],
    'acrylic-canvas-2026-12-16-1500': [97, 184],
    'acrylic-canvas-2026-12-16-1900': [85, 160],
    'bake-lab-2026-12-17-1000': [120, 230],
    'bake-lab-2026-12-17-1500': [120, 225],
  };
  for (const [id, [price, pair]] of Object.entries(single)) {
    expectSession(id, { price, pair_price: pair });
    if (byId[id]) {
      for (const k of ['early_price', 'early_pair_price', 'early_until', 'early_seats', 'price_step', 'standard_price', 'standard_pair_price']) {
        assert.equal(k in byId[id], false, id + ' ' + k);
      }
    }
  }
  expectSession('acrylic-canvas-2026-12-10-1000', { pair_price: 160 });
  assert.equal(byId['kids-2026-12-08-1000'], undefined);
  assert.equal(byId['kids-2026-12-09-1500'], undefined);
  assert.equal(byId['candle-making-2026-12-13-1500'], undefined);
  assert.ok(feed.sessions.length > 0, 'sessions feed is not empty');
  for (const s of feed.sessions) {
    assert.equal(Number.isInteger(s.price), true, s.id);
    assert.ok(s.price > 0, s.id);
    assert.equal(s.public, true, s.id);
    assert.ok(s.date >= todayKL, s.id + ' is past but still in the feed');
  }
});

// Dated session pages -------------------------------------------------------------------------------

const isStub = (html) => html.includes('http-equiv="refresh"');
const stubTarget = (html) => (html.match(/http-equiv="refresh" content="0; url=([^"#]+)/) || [])[1];
const EARLY_FIELDS = ['early_price', 'early_until', 'early_pair_price', 'early_seats', 'price_step', 'standard_price', 'standard_pair_price'];

function assertMovedStub(rel, to) {
  const stub = read(rel);
  assert.ok(isStub(stub), rel + ' is a moved stub');
  if (to) assert.ok(stub.includes('url=' + to), rel + ' redirects to ' + to);
  assert.match(stub, /noindex/, rel);
  assert.doesNotMatch(stub, /data-session=/, rel);
}

// The slot of one session on its dated page: its <div class="slot" id="tHHMM"> block (the session id also
// appears earlier, on the hero WhatsApp button), up to the next slot or the end of the page.
function slotOf(html, s) {
  const marker = '<div class="slot" id="t' + s.time.replace(':', '') + '"';
  const start = html.indexOf(marker);
  assert.ok(start >= 0, 'page has the slot for ' + s.id);
  const next = html.indexOf('<div class="slot"', start + marker.length);
  const slot = html.slice(start, next >= 0 ? next : undefined);
  assert.ok(slot.includes('data-session="' + s.id + '"'), s.id + ' is in its own slot');
  return slot;
}

test('past December session pages are moved stubs; while listed, 9 Dec 3pm Gift Box and Royal Icing is one price, RM120 and RM225 for 2', () => {
  // 8 Dec 10am was cancelled and removed.
  assert.doesNotMatch(read('workshops/bake-lab/index.html'), /data-session="bake-lab-2026-12-08-1000"/);
  assertMovedStub('workshops/bake-lab/2026-12-08/index.html', '/workshops/bake-lab/');
  if (!stillListed('bake-lab-2026-12-09-1500')) {
    assertMovedStub('workshops/bake-lab/2026-12-09/index.html', '/workshops/bake-lab/');
    assert.doesNotMatch(read('workshops/bake-lab/index.html'), /data-session="bake-lab-2026-12-09-1500"/);
    return;
  }
  const bake = read('workshops/bake-lab/index.html');
  assert.match(bake, /data-session="bake-lab-2026-12-09-1500"/);
  assert.match(bake, /<span class="amt">RM120 <small>per person · 2 pax RM225 \(save RM15\)<\/small><\/span>/);
  const royal = read('workshops/bake-lab/2026-12-09/index.html');
  const royalSlot = royal.split('<section class="sec alt')[0];
  assert.match(royalSlot, /<p class="price-line">RM120 <small>per person · 2 pax RM225 \(save RM15\)<\/small><\/p>/);
  assert.match(royalSlot, /<option value="single">1 person · RM120<\/option><option value="pair">2 pax · RM225 \(save RM15\)<\/option>/);
  assert.match(royalSlot, /<b data-total>RM120<\/b>/);
  assert.match(royalSlot, /data-price="120" data-pair="225"/);
  assert.doesNotMatch(royalSlot, /early bird|regular|data-early/);
  assert.match(royal, /"offers": \{"@type": "Offer", "price": 120, "priceCurrency": "MYR"/);
  assert.doesNotMatch(royal.split('Gift Box & Royal Icing Cookies')[1].slice(0, 900), /"name": "Early bird"|"name": "Regular price"|"validThrough"|"validFrom"/);
});

test('type pages list the next dates with one price and WhatsApp', () => {
  const feed = JSON.parse(read('assets/sessions.json')).sessions;
  // Every format page lists each of its upcoming feed sessions, with that session's own price, and books on WhatsApp.
  for (const format of ['textured-canvas', 'bake-lab', 'crochet-bag', 'glow-canvas', 'embroidered-canvas', 'acrylic-canvas']) {
    const rel = 'workshops/' + format + '/index.html';
    const html = read(rel);
    const mine = feed.filter((s) => s.format === format && s.type !== 'course');
    assert.match(html, /60102779426/, rel);
    assert.match(html, /\{source\}/, rel);
    assert.doesNotMatch(html, /early bird|regular price|Pair RM/i, rel);
    if (mine.length === 0) {
      assert.match(html, /New dates are coming soon/, rel + ' has no upcoming dates');
      continue;
    }
    assert.match(html, /Book on WhatsApp/, rel);
    assert.doesNotMatch(html, /New dates are coming soon/, rel + ' lists dates');
    // The "Next dates" list shows the first dates (each with its session id); later dates are cards with
    // data-start and a link to the dated page. A session must be listed in one of them, with its own price.
    const items = [...html.matchAll(/<li class="next-date"[^>]*>(.*?)<\/li>/gs)].map((m) => m[1]);
    const cards = [...html.matchAll(/<article class="card[^"]*" data-start="([^"]+)">(.*?)<\/article>/gs)];
    for (const s of mine) {
      const li = items.find((item) => item.includes('data-session="' + s.id + '"'));
      const card = cards.find(([, start, body]) => start === s.date + 'T' + s.time + ':00+08:00'
        && body.includes('href="/workshops/' + s.format + '/' + s.date + '/'));
      const block = li || (card && card[2]);
      assert.ok(block, rel + ' lists ' + s.id);
      assert.ok(block.includes('RM' + s.price), rel + ' ' + s.id + ' shows RM' + s.price);
      const theme = s.theme.replace(/&/g, '&amp;');
      assert.ok(block.includes(theme) || block.includes(s.theme), rel + ' ' + s.id + ' names ' + s.theme);
      if (li) assert.match(li, /Book on WhatsApp/, rel + ' ' + s.id);
      else assert.match(card[2], /href="\/workshops\//, rel + ' ' + s.id + ' links to its date page');
    }
  }
  const textured = read('workshops/textured-canvas/index.html');
  assert.doesNotMatch(textured, /data-start="2026-12-06T10:00:00\+08:00"/);
  assert.doesNotMatch(textured, /Golden Impasto/);
  assert.doesNotMatch(textured, /8 November/);
  assert.match(textured, /Public holiday sessions are 10% more\./);
  const bake = read('workshops/bake-lab/index.html');
  assert.doesNotMatch(bake, /<span class="amt">[^<]*early bird/i);
  assert.doesNotMatch(bake, /Cakepop/);
  assert.doesNotMatch(bake, />Bread</);
  assert.doesNotMatch(bake, /Specialty bakes/);
  assert.doesNotMatch(read('workshops/crochet-bag/index.html'), /New dates are on the way/);

  // Every upcoming dated session page shows its feed price, one Offer at that price, and no early bird copy.
  let pages = 0;
  for (const s of feed) {
    const rel = 'workshops/' + s.format + '/' + s.date + '/index.html';
    if (!fs.existsSync(path.join(root, rel))) continue;
    const html = read(rel);
    if (isStub(html)) continue;
    if (!html.includes('data-session="' + s.id + '"')) continue;
    if (s.confirm || !s.price) continue;
    const slot = slotOf(html, s);
    const line = (slot.match(/<p class="price-line"[^>]*>(.*?)<\/p>/s) || [])[1];
    assert.ok(line !== undefined, rel + ' ' + s.id + ' has a price line');
    assert.ok(line.includes('RM' + s.price), rel + ' ' + s.id + ' price line "' + line + '" shows RM' + s.price);
    assert.match(slot, new RegExp('data-price="' + s.price + '"'), rel + ' ' + s.id);
    if (s.pair_price) assert.match(slot, new RegExp('data-pair="' + s.pair_price + '"'), rel + ' ' + s.id);
    if (EARLY_FIELDS.every((k) => !(k in s))) assert.doesNotMatch(slot, /early bird|regular price|limited seats|data-early/i, rel + ' ' + s.id);
    const events = [...html.matchAll(/<script type="application\/ld\+json">(.*?)<\/script>/gs)].map((m) => JSON.parse(m[1]))
      .filter((x) => x['@type'] === 'Event' && String(x.startDate || '').startsWith(s.date + 'T' + s.time));
    assert.ok(events.length > 0, rel + ' has an Event for ' + s.id);
    for (const ev of events) {
      assert.equal(Array.isArray(ev.offers), false, rel + ' ' + s.id + ' has one Offer');
      assert.equal(ev.offers.price, s.price, rel + ' ' + s.id + ' Offer price');
      assert.equal(ev.offers.priceCurrency, 'MYR', rel);
    }
    pages++;
  }
  assert.ok(pages > 0, 'upcoming session pages checked');

  // Moved December URLs: Brownies moved from 16 Dec to 17 Dec, kids slime 17 Dec moved to the cupcake slot.
  if (!stillListed('bake-lab-2026-12-17-1500')) {
    assertMovedStub('workshops/bake-lab/2026-12-16/index.html');
    assertMovedStub('workshops/bake-lab/2026-12-17/index.html', '/workshops/bake-lab/');
    assertMovedStub('workshops/kids-slime/2026-12-17/index.html');
  } else {
    const movedBrownies = read('workshops/bake-lab/2026-12-16/index.html');
    assert.match(movedBrownies, /url=\/workshops\/bake-lab\/2026-12-17\/#t1500/);
    assert.match(movedBrownies, /noindex/);
    const movedSlime = read('workshops/kids-slime/2026-12-17/index.html');
    assert.match(movedSlime, /url=\/workshops\/bake-lab\/2026-12-17\/#t1000/);
    assert.match(movedSlime, /noindex/);
  }
  for (const rel of ['workshops/acrylic-canvas/2026-12-15/index.html', 'workshops/textured-canvas/2026-12-15/index.html']) {
    const date = rel.split('/')[2];
    if (date < todayKL) assertMovedStub(rel);
  }

  // Removed past and cancelled dates keep their URL as a moved stub pointing at the live format page.
  for (const [rel, to] of [
    ['workshops/textured-canvas/2026-12-06/index.html', '/workshops/textured-canvas/'],
    ['workshops/acrylic-canvas/2026-12-03/index.html', '/workshops/acrylic-canvas/'],
    ['workshops/acrylic-canvas/2026-12-04/index.html', '/workshops/acrylic-canvas/'],
    ['workshops/acrylic-canvas/2026-12-07/index.html', '/workshops/acrylic-canvas/'],
    ['workshops/bake-lab/2026-12-08/index.html', '/workshops/bake-lab/'],
  ]) {
    assertMovedStub(rel, to);
  }
});

test('Beary Christmas Tree on 16 Dec 3pm is labelled a pipe cleaner craft and keeps its id and URL', () => {
  const id = 'acrylic-canvas-2026-12-16-1500';
  const rel = 'workshops/acrylic-canvas/2026-12-16/index.html';
  if (!stillListed(id)) {
    // Past: the dated URL stays as a noindex moved stub to the Acrylic Canvas page, and the id left the feed.
    assert.ok(fs.existsSync(path.join(root, rel)), rel + ' keeps its URL');
    assertMovedStub(rel, '/workshops/acrylic-canvas/');
    const feed = JSON.parse(read('assets/sessions.json'));
    assert.equal(feed.sessions.find((s) => s.id === id), undefined);
    assert.doesNotMatch(read('workshops/index.html'), /data-start="2026-12-16T15:00:00\+08:00"/);
    return;
  }
  const page = read(rel);
  assert.match(page, /data-session="acrylic-canvas-2026-12-16-1500"/);
  assert.match(page, /data-price="97"/);
  assert.match(page, /Pipe Cleaner Craft · Wed 16 Dec at 3pm/);
  assert.match(page, /Acrylic Canvas · Wed 16 Dec at 7pm/);
  assert.match(page, /data-session="acrylic-canvas-2026-12-16-1900"/);
  const bearyCard = read('workshops/index.html').split('data-start="2026-12-16T15:00:00+08:00"')[1].split('</article>')[0];
  assert.match(bearyCard, /<h3>Beary Christmas Tree<\/h3><div class="sub">Pipe Cleaner Craft<\/div>/);
  assert.match(bearyCard, /data-todo="photo: pipe-cleaner-craft"/);
  assert.match(bearyCard, /<span>Pipe Cleaner Craft<\/span>/);
  assert.match(bearyCard, /href="\/workshops\/acrylic-canvas\/2026-12-16\/"/);
  assert.doesNotMatch(bearyCard, /Acrylic Canvas|painting canvases|golden-shores/i);
  const feed = JSON.parse(read('assets/sessions.json'));
  const beary = feed.sessions.find((s) => s.id === 'acrylic-canvas-2026-12-16-1500');
  assert.equal(beary.name, 'Pipe Cleaner Craft');
  assert.equal(beary.format, 'acrylic-canvas');
  assert.equal(beary.theme, 'Beary Christmas Tree');
});
test('painting and kids pages, and the classes link both ways', () => {
  const painting = read('workshops/painting/index.html');
  assert.match(painting, /rel="canonical" href="https:\/\/masterartist\.co\/workshops\/painting\/"/);
  assert.match(painting, /Sip and paint/);
  assert.match(painting, /href="\/workshops\/textured-canvas\/"/);
  // The first upcoming painting session in the feed is named on the page, with its price.
  const feed = JSON.parse(read('assets/sessions.json'));
  const paintingFormats = ['textured-canvas', 'acrylic-canvas', 'watercolour-botanicals', 'glow-canvas'];
  const nextPainting = feed.sessions.find((s) => paintingFormats.includes(s.format));
  assert.ok(nextPainting, 'a painting session is upcoming');
  assert.ok(painting.includes(nextPainting.theme.replace(/&/g, '&amp;')) || painting.includes(nextPainting.theme), nextPainting.theme);
  assert.match(painting, /RM\d+/);
  assert.match(painting, /href="\/workshops\/acrylic-canvas\/"/);
  assert.match(painting, /href="\/workshops\/watercolour-botanicals\/"/);
  assert.match(painting, /href="\/workshops\/glow-canvas\/"/);

  const kids = read('workshops/kids/index.html');
  assert.match(kids, /rel="canonical" href="https:\/\/masterartist\.co\/workshops\/kids\/"/);
  assert.match(kids, /New dates are coming soon/);
  assert.match(kids, /Ask on WhatsApp/);
  assert.doesNotMatch(kids, /Family Sunday/);
  assert.doesNotMatch(kids, /RM109/);
  assert.match(kids, /href="\/classes\/"/);
  assert.match(kids, /60102779426/);
  assert.match(kids, /\{source\}/);

  const classes = read('classes/index.html');
  assert.match(classes, /href="\/workshops\/kids\/"/);
  const hub = read('workshops/index.html');
  assert.match(hub, /href="\/workshops\/painting\/"/);
  assert.match(hub, /href="\/workshops\/kids\/"/);
  assert.doesNotMatch(hub, /Golden Impasto/);

  const moved = read('workshops/textured-canvas/2026-11-26/index.html');
  assert.match(moved, /url=\/workshops\/textured-canvas\//);
  assert.match(moved, /noindex/);
  const sitemap = read('sitemap.xml');
  assert.match(sitemap, /https:\/\/masterartist\.co\/workshops\/painting\//);
  assert.match(sitemap, /https:\/\/masterartist\.co\/workshops\/kids\//);
  assert.doesNotMatch(sitemap, /textured-canvas\/2026-11-26\//);
  assert.doesNotMatch(sitemap, /workshops\/kids-slime\/2026-12-17\//);
  assert.doesNotMatch(sitemap, /workshops\/bake-lab\/2026-12-16\//);
  assert.equal(fs.existsSync(path.join(root, '.github/workflows/schedule.yml')), false);
});

test('format pages and the Christmas page describe single pricing, with no early bird or regular price copy', () => {
  for (const rel of ['workshops/acrylic-canvas/index.html', 'workshops/textured-canvas/index.html', 'christmas-workshops-kl/index.html']) {
    const html = read(rel);
    assert.doesNotMatch(html, /early bird|regular price/i, rel);
  }
  for (const rel of ['workshops/acrylic-canvas/index.html', 'workshops/textured-canvas/index.html']) {
    assert.match(read(rel), /Each date lists its price, and a 2-person price where offered\./, rel);
  }
});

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
    for (const [k, v] of Object.entries(fields)) assert.equal(byId[id][k], v, `${id} ${k}`);
  };
  expectSession('textured-canvas-2026-12-06-1000', { theme: 'Floral Impasto', price: 89, pair_price: 168 });
  expectSession('textured-canvas-2026-12-06-1500', { price: 89 });
  expectSession('watercolour-botanicals-2026-12-01-1500', { price: 80 });
  // Brownies moved from Wed 16 Dec to Thu 17 Dec 3-5pm (sheet prices, David 2 Dec).
  assert.equal(byId['bake-lab-2026-12-16-1500'], undefined);
  expectSession('bake-lab-2026-12-17-1500', { theme: 'Brownies', time: '15:00', end: '17:00', price_step: 'after_early_minus_10', standard_price: 170, standard_pair_price: 330 });
  // December posters (Sabrina and Alysha) and the Book & Dine links: ids are the event page slugs.
  const posters = {
    'glow-canvas-2026-12-01-1900': ['Galaxy Night Glow', 89],
    'acrylic-canvas-2026-12-02-1500': ['Silhouette Reindeer', 80],
    'acrylic-canvas-2026-12-02-1900': ['Silhouette Reindeer', 80],
    'acrylic-canvas-2026-12-03-1500': ['Aurora Christmas Night', 89],
    'acrylic-canvas-2026-12-04-1400': ['Glowing Christmas Baubles', 85],
    'acrylic-canvas-2026-12-07-1900': ['Aurora Christmas Night', 89],
    'bake-lab-2026-12-08-1000': ['Gift Box & Royal Icing Cookies', 140],
    'bake-lab-2026-12-09-1500': ['Gift Box & Royal Icing Cookies', 120],
    'acrylic-canvas-2026-12-10-1000': ['Winter Berry Cardinal', 85],
    'bake-lab-2026-12-13-1500': ['Cranberry Rolls', 180],
    'wood-slices-2026-12-14-1500': ['Winter Wood Slices', 109],
    'acrylic-canvas-2026-12-16-1500': ['Beary Christmas Tree', 115],
    'acrylic-canvas-2026-12-16-1900': ['Winter Berry Cardinal', 99],
    'watercolour-botanicals-2026-12-03-1900': ['Watercolour Christmas Tree', 80],
    'bake-lab-2026-12-17-1000': ['Vanilla Cupcake Decorating Workshop', 109],
  };
  for (const [id, [theme, price]] of Object.entries(posters)) {
    expectSession(id, { theme, price });
  }
  expectSession('acrylic-canvas-2026-12-16-1500', { name: 'Pipe Cleaner Craft', format: 'acrylic-canvas', type: 'workshop' });
  assert.equal(byId['kids-slime-2026-12-17-1000'], undefined);
  expectSession('bake-lab-2026-12-17-1000', { end: '11:30', time: '10:00', cap: 20 });
  if (stillListed('bake-lab-2026-12-17-1000')) {
    const cupcakeRow = byId['bake-lab-2026-12-17-1000'];
    for (const k of ['early_price', 'early_until', 'early_pair_price', 'early_seats', 'price_step', 'standard_price', 'standard_pair_price', 'pair_word']) {
      assert.equal(k in cupcakeRow, false, k);
    }
    assert.equal(cupcakeRow.pair_price, null);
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
  // Prices match the running Meta ads (2 Dec): regular price and pair in price / pair_price, early bird beside them.
  // early_until is the last day of the early price.
  const dual = {
    'bake-lab-2026-12-08-1000': [120, 225, 140, 265, '2026-12-05'],
    'bake-lab-2026-12-13-1500': [150, 290, 180, 350, '2026-12-07'],
    'wood-slices-2026-12-14-1500': [89, 168, 109, 208, '2026-12-08'],
    'acrylic-canvas-2026-12-15-1500': [85, 160, 99, 188, '2026-12-15'],
    'textured-canvas-2026-12-15-1900': [89, 168, 109, 208, '2026-12-15'],
    'acrylic-canvas-2026-12-16-1500': [97, 184, 115, 220, '2026-12-10'],
    'acrylic-canvas-2026-12-16-1900': [85, 160, 99, 188, '2026-12-10'],
    'bake-lab-2026-12-17-1500': [150, 290, 170, 330, '2026-12-11'],
  };
  for (const [id, [early, earlyPair, price, pair, until]] of Object.entries(dual)) {
    expectSession(id, {
      early_price: early, early_pair_price: earlyPair, price, pair_price: pair, early_until: until,
    });
  }
  expectSession('acrylic-canvas-2026-12-04-1400', { pair_price: 160, end: '16:00' });
  expectSession('acrylic-canvas-2026-12-10-1000', { pair_price: 160 });
  assert.equal(byId['kids-2026-12-08-1000'], undefined);
  assert.equal(byId['kids-2026-12-09-1500'], undefined);
  assert.equal(byId['candle-making-2026-12-13-1500'], undefined);
  for (const s of feed.sessions) {
    assert.equal(Number.isInteger(s.price), true);
    assert.ok(s.price > 0);
    assert.equal(s.public, true);
  }
});

test('9 Dec 3pm Gift Box and Royal Icing is one price, RM120 and RM225 for 2', () => {
  const bake = read('workshops/bake-lab/index.html');
  assert.match(bake, /data-session="bake-lab-2026-12-09-1500"/);
  assert.match(bake, /<span class="amt">RM120 <small>per person · 2 pax RM225 \(save RM15\)<\/small><\/span>/);
  // 8 Dec 10am stays on its own price.
  assert.match(bake, /data-session="bake-lab-2026-12-08-1000"/);
  assert.match(bake, /<span class="amt">RM140 <small>per person · 2 pax RM265 \(save RM15\)<\/small><\/span>/);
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
  const textured = read('workshops/textured-canvas/index.html');
  assert.match(textured, /Floral Impasto/);
  assert.match(textured, /data-start="2026-12-06T10:00:00\+08:00"/);
  assert.match(textured, /data-start="2026-12-06T15:00:00\+08:00"/);
  assert.match(textured, /Book on WhatsApp/);
  assert.match(textured, /60102779426/);
  assert.match(textured, /\{source\}/);
  assert.doesNotMatch(textured, /Golden Impasto/);
  assert.match(textured, /Christmas Tree/);
  assert.match(textured, /Early bird for the first 15 people/);
  assert.doesNotMatch(textured, /Pair RM/);
  assert.doesNotMatch(textured, /8 November/);
  assert.match(textured, /Public holiday sessions are 10% more\./);

  const bake = read('workshops/bake-lab/index.html');
  assert.match(bake, /Gift Box &amp; Royal Icing Cookies/);
  assert.match(bake, /Cranberry Rolls/);
  assert.match(bake, /<span class="amt">RM120 early bird until 5 Dec · RM140 regular/);
  assert.match(bake, /<span class="amt">RM150 early bird until 7 Dec · RM180 regular/);
  assert.match(bake, /Brownies/);
  assert.doesNotMatch(bake, /Cakepop/);
  assert.doesNotMatch(bake, />Bread</);
  assert.doesNotMatch(bake, /Specialty bakes/);

  const cupcake = read('workshops/bake-lab/2026-12-17/index.html');
  assert.match(cupcake, /data-session="bake-lab-2026-12-17-1000"/);
  assert.match(cupcake, /10am–11:30am/);
  assert.match(cupcake, /Savor Restaurant Level 1/);
  const cupcakeSlot = cupcake.split('<div class="slot" id="t1500">')[0];
  assert.match(cupcakeSlot, /<p class="price-line">RM109<\/p>/);
  assert.doesNotMatch(cupcakeSlot, /early bird|regular|2 pax|RM120|RM140|RM230|RM270/);
  assert.match(cupcake, /Book &amp; Dine/);
  assert.match(cupcake, /https:\/\/event\.masterartist\.co\/bake-lab-2026-12-17-1000\?utm_source=masterartist\.co&amp;utm_medium=website&amp;utm_campaign=bake-lab/);
  assert.match(cupcake.split('Bake Lab · Brownies')[0], /"offers": \{"@type": "Offer", "price": 109, "priceCurrency": "MYR"[^}]*\}/);
  // Brownies, same day 3-5pm: price_step "after_early_minus_10". Today's early bird (limited seats)
  // until 11 Dec, regular price shown RM170 (RM330 for 2), one Offer at RM150 (the charged price). After 11 Dec, RM170.
  assert.doesNotMatch(cupcake, /Cakepop/);
  assert.match(cupcake, /data-session="bake-lab-2026-12-17-1500"/);
  assert.match(cupcake, /data-price="150" data-pair="290" data-pair-label="2 pax" data-booking="whatsapp"/);
  assert.match(cupcake, /data-seats-few="bake-lab-2026-12-17-1500"/);
  assert.match(cupcake, /<option value="single">1 person · RM150<\/option><option value="pair">2 pax · RM290 \(save RM10\)<\/option>/);
  assert.match(cupcake, /<b data-total>RM150<\/b>/);
  assert.match(cupcake, /RM150 early bird \(limited seats\) until 11 Dec · RM170 regular/);
  assert.match(cupcake, /2 pax RM290 early bird · RM330 regular/);
  assert.match(cupcake, /"name": "Bake Lab · Brownies"/);
  assert.match(cupcake, /"startDate": "2026-12-17T15:00:00\+08:00"/);
  assert.match(cupcake, /"endDate": "2026-12-17T17:00:00\+08:00"/);
  assert.match(cupcake, /"price": 150/);
  assert.doesNotMatch(cupcake.split('Bake Lab · Brownies')[1].slice(0, 800), /"price": 180/);
  const tree = read('workshops/watercolour-botanicals/2026-12-03/index.html');
  assert.match(tree, /data-session="watercolour-botanicals-2026-12-03-1900"/);
  assert.match(tree, /data-price="80"/);
  assert.match(tree, /RM80/);
  assert.doesNotMatch(tree, /RM109/);
  // 15 Dec pages (seat-based early bird, early_seats 10 / 15): built with the LISTED price and the first-N promise,
  // no early amount (ma.js shows it once public-sessions confirms early seats). One Offer at the listed price.
  const dec15Pages = {
    'workshops/acrylic-canvas/2026-12-15/index.html': {
      id: 'acrylic-canvas-2026-12-15-1500', n: 10, price: 99, pair: 188, early: 85,
    },
    'workshops/textured-canvas/2026-12-15/index.html': {
      id: 'textured-canvas-2026-12-15-1900', n: 15, price: 109, pair: 208, early: 89,
    },
  };
  for (const [rel, exp] of Object.entries(dec15Pages)) {
    const html = read(rel);
    assert.match(html, new RegExp(`data-session="${exp.id}"`), rel);
    assert.match(html, new RegExp(`<p class="price-line" data-live-price="${exp.id}" data-list-price="${exp.price}" data-list-pair="${exp.pair}" data-pair-word="2 pax" data-first="First ${exp.n} people">RM${exp.price} <small>per person · 2 pax RM${exp.pair} \\(save RM10\\)</small> <small class="first-n">· Early bird for the first ${exp.n} people</small></p>`), rel);
    assert.doesNotMatch(html, /before 8 Dec|until 8 Dec|until 15 Dec/i, rel);
    assert.match(html, new RegExp(`data-price="${exp.price}" data-pair="${exp.pair}" data-early-seats="${exp.n}" data-early-price="${exp.early}"`), rel);
    assert.match(html, new RegExp(`<b data-total>RM${exp.price}</b>`), rel);
    const ld = html.match(/<script type="application\/ld\+json">(\{"@context": "https:\/\/schema\.org", "@type": "Event".*?)<\/script>/s)[1];
    const offers = JSON.parse(ld).offers;
    assert.equal(Array.isArray(offers), false, rel);
    assert.equal(offers.price, exp.price, rel);
    assert.equal('validThrough' in offers, false, rel);
    assert.doesNotMatch(ld, new RegExp(`"price": ${exp.early},`), rel);
    assert.equal(JSON.parse(ld).identifier, exp.id, rel);
  }
  assert.match(read('index.html'), /RM99 <small>per person · 2 pax RM188 \(save RM10\)<\/small> <small class="first-n">· Early bird for the first 10 people/);
  assert.match(read('index.html'), /RM109 <small>per person · 2 pax RM208 \(save RM10\)<\/small> <small class="first-n">· Early bird for the first 15 people/);
  assert.match(read('workshops/acrylic-canvas/index.html'), /Early bird for the first 10 people/);
  assert.match(read('workshops/textured-canvas/index.html'), /Early bird for the first 15 people/);
  const movedBrownies = read('workshops/bake-lab/2026-12-16/index.html');
  assert.match(movedBrownies, /url=\/workshops\/bake-lab\/2026-12-17\/#t1500/);
  assert.match(movedBrownies, /noindex/);
  const movedSlime = read('workshops/kids-slime/2026-12-17/index.html');
  assert.match(movedSlime, /url=\/workshops\/bake-lab\/2026-12-17\/#t1000/);
  assert.match(movedSlime, /noindex/);

  const floral = read('workshops/textured-canvas/2026-12-06/index.html');
  assert.match(floral, /10am/);
  assert.match(floral, /3pm/);
  assert.match(floral, /RM89/);
  assert.match(floral, /2 pax RM168/);

  const aurora = read('workshops/acrylic-canvas/2026-12-03/index.html');
  assert.match(aurora, /data-session="acrylic-canvas-2026-12-03-1500"/);
  assert.match(aurora, /data-price="89"/);
  assert.doesNotMatch(aurora, /Ask us on WhatsApp/);

  const crochet = read('workshops/crochet-bag/index.html');
  assert.match(crochet, /Nothing is open on the calendar right now/);
  assert.match(crochet, /60102779426/);
  assert.doesNotMatch(crochet, /New dates are on the way/);
});

test('Beary Christmas Tree on 16 Dec 3pm is labelled a pipe cleaner craft and keeps its id and URL', () => {
  const page = read('workshops/acrylic-canvas/2026-12-16/index.html');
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
  assert.match(kids, /Nothing is open on the calendar right now/);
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

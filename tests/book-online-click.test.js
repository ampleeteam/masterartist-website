const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
const crypto = require('node:crypto');

const ROOT = path.resolve(__dirname, '..');
const js = fs.readFileSync(path.join(ROOT, 'assets/ma.js'), 'utf8');

function section(start, end) {
  const a = js.indexOf(start), b = js.indexOf(end, a);
  assert.ok(a >= 0 && b > a, 'tracking code section exists: ' + start);
  return js.slice(a, b);
}

function setup() {
  const listeners = [], gtagCalls = [];
  const document = {
    addEventListener(type, fn, capture) { listeners.push({ type, fn, capture }); },
    documentElement: { getAttribute(name) { return name === 'data-direct-tags' ? '1' : null; } },
  };
  const window = { dataLayer: [], gtag(...args) { gtagCalls.push(args); } };
  const location = {
    pathname: '/workshops/textured-canvas/2027-01-10/',
    search: '?email=visitor%40example.com&name=Visitor',
  };
  const code = section('  function ga4(', '  function utmParams()') +
    section('  var SERVER_OWNED =', '  window.maTrack = track;') +
    section('  /* ---------- Book & pay online:', '  document.addEventListener(\'auxclick\'');
  vm.runInNewContext(code, { document, window, location, source: 'site', gtag: window.gtag, META_NAMES: {}, LOCAL_HOST: false });
  function click(target) {
    for (const l of listeners) if (l.type === 'click') l.fn({ target });
  }
  return { listeners, gtagCalls, window, click };
}

function bookingTarget(session, format) {
  const attrs = { 'data-book-session': session, 'data-format': format };
  const a = { getAttribute(name) { return name in attrs ? attrs[name] : null; } };
  return { closest(sel) { return sel === 'a[data-book-online]' ? a : null; } };
}

test('one delegated capture listener tracks Book & pay online without personal data', function () {
  const t = setup();
  assert.equal(t.listeners.length, 1);
  assert.equal(t.listeners[0].type, 'click');
  assert.equal(t.listeners[0].capture, true);

  t.click(bookingTarget('textured-canvas-2027-01-10-1000', 'textured-canvas'));
  t.click({ closest() { return null; } });
  t.click({});
  // A link added later is handled by the same document listener.
  t.click(bookingTarget('glow-canvas-2027-01-13-1900', 'glow-canvas'));

  assert.equal(t.gtagCalls.length, 2);
  const expected = [
    { source: 'site', format: 'textured-canvas', session_id: 'textured-canvas-2027-01-10-1000', page_path: '/workshops/textured-canvas/2027-01-10/' },
    { source: 'site', format: 'glow-canvas', session_id: 'glow-canvas-2027-01-13-1900', page_path: '/workshops/textured-canvas/2027-01-10/' },
  ];
  t.gtagCalls.forEach((c, i) => {
    assert.equal(c[0], 'event');
    assert.equal(c[1], 'book_online_click');
    assert.deepEqual(JSON.parse(JSON.stringify(c[2])), expected[i]);
    assert.equal(t.window.dataLayer[i].event, 'book_online_click');
  });
  assert.equal(t.window.dataLayer.length, 2);
});

test('built booking links carry the tracked attributes and every page loads the current script', function () {
  const html = [];
  function walk(dir) {
    for (const e of fs.readdirSync(dir, { withFileTypes: true })) {
      if (e.name.startsWith('.') || e.name === 'node_modules') continue;
      const p = path.join(dir, e.name);
      if (e.isDirectory()) walk(p);
      else if (e.name.endsWith('.html')) html.push(p);
    }
  }
  walk(ROOT);
  let links = 0;
  const versions = new Set();
  for (const p of html) {
    const s = fs.readFileSync(p, 'utf8');
    for (const m of s.matchAll(/\/assets\/ma\.js\?v=([a-zA-Z0-9]+)/g)) versions.add(m[1]);
    for (const m of s.matchAll(/<a\b[^>]*>[\s\S]*?<\/a>/g)) {
      if (!/Book\s*(?:&amp;|&)\s*pay online/i.test(m[0])) continue;
      links++;
      assert.match(m[0], /\bdata-book-online\b/, p);
      assert.match(m[0], /data-book-session="[^"]+"/, p);
      assert.match(m[0], /data-format="[^"]+"/, p);
    }
  }
  assert.ok(links > 0, 'built site has Book & pay online links');
  assert.deepEqual([...versions], [crypto.createHash('sha1').update(fs.readFileSync(path.join(ROOT, 'assets/ma.js'))).digest('hex').slice(0, 8)], 'all pages use the current ma.js version');
  const index = fs.readFileSync(path.join(ROOT, 'index.html'), 'utf8');
  assert.ok(index.includes('ma.js?v=' + [...versions][0]));
});

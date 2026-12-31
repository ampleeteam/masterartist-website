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
  const listeners = [], gtagCalls = [], fbqCalls = [], dispatched = [];
  const state = { baseTarget: null };
  const document = {
    addEventListener(type, fn, capture) { listeners.push({ type, fn, capture }); },
    querySelector(sel) { return sel === 'base[target]' && state.baseTarget !== null ? { getAttribute() { return state.baseTarget; } } : null; },
    documentElement: { getAttribute(name) { return name === 'data-direct-tags' ? '1' : null; } },
  };
  const window = { dataLayer: [], gtag(...args) { gtagCalls.push(args); }, fbq(...args) { fbqCalls.push(args); }, dispatchEvent(e) { dispatched.push(e.type); }, addEventListener(type, fn, capture) { listeners.push({ type, fn, capture, onWindow: true }); } };
  const location = {
    pathname: '/workshops/textured-canvas/2027-01-10/',
    search: '?email=visitor%40example.com&name=Visitor',
    hash: '#visitor',
  };
  const code = section('  function ga4(', '  function utmParams()') +
    section('  var SERVER_OWNED =', '  window.maTrack = track;') +
    section('  /* ---------- Book & pay online:', '  document.addEventListener(\'auxclick\'');
  vm.runInNewContext(code, { document, window, fbq: window.fbq, location, source: 'site', gtag: window.gtag, META_NAMES: {}, LOCAL_HOST: false, Event });
  function click(target, options = {}) {
    let prevented = false;
    const event = {
      target, button: options.button || 0,
      ctrlKey: !!options.ctrlKey, metaKey: !!options.metaKey, shiftKey: !!options.shiftKey, altKey: !!options.altKey,
      get defaultPrevented() { return prevented; },
      preventDefault() { prevented = true; },
      stopPropagation() { assert.fail('navigation stopped'); }
    };
    for (const l of listeners) if (l.type === 'click' && !l.onWindow) l.fn(event);
    assert.equal(prevented, false, 'tracking does not prevent navigation');
    // Another handler later in propagation may cancel the click.
    if (options.cancelLater) event.preventDefault();
    for (const l of listeners) if (l.type === 'click' && l.onWindow) l.fn(event);
  }
  return { listeners, gtagCalls, fbqCalls, dispatched, window, state, click };
}

function bookingTarget(session, format, extra = {}) {
  const attrs = Object.assign({ 'data-book-session': session, 'data-format': format }, extra);
  const a = {
    getAttribute(name) { return name in attrs ? attrs[name] : null; },
    hasAttribute(name) { return name in attrs; }
  };
  return { closest(sel) { return sel === 'a[data-book-online]' ? a : null; } };
}

test('one delegated capture listener tracks Book & pay online without personal data', function () {
  const t = setup();
  assert.equal(t.listeners.length, 2);
  assert.equal(t.listeners[0].type, 'click');
  assert.equal(t.listeners[0].capture, true);
  assert.equal(t.listeners[1].onWindow, true);
  assert.equal(t.listeners[1].capture, false);

  t.click(bookingTarget('textured-canvas-2027-01-10-1000', 'textured-canvas'));
  t.click({ closest() { return null; } });
  t.click({});
  // A link added later is handled by the same document listener.
  t.click(bookingTarget('glow-canvas-2027-01-13-1900', 'glow-canvas'));

  assert.equal(t.gtagCalls.length, 2);
  const expected = [
    { source: 'site', format: 'textured-canvas', booking_session: 'textured-canvas-2027-01-10-1000', booking_path: '/workshops/textured-canvas/2027-01-10/' },
    { source: 'site', format: 'glow-canvas', booking_session: 'glow-canvas-2027-01-13-1900', booking_path: '/workshops/textured-canvas/2027-01-10/' },
  ];
  t.gtagCalls.forEach((c, i) => {
    assert.equal(c[0], 'event');
    assert.equal(c[1], 'book_online_click');
    const sent = JSON.parse(JSON.stringify(c[2]));
    assert.deepEqual(sent, Object.assign({}, expected[i], { transport_type: 'beacon' }));
    const { event, event_id, meta_event, ...data } = t.window.dataLayer[i];
    assert.equal(event, 'book_online_click');
    assert.deepEqual(data, expected[i]);
    assert.deepEqual(JSON.parse(JSON.stringify(t.fbqCalls[i])), ['trackCustom', 'book_online_click', expected[i]]);
    for (const key of ['session_id', 'sessionid', 'sid', 'ga_session_id', 'page_path', 'page_location', 'page_title', 'page_referrer']) {
      assert.equal(Object.hasOwn(sent, key), false, key + ' is not a custom parameter');
    }
    assert.doesNotMatch(JSON.stringify(sent), /visitor|Visitor|email|example\.com|[?#]/);
  });
  assert.equal(t.window.dataLayer.length, 2);
  assert.equal(t.fbqCalls.length, 2);
  assert.deepEqual(t.dispatched, ['pagehide', 'pagehide']);
});

test('the booking listener ignores WhatsApp links and only matches marked booking links', function () {
  const t = setup();
  const selectors = [];
  t.click({ href: 'https://wa.me/60100000000', closest(sel) { selectors.push(sel); return null; } });
  assert.deepEqual(selectors, ['a[data-book-online]']);
  assert.equal(t.gtagCalls.length, 0);
  assert.equal(t.fbqCalls.length, 0);
  assert.equal(t.window.dataLayer.length, 0);
  assert.deepEqual(t.dispatched, []);

  t.click(bookingTarget('', ''));
  assert.deepEqual(JSON.parse(JSON.stringify(t.gtagCalls[0][2])), {
    source: 'site', format: '', booking_session: '', booking_path: '/workshops/textured-canvas/2027-01-10/', transport_type: 'beacon',
  });
});

test('only a plain same-tab navigating click dispatches pagehide', async function (st) {
  const cases = [
    ['plain click', {}, {}, null, true],
    ['explicit _self', { target: '_self' }, {}, '_blank', true],
    ['empty target', { target: '' }, {}, null, true],
    ['base _self', {}, {}, '_self', true],
    ['Ctrl-click', {}, { ctrlKey: true }, null, false],
    ['Cmd-click', {}, { metaKey: true }, null, false],
    ['Shift-click', {}, { shiftKey: true }, null, false],
    ['Alt-click', {}, { altKey: true }, null, false],
    ['non-left click', {}, { button: 1 }, null, false],
    ['target _blank', { target: '_blank' }, {}, null, false],
    ['base target _blank', {}, {}, '_blank', false],
    ['download', { download: '' }, {}, null, false],
    ['preventDefault later', {}, { cancelLater: true }, null, false],
  ];
  for (const [name, attrs, options, base, flushes] of cases) {
    await st.test(name, function () {
      const t = setup();
      t.state.baseTarget = base;
      t.click(bookingTarget('textured-canvas-2027-01-10-1000', 'textured-canvas', attrs), options);
      const expected = { source: 'site', format: 'textured-canvas', booking_session: 'textured-canvas-2027-01-10-1000', booking_path: '/workshops/textured-canvas/2027-01-10/' };
      assert.equal(t.gtagCalls.length, 1);
      assert.equal(t.gtagCalls[0][1], 'book_online_click');
      assert.deepEqual(JSON.parse(JSON.stringify(t.gtagCalls[0][2])), Object.assign({}, expected, { transport_type: 'beacon' }));
      assert.deepEqual(JSON.parse(JSON.stringify(t.fbqCalls)), [['trackCustom', 'book_online_click', expected]]);
      assert.deepEqual(t.dispatched, flushes ? ['pagehide'] : []);
      // A subsequent plain click on the same page still flushes once.
      t.state.baseTarget = null;
      t.click(bookingTarget('textured-canvas-2027-01-10-1000', 'textured-canvas'));
      assert.equal(t.dispatched.length, flushes ? 2 : 1);
    });
  }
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

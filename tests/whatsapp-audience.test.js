const test = require('node:test');
const assert = require('node:assert/strict');

let m;
test.before(async function () {
  m = await import('../assets/audience.mjs');
});

function memory(init) {
  const data = Object.assign({}, init || {});
  return {
    data,
    getItem(k) { return Object.prototype.hasOwnProperty.call(data, k) ? data[k] : null; },
    setItem(k, v) { data[k] = String(v); },
  };
}

test('path mapping covers all six codes and unknown', function () {
  const cases = {
    '/birthdays/': 'BD',
    '/workshops/kids-birthday-party/': 'BD',
    '/groups/': 'TB',
    '/blog/team-building-ideas-kl/': 'unknown',
    '/corporate-workshops/': 'TB',
    '/date-night-kl/': 'EV',
    '/workshops/sip-and-paint/': 'EV',
    '/midweek-canvas/': 'EV',
    '/evening-workshops/': 'EV',
    '/mums-morning-art/': 'MM',
    '/morning-makers/': 'MM',
    '/mothers-day-workshop/': 'MM',
    '/trial/': 'KC',
    '/classes/kids-art-younger/': 'KC',
    '/classes/kids-art-older/': 'KC',
    '/classes/teen-photo-video/': 'KC',
    '/holiday-camps/': 'KC',
    '/workshops/kids/': 'KC',
    '/workshops/kids-slime/': 'KC',
    '/workshops/kids-art-studio/2026-12-27/': 'KC',
    '/workshops/parent-child-studio/': 'KC',
    '/classes/adult-art/': 'unknown',
    '/classes/baking-course/': 'unknown',
    '/classes/voice/': 'unknown',
    '/classes/photo-video-adult/': 'unknown',
    '/classes/': 'unknown',
    '/workshops/': 'WK',
    '/workshops/textured-canvas/': 'WK',
    '/workshops/soap-making/2026-12-24/': 'WK',
    '/this-sunday/': 'WK',
    '/chinese-new-year-workshops-kl/': 'WK',
    '/christmas-workshops-kl/': 'WK',
    '/': 'unknown',
    '/prices/': 'unknown',
    '/blog/': 'unknown',
    '/about/': 'unknown',
    '/WORKSHOPS/Painting/': 'WK',
  };
  for (const [path, code] of Object.entries(cases)) {
    assert.equal(m.audienceFromPath(path), code, path);
  }
});

test('normalizeAudience: case-insensitive, language suffix, invalid ignored', function () {
  assert.equal(m.normalizeAudience('wk'), 'WK');
  assert.equal(m.normalizeAudience(' Kc '), 'KC');
  assert.equal(m.normalizeAudience('WK-ZH'), 'WK');
  assert.equal(m.normalizeAudience('ev_ms'), 'EV');
  for (const bad of ['', null, undefined, 'XX', 'WKX', 'WK-', 'WK-ZHONG', 'summer_wk', 'BD TB', 'kids']) {
    assert.equal(m.normalizeAudience(bad), '', String(bad));
  }
  assert.deepEqual(m.AUDIENCES, ['MM', 'KC', 'WK', 'EV', 'BD', 'TB']);
});

test('URL: audience= wins over utm_content=; utm_content only when it is a code', function () {
  assert.equal(m.audienceFromSearch('?audience=mm'), 'MM');
  assert.equal(m.audienceFromSearch('?audience=TB&utm_content=WK'), 'TB');
  assert.equal(m.audienceFromSearch('?audience=nope&utm_content=EV'), 'EV');
  assert.equal(m.audienceFromSearch('?utm_content=WK-ZH'), 'WK');
  assert.equal(m.audienceFromSearch('?utm_content=carousel_wk_v2'), '');
  assert.equal(m.audienceFromSearch('?utm_content=123456'), '');
  assert.equal(m.audienceFromSearch(''), '');
});

test('explicit override beats everything; element beats body; invalid override ignored', function () {
  const storage = memory({ ma_audience: 'KC' });
  const base = { search: '?audience=EV', storage, pathname: '/birthdays/', format: 'birthday' };
  assert.equal(m.resolveAudience(Object.assign({ elementAudience: 'tb', bodyAudience: 'MM' }, base)), 'TB');
  assert.equal(m.resolveAudience(Object.assign({ elementAudience: '', bodyAudience: 'mm' }, base)), 'MM');
  assert.equal(m.resolveAudience(Object.assign({ elementAudience: 'bogus', bodyAudience: 'WK' }, base)), 'WK');
  assert.equal(m.resolveAudience(Object.assign({ elementAudience: 'bogus', bodyAudience: 'bogus' }, base)), 'BD');
});

test('data-format="birthday" gives BD unless an explicit override applies', function () {
  assert.equal(m.resolveAudience({ format: 'birthday', search: '?audience=WK', pathname: '/groups/' }), 'BD');
  assert.equal(m.resolveAudience({ format: 'birthday', elementAudience: 'TB', pathname: '/groups/' }), 'TB');
  assert.equal(m.resolveAudience({ format: 'textured-canvas', pathname: '/groups/' }), 'TB');
});

test('URL value beats stored value and path; stored value beats path', function () {
  const storage = memory({ ma_audience: 'KC' });
  assert.equal(m.resolveAudience({ search: '?audience=EV', storage, pathname: '/groups/' }), 'EV');
  assert.equal(m.resolveAudience({ search: '', storage, pathname: '/groups/' }), 'KC');
  assert.equal(m.resolveAudience({ search: '?audience=zz', storage: memory(), pathname: '/groups/' }), 'TB');
});

test('captureAudience persists a valid URL code for later pages of the visit', function () {
  const storage = memory();
  assert.equal(m.captureAudience({ search: '?utm_source=facebook&utm_content=MM-ZH', storage }), 'MM');
  assert.equal(storage.data.ma_audience, 'MM');
  // a later page with no code keeps it; an invalid code does not overwrite it
  assert.equal(m.captureAudience({ search: '', storage }), 'MM');
  assert.equal(m.captureAudience({ search: '?audience=nope', storage }), 'MM');
  assert.equal(storage.data.ma_audience, 'MM');
  assert.equal(m.resolveAudience({ search: '', storage, pathname: '/' }), 'MM');
  // a new valid code replaces it
  assert.equal(m.captureAudience({ search: '?audience=wk', storage }), 'WK');
  assert.equal(storage.data.ma_audience, 'WK');
});

test('stored session UTMs (ma_utm) supply the code when utm_content is one', function () {
  assert.equal(m.resolveAudience({ storage: memory({ ma_utm: JSON.stringify({ utm_content: 'ev' }) }), pathname: '/' }), 'EV');
  assert.equal(m.resolveAudience({ storage: memory({ ma_utm: JSON.stringify({ utm_content: 'ad_42' }) }), pathname: '/' }), 'unknown');
  assert.equal(m.resolveAudience({ storage: memory({ ma_utm: '{broken' }), pathname: '/workshops/' }), 'WK');
  assert.equal(m.resolveAudience({ storage: memory({ ma_audience: 'TB', ma_utm: JSON.stringify({ utm_content: 'EV' }) }), pathname: '/' }), 'TB');
});

test('storage that throws (private mode) falls back to the path', function () {
  const broken = { getItem() { throw new Error('denied'); }, setItem() { throw new Error('denied'); } };
  assert.equal(m.captureAudience({ search: '?audience=KC', storage: broken }), 'KC');
  assert.equal(m.resolveAudience({ storage: broken, pathname: '/date-night-kl/' }), 'EV');
  assert.equal(m.resolveAudience({}), 'unknown');
});

test('blog paths are unknown from the path mapping, whatever the slug says', function () {
  for (const path of ['/blog', '/blog/', '/BLOG/', '/blog/birthday-workshop-kl-art-or-baking-party/',
    '/blog/team-building-activities-kl/', '/blog/sip-and-paint-kl/', '/blog/art-workshop-kl/',
    '/blog/christmas-year-end-team-party-ideas-kl/', '/blog/benefits-of-kids-art-classes/']) {
    assert.equal(m.audienceFromPath(path), 'unknown', path);
    assert.equal(m.resolveAudience({ pathname: path, storage: memory() }), 'unknown', path);
  }
  // only a /blog prefix counts: a non-blog page with "blog" elsewhere in its path is still mapped
  assert.equal(m.audienceFromPath('/workshops/blog-night/'), 'WK');
  assert.equal(m.audienceFromPath('/blogger-birthdays/'), 'BD');
});

test('on blog pages data-audience, data-format, URL and visit codes still apply', function () {
  const path = '/blog/birthday-workshop-kl-art-or-baking-party/';
  assert.equal(m.resolveAudience({ pathname: path, elementAudience: 'tb' }), 'TB');
  assert.equal(m.resolveAudience({ pathname: path, bodyAudience: 'KC' }), 'KC');
  assert.equal(m.resolveAudience({ pathname: path, format: 'birthday' }), 'BD');
  assert.equal(m.resolveAudience({ pathname: path, search: '?audience=ev' }), 'EV');
  assert.equal(m.resolveAudience({ pathname: path, search: '?utm_source=ig&utm_content=MM-ZH' }), 'MM');
  assert.equal(m.resolveAudience({ pathname: path, storage: memory({ ma_audience: 'WK' }) }), 'WK');
  assert.equal(m.resolveAudience({ pathname: path, storage: memory({ ma_utm: JSON.stringify({ utm_content: 'tb' }) }) }), 'TB');
  assert.equal(m.resolveAudience({ pathname: path, search: '?utm_content=carousel_2', storage: memory() }), 'unknown');
});

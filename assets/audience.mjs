/* Audience code for the GA4 whatsapp_click event (pure, no DOM access, so Node tests can import it).
   Codes: MM mums / morning makers, KC kids & teens, WK workshops, EV evenings / date night,
   BD birthdays, TB team building / groups. Anything else is 'unknown'.

   Priority (resolveAudience):
     1. explicit data-audience on the clicked element (or its closest [data-audience]), else on <body>
     2. data-format="birthday" on the clicked link / form -> BD
     3. audience=<code> on the current URL, else utm_content=<code> on the current URL
     4. the visit's stored value (sessionStorage ma_audience), else utm_content in the stored session UTMs (ma_utm)
     5. the page path (never for /blog/: an article about birthdays or team building is not that audience)
     6. 'unknown' */

export const AUDIENCES = ['MM', 'KC', 'WK', 'EV', 'BD', 'TB'];
export const UNKNOWN = 'unknown';
export const STORAGE_KEY = 'ma_audience';

/* 'wk', ' WK ', 'WK-ZH', 'wk_ms' -> 'WK'; anything else -> '' */
export function normalizeAudience(value) {
  var m = /^(MM|KC|WK|EV|BD|TB)(?:[-_][A-Z]{2,3})?$/.exec(String(value == null ? '' : value).trim().toUpperCase());
  return m ? m[1] : '';
}

/* audience= wins over utm_content= on the same URL */
export function audienceFromSearch(search) {
  var p;
  try { p = new URLSearchParams(search || ''); } catch (e) { return ''; }
  return normalizeAudience(p.get('audience')) || normalizeAudience(p.get('utm_content'));
}

export function audienceFromPath(pathname) {
  var p = String(pathname || '/').toLowerCase();
  if (p === '/blog' || p.indexOf('/blog/') === 0) return UNKNOWN;   // articles: only data-audience / URL / visit codes count
  if (p.indexOf('/birthdays/') === 0 || p.indexOf('birthday') !== -1) return 'BD';
  if (p.indexOf('/groups/') === 0 || p.indexOf('team-building') !== -1 || p.indexOf('corporate') !== -1) return 'TB';
  if (p.indexOf('/date-night-kl/') === 0 || /sip-and-paint|midweek|evening/.test(p)) return 'EV';
  if (/mums|morning-makers|mothers/.test(p)) return 'MM';
  if (p.indexOf('/trial/') === 0 || /^\/classes\/(kids|teen)-/.test(p) || p.indexOf('/holiday-camps/') === 0 ||
      p.indexOf('/workshops/kids') === 0 || p.indexOf('/workshops/parent-child-studio') === 0) return 'KC';
  if (p.indexOf('/classes/') === 0) return UNKNOWN;   // weekly adult classes are not one of the six
  if (p.indexOf('/workshops/') === 0 || p.indexOf('/this-sunday/') === 0 ||
      p.indexOf('/chinese-new-year-workshops-kl/') === 0 || p.indexOf('/christmas-workshops-kl/') === 0) return 'WK';
  return UNKNOWN;
}

function read(storage, key) {
  try { return storage ? storage.getItem(key) : null; } catch (e) { return null; }
}

/* Page load: a valid code on the URL is kept for the rest of the visit. Returns the visit's code or ''. */
export function captureAudience(opts) {
  var o = opts || {};
  var fromUrl = audienceFromSearch(o.search);
  if (fromUrl) {
    try { o.storage && o.storage.setItem(STORAGE_KEY, fromUrl); } catch (e) { /* private mode */ }
    return fromUrl;
  }
  return storedAudience(o.storage);
}

/* sessionStorage ma_audience, else utm_content in the session UTMs (ma_utm) */
export function storedAudience(storage) {
  var kept = normalizeAudience(read(storage, STORAGE_KEY));
  if (kept) return kept;
  try { return normalizeAudience((JSON.parse(read(storage, 'ma_utm') || '{}') || {}).utm_content); }
  catch (e) { return ''; }
}

/* opts: { elementAudience, bodyAudience, format, search, storage, pathname } */
export function resolveAudience(opts) {
  var o = opts || {};
  return normalizeAudience(o.elementAudience) ||
    normalizeAudience(o.bodyAudience) ||
    (String(o.format || '').trim().toLowerCase() === 'birthday' ? 'BD' : '') ||
    audienceFromSearch(o.search) ||
    storedAudience(o.storage) ||
    audienceFromPath(o.pathname);
}

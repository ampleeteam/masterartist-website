/* Dated workshop pages (/workshops/<format>/<yyyy-mm-dd>/) stop taking bookings in the browser once a
   time has started in Kuala Lumpur (UTC+8), without waiting for the nightly roll. The roll then turns
   the page into a noindex redirect to the format page and drops it from sitemap.xml (build_site.py).
   Used by assets/ma.js; covered by tests/session-passed.test.js. */
const DATED = /^\/workshops\/[^/]+\/(\d{4}-\d{2}-\d{2})\/?$/;

/* The session date in a dated workshop path, or null for any other page. */
export function sessionDateFromPath(pathname) {
  const m = DATED.exec(pathname || '');
  return m ? m[1] : null;
}

/* A slot's start in ms, from the page date and the slot id the build writes (t1000 = 10am, t1930 = 7:30pm). */
export function slotStart(day, slotId) {
  const m = /^t(\d{2})(\d{2})$/.exec(slotId || '');
  if (!day || !m) return NaN;
  return Date.parse(`${day}T${m[1]}:${m[2]}:00+08:00`);
}

/* True once the slot's start time has been reached. A slot id that does not parse counts as
   passed only after its whole day is over in Kuala Lumpur (the same rule as the build). */
export function slotPassed(day, slotId, now) {
  const t = slotStart(day, slotId);
  if (!Number.isNaN(t)) return t <= now;
  return dayPassed(day, now);
}

/* True once the Kuala Lumpur calendar date is after `day`. */
export function dayPassed(day, now) {
  const end = Date.parse(`${day}T00:00:00+08:00`);
  return !Number.isNaN(end) && end + 24 * 3600 * 1000 <= now;
}

export const PASSED_HTML = '<p class="note passed-note" role="status" style="margin-top:16px"><b>This session has passed.</b> '
  + 'Bookings for it are closed. <a href="/workshops/">See upcoming workshops</a></p>';
export const NEXT_DATE_MSG = "Hi, what's the next workshop date? Source: {source}.";

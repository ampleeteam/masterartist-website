"""/book/<session id>/ pages: masterartist.co/book/<id> links (old CRM sign-up links, ads, chats) open the right
booking page instead of a 404. GitHub Pages cannot send a server redirect, so each session gets a tiny
noindex page with og tags (link previews), a canonical, a meta refresh and a JS redirect that keeps the
query string (utm_*, ref). Workshops go to Book & Dine (event.masterartist.co/<id>); concert / Savor event
ids go to event.savoroflife.com/event/<id>.

Built from assets/sessions.json by scripts/build_site.py (nightly and on seed changes, see
.github/workflows/sessions.yml), so new sessions get a page automatically. Pages for sessions that have
left the schedule are kept on purpose: an old link still lands on Book & Dine, which shows the next dates.
Run on its own with: python3 scripts/book_links.py
"""
import html
import json
import re
from datetime import date
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
BOOK_SITE = 'https://event.masterartist.co'
EVENT_SITE = 'https://event.savoroflife.com/event'
SAFE_ID = re.compile(r'^[a-z0-9][a-z0-9-]{2,100}$')


def is_event(s):
    sid = str(s.get('id', ''))
    return (sid.startswith('immanuel-christmas-concert') or str(s.get('brand', '')).lower() == 'savor'
            or str(s.get('format', '')).lower() in ('savor-event', 'concert', 'event'))


def target_url(s):
    return f"{EVENT_SITE if is_event(s) else BOOK_SITE}/{s['id']}"


def _clock(t):
    m = re.match(r'^(\d{1,2}):(\d{2})$', str(t or ''))
    if not m:
        return ''
    h = int(m.group(1))
    return f"{(h + 11) % 12 + 1}:{m.group(2)}{'am' if h < 12 else 'pm'}"


def _when(s):
    try:
        d = date.fromisoformat(str(s.get('date', '')))
    except ValueError:
        return ''
    day = f"{d.strftime('%a')} {d.day} {d.strftime('%b')}"
    t = _clock(s.get('time'))
    return day + (', ' + t if t else '')


def _title(s):
    name, theme = str(s.get('name') or '').strip(), str(s.get('theme') or '').strip()
    if name and theme and theme != name:
        return f'{name}: {theme}'
    return name or theme or str(s['id'])


def book_page(s):
    url = target_url(s)
    e = lambda x: html.escape(x, quote=True)
    title = _title(s)
    when = _when(s)
    og_title = f'{title}' + (f' · {when}' if when else '') + ' · Master Artist'
    desc = (f'Book your seat for {title}' + (f', {when}' if when else '')
            + ', at Master Artist, Desa Sri Hartamas, Kuala Lumpur.')
    if is_event(s):
        desc = f'Sign up for {title}' + (f', {when}' if when else '') + '.'
    return ('<!doctype html><html lang="en"><head><meta charset="utf-8">'
            f'<title>{e(og_title)}</title>\n'
            '<meta name="robots" content="noindex"><meta name="viewport" content="width=device-width,initial-scale=1">\n'
            f'<meta name="description" content="{e(desc)}">\n'
            f'<meta property="og:type" content="website"><meta property="og:title" content="{e(og_title)}">'
            f'<meta property="og:description" content="{e(desc)}"><meta property="og:url" content="{e(url)}">\n'
            f'<link rel="canonical" href="{e(url)}"><meta http-equiv="refresh" content="0;url={e(url)}">\n'
            f'<script>location.replace({json.dumps(url)}+location.search+location.hash);</script></head>\n'
            f'<body><p>Taking you to the booking page. <a href="{e(url)}">Continue</a>.</p></body></html>\n')


def build_book_links(root=ROOT):
    feed = json.loads((root / 'assets' / 'sessions.json').read_text())
    sessions = feed.get('sessions', feed) if isinstance(feed, dict) else feed
    n = 0
    for s in sessions:
        sid = str(s.get('id') or '')
        if not SAFE_ID.match(sid):
            continue
        dest = root / 'book' / sid
        dest.mkdir(parents=True, exist_ok=True)
        page = book_page(s)
        f = dest / 'index.html'
        if not f.exists() or f.read_text() != page:
            f.write_text(page)
        n += 1
    print(f'{n} /book/ pages')
    return n


if __name__ == '__main__':
    build_book_links()

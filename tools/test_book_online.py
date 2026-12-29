#!/usr/bin/env python3
"""Book & pay online buttons, and phone spacing for the sticky header and floating WhatsApp button.

Every dated art or craft workshop page that is on sale links each time to masterartist.co/book/<session id>/, which opens
that session's booking page. Baking (Bake Lab and any baking discipline) never shows it and keeps the WhatsApp form
(David Ng, 29 Dec 2026). The WhatsApp form stays as the secondary option. Format-page Next dates do the same.
"""
import json
import re
import sys
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
feed = json.loads((ROOT / 'assets' / 'sessions.json').read_text())
sessions = [s for s in feed['sessions'] if s.get('type', 'workshop') == 'workshop' and s.get('public', True)]
errors = []


def page_for(s):
    fmt = 'crochet-bag' if s['id'].startswith('chunky-yarn-bag') else s['format']
    p = ROOT / 'workshops' / s['format'] / s['date'] / 'index.html'
    return p if p.exists() else ROOT / 'workshops' / fmt / s['date'] / 'index.html'


site = json.loads((ROOT / 'data' / 'site.json').read_text())
ws_all = json.loads((ROOT / 'data' / 'workshops.json').read_text())
FMT = {f['id']: f for f in ws_all['formats']}
WS_BY_ID = {x['id']: x for x in ws_all['sessions']}
ALLOWED = site.get('booking', {}).get('book_online_categories') or []


def discipline(s):
    return WS_BY_ID.get(s['id'], {}).get('discipline') or FMT.get(s['format'], {}).get('discipline')


def is_baking(s):
    return 'baking' in (discipline(s), FMT.get(s['format'], {}).get('discipline'))


def is_kids(s):
    f = FMT.get(s['format'], {})
    return 'kid' in (f.get('audience') or '') or s['format'] in ('kids', 'kids-art-studio', 'parent-child-studio')


def expect_button(s):
    return not is_baking(s) and not is_kids(s) and discipline(s) in ALLOWED


if site.get('booking', {}).get('event_page') is not False:
    errors.append('data/site.json: booking.event_page should stay false (separate switch)')
if 'baking' in ALLOWED:
    errors.append('data/site.json: booking.book_online_categories must not include baking')
if not {'art', 'craft'} <= set(ALLOWED):
    errors.append('data/site.json: booking.book_online_categories should list art and craft (David Ng, 29 Dec 2026)')

checked = 0
baking_checked = 0
for s in sessions:
    p = page_for(s)
    if not p.exists():
        errors.append(f"{s['id']}: no dated page {p.relative_to(ROOT)}")
        continue
    html = p.read_text()
    slot = re.search(r'<div class="slot" id="t' + s['time'].replace(':', '') + r'">(.*?)(?=<div class="slot" id=|</div></div>\s*<div class="prose">)', html, re.S)
    block = slot.group(1) if slot else html
    sold_out = 'This session is sold out' in block
    links = re.findall(r'<a class="btn block book-online" href="([^"]+)" data-book-online data-book-session="' + re.escape(s['id']) + r'"', block)
    if not expect_button(s):
        # Baking (and kids): no online button anywhere on the dated page, WhatsApp form kept.
        if 'data-book-online' in html or 'book-online-box' in html or 'Book &amp; pay online' in html:
            errors.append(f"{s['id']}: {discipline(s)} session shows Book & pay online; it must keep the WhatsApp form only")
        if not sold_out and '<form class="booking' not in block:
            errors.append(f"{s['id']}: WhatsApp booking form missing")
        baking_checked += is_baking(s)
        continue
    if sold_out:
        if links:
            errors.append(f"{s['id']}: sold out but shows Book & pay online")
        continue
    if links != [f"/book/{s['id']}/"]:
        errors.append(f"{s['id']}: expected one /book/{s['id']}/ button, found {links}")
        continue
    if not (ROOT / 'book' / s['id'] / 'index.html').exists():
        errors.append(f"{s['id']}: /book/{s['id']}/ page missing")
    if 'Book &amp; pay online' not in block:
        errors.append(f"{s['id']}: button label missing")
    # WhatsApp stays available, after the online button.
    if 'Book on WhatsApp' not in block and 'Ask us on WhatsApp' not in block:
        errors.append(f"{s['id']}: WhatsApp option missing")
    elif block.find('data-book-online') > block.find('<form class="booking"') >= 0:
        errors.append(f"{s['id']}: online button is not before the WhatsApp form")
    checked += 1

# Format pages: Next dates lead with Book & pay online and keep Book on WhatsApp.
# Baking format pages (and any page listing a baking date) show no online button.
for fp in sorted((ROOT / 'workshops').glob('*/index.html')) + sorted((ROOT / 'workshops').glob('*/*/index.html')):
    fmt = fp.relative_to(ROOT / 'workshops').parts[0]
    if FMT.get(fmt, {}).get('discipline') == 'baking' and 'data-book-online' in fp.read_text():
        errors.append(f"{fp.relative_to(ROOT)}: baking page shows Book & pay online")
for s in sessions:
    fp = ROOT / 'workshops' / s['format'] / 'index.html'
    if not fp.exists():
        continue
    html = fp.read_text()
    for li in re.findall(r'<li class="next-date"[^>]*>(.*?)</li>', html, re.S):
        if f'data-session="{s["id"]}"' not in li:
            continue
        if not expect_button(s):
            if 'data-book-online' in li or '/book/' in li:
                errors.append(f"{s['format']} format page: {s['id']} ({discipline(s)}) shows Book & pay online")
            if 'wa.me' not in li and 'sold out' not in li.lower():
                errors.append(f"{s['format']} format page: {s['id']} lost its WhatsApp button")
            continue
        if f'href="/book/{s["id"]}/"' not in li:
            errors.append(f"{s['format']} format page: {s['id']} has no Book & pay online link")
        elif li.find('/book/') > li.find('wa.me'):
            errors.append(f"{s['format']} format page: {s['id']} online link is not before WhatsApp")
        if 'Book on WhatsApp' not in li:
            errors.append(f"{s['format']} format page: {s['id']} lost Book on WhatsApp")

# No pair price invented: pages only show a pair price that the session data has.
ws = json.loads((ROOT / 'data' / 'workshops.json').read_text())
for s in ws['sessions']:
    if s.get('type') == 'course' or s.get('pair_price'):
        continue
    p = page_for(s)
    if p.exists() and re.search(r'pair RM|for 2 pax|2 pax RM', p.read_text(), re.I):
        errors.append(f"{s['id']}: shows a pair price that is not in the session data")

css = (ROOT / 'assets' / 'ma.css').read_text()
if not re.search(r'@media \(max-width: 600px\) \{[^}]*scroll-padding-top: 13\dpx', css, re.S):
    errors.append('ma.css: phone scroll-padding-top for the two-row sticky header missing')
if 'scroll-margin-top: 13' not in css:
    errors.append('ma.css: phone scroll-margin-top missing')
if not re.search(r'body \{ padding-bottom: calc\(84px \+ env\(safe-area-inset-bottom', css):
    errors.append('ma.css: phone bottom padding for the floating WhatsApp button missing')

# Passed slots: the online button sits inside the slot action the browser removes once a time has started.
js = (ROOT / 'assets' / 'ma.js').read_text()
if 'slot.lastElementChild' not in js:
    errors.append('ma.js: passed-slot removal changed; check the online button is still removed')

if errors:
    print('\n'.join(errors))
    sys.exit(1)
print(f'book online: {checked} dated art/craft workshop sessions link to /book/<id>/, {baking_checked} baking sessions keep WhatsApp only, no invented pair price')

#!/usr/bin/env python3
"""Book & pay online buttons, and phone spacing for the sticky header and floating WhatsApp button.

Every dated workshop page that is on sale links each time to masterartist.co/book/<session id>/, which opens
that session's booking page. The WhatsApp form stays as the secondary option. Format-page Next dates do the same.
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


checked = 0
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
for s in sessions:
    fp = ROOT / 'workshops' / s['format'] / 'index.html'
    if not fp.exists():
        continue
    html = fp.read_text()
    for li in re.findall(r'<li class="next-date"[^>]*>(.*?)</li>', html, re.S):
        if f'data-session="{s["id"]}"' not in li:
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
print(f'book online: {checked} dated workshop sessions link to /book/<id>/, WhatsApp kept, no invented pair price')

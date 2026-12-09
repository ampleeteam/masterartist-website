#!/usr/bin/env python3
"""Checks the built /workshops/ hub: title and meta length, the answer block, and the Event ItemList.

The ItemList is rebuilt from data/workshops.json here, without build_site.py, and compared with the page:
no date before today (Kuala Lumpur), nothing not on sale, nothing of another activity, and every price,
date, address and url in the markup is the session's own and is also a visible card on the page.
Run after `python3 scripts/build_site.py`.
"""
import datetime as dt
import json
import pathlib
import re
import sys
from html import unescape
from zoneinfo import ZoneInfo

ROOT = pathlib.Path(__file__).resolve().parent.parent
SITE_URL = 'https://masterartist.co'
PAINTING = {'textured-canvas', 'acrylic-canvas', 'watercolour-botanicals', 'glow-canvas'}
HUB_TITLE = 'Workshops in Kuala Lumpur: Sip & Paint, Baking & Candles'   # approved by David Ng (A-073)
BANNED = ('plant-based', 'plant based', 'vegan', 'cheaper than', 'hrdc', 'academy', 'book online')


def words(text):
    return len(re.findall(r"[A-Za-z0-9\u2019']+", text or ''))


def expected_sessions(data, today):
    """Dated public workshops the hub may list as Events."""
    fmts = {f['id']: f for f in data['formats']}
    live = {f['id'] for f in data['formats'] if f.get('type') != 'course' and f.get('status') != 'paused'}
    out = {}
    for s in data['sessions']:
        f = fmts.get(s['format'])
        if not (s['public'] and s.get('type') != 'course' and s['format'] in live):
            continue
        if dt.date.fromisoformat(s['date']) < today:
            continue
        if s.get('confirm') or not s.get('price'):
            continue   # not on sale yet
        if s.get('discipline') and f.get('discipline') and s['discipline'] != f['discipline']:
            continue   # another activity kept on this format's id
        out[f"{s['date']}T{s['time']}:00+08:00", s['format']] = s
    return out


def main():
    errors = []
    html = (ROOT / 'workshops/index.html').read_text()
    data = json.loads((ROOT / 'data/workshops.json').read_text())
    site = json.loads((ROOT / 'data/site.json').read_text())
    today = dt.datetime.now(ZoneInfo('Asia/Kuala_Lumpur')).date()

    title = unescape(re.search(r'<title>(.*?)</title>', html).group(1))
    meta = unescape(re.search(r'<meta name="description" content="(.*?)">', html).group(1))
    if len(title) > 60:
        errors.append(f'title is {len(title)} characters: {title}')
    if title != HUB_TITLE:
        errors.append(f'title is {title!r}, approved title is {HUB_TITLE!r}')
    for prop in ('og:title', 'twitter:title'):
        tag = re.search(rf'<meta (?:property|name)="{prop}" content="(.*?)">', html)
        if not tag or unescape(tag.group(1)) != HUB_TITLE:
            errors.append(f'{prop} does not match the title')
    for prop in ('og:description', 'twitter:description'):
        tag = re.search(rf'<meta (?:property|name)="{prop}" content="(.*?)">', html)
        if not tag or unescape(tag.group(1)) != meta:
            errors.append(f'{prop} does not match the meta description')
    if len(meta) > 155:
        errors.append(f'meta description is {len(meta)} characters')
    for needle in ('Desa Sri Hartamas', 'Drink and materials included'):
        if needle not in meta:
            errors.append(f'meta description is missing "{needle}"')
    if any(b in meta.lower() for b in BANNED):
        errors.append('meta description has a banned word')

    # Answer block under the H1
    m = re.search(r'<section[^>]*id="answer"[^>]*>.*?<h2[^>]*>(.*?)</h2>\s*<p class="lead">(.*?)</p>', html, re.S)
    if not m:
        errors.append('missing answer block')
    else:
        heading = unescape(re.sub(r'<[^>]+>', '', m.group(1)))
        text = unescape(re.sub(r'<[^>]+>', '', m.group(2)))
        if heading != 'What workshops are on in Kuala Lumpur?':
            errors.append(f'answer heading is {heading!r}')
        if not 40 <= words(text) <= 60:
            errors.append(f'answer block is {words(text)} words')
        if re.search(r'RM\s?\d', text):
            errors.append('answer block names a price')
        if any(b in text.lower() for b in BANNED):
            errors.append('answer block has a banned word')
        if html.find('id="answer"') < html.find('</h1>'):
            errors.append('answer block is above the H1')
        linked = set()
        for href in re.findall(r'<a href="(/workshops/[a-z-]+/)">', m.group(2)):
            slug = href.split('/')[2]
            linked.add(slug)
            if not (ROOT / 'workshops' / slug / 'index.html').exists():
                errors.append(f'answer block links to {href}, which has no page')
        for f in data['formats']:
            if f.get('type') == 'course' or f.get('status') == 'paused':
                continue
            if f['id'] not in linked and not (f['id'] in PAINTING and 'painting' in linked):
                errors.append(f'answer block does not link to {f["id"]} (directly or through /workshops/painting/)')

    # ItemList of Events
    blocks = [json.loads(raw) for raw in re.findall(r'<script type="application/ld\+json">(.*?)</script>', html, re.S)]
    lists = [b for b in blocks if b.get('@type') == 'ItemList']
    want = expected_sessions(data, today)
    if len(lists) != 1:
        errors.append(f'{len(lists)} ItemList blocks, wanted 1')
    else:
        lst = lists[0]
        items = lst.get('itemListElement') or []
        if lst.get('@context') != 'https://schema.org' or lst.get('numberOfItems') != len(items):
            errors.append('ItemList context or numberOfItems is wrong')
        if [i.get('position') for i in items] != list(range(1, len(items) + 1)):
            errors.append('ItemList positions are not 1..n')
        cards = set(re.findall(r'data-start="([^"]+)"', html))
        addr = site['address']
        seen = set()
        for i in items:
            ev = i.get('item') or {}
            where = f'{ev.get("name")} {ev.get("startDate")}'
            if i.get('@type') != 'ListItem' or ev.get('@type') != 'Event':
                errors.append(f'{where}: not a ListItem of an Event')
                continue
            for key in ('name', 'startDate', 'endDate', 'location', 'offers', 'url'):
                if not ev.get(key):
                    errors.append(f'{where}: Event has no {key}')
            start = ev.get('startDate', '')
            if start[:10] < today.isoformat():
                errors.append(f'{where}: date is before today ({today})')
            if start not in cards:
                errors.append(f'{where}: no card with this start time on the page')
            url = ev.get('url', '')
            slug = url.replace(SITE_URL, '').strip('/').split('/')
            if not url.startswith(SITE_URL + '/workshops/') or '#' in url or not (ROOT / '/'.join(slug) / 'index.html').exists():
                errors.append(f'{where}: url {url} is not a built date page')
            s = next((x for (st, fid), x in want.items() if st == start and fid == slug[1]), None) if len(slug) > 1 else None
            if not s:
                errors.append(f'{where}: not a session that is on sale, of its own activity, today or later')
                continue
            seen.add((start, s['format']))
            if ev.get('endDate') != f"{s['date']}T{s['end']}:00+08:00":
                errors.append(f'{where}: endDate {ev.get("endDate")} is not the session end {s["end"]}')
            if url != f"{SITE_URL}/workshops/{s['format']}/{s['date']}/":
                errors.append(f'{where}: url {url} is not the session page')
            loc = ev.get('location') or {}
            a = loc.get('address') or {}
            if (a.get('streetAddress'), a.get('addressLocality'), a.get('postalCode'), a.get('addressCountry')) != (addr['street'], addr['city'], addr['postcode'], addr['country']):
                errors.append(f'{where}: address {a} does not match the site address')
            if 'Desa Sri Hartamas' not in a.get('streetAddress', ''):
                errors.append(f'{where}: address is not Desa Sri Hartamas')
            if loc.get('name') and unescape(loc['name']) not in unescape(html.replace('&#x27;', "'")) :
                errors.append(f'{where}: location name {loc["name"]!r} is not on the page')
            offers = ev.get('offers')
            for o in (offers if isinstance(offers, list) else [offers]):
                prices = {s.get('price'), s.get('early_price'), s.get('standard_price'), s.get('display_price')} - {None}
                if o.get('@type') != 'Offer' or o.get('priceCurrency') != 'MYR':
                    errors.append(f'{where}: Offer is not an MYR Offer')
                if o.get('price') not in prices:
                    errors.append(f'{where}: Offer price {o.get("price")} is not one of the session prices {sorted(prices)}')
                if o.get('availability') not in ('https://schema.org/InStock', 'https://schema.org/SoldOut'):
                    errors.append(f'{where}: Offer availability {o.get("availability")}')
                if o.get('url') != url:
                    errors.append(f'{where}: Offer url {o.get("url")} is not the Event url')
                if f'RM{o.get("price")}' not in html:
                    errors.append(f'{where}: RM{o.get("price")} is not shown on the page')
            if ev.get('eventAttendanceMode') != 'https://schema.org/OfflineEventAttendanceMode':
                errors.append(f'{where}: not an offline Event')
        missing = set(want) - seen
        for start, fid in sorted(missing):
            errors.append(f'{fid} {start} is on sale and upcoming but not in the ItemList')
    if not want and lists:
        errors.append('no sessions are on sale but an ItemList is present')

    if errors:
        print('workshops hub checks failed:')
        for e in errors:
            print(' -', e)
        sys.exit(1)
    print(f'workshops hub checks passed ({len(want)} Events, answer block, title {len(title)}, meta {len(meta)})')


if __name__ == '__main__':
    main()

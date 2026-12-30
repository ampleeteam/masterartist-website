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
# The title is built from the listed dates (13 Dec SEO brief): it leads with workshop wording and names only
# workshop types that have a date today or later. Each label below needs a listed date of that kind.
TITLE_KINDS = {
    'Sip & Paint': lambda s, f: s['format'] in PAINTING and s.get('discipline', f.get('discipline')) == 'art',
    'Baking': lambda s, f: f.get('discipline') == 'baking' and s.get('discipline', 'baking') == 'baking',
    'Candles': lambda s, f: s['format'] == 'candle-making',
    'Crochet': lambda s, f: s['format'] == 'crochet-bag',
    'Wood Slices': lambda s, f: s['format'] == 'wood-slices',
    'Kids Slime': lambda s, f: s['format'] == 'kids-slime',
}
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
    if 'Workshops in KL' not in title:
        errors.append(f'title {title!r} does not lead with workshop wording')
    fmts = {f['id']: f for f in data['formats']}
    live = {f['id'] for f in data['formats'] if f.get('type') != 'course' and f.get('status') != 'paused'}
    listed = [s for s in data['sessions'] if s['public'] and s.get('type') != 'course' and s['format'] in live
              and dt.date.fromisoformat(s['date']) >= today]
    if not listed and '·' not in title:
        errors.append(f'title {title!r} should be the no-dates fallback')
    for label, test in TITLE_KINDS.items():
        if re.search(rf'(?<![\w&]){re.escape(label)}(?!\w)', title.split(':', 1)[-1] if ':' in title else '') \
                and not any(test(s, fmts[s['format']]) for s in listed):
            errors.append(f'title names {label}, which has no listed date today or later')
    for prop in ('og:title', 'twitter:title'):
        tag = re.search(rf'<meta (?:property|name)="{prop}" content="(.*?)">', html)
        if not tag or unescape(tag.group(1)) != title:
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
                # Formats added later (Christmas Quilling, Soap Making, Embroidered Canvas) are not named in the
                # short answer paragraph, but the hub still links their pages from its workshop cards.
                if 'href="/workshops/' + f['id'] + '/"' not in html:
                    errors.append(f'hub does not link to {f["id"]} (answer block, /workshops/painting/ or a workshop card)')

    # "What workshops are on in KL this week?" answer, also the first FAQPage question, word for word
    w = re.search(r'<section[^>]*id="this-week"[^>]*>.*?<h2[^>]*>(.*?)</h2>\s*<p class="lead">(.*?)</p>', html, re.S)
    if not w:
        errors.append('missing this-week answer')
    else:
        q = unescape(re.sub(r'<[^>]+>', '', w.group(1)))
        a = unescape(re.sub(r'<[^>]+>', '', w.group(2)))
        if q != 'What workshops are on in KL this week?':
            errors.append(f'this-week heading is {q!r}')
        if not 40 <= words(a) <= 60:
            errors.append(f'this-week answer is {words(a)} words')
        if any(b in a.lower() for b in BANNED) or 'mont kiara' in a.lower():
            errors.append('this-week answer has a banned word')
        for amount in re.findall(r'RM(\d+)', a):
            if not any(int(amount) in {s.get('price'), s.get('early_price'), s.get('standard_price'), s.get('display_price')} for s in listed):
                errors.append(f'this-week answer names RM{amount}, which no listed date carries')
        faqs = [b for b in [json.loads(raw) for raw in re.findall(r'<script type="application/ld\+json">(.*?)</script>', html, re.S)]
                if b.get('@type') == 'FAQPage']
        first = (faqs[0].get('mainEntity') or [{}])[0] if len(faqs) == 1 else {}
        if first.get('name') != q or (first.get('acceptedAnswer') or {}).get('text') != a:
            errors.append('the first FAQPage question is not the this-week answer, word for word')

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

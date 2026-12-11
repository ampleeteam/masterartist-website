"""Keeps the blog post "Creative Workshops KL This Week" on the current week.

The post at content/blog/creative-workshops-kl-this-week.json is a template. Its
dated parts sit between marker comments, for example
<!--TW:TABLE-->...<!--/TW:TABLE-->. tools/build_blog.py calls refresh_posts()
before it writes any page, and each marker is replaced with the public workshop
sessions in the seven days starting today (Kuala Lumpur time), read from
data/workshops.json. That is the file scripts/build_site.py renders the workshop
pages from, and the checkout feed assets/sessions.json is cut from it. Prices
come from the same helpers the workshop pages use (listed + charge_price), so
the post shows what those pages show.

build_blog.py runs every hour (GitHub Actions "Build blog pages"), so the post
moves on by itself each day. The template in the repo is not rewritten.

A guard stops the build (SystemExit) when:
- a listed session is before today, or after the seven-day window;
- a price in the post is not the price of that session in the data;
- a priced session's price differs between data/workshops.json and
  assets/sessions.json;
- a marker is left unfilled, or the filled post is under 700 or over 1,400 words.
"""
import datetime as dt
import html
import json
import pathlib
import re
import sys

ROOT = pathlib.Path(__file__).resolve().parent.parent
SLUG = 'creative-workshops-kl-this-week'
WINDOW_DAYS = 7
WORD_MIN, WORD_MAX = 700, 1400

MONTHS = 'January February March April May June July August September October November December'.split()
DAYS = 'Monday Tuesday Wednesday Thursday Friday Saturday Sunday'.split()
NUM = {1: 'one', 2: 'two', 3: 'three', 4: 'four', 5: 'five', 6: 'six', 7: 'seven', 8: 'eight',
       9: 'nine', 10: 'ten', 11: 'eleven', 12: 'twelve'}
MARKERS = ('INTRO', 'WEEK', 'TABLE', 'FAQ_WHAT', 'FAQ_PRICE', 'CLOSE')


def _site():
    if str(ROOT / 'scripts') not in sys.path:
        sys.path.insert(0, str(ROOT / 'scripts'))
    import build_site
    return build_site


def words(fragment):
    text = html.unescape(re.sub(r'<[^>]+>', ' ', fragment or ''))
    return len(re.findall(r"[A-Za-z0-9’']+", text))


def esc(s):
    return html.escape(str(s), quote=True)


def join(items):
    items = list(items)
    if len(items) <= 1:
        return ''.join(items)
    return ', '.join(items[:-1]) + ' and ' + items[-1]


def day_month(d):
    return f'{d.day} {MONTHS[d.month - 1]}'


def window_text(start, end):
    if start.month == end.month:
        return f'{start.day} to {day_month(end)}'
    return f'{day_month(start)} to {day_month(end)}'


def full_day(iso):
    d = dt.date.fromisoformat(iso)
    return f'{DAYS[d.weekday()]} {day_month(d)}'


def short_day(iso):
    d = dt.date.fromisoformat(iso)
    return f'{DAYS[d.weekday()][:3]} {d.day} {MONTHS[d.month - 1][:3]}'


# ------------------------------------------------------------------ sessions
def window_sessions(today):
    """Public workshop sessions (no courses) dated today through today + 6, in start order."""
    b = _site()
    end = today + dt.timedelta(days=WINDOW_DAYS - 1)
    rows = [s for s in b.WS['sessions']
            if s.get('public') and s.get('type') != 'course'
            and today.isoformat() <= s['date'] <= end.isoformat()]
    return sorted(rows, key=lambda s: (s['date'], s['time'])), end


def prices(s):
    """(price, pair price) as the workshop pages show them; (None, None) when the sheet has no price."""
    b = _site()
    shown = b.listed(s)
    price, pair = b.charge_price(shown), b.charge_pair_price(shown)
    if s.get('confirm') or not price:
        return None, None
    return price, pair


def theme(s):
    return (s.get('theme') or '').strip()


def label(s, with_name=False):
    t, n = theme(s), s['name']
    if not t or t.lower() == n.lower():
        return n
    if with_name and n.lower() not in t.lower():
        return f'{t} ({n})'
    return t


def url(s):
    return _site().session_url(s)


def time_range(s):
    return _site().fmt_range(f"{s['time']}-{s['end']}")


def price_groups(ss):
    """[(label, price, pair)] in session order; a format with two prices is split by theme."""
    groups = {}
    for s in ss:
        p, pp = prices(s)
        groups.setdefault((s['name'], p, pp), []).append(s)
    out = []
    for (name, p, pp), items in groups.items():
        same = [k for k in groups if k[0] == name and k[1]]
        lab = name
        if p and len(same) > 1:
            themes = []
            for x in items:
                t = re.sub(r'\s+(?:baking\s+)?workshop$', '', theme(x), flags=re.I)
                if t and t not in themes:
                    themes.append(t)
            lab = join(themes) if themes else name
        out.append((lab, p, pp))
    return out


# ------------------------------------------------------------------ pieces
def intro(ss, start, end):
    win = window_text(start, end)
    head = f'Creative workshops in KL this week, {win}, are at Master Artist in Desa Sri Hartamas.'
    dur = 'Most workshops run about two hours; each date shows its exact time.'
    inc = 'A drink and all materials are included, and you take your piece home the same day.'
    n = len(ss)
    if n == 0:
        return f'<p>{head} No public workshops are on the calendar for these seven days yet. {dur} {inc}</p>'
    names = []
    for s in ss:
        if s['name'] not in names:
            names.append(s['name'])
    count = NUM.get(n, str(n)).capitalize()
    verb = 'is' if n == 1 else 'are'
    return f"<p>{head} {count} session{'s' if n != 1 else ''} {verb} on the calendar: {esc(join(names))}. {dur} {inc}</p>"


def week_para(ss, start, end):
    win = window_text(start, end)
    first = (f'The table below lists every public workshop from {win}.' if ss
             else f'No public workshops are on the calendar from {win} yet.')
    xmas = (' See <a href="/christmas-workshops-kl/">Christmas workshops in KL</a>.'
            if 12 in (start.month, end.month) else '')
    return (f'<p>{first} The <a href="/workshops/">workshops page</a> has every upcoming date.{xmas} '
            'Saturday the studio is closed.</p>')


def table(ss):
    if not ss:
        return ('<p>No public workshops are on the calendar for these seven days yet. '
                '<a href="/workshops/">See the workshops page</a> for the next dates, or WhatsApp us and we will tell you first.</p>')
    rows = []
    for s in ss:
        p, pp = prices(s)
        if p is None:
            price = 'Ask us on WhatsApp'
        else:
            unit = f" {s['price_unit']}" if s.get('price_unit') else ''
            price = f'RM{p:,}{unit}' + (f', or RM{pp:,} for 2 pax' if pp else '')
        t, n = theme(s), s['name']
        if not t or t.lower() == n.lower() or n.lower() in t.lower():
            name = esc(t or n)
        else:
            name = f'{esc(t)} ({esc(n)})'
        rows.append(f'\n<tr><td>{short_day(s["date"])}, {time_range(s)}</td>'
                    f'<td><a href="{url(s)}">{name}</a></td><td>{price}</td></tr>')
    return ('<table>\n<thead><tr><th>Date and time</th><th>Workshop</th><th>Price</th></tr></thead>\n<tbody>'
            + ''.join(rows) + '\n</tbody>\n</table>')


EXTRA_WHAT = ['Each session is on its own date page, where you can see the time and book a seat on WhatsApp.']
EXTRA_PRICE = ['You do not bring paints, wax, yarn or ingredients.', 'Booking is on WhatsApp.']


def faq_what(ss, start, end):
    win = window_text(start, end)
    tail = ' Saturday the studio is closed.'
    n = len(ss)
    if n == 0:
        return (f'No public workshops are on the calendar for {win} yet. The workshops page lists the next dates. '
                'WhatsApp us if you would like to hear when new dates open, and we will tell you first.' + tail)
    count = NUM.get(n, str(n))
    head = (f'From {win}, {count} creative workshop{"s" if n != 1 else ""} {"is" if n == 1 else "are"} '
            'on at Master Artist in Desa Sri Hartamas.')
    parts = [f'{label(s, True)} on {full_day(s["date"])}' for s in ss]
    listed = (' They are ' + join(parts) + '.') if n > 1 else (' It is ' + parts[0] + '.')
    if n <= 4 and words(head + listed + tail) <= 60:
        out = head + listed + tail
        for extra in EXTRA_WHAT:
            if words(out) >= 40:
                break
            out = head + listed + ' ' + extra + tail
        return out
    days = join(full_day(d) for d in sorted({s['date'] for s in ss}))
    mid = f' The dates are {days}. The table on this page names each workshop, with its time and price.'
    out = head + mid + tail
    for extra in EXTRA_WHAT:
        if words(out) >= 40:
            break
        out = head + mid + ' ' + extra + tail
    return out


def faq_price(ss, start, end):
    dur = 'Most workshops run about two hours; each date shows its exact time.'
    groups = price_groups(ss)
    bits = [f'{lab} RM{p:,}' + (f' (RM{pp:,} for 2 pax)' if pp else '') for lab, p, pp in groups if p]
    ask = []
    for lab, p, pp in groups:
        if not p and lab not in ask:
            ask.append(lab)
    sents = []
    if bits:
        sents.append('This week, ' + join(bits) + '.')
    if ask:
        sents.append(join(ask) + ': ask us on WhatsApp for the price.')
    if not ss:
        sents.append('Prices depend on the workshop. Each date on the workshops page shows its own price.')
    out = ' '.join(sents) + ' ' + dur + ' A drink and all materials are included.'
    if words(out) > 60:
        priced = sorted({p for _, p, _ in groups if p})
        rng = f'RM{priced[0]:,}' if len(priced) == 1 else f'RM{priced[0]:,} to RM{priced[-1]:,}'
        core = (f"This week, seats are {rng} a person. The table on this page shows each date's price, "
                'including the price for 2 pax.')
        if ask:
            core += ' ' + join(ask) + ': ask us on WhatsApp for the price.'
        out = core + ' ' + dur + ' A drink and all materials are included.'
    for extra in EXTRA_PRICE:
        if words(out) >= 40:
            break
        out += ' ' + extra
    return out


def closing(ss):
    group = ' For a private group, use the <a href="/groups/">groups page</a>.'
    if not ss:
        return ('<p>If you want a creative workshop in KL, see the <a href="/workshops/">workshops page</a> '
                'for the next dates, or WhatsApp us.' + group + '</p>')
    picks = []
    for s in ss[:3]:
        picks.append(f'<a href="{url(s)}">{esc(label(s))} on {day_month(dt.date.fromisoformat(s["date"]))}</a>')
    more = (' Or see every upcoming date on the <a href="/workshops/">workshops page</a>.' if len(ss) > 3 else '')
    return f'<p>If you want a creative workshop in KL this week, book {join(picks)}.{more}{group}</p>'


def excerpt(ss, start, end):
    n = len(ss)
    if n == 0:
        return ('No public workshops are on the calendar in Desa Sri Hartamas for the next seven days yet. '
                'See the workshops page for the next dates, and how to book a seat.')
    names = []
    for s in ss:
        if s['name'] not in names:
            names.append(s['name'])
    count = NUM.get(n, str(n)).capitalize()
    return (f"{count} creative workshop{'s' if n != 1 else ''} {'is' if n == 1 else 'are'} on the calendar in Desa Sri Hartamas "
            f"this week: {join(names)}. Here is the price, the time, and what you take home.")


def seo_description(ss, start, end):
    groups = price_groups(ss)
    priced = [f'{lab} RM{p:,}' for lab, p, _ in groups if p]
    ask = [lab for lab, p, _ in groups if not p]
    tail = ' Materials and a drink included.'
    head = 'Creative workshops KL this week in Desa Sri Hartamas'
    cands = []
    if priced:
        cands.append(f'{head}: {join(priced)}.' + (f' {join(ask)}: ask on WhatsApp.' if ask else '') + tail)
        amounts = sorted({p for _, p, _ in groups if p})
        rng = f'from RM{amounts[0]:,}' if len(amounts) > 1 else f'RM{amounts[0]:,}'
        cands.append(f'{head}, seats {rng}.' + (f' {join(ask)}: ask on WhatsApp.' if ask else '') + tail)
        cands.append(f'{head}, seats {rng}. Each date on this page shows its own price and time.' + tail)
    elif ask:
        cands.append(f'{head}: {join(ask)}. Ask us on WhatsApp for the price.' + tail)
        cands.append(f'{head}: {join(ask)}. The price is on request, so ask us on WhatsApp.' + tail)
    else:
        cands.append(f'{head}. See the next dates on the workshops page, or ask us on WhatsApp.' + tail)
    for c in cands:
        if 140 <= len(c) <= 155:
            return c
    raise SystemExit(f'{SLUG}: no meta description of 140 to 155 characters fits: {cands}')


# ------------------------------------------------------------------ template + guard
def _replace_marker(body, name, value):
    pat = re.compile(r'<!--TW:' + name + r'-->.*?<!--/TW:' + name + r'-->', re.S)
    if len(pat.findall(body)) != 1:
        raise SystemExit(f'{SLUG}: expected one <!--TW:{name}--> ... <!--/TW:{name}--> marker')
    return pat.sub(lambda m: f'<!--TW:{name}-->{value}<!--/TW:{name}-->', body, count=1)


def render(template_body, today):
    ss, end = window_sessions(today)
    pieces = {
        'INTRO': intro(ss, today, end),
        'WEEK': week_para(ss, today, end),
        'TABLE': table(ss),
        'FAQ_WHAT': html.escape(faq_what(ss, today, end), quote=False),
        'FAQ_PRICE': html.escape(faq_price(ss, today, end), quote=False),
        'CLOSE': closing(ss),
    }
    body = template_body
    for name in MARKERS:
        body = _replace_marker(body, name, pieces[name])
    return body, ss, end


def guard(body, ss, today, end):
    problems = []
    for s in ss:
        day = dt.date.fromisoformat(s['date'])
        if day < today or day > end:
            problems.append(f"{s['id']} is outside {today} to {end}")
    # every dated workshop link in the post points at a session in the window, on a page that exists
    ids = {(s['format'], s['date']) for s in ss}
    for fmt, day in re.findall(r'href="/workshops/([^/"]+)/(\d{4}-\d{2}-\d{2})/', body):
        if dt.date.fromisoformat(day) < today:
            problems.append(f'link to past session /workshops/{fmt}/{day}/')
        elif (fmt, day) not in ids:
            problems.append(f'link to /workshops/{fmt}/{day}/, which is not a session in the window')
    # table rows: date, time and price match the session data
    rows = re.findall(r'<tr><td>([^<]*)</td><td><a href="([^"]+)">.*?</a></td><td>([^<]*)</td></tr>', body, re.S)
    if len(rows) != len(ss):
        problems.append(f'table has {len(rows)} rows for {len(ss)} sessions')
    for (when, href, price), s in zip(rows, ss):
        if when != f'{short_day(s["date"])}, {time_range(s)}':
            problems.append(f'{s["id"]}: table says "{when}"')
        if href != url(s):
            problems.append(f'{s["id"]}: table links {href}, session page is {url(s)}')
        p, pp = prices(s)
        want = 'Ask us on WhatsApp' if p is None else (f'RM{p:,}' + (f', or RM{pp:,} for 2 pax' if pp else ''))
        if price != want:
            problems.append(f'{s["id"]}: table price "{price}", session data "{want}"')
    # the checkout feed agrees with the workshop data on every priced session in the window
    feed_path = ROOT / 'assets' / 'sessions.json'
    if feed_path.exists():
        feed = {x['id']: x for x in json.loads(feed_path.read_text()).get('sessions', [])}
        for s in ss:
            p, _ = prices(s)
            if p is None:
                continue
            f = feed.get(s['id'])
            if f is None:
                problems.append(f'{s["id"]} is missing from assets/sessions.json')
            elif f.get('price') != s.get('price'):
                problems.append(f'{s["id"]}: assets/sessions.json price {f.get("price")}, data/workshops.json {s.get("price")}')
    # written-out dates in the post ("25 November", "Wed 25 Nov") are not in the past
    text = html.unescape(re.sub(r'<[^>]+>', ' ', body))
    months = {m.lower(): i + 1 for i, m in enumerate(MONTHS)}
    months.update({m[:3].lower(): i + 1 for i, m in enumerate(MONTHS)})
    for d, mon, year in re.findall(r'\b(\d{1,2}) (' + '|'.join(MONTHS + [m[:3] for m in MONTHS]) + r')\b(?: (\d{4}))?', text):
        try:
            day = dt.date(int(year) if year else today.year, months[mon.lower()], int(d))
        except ValueError:
            continue
        # No year written: a December post naming January means next January.
        if not year and day < today and (today - day).days > 180:
            day = day.replace(year=day.year + 1)
        if day < today:
            problems.append(f'past date in the post: {d} {mon}{" " + year if year else ""}')
    count = words(body)
    if not WORD_MIN <= count <= WORD_MAX:
        problems.append(f'word count {count}, allowed {WORD_MIN} to {WORD_MAX}')
    if problems:
        raise SystemExit(f'{SLUG}: ' + '; '.join(problems))


def refresh_post(post, today=None):
    today = today or _site().kl_today()
    body, ss, end = render(post.get('body_html') or '', today)
    guard(body, ss, today, end)
    out = dict(post)
    out['body_html'] = body
    out['excerpt'] = excerpt(ss, today, end)
    out['seo_description'] = seo_description(ss, today, end)
    stored = (post.get('updated_at') or '')[:10]
    if stored < today.isoformat():
        out['updated_at'] = f'{today.isoformat()}T00:00:00+08:00'
    return out


def refresh_posts(posts, today=None):
    return [refresh_post(p, today) if p.get('slug') == SLUG else p for p in posts]

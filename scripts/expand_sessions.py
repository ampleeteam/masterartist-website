#!/usr/bin/env python3
"""Expand the weekly workshop template into dated sessions.

Reads  data/workshops-seed.json  (formats, weekly_schedule_template, schedule
(dated sessions with a theme each), closures, policies, launch), data/themes.json and data/bookings.json, and writes:
  data/workshops.json        everything the site renders from
  data/sessions-preview.md   a human-readable list to check by eye

Rules (handoff 02-SITE-SPEC §2):
- a rolling window of DAYS days from today (or from launch.first_public_sessions
  if that is later); nothing before a format's live_from or an entry's from;
- `alternate_weeks_with`: the entry's own format runs on its first week, the
  alternate format the next week, and so on;
- weekly closures (Saturday; Friday from 12:30; Sunday before 12:00) and no evening (18:00+)
  workshops on Mon/Wed/Fri/Sun;
- session id = {format}-{yyyy-mm-dd}-{HHMM}; theme and booked seats are looked
  up by that id; seats_left = cap - booked;
- prices: Launch Season prices until policies.pricing_window.until, then the
  post_launch_prices set, so the site switches on the date without page edits;
- early bird: early_price through early_until (that day included), then price;
  with price_step "after_early_minus_10" the price after the early bird is
  standard_price (price - RM10, pair price - RM20 unless the row sets them;
  it may equal price when the row sets it),
  and with no early_until the early price has no end date;
- early_seats (a whole number): the first N people pay early_price (early_pair_price). The live count comes from
  the public-sessions function (CRM docs/early-seats.md), read by the page in the browser; the static page shows
  the listed price and "First N people" until the count is confirmed. Needs early_price; not combined with
  price_step. early_until stays set so a rollback of checkout stays safe;
- public holidays (data/public-holidays.json) carry the surcharge unless the
  date is in policies.public_holiday_surcharge_waived_dates.

Usage: python3 scripts/expand_sessions.py [--today YYYY-MM-DD] [--days 42]
"""
import argparse
import datetime as dt
import json
import pathlib
from zoneinfo import ZoneInfo

ROOT = pathlib.Path(__file__).resolve().parent.parent
DATA = ROOT / 'data'
DAY_NAMES = ['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun']
KL = ZoneInfo('Asia/Kuala_Lumpur')


PRICE_STEP = 'after_early_minus_10'   # seed/sessions.json value of price_step
STEP_OFF = 10                         # RM off the full price per person after the early bird


def kl_today():
    return dt.datetime.now(KL).date()


def load_schedule(seed):
    """The sheet import replaces the dated list when a sync has written one."""
    path = DATA / 'schedule-import.json'
    if not path.exists():
        return seed
    try:
        doc = json.loads(path.read_text())
    except json.JSONDecodeError:
        return seed
    rows = doc.get('sessions') or []
    if not rows:
        return seed
    seed = json.loads(json.dumps(seed))
    seed.setdefault('schedule', {})['sessions'] = rows
    return seed


def load(name, default=None):
    p = DATA / name
    if not p.exists():
        return default
    d = json.loads(p.read_text())
    return {k: v for k, v in d.items() if not k.startswith('_')} if isinstance(d, dict) else d


def deep_merge(base, extra):
    """Merge a private overlay (git-ignored: internal notes, unannounced prices) into the seed."""
    for k, v in extra.items():
        if k.startswith('_'):
            continue
        if isinstance(v, dict) and isinstance(base.get(k), dict):
            deep_merge(base[k], v)
        else:
            base[k] = v
    return base


def hm_to_min(t):
    h, m = map(int, t.split(':'))
    return h * 60 + m


def fmt_time(t):
    h, m = map(int, t.split(':'))
    suffix = 'am' if h < 12 else 'pm'
    h12 = h % 12 or 12
    return f'{h12}:{m:02d}{suffix}' if m else f'{h12}{suffix}'


def closed(day, start, closures):
    """True when a session at `start` on `day` breaks a closure rule."""
    start_min = hm_to_min(start)
    for c in closures.get('weekly', []):
        if c['day'] != day:
            continue
        if c.get('all_day'):
            return True
        # `until` closes the morning (a 12:00 start is allowed); `from` closes the rest of the day.
        if 'until' in c and start_min < hm_to_min(c['until']):
            return True
        if 'from' in c and start_min >= hm_to_min(c['from']):
            return True
    if day in closures.get('no_evening_workshops', []) and start_min >= 18 * 60:
        return True
    return False


def price_for(fmt, date, policies, variant=None):
    """(price, pair_price, price_set) for a format on a date."""
    window = policies.get('pricing_window', {})
    launch = date <= dt.date.fromisoformat(window.get('until', '9999-12-31'))
    post = window.get('post_launch_prices', {})
    price, pair = fmt.get('price'), fmt.get('pair_price')
    if fmt.get('bundle'):                       # Kids Art Studio sells as Family Sunday
        price = fmt['bundle']['price']
        if not launch and 'family-sunday' in post:
            price = post['family-sunday']
    elif variant:                               # e.g. the Thursday specialty / cakes Bake Lab
        price = fmt.get(f'price_{variant}', price)
        pair = fmt.get(f'pair_price_{variant}')   # no specialty pair price in the plan yet
        key = f"{fmt['id']}-{variant}"
        if not launch and key in post:
            price, pair = post[key], None
    elif not launch and fmt['id'] in post:
        price = post[fmt['id']]
        pair = None                             # TODO: post-launch pair prices not in the plan yet
    return price, pair, ('launch' if launch else 'post_launch')


def expand(seed, themes, bookings, holidays, today, days):
    formats = {f['id']: f for f in seed['formats']}
    closures = seed.get('closures', {})
    policies = seed.get('policies', {})
    waived = set(policies.get('public_holiday_surcharge_waived_dates', []))
    surcharge = policies.get('public_holiday_surcharge', 0)
    first_public = dt.date.fromisoformat(seed.get('launch', {}).get('first_public_sessions', today.isoformat()))
    start = max(today, first_public)
    end = today + dt.timedelta(days=days)
    hol = {h['date']: h['name'] for h in holidays}

    def occurrences():
        """(date, entry, format id) from the weekly template, then from the dated schedule."""
        for entry in seed.get('weekly_schedule_template', []):
            weekday = DAY_NAMES.index(entry['day'])
            d = start + dt.timedelta(days=(weekday - start.weekday()) % 7)
            week_no = 0
            while d <= end:
                fid = entry['format']
                if entry.get('alternate_weeks_with') and week_no % 2 == 1:
                    fid = entry['alternate_weeks_with']
                week_no += 1
                yield d, entry, fid, False
                d += dt.timedelta(days=7)
        for entry in seed.get('schedule', {}).get('sessions', []):
            d = dt.date.fromisoformat(entry['date'])
            if start <= d <= end:
                # A row Sabrina dated is kept even when a weekly closure would
                # drop it (Sunday 10am, Monday evening). The weekly template
                # still obeys those rules.
                yield d, dict(entry, day=DAY_NAMES[d.weekday()]), entry['format'], True

    sessions, skipped = [], []
    for d, entry, fid, from_sheet in occurrences():
        fmt = formats[fid]
        iso = d.isoformat()
        if fmt.get('status') == 'paused':
            continue
        live_from = dt.date.fromisoformat(max(fmt.get('live_from', iso), entry.get('from', iso)))
        if d < live_from:
            continue
        if not from_sheet and closed(entry['day'], entry['time'], closures):
            skipped.append(f"{iso} {entry['time']} {fid}: closure rule")
            continue
        room_rule = next((r for r in seed.get('rooms', []) if r['id'] == entry.get('room')), {})
        blocked = next((b for b in room_rule.get('blocked', []) if b['day'] == entry['day']
                        and hm_to_min(entry['time']) < hm_to_min(b['until'])), None)
        if blocked and not from_sheet:
            skipped.append(f"{iso} {entry['time']} {fid}: {room_rule['name']} blocked ({blocked['reason']})")
            continue
        # A dated row may carry the CRM's own session id, so both count the same seats.
        sid = (entry.get('id') if from_sheet else None) or f"{fid}-{iso}-{entry['time'].replace(':', '')}"
        # 29 Nov gingerbread keeps the 3pm session only. A morning row in the
        # private price overlay would otherwise come back on the nightly build.
        if sid == 'bake-lab-2026-11-29-1000':
            skipped.append(f"{iso} {entry['time']} {fid}: morning session removed")
            continue
        variant = entry.get('variant') if fid == entry['format'] else None
        price, pair, price_set = price_for(fmt, d, policies, variant)
        # "confirm" means the sheet has no price yet. A sheet price stands on
        # its own: no inherited pair price, and no holiday surcharge on top.
        if entry.get('confirm'):
            price, pair = None, None
        elif entry.get('price'):
            price = entry['price']
            pair = entry['pair_price'] if 'pair_price' in entry else None
        is_hol = iso in hol
        if is_hol and iso not in waived and price and not entry.get('price') and not entry.get('confirm'):
            price = round(price * (1 + surcharge))
        # A dated session can pin its own cap. The 29 Nov gingerbread stays at 20
        # while Bake Lab's usual cap is 24.
        cap = entry.get('cap')
        if cap is None:
            cap = fmt.get(f'cap_{variant}', fmt.get('cap')) if variant else fmt.get('cap')
        booked = int(bookings.get(sid, 0))
        dine = bool(entry.get('dine') or fmt.get('dine_addon'))
        evening = hm_to_min(entry['time']) >= 18 * 60
        end_min = hm_to_min(entry['end']) if entry.get('end') else hm_to_min(entry['time']) + fmt.get('duration_min', 0)
        room_id = entry.get('room')
        room = next((r['name'] for r in seed.get('rooms', []) if r['id'] == room_id), fmt.get('room'))
        s = {
            'id': sid, 'format': fid, 'name': fmt['name'], 'variant': variant, 'discipline': fmt.get('discipline'),
            'date': iso, 'day': entry['day'], 'time': entry['time'],
            'end': f'{end_min // 60:02d}:{end_min % 60:02d}',
            'label': f"{entry['day']} {d.day} {d.strftime('%b')} · {fmt_time(entry['time'])}",
            'room': room, 'price': price, 'pair_price': pair, 'price_set': price_set,
            'price_unit': fmt.get('price_unit'), 'cap': cap, 'cap_unit': fmt.get('cap_unit'),
            'booked': booked, 'seats_left': max(0, cap - booked) if cap else None,
            'dine': bool(dine), 'dine_timing': entry.get('dine_timing', fmt.get('dine_timing', 'before' if evening else 'after')),
            'theme': themes.get(sid) or entry.get('theme'), 'public_holiday': hol.get(iso),
            'surcharge_waived': is_hol and iso in waived,
            'type': fmt.get('type', 'workshop'),
            'confirm': bool(entry.get('confirm')),
        }
        if entry.get('room_label'):
            s['room'] = entry['room_label']
            s['location_name'] = entry['room_label']
        for key in ('summary', 'name', 'discipline', 'pair_word', 'seo_title', 'seo_description', 'early_price', 'early_until', 'early_pair_price', 'early_seats', 'price_step', 'standard_price', 'standard_pair_price', 'display_price', 'display_pair_price', 'on_sale', 'teacher'):
            if entry.get(key):
                s[key] = entry[key]
        # price_step "after_early_minus_10" (new sessions, David Ng, 2 Dec 2026): early_price (shown as
        # "limited seats", no seat cutoff) while the early bird is open, then standard_price, the full
        # price minus RM10, instead of the full price. With no early_until the early price has no end
        # date and the nightly roll never switches it. Sessions without the flag are unchanged.
        if s.get('price_step') is not None:
            if s['price_step'] != PRICE_STEP:
                raise SystemExit(f"{sid}: price_step must be {PRICE_STEP!r} (got {s['price_step']!r})")
            if not s.get('price'):
                raise SystemExit(f"{sid}: price_step needs a price")
            if not s.get('early_price'):
                raise SystemExit(f"{sid}: price_step needs an early_price")
            # A pair price without an early pair price would charge two different amounts: this page
            # would fall back to the standard pair price, and the CRM (create-checkout) would charge
            # 2 × early_price. Fail here so they stay in step (masterartist-crm#56).
            if s.get('pair_price') and not s.get('early_pair_price'):
                raise SystemExit(f"{sid}: price_step with a pair_price needs an early_pair_price")
            s.setdefault('standard_price', s['price'] - STEP_OFF)
            if s.get('pair_price'):
                s.setdefault('standard_pair_price', s['pair_price'] - 2 * STEP_OFF)
            # standard_price may equal the listed price when the listed regular is the after-early price
            # (Brownies 17 Dec: RM170 listed and charged, David Ng, 3 Dec 2026); keep it set explicitly then.
            if not (s['early_price'] <= s['standard_price'] <= s['price']):
                raise SystemExit(f"{sid}: standard_price {s['standard_price']} must be from early_price up to price")
        # early_seats: the first N people pay the early price (CRM docs/early-seats.md). A bad value would
        # leave the page and checkout disagreeing, so it fails the build rather than guessing.
        if s.get('early_seats') is not None:
            n = s['early_seats']
            if isinstance(n, bool) or not isinstance(n, int) or n < 1:
                raise SystemExit(f"{sid}: early_seats must be a whole number of 1 or more (got {n!r})")
            if s.get('price_step') is not None:
                raise SystemExit(f"{sid}: early_seats with price_step is not supported on the page yet")
            if not s.get('early_price') or not s.get('price') or s['early_price'] >= s['price']:
                raise SystemExit(f"{sid}: early_seats needs an early_price below the price")
            if s.get('pair_price') and not s.get('early_pair_price'):
                raise SystemExit(f"{sid}: early_seats with a pair_price needs an early_pair_price")
        if entry.get('event_page'):
            s['event_page'] = True
        if fmt.get('bundle'):
            s['bundle'] = fmt['bundle']
        if fmt.get('type') == 'course':
            # Shown only as a cohort start; other weeks are a private/corporate hold
            starts = {c['start'] for c in fmt.get('cohorts', [])}
            s['public'] = iso in starts
            s['note'] = 'Cohort start (runs when 6 are enrolled)' if s['public'] else 'Private / corporate hold'
        else:
            s['public'] = True
        sessions.append(s)
    sessions.sort(key=lambda s: (s['date'], s['time'], s['format']))

    # "Sold out — next date": link each session to the next public one of the same format
    for i, s in enumerate(sessions):
        nxt = next((t for t in sessions[i + 1:] if t['format'] == s['format'] and t['public']), None)
        s['next_session'] = nxt['id'] if nxt else None
    return sessions, skipped


def preview(sessions, until):
    lines = ['# Sessions preview', '', f'Generated {dt.date.today().isoformat()} — public sessions to {until}.', '']
    day = None
    for s in sessions:
        if s['date'] > until or not s['public']:
            continue
        if s['date'] != day:
            day = s['date']
            d = dt.date.fromisoformat(day)
            extra = f" — {s['public_holiday']}" + (' (no surcharge)' if s['surcharge_waived'] else '') if s['public_holiday'] else ''
            lines += ['', f"## {d.strftime('%A %-d %B %Y')}{extra}"]
        price = f"RM{s['price']}" + (f" ({s['price_unit']})" if s['price_unit'] else '') if s['price'] else 'TODO price'
        if s.get('early_price'):
            price = f"RM{s['early_price']} early bird · RM{s['price']} regular"
            if s.get('price_step'):
                price = (f"RM{s['early_price']} early bird (limited seats)"
                         + ((f" to {s['early_until']}" + (f", then RM{s['standard_price']}" if s['standard_price'] != s['price'] else ''))
                            if s.get('early_until') else ', no end date')
                         + f" · RM{s['price']} regular")
        if s.get('bundle'):
            price = f"Family Sunday RM{s['price']} (+RM{s['bundle']['extra_child']} per extra child)"
        pair = f" · {s.get('pair_word') or 'pair'} RM{s['pair_price']}" if s['pair_price'] and not s.get('early_price') else ''
        if s.get('early_price') and s.get('early_pair_price') and s['pair_price']:
            pair = f" · {s.get('pair_word') or 'pair'} RM{s['early_pair_price']} early bird · RM{s['pair_price']} regular"
        dine = f" · Dine add-on ({s['dine_timing']})" if s['dine'] else ''
        cap = f"{s['seats_left']} of {s['cap']}{' ' + s['cap_unit'] if s['cap_unit'] else ''} seats left"
        theme = f" · {s['theme']}" if s['theme'] else ''
        variant = f" ({s['variant']})" if s.get('variant') else ''
        lines.append(f"- **{s['time']}–{s['end']}** {s['name']}{variant}{theme} · {s['room']} · {price}{pair}{dine} · {cap}")
    return '\n'.join(lines) + '\n'


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument('--today', default=kl_today().isoformat())
    ap.add_argument('--days', type=int, default=42)
    args = ap.parse_args()
    today = dt.date.fromisoformat(args.today)

    public_seed = json.loads((DATA / 'workshops-seed.json').read_text())
    seed = json.loads(json.dumps(public_seed))   # private overlay is used for calculation only,
    private = DATA / 'private' / 'workshops-private.json'   # never copied into workshops.json
    if private.exists():
        deep_merge(seed, json.loads(private.read_text()))
    seed = load_schedule(seed)   # a fetched sheet wins over the seed and the private overlay
    themes = load('themes.json', {})
    bookings = load('bookings.json', {})
    holidays = load('public-holidays.json', {}).get('holidays', [])
    sessions, skipped = expand(seed, themes, bookings, holidays, today, args.days)

    out = {k: v for k, v in public_seed.items() if k not in ('weekly_schedule_template', 'schedule')}
    out['generated'] = dt.datetime.now().isoformat(timespec='seconds')
    out['window'] = {'from': today.isoformat(), 'days': args.days}
    out['sessions'] = sessions
    (DATA / 'workshops.json').write_text(json.dumps(out, indent=1, ensure_ascii=False) + '\n')

    two_weeks = (max(today, dt.date.fromisoformat(seed.get('launch', {}).get('first_public_sessions', today.isoformat())))
                 + dt.timedelta(days=13)).isoformat()
    (DATA / 'sessions-preview.md').write_text(preview(sessions, (today + dt.timedelta(days=args.days)).isoformat()))
    pub = [s for s in sessions if s['public']]
    print(f'{len(pub)} public sessions ({len(sessions) - len(pub)} private holds), '
          f'{len(skipped)} skipped by closure rules; preview to {two_weeks} in data/sessions-preview.md')
    for line in skipped:
        print('  skipped:', line)


if __name__ == '__main__':
    main()

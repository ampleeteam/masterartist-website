#!/usr/bin/env python3
"""Rules for the Book & pay online button (scripts/build_site.py book_online_open), checked directly.

David Ng, 29 Dec 2026: art and craft workshops show the button now; baking stays on the WhatsApp form.
Excluded: baking, kids, sold-out, past, unpriced (or price to confirm), non-workshop types, and sessions that
already book on the event page. The button follows booking.book_online_categories, not booking.event_page.
"""
import copy
import datetime as dt
import sys
from pathlib import Path

sys.dont_write_bytecode = True
ROOT = Path(__file__).resolve().parent.parent
sys.path.insert(0, str(ROOT / 'scripts'))
import build_site as b  # noqa: E402

errors = []


def check(cond, msg):
    if not cond:
        errors.append(msg)


pub = {s['id']: s for s in b.PUB}
art = next(s for s in b.PUB if b.book_online_discipline(s) == 'art' and b.consent_kind(s) == 'adult')
craft = next(s for s in b.PUB if b.book_online_discipline(s) == 'craft' and b.consent_kind(s) == 'adult')
baking = [s for s in b.PUB if 'baking' in (b.book_online_discipline(s), b.FORMATS[s['format']].get('discipline'))]

check(b.EVENT_BOOKING.get('event_page') is False, 'booking.event_page should stay false')
check(set(b.EVENT_BOOKING.get('book_online_categories') or []) >= {'art', 'craft'},
      'booking.book_online_categories should list art and craft')
check('baking' not in (b.EVENT_BOOKING.get('book_online_categories') or []),
      'booking.book_online_categories must not list baking')

# Art and craft included.
check(b.book_online_open(art), f"{art['id']}: art session on sale should show Book & pay online")
check(b.book_online_open(craft), f"{craft['id']}: craft session on sale should show Book & pay online")
for s in b.PUB:
    if b.consent_kind(s) == 'adult' and b.book_online_discipline(s) in ('art', 'craft') and s.get('price') \
            and not s.get('confirm') and s.get('seats_left') != 0 and not b.books_on_event_page(s) \
            and s['date'] >= b.kl_today().isoformat():
        check(b.book_online_open(s), f"{s['id']}: art/craft session on sale should show Book & pay online")

# Baking excluded, on every baking date.
check(baking, 'no baking session in PUB to check')
for s in baking:
    check(not b.book_online_open(s), f"{s['id']}: baking session shows Book & pay online")
    check(b.BookOnlineBlock(s) == '', f"{s['id']}: baking session renders the online block")

# Baking stays off even if someone adds it to the category list.
saved = b.EVENT_BOOKING.get('book_online_categories')
try:
    b.EVENT_BOOKING['book_online_categories'] = ['art', 'craft', 'baking']
    for s in baking:
        check(not b.book_online_open(s), f"{s['id']}: baking shows the button when listed in book_online_categories")
    # Empty list switches the button off for art and craft too.
    b.EVENT_BOOKING['book_online_categories'] = []
    check(not b.book_online_open(art) and not b.book_online_open(craft),
          'empty book_online_categories should hide the button')
finally:
    if saved is None:
        b.EVENT_BOOKING.pop('book_online_categories', None)
    else:
        b.EVENT_BOOKING['book_online_categories'] = saved

# Kids excluded (they keep the WhatsApp form until the event page collects their consents).
kid = copy.deepcopy(craft)
kid['format'] = 'kids-slime'
if 'kids-slime' in b.FORMATS:
    check(not b.book_online_open(kid), 'kids session shows Book & pay online')

# Sold-out excluded.
sold = copy.deepcopy(art)
sold['seats_left'] = 0
check(not b.book_online_open(sold), f"{art['id']}: sold-out session shows Book & pay online")

# Unpriced and price-to-confirm excluded.
for price in (None, 0):
    unp = copy.deepcopy(art)
    unp['price'] = price
    check(not b.book_online_open(unp), f"{art['id']}: unpriced session (price={price!r}) shows Book & pay online")
conf = copy.deepcopy(art)
conf['confirm'] = True
check(not b.book_online_open(conf), f"{art['id']}: price-to-confirm session shows Book & pay online")

# Past excluded: move "today" past the session date.
real_today = b.kl_today
try:
    after = dt.date.fromisoformat(art['date']) + dt.timedelta(days=1)
    b.kl_today = lambda now=None: after
    check(not b.book_online_open(art), f"{art['id']}: past session shows Book & pay online")
finally:
    b.kl_today = real_today

# A session that already books on the event page keeps its own button, not this one.
ev = copy.deepcopy(art)
ev['event_page'] = True
check(b.books_on_event_page(ev) and not b.book_online_open(ev),
      f"{art['id']}: session booking on the event page also shows Book & pay online")

# Non-workshop types excluded.
course = copy.deepcopy(art)
course['type'] = 'course'
check(not b.book_online_open(course), 'course session shows Book & pay online')

# A session with no /book/ page is not linked.
nobook = copy.deepcopy(art)
nobook['id'] = 'no-such-session-2099-01-01-1000'
check(nobook['id'] not in pub and not b.book_online_open(nobook), 'session without a /book/ page shows the button')

if errors:
    print('\n'.join(errors))
    sys.exit(1)
print(f'book online rules: art and craft on, {len(baking)} baking sessions off, sold-out/past/unpriced/event-page/kids off')

#!/usr/bin/env python3
"""Wait out a scheduled roll that GitHub starts just before midnight in Kuala Lumpur.

On 16 Dec 2026 the 00:05 KL schedule started at 23:59:17 KL on 15 Dec. The build
correctly used the KL date, which was still 15 Dec, so 15 Dec sessions stayed on
/workshops/, in the meta descriptions and in sitemap.xml until the next run.
If the KL clock is within WINDOW_MINUTES before midnight, sleep until just after
midnight so the build drops the day that has ended. Otherwise return at once.
"""
import datetime as dt
import sys
import time
from zoneinfo import ZoneInfo

KL = ZoneInfo('Asia/Kuala_Lumpur')
WINDOW_MINUTES = 30
GRACE_SECONDS = 20


def seconds_to_wait(now):
    """Seconds to sleep before building, for an aware datetime `now`."""
    now = now.astimezone(KL)
    midnight = dt.datetime.combine(now.date() + dt.timedelta(days=1), dt.time(0), KL)
    left = (midnight - now).total_seconds()
    if 0 < left <= WINDOW_MINUTES * 60:
        return left + GRACE_SECONDS
    return 0


def main():
    now = dt.datetime.now(KL)
    wait = seconds_to_wait(now)
    if wait:
        print('Started %s KL, before midnight; waiting %.0fs for the new KL date'
              % (now.strftime('%Y-%m-%d %H:%M:%S'), wait))
        time.sleep(wait)
    print('KL date for this build: %s' % dt.datetime.now(KL).strftime('%Y-%m-%d %H:%M:%S'))
    return 0


if __name__ == '__main__':
    sys.exit(main())

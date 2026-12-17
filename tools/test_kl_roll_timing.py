"""The nightly roll must not build with yesterday's Kuala Lumpur date when GitHub starts it early."""
import datetime as dt
import sys
from pathlib import Path
from zoneinfo import ZoneInfo

sys.path.insert(0, str(Path(__file__).resolve().parents[1] / 'scripts'))
from wait_for_kl_date import seconds_to_wait  # noqa: E402

KL = ZoneInfo('Asia/Kuala_Lumpur')
UTC = dt.timezone.utc


def kl(y, mo, d, h, mi, s=0):
    return dt.datetime(y, mo, d, h, mi, s, tzinfo=KL)


def test_early_start_waits_past_midnight():
    # the 16 Dec 2026 run: 15:59:17 UTC = 23:59:17 KL on 15 Dec
    now = dt.datetime(2026, 12, 15, 15, 59, 17, tzinfo=UTC)
    wait = seconds_to_wait(now)
    assert wait > 0
    assert (now + dt.timedelta(seconds=wait)).astimezone(KL).date() == dt.date(2026, 12, 16)


def test_after_midnight_and_daytime_do_not_wait():
    assert seconds_to_wait(kl(2026, 12, 16, 0, 5)) == 0
    assert seconds_to_wait(kl(2026, 12, 16, 6, 5)) == 0
    assert seconds_to_wait(kl(2026, 12, 15, 22, 26)) == 0
    assert seconds_to_wait(kl(2026, 12, 15, 23, 29)) == 0


if __name__ == '__main__':
    test_early_start_waits_past_midnight()
    test_after_midnight_and_daytime_do_not_wait()
    print('ok')

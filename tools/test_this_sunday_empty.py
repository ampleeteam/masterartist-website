#!/usr/bin/env python3
"""/this-sunday/ with no Sunday date left on the calendar (e.g. from Mon 21 Dec 2026 until January is set).

Builds a temp copy of the site with every public Sunday date removed from data/workshops.json and checks the page:
the build does not crash, the heading is "This Sunday" with no dangling comma, it does not claim "This Sunday is
full", it says no Sunday dates are open yet, and the WhatsApp message asks for the next date (no "this Sunday, .").
Run: python3 tools/test_this_sunday_empty.py
"""
import json
import pathlib
import re
import shutil
import subprocess
import sys
import tempfile

ROOT = pathlib.Path(__file__).resolve().parent.parent
LEDE = 'No Sunday workshop dates are open yet. New dates are coming soon.'
WA_MSG = "Hi, what&#x27;s the next workshop date?"


def main():
    errors = []
    with tempfile.TemporaryDirectory() as tmp:
        site = pathlib.Path(tmp) / 'site'
        shutil.copytree(ROOT, site, ignore=shutil.ignore_patterns('.git', '__pycache__', 'private'))
        wpath = site / 'data' / 'workshops.json'
        ws = json.loads(wpath.read_text())
        ws['sessions'] = [s for s in ws['sessions'] if not (s.get('public') and s.get('day') == 'Sun')]
        wpath.write_text(json.dumps(ws, indent=2))
        run = subprocess.run([sys.executable, '-B', 'scripts/build_site.py'], cwd=site, capture_output=True, text=True)
        if run.returncode:
            print('build crashed with no Sunday date:\n' + run.stderr[-2000:])
            return 1
        page = (site / 'this-sunday' / 'index.html').read_text()
        h1 = re.search(r'<h1[^>]*>(.*?)</h1>', page, re.S)
        if not h1 or re.sub(r'<[^>]+>', '', h1.group(1)).strip() != 'This Sunday':
            errors.append(f'heading is {h1.group(1) if h1 else None!r}, wanted "This Sunday"')
        if 'This Sunday is full' in page:
            errors.append('still says "This Sunday is full" with no Sunday date')
        if LEDE not in page:
            errors.append('no "No Sunday workshop dates are open yet" lede')
        if WA_MSG not in page:
            errors.append('WhatsApp message does not ask for the next workshop date')
        if 'this Sunday, .' in page:
            errors.append('WhatsApp message still names an empty date')
        if re.search(r'"@type":\s*"Event"', page):
            errors.append('Event markup with no Sunday date')
    if errors:
        print('/this-sunday/ empty-state checks failed:')
        for x in errors:
            print(' - ' + x)
        return 1
    print('/this-sunday/ with no Sunday date: OK')
    return 0


if __name__ == '__main__':
    sys.exit(main())

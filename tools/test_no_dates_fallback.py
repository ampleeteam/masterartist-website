#!/usr/bin/env python3
"""What the site shows once no workshop date is left (e.g. after the last December date, before January is set).

Builds a copy of the site in a temp folder with every public workshop date removed from data/workshops.json,
then checks /, /workshops/, every workshop type page and /this-sunday/: the build does not crash, no page shows
an empty list or a dangling "This Sunday," heading, each says new dates are coming soon with WhatsApp, points to
team days, birthdays and weekly classes, and none carries Event markup.
Run: python3 tools/test_no_dates_fallback.py
"""
import json
import pathlib
import re
import shutil
import subprocess
import sys
import tempfile

ROOT = pathlib.Path(__file__).resolve().parent.parent
COMING_SOON = 'New dates are coming soon. Message us on WhatsApp and we will send you the next date first.'
WA = 'wa.me/60102779426'


def main():
    errors = []
    with tempfile.TemporaryDirectory() as tmp:
        site = pathlib.Path(tmp) / 'site'
        shutil.copytree(ROOT, site, ignore=shutil.ignore_patterns('.git', '__pycache__', 'private'))
        wpath = site / 'data' / 'workshops.json'
        ws = json.loads(wpath.read_text())
        ws['sessions'] = [s for s in ws['sessions'] if not s.get('public') or s.get('type') == 'course']
        wpath.write_text(json.dumps(ws, indent=2))
        run = subprocess.run([sys.executable, '-B', 'scripts/build_site.py'], cwd=site, capture_output=True, text=True)
        if run.returncode:
            print('build crashed with no dates:\n' + run.stderr[-2000:])
            return 1
        sched = json.loads((site / 'data' / 'workshops.json').read_text())
        formats = [f['id'] for f in sched['formats'] if f.get('type') != 'course' and f.get('status') != 'paused']
        pages = ['index.html', 'workshops/index.html', 'this-sunday/index.html', 'workshops/painting/index.html']
        pages += [f'workshops/{fid}/index.html' for fid in formats]
        for rel in pages:
            path = site / rel
            if not path.exists():
                continue
            html = path.read_text()
            if 'location.replace(' in html[:2000]:
                continue   # a redirect stub, not a page
            if rel == 'this-sunday/index.html':
                # The hero already says new dates are coming soon; the block below asks for WhatsApp only.
                if html.count('New dates are coming soon') != 1:
                    errors.append(f'{rel}: says "New dates are coming soon" {html.count("New dates are coming soon")} times, wanted once')
                if COMING_SOON.split('. ', 1)[1] not in html:
                    errors.append(f'{rel}: no WhatsApp ask for the next date')
            elif COMING_SOON not in html:
                errors.append(f'{rel}: no "coming soon" sentence')
            if WA not in html:
                errors.append(f'{rel}: no WhatsApp link')
            m = re.search(r'<p class="small anytime">(.*?)</p>', html, re.S)
            if not m:
                errors.append(f'{rel}: no line pointing to team days, birthdays and classes')
            else:
                for href in ('/groups/', '/birthdays/', '/classes/'):
                    if f'href="{href}"' not in m.group(1):
                        errors.append(f'{rel}: any-time line does not link {href}')
                if not re.search(r'RM\d+ a person, minimum \d+', m.group(1)):
                    errors.append(f'{rel}: any-time line lost the team day price')
            if re.search(r'"@type":\s*"Event"', html):
                errors.append(f'{rel}: Event markup with no dates')
            for bad in ('This Sunday is full', 'Choose a date below', 'up shortly', '<em></em>',
                        'The dates above are the next ones'):
                if bad in html:
                    errors.append(f'{rel}: still says {bad!r}')
            low = html.lower()
            for word in ('vegan', 'plant-based', 'cheaper than', 'hrdc', 'book online'):
                if word in re.sub(r'<script.*?<\/script>', '', low, flags=re.S) and word not in (ROOT / rel).read_text().lower():
                    errors.append(f'{rel}: new copy contains {word!r}')
        sunday = (site / 'this-sunday' / 'index.html').read_text()
        if 'This Sunday, <em>' in sunday:
            errors.append('this-sunday: heading still names a date')
    if errors:
        print('no-dates fallback checks failed:')
        for x in errors:
            print(' - ' + x)
        return 1
    print(f'no-dates fallback: OK ({len(pages)} pages checked)')
    return 0


if __name__ == '__main__':
    sys.exit(main())

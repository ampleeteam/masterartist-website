#!/usr/bin/env python3
"""/community/ sends visitors to the Master Artist WhatsApp Community invite.

The URL is the button link in the Meta WhatsApp templates, so community/index.html must exist
(GitHub Pages serves it as HTTP 200), redirect to the exact invite URL, stay noindex, stay out
of the sitemap, and be written by scripts/build_site.py so a build or session roll keeps it.
Run: python3 tools/test_community_redirect.py
"""
import pathlib
import re
import sys

ROOT = pathlib.Path(__file__).resolve().parent.parent
TARGET = 'https://chat.whatsapp.com/CNH1KEx0PYJAnkZBb0hUHF?mode=gi_t'


def main():
    errors = []
    stub = ROOT / 'community' / 'index.html'
    html = stub.read_text() if stub.is_file() else ''
    if not html:
        print('missing community/index.html')
        sys.exit(1)
    if f'<meta http-equiv="refresh" content="0; url={TARGET}">' not in html:
        errors.append(f'community/index.html should meta-refresh to {TARGET}')
    if f'location.replace("{TARGET}");' not in html:
        errors.append(f'community/index.html should location.replace to {TARGET}')
    if 'location.search' in html or 'location.hash' in html:
        errors.append('community/index.html should use the exact invite URL, without the visitor query or hash')
    if f'<a href="{TARGET}">Join the Master Artist WhatsApp Community</a>' not in html:
        errors.append('community/index.html needs the visible "Join the Master Artist WhatsApp Community" link')
    if not re.search(r'<meta name="robots" content="noindex[",]', html):
        errors.append('community/index.html should be noindex')
    if not re.search(r'<title>[^<]+</title>', html):
        errors.append('community/index.html needs a title')
    if 'masterartist.co/community/' in (ROOT / 'sitemap.xml').read_text():
        errors.append('sitemap should not list /community/')
    build = (ROOT / 'scripts' / 'build_site.py').read_text()
    if f"'community/index.html': ('{TARGET}'" not in build:
        errors.append('scripts/build_site.py EXTERNAL_REDIRECTS should write community/index.html')
    if errors:
        print('\n'.join(errors))
        sys.exit(1)
    print('community redirect checks passed')


if __name__ == '__main__':
    main()

#!/usr/bin/env python3
"""Unit tests for drop_past_dated_sessions (no network, no site rebuild)."""
import datetime as dt
import sys
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parent))
import build_blog

def entry(path):
    return (
        f'\n  <url>\n    <loc>https://masterartist.co{path}</loc>\n'
        f'    <lastmod>2026-12-01</lastmod>\n    <changefreq>weekly</changefreq>\n'
        f'    <priority>0.6</priority>\n  </url>'
    )

def test_drops_yesterday_keeps_today_and_hubs():
    xml = (
        '<?xml version="1.0" encoding="UTF-8"?>\n'
        '<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">'
        + entry('/workshops/watercolour-botanicals/')
        + entry('/workshops/watercolour-botanicals/2026-12-01/')
        + entry('/workshops/glow-canvas/2026-12-01/')
        + entry('/workshops/acrylic-canvas/2026-12-02/')
        + entry('/blog/art-workshop-kl/')
        + '\n</urlset>\n'
    )
    out = build_blog.drop_past_dated_sessions(xml, today=dt.date(2026, 12, 2))
    assert '/workshops/watercolour-botanicals/2026-12-01/' not in out, out
    assert '/workshops/glow-canvas/2026-12-01/' not in out, out
    assert '/workshops/acrylic-canvas/2026-12-02/' in out, out
    assert '/workshops/watercolour-botanicals/</loc>' in out, out
    assert '/blog/art-workshop-kl/' in out, out

def test_keeps_date_on_that_calendar_day():
    xml = '<?xml version="1.0"?>\n<urlset>' + entry('/workshops/glow-canvas/2026-12-01/') + '\n</urlset>\n'
    out = build_blog.drop_past_dated_sessions(xml, today=dt.date(2026, 12, 1))
    assert '/workshops/glow-canvas/2026-12-01/' in out

if __name__ == '__main__':
    test_drops_yesterday_keeps_today_and_hubs()
    test_keeps_date_on_that_calendar_day()
    print('sitemap past-date tests passed')

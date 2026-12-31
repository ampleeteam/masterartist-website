#!/usr/bin/env python3
"""Builds a static HTML page for every published blog post.

Reads published posts from the Supabase view `blog_public`, writes
blog/<slug>/index.html (so the URL is /blog/<slug>/) using post.html as the
page template, writes the index at blog/index.html, and adds both to sitemap.xml.
Search engines and AI crawlers can then read each post without running
JavaScript. Run from the repository root:  python3 tools/build_blog.py
"""
import datetime as dt, html, json, pathlib, re, subprocess, sys, urllib.request
from zoneinfo import ZoneInfo

ROOT = pathlib.Path(__file__).resolve().parent.parent
sys.path.insert(0, str(pathlib.Path(__file__).resolve().parent))
import this_week_blog  # noqa: E402
SITE = 'https://masterartist.co'
API = 'https://fudaosneozobacdalncv.supabase.co/rest/v1/blog_public'
# Public, read-only key (same one the website uses)
ANON = 'eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9.eyJpc3MiOiJzdXBhYmFzZSIsInJlZiI6ImZ1ZGFvc25lb3pvYmFjZGFsbmN2Iiwicm9sZSI6ImFub24iLCJpYXQiOjE3ODY4OTIwNDUsImV4cCI6MjEwMjQ2ODA0NX0.0PKbkncE8goPg-iJlAUacNUa3MjWJSj1ZLeqTpkqPZ0'

try:
    import bleach
except ImportError:
    sys.exit('Install bleach first:  pip install bleach')

ALLOWED_TAGS = ['p', 'br', 'h2', 'h3', 'h4', 'ul', 'ol', 'li', 'strong', 'b', 'em', 'i', 'a', 'blockquote',
                'img', 'figure', 'figcaption', 'table', 'thead', 'tbody', 'tr', 'th', 'td', 'hr', 'code', 'pre']
ALLOWED_ATTRS = {'a': ['href', 'title', 'rel', 'target'], 'img': ['src', 'alt', 'width', 'height', 'loading'],
                 'th': ['scope'], 'td': ['colspan', 'rowspan']}

# Stored posts sometimes call the baking "plant-based". The database is left as it is;
# this only changes the HTML we write. Longer phrases first, so a leftover adjective
# does not turn "plant-based restaurant" into "baking restaurant".
def _baker(match):
    """'vegan baker' -> 'baker', keeping a capital when the phrase itself is capitalised."""
    return 'Baker' if match.group(0)[:1].isupper() else 'baker'


SCRUB_RULES = [
    (re.compile(r'vegan baker', re.I), _baker),
    (re.compile(r'vegan-friendly', re.I), ''),
    (re.compile(r'\bvegan\b', re.I), ''),
    (re.compile(r'plant-based%20', re.I), ''),
    (re.compile(r'Plant-based Baking Course'), 'Baking Course'),
    (re.compile(r'Plant-based Bake Lab'), 'Bake Lab'),
    (re.compile(r'Plant-based mini pizzas'), 'Mini pizzas'),
    (re.compile(r'Plant-based cooking class'), 'Baking class'),
    (re.compile(r'Plant-based gingerbread'), 'Gingerbread'),
    (re.compile(r'plant-based restaurants', re.I), 'restaurants'),
    (re.compile(r'plant-based restaurant', re.I), 'restaurant'),
    (re.compile(r'plant-based expertise', re.I), 'experience'),
    (re.compile(r'it is plant-based without any substitutions at all', re.I), 'it needs no substitutions at all'),
    (re.compile(r'plant-based cooking class', re.I), 'baking class'),
    (re.compile(r'plant-based baking course', re.I), 'baking course'),
    (re.compile(r'plant-based bake lab', re.I), 'bake lab'),
    (re.compile(r'plant-based mini pizzas', re.I), 'mini pizzas'),
    (re.compile(r'plant-based gingerbread', re.I), 'gingerbread'),
    (re.compile(r'plant-based swaps', re.I), 'swaps'),
    (re.compile(r'laminating and swaps'), 'laminating, and swaps'),
    (re.compile(r'are plant-based,', re.I), 'are'),
    (re.compile(r'plant-based bake', re.I), 'bake'),
    (re.compile(r'\bplant[-\s]based\b', re.I), ''),
]



# Pair-price promises are no longer offered (CD-20261231-02). Stored blog posts in Supabase may still
# contain them; rewrite the published HTML only. Sibling discounts and holiday surcharges stay.
PAIR_SEAT_TEXT = "Each person books their own seat at the price shown on that date."
PAIR_SCRUB_RULES = [
    (re.compile(r'Book a pair seat and you both get 10% off\.'), PAIR_SEAT_TEXT),
    (re.compile(r'Two of you get 10% off(?:, for example RM[\d,]+ for two on acrylic)?\.'), PAIR_SEAT_TEXT),
    # Inline price lists: drop only the pair amount and keep the existing price for one person.
    (re.compile(r'(RM[\d,]+ a person), (?:or )?RM[\d,]+ for two\.'), r'\1.'),
    (re.compile(r'( is RM[\d,]+), or RM[\d,]+ for (?:a pair|two)\.'), r'\1 a person.'),
    (re.compile(r'(RM[\d,]+), or RM[\d,]+ for 2 pax'), r'\1'),
    (re.compile(r' \(RM[\d,]+ for 2 pax\)'), ''),
]


def scrub(value):
    """Drop the banned baking wording. Does not write anything back to Supabase."""
    if not isinstance(value, str) or not value:
        return value
    text = value
    for pattern, repl in PAIR_SCRUB_RULES + SCRUB_RULES:
        text = pattern.sub(repl, text)
    # Only runs that follow a character, so a whole-file pass does not flatten line indents.
    text = re.sub(r'(?<=\S) {2,}', ' ', text)
    text = re.sub(r' +([,.;:])', r'\1', text)
    text = re.sub(r'\( +', '(', text)
    return text


def scrub_post(post):
    out = dict(post)
    for key in ('title', 'excerpt', 'seo_description', 'body_html', 'cover_alt', 'author'):
        if key in out and isinstance(out[key], str):
            out[key] = scrub(out[key])
    return out


def faq_items(body):
    """Questions and answers under the visible 'Frequently asked questions' heading.

    The FAQPage JSON-LD is built from this, so the schema text is the paragraph text.
    """
    match = re.search(r'<h2>Frequently asked questions</h2>(.*)', body or '', re.S)
    if not match:
        return []
    section = re.split(r'<h2\b', match.group(1), maxsplit=1)[0]
    items = []
    for question, answer in re.findall(r'<h3>(.*?)</h3>\s*<p>(.*?)</p>', section, re.S):
        q = html.unescape(re.sub(r'\s+', ' ', re.sub(r'<[^>]+>', '', question))).strip()
        a = html.unescape(re.sub(r'\s+', ' ', re.sub(r'<[^>]+>', '', answer))).strip()
        if q and a:
            items.append((q, a))
    return items


def mentions_banned(post):
    blob = ' '.join(str(post.get(key) or '') for key in ('title', 'excerpt', 'seo_description', 'body_html', 'cover_alt', 'author'))
    return bool(re.search(r'plant[-\s]based|\bvegan\b', blob, re.I))


def esc(s):
    return html.escape(str(s or ''), quote=True)


def natural_prefixes(title):
    """Clauses of a title, longest first, not including the title itself."""
    found = []
    for sep in (': ', ', ', ' — ', ' – '):
        start = 0
        while True:
            i = title.find(sep, start)
            if i == -1:
                break
            text = title[:i].strip(' :—–,')
            if text and text != title and text not in found:
                found.append(text)
            start = i + len(sep)
    found.sort(key=len, reverse=True)
    return found


def document_title(title, limit=60):
    """The <title> for a post. Keeps the article title, and the brand when it still fits."""
    suffix = ' — Master Artist'
    title = ' '.join(str(title or '').split())
    if len(title) + len(suffix) <= limit:
        result = title + suffix
    elif len(title) <= limit:
        result = title
    else:
        result = ''
        prefixes = natural_prefixes(title)
        for prefix in prefixes:
            if len(prefix) + len(suffix) <= limit:
                result = prefix + suffix
                break
        if not result:
            for prefix in prefixes:
                if len(prefix) <= limit:
                    result = prefix
                    break
        if not result:
            cut = title[:limit].rstrip()
            if ' ' in cut:
                cut = cut.rsplit(' ', 1)[0]
            result = cut.rstrip(' :—–,')
    if len(result) > limit:
        raise SystemExit(f'blog title is {len(result)} characters: {result}')
    return result


def fetch_posts():
    url = API + '?select=*&order=published_at.desc'
    req = urllib.request.Request(url, headers={'apikey': ANON, 'Authorization': 'Bearer ' + ANON})
    try:
        with urllib.request.urlopen(req, timeout=30) as r:
            return json.load(r)
    except urllib.error.HTTPError as e:
        if e.code == 404:          # blog_public not created yet (supabase/blog.sql not run)
            print('blog_public view not found — no posts to build')
            return []
        raise


def fmt_date(iso):
    if not iso:
        return ''
    y, m, d = iso[:10].split('-')
    months = 'Jan Feb Mar Apr May Jun Jul Aug Sep Oct Nov Dec'.split()
    return f'{int(d)} {months[int(m) - 1]} {y}'


def abs_url(u):
    if not u:
        return ''
    return u if re.match(r'^https?://', u) else SITE + '/' + u.lstrip('/')


# Old stub filenames, and where each one now goes. visit.html lands on the
# visit section of /about/. Other old hashes (#piano, #vocal, #trial) are dropped.
LEGACY_STUBS = {
    'art': '/classes/',
    'gallery': '/showcase/',
    'media': '/classes/teen-photo-video/',
    'music': '/classes/voice/',
    'orchestra': '/classes/voice/',
    'pricing': '/prices/',
    'visit': '/about/#visit',
}


def rewrite_shadow_hrefs(doc):
    """Point links at the directory URL. The .html stubs that used to shadow those directories are not written."""
    doc = re.sub(
        r'(https://masterartist\.co)?/(workshops|about|privacy|terms|blog)\.html\b',
        lambda m: f'{m.group(1) or ""}/{m.group(2)}/',
        doc)
    return re.sub(
        r'(https://masterartist\.co)?(/blog/[a-z0-9]+(?:-[a-z0-9]+)*)\.html\b',
        lambda m: f'{m.group(1) or ""}{m.group(2)}/',
        doc)


def retarget_past_session_links(doc, today=None):
    """Point links to past dated session pages at the format page.

    Those dated URLs are redirect stubs once the day has passed (see
    build_site.past_session), so an internal link to one is a link to a redirect.
    Same cut-off as drop_past_dated_sessions: the URL date is before today in KL.
    """
    if today is None:
        today = kl_today()

    def fix(m):
        try:
            day = dt.date.fromisoformat(m.group(3))
        except ValueError:
            return m.group(0)
        return f'{m.group(1) or ""}/workshops/{m.group(2)}/' if day < today else m.group(0)

    return re.sub(r'(https://masterartist\.co)?/workshops/([a-z0-9-]+)/(\d{4}-\d{2}-\d{2})/', fix, doc)


def rewrite_legacy_hrefs(doc):
    """Clean destinations for the Moved stubs, and the retired 25 Nov session.

    Stored posts in Supabase still use some of the old hrefs. This only changes
    the HTML we write. Nothing is written back to the database.
    """
    doc = rewrite_shadow_hrefs(doc)
    doc = doc.replace('/workshops/textured-canvas/2026-11-25/', '/workshops/textured-canvas/')
    doc = retarget_past_session_links(doc)

    def stub(m):
        dest = LEGACY_STUBS[m.group(2)]
        origin = m.group(1) or ''
        # Old in-page hashes (#piano, #vocal, #trial) belong to the retired files.
        return origin + dest

    return re.sub(
        r'(https://masterartist\.co)?/(art|gallery|media|music|orchestra|pricing|visit)\.html(#[A-Za-z0-9_-]*)?',
        stub,
        doc)



def image_size(url):
    """(width, height) of a JPEG, PNG, GIF or WebP in the repo, or None. Stdlib only."""
    if not url:
        return None
    rel = url[len(SITE):] if url.startswith(SITE) else url
    if re.match(r'^https?://', rel):
        return None
    path = ROOT / rel.lstrip('/').split('?')[0]
    if not path.is_file():
        return None
    d = path.read_bytes()
    try:
        if d[:8] == b'\x89PNG\r\n\x1a\n':
            return int.from_bytes(d[16:20], 'big'), int.from_bytes(d[20:24], 'big')
        if d[:6] in (b'GIF87a', b'GIF89a'):
            return int.from_bytes(d[6:8], 'little'), int.from_bytes(d[8:10], 'little')
        if d[:4] == b'RIFF' and d[8:12] == b'WEBP':
            chunk = d[12:16]
            if chunk == b'VP8X':
                return 1 + int.from_bytes(d[24:27], 'little'), 1 + int.from_bytes(d[27:30], 'little')
            if chunk == b'VP8 ':
                return int.from_bytes(d[26:28], 'little') & 0x3FFF, int.from_bytes(d[28:30], 'little') & 0x3FFF
            if chunk == b'VP8L':
                bits = int.from_bytes(d[21:25], 'little')
                return (bits & 0x3FFF) + 1, ((bits >> 14) & 0x3FFF) + 1
            return None
        if d[:2] == b'\xff\xd8':
            i = 2
            while i + 9 < len(d):
                if d[i] != 0xFF:
                    i += 1
                    continue
                marker = d[i + 1]
                if marker in (0xD8, 0x01) or 0xD0 <= marker <= 0xD7 or marker == 0xFF:
                    i += 1 if marker == 0xFF else 2
                    continue
                length = int.from_bytes(d[i + 2:i + 4], 'big')
                if marker in (0xC0, 0xC1, 0xC2, 0xC3, 0xC5, 0xC6, 0xC7, 0xC9, 0xCA, 0xCB, 0xCD, 0xCE, 0xCF):
                    return int.from_bytes(d[i + 7:i + 9], 'big'), int.from_bytes(d[i + 5:i + 7], 'big')
                i += 2 + length
    except (IndexError, ValueError):
        return None
    return None


def size_attrs(url):
    """' width="W" height="H"' so the browser keeps the space before the image loads."""
    size = image_size(url)
    return f' width="{size[0]}" height="{size[1]}"' if size else ''


def add_body_image_sizes(body):
    """Add width and height to body <img> tags that lack them."""
    def fix(m):
        tag = m.group(0)
        if re.search(r'\swidth=', tag) and re.search(r'\sheight=', tag):
            return tag
        src = re.search(r'\ssrc="([^"]+)"', tag)
        attrs = size_attrs(html.unescape(src.group(1))) if src else ''
        if not attrs:
            return tag
        attrs = ' '.join(a for a in attrs.split() if a.split('=')[0] not in re.findall(r'\s(width|height)=', tag))
        return tag[:-1].rstrip('/').rstrip() + ' ' + attrs + (' />' if tag.endswith('/>') else '>')
    return re.sub(r'<img\b[^>]*>', fix, body or '')

def card(p):
    cover = (f'<img class="cover" src="{esc(abs_url(p.get("cover_image")))}" alt="{esc(p.get("cover_alt"))}"{size_attrs(p.get("cover_image"))} loading="lazy">'
             if p.get('cover_image') else '<div class="cover ph"><img src="/logo.svg" alt=""></div>')
    tag = f' · {esc(p["tags"][0])}' if p.get('tags') else ''
    return (f'<a class="post-card" href="/blog/{esc(p["slug"])}/">{cover}<div class="meta">{fmt_date(p.get("published_at"))}{tag}</div>'
            f'<h3>{esc(p["title"])}</h3><p>{esc(p.get("excerpt"))}</p><span class="more">Read article</span></a>')


def build(template, p, others):
    slug, title = p['slug'], p['title']
    url = f'{SITE}/blog/{slug}/'
    desc = p.get('seo_description') or p.get('excerpt') or ''
    body = bleach.clean(p.get('body_html') or '', tags=ALLOWED_TAGS, attributes=ALLOWED_ATTRS,
                        protocols=['http', 'https', 'mailto', 'tel'], strip=True)
    body = add_body_image_sizes(body)
    # External links open in a new tab. Collapse a repeated target/rel pair first:
    # an earlier build (or the source HTML) may already include one, and adding
    # it again produces duplicate attributes, which is invalid HTML.
    body = re.sub(
        r'(<a\b[^>]*?href="https?://(?!masterartist\.co)[^"]*")(?:\s+target="_blank"\s+rel="noopener")+',
        r'\1 target="_blank" rel="noopener"',
        body,
    )
    body = re.sub(
        r'<a (href="https?://(?!masterartist\.co)[^"]*")(?!\s+target=)',
        r'<a \1 target="_blank" rel="noopener"',
        body,
    )
    cover = f'<img loading="lazy" class="cover" src="{esc(abs_url(p.get("cover_image")))}" alt="{esc(p.get("cover_alt"))}"{size_attrs(p.get("cover_image"))}>' if p.get('cover_image') else ''
    meta = ''.join(f'<span>{esc(x)}</span>' for x in [fmt_date(p.get('published_at')), p.get('author') or 'Master Artist', *(p.get('tags') or [])[:3]] if x)
    schema = {
        '@context': 'https://schema.org', '@type': ['Article', 'BlogPosting'], 'headline': title, 'description': desc,
        'datePublished': p.get('published_at'), 'dateModified': p.get('updated_at') or p.get('published_at'),
        'author': {'@type': 'Organization', 'name': p.get('author') or 'Master Artist'},
        'publisher': {'@type': 'Organization', 'name': 'Master Artist', 'logo': {'@type': 'ImageObject', 'url': SITE + '/logo.svg'}},
        'mainEntityOfPage': url, 'keywords': ', '.join(p.get('tags') or [])}
    if p.get('cover_image'):
        schema['image'] = abs_url(p['cover_image'])
    crumbs = {'@context': 'https://schema.org', '@type': 'BreadcrumbList', 'itemListElement': [
        {'@type': 'ListItem', 'position': 1, 'name': 'Home', 'item': SITE + '/'},
        {'@type': 'ListItem', 'position': 2, 'name': 'Blog', 'item': SITE + '/blog/'},
        {'@type': 'ListItem', 'position': 3, 'name': title, 'item': url}]}

    doc = template
    doc = re.sub(r'<title>.*?</title>', f'<title>{esc(document_title(title))}</title>', doc, 1, re.S)
    doc = re.sub(r'<meta name="description" content="[^"]*">', f'<meta name="description" content="{esc(desc)}">', doc, 1)
    doc = re.sub(r'<link rel="canonical" href="[^"]*">', f'<link rel="canonical" href="{url}">', doc, 1)
    doc = re.sub(r'<meta property="og:title" content="[^"]*">', f'<meta property="og:title" content="{esc(title)}">', doc, 1)
    doc = re.sub(r'<meta property="og:description" content="[^"]*">', f'<meta property="og:description" content="{esc(desc)}">', doc, 1)
    doc = re.sub(r'<meta property="og:url" content="[^"]*">', f'<meta property="og:url" content="{url}">', doc, 1)
    doc = re.sub(r'<meta property="og:type" content="[^"]*">', '<meta property="og:type" content="article">', doc, 1)
    doc = re.sub(r'<meta property="og:image:alt" content="[^"]*">', f'<meta property="og:image:alt" content="{esc(p.get("cover_alt") or title)}">', doc, 1)
    doc = re.sub(r'<meta name="twitter:title" content="[^"]*">', f'<meta name="twitter:title" content="{esc(title)}">', doc, 1)
    doc = re.sub(r'<meta name="twitter:description" content="[^"]*">', f'<meta name="twitter:description" content="{esc(desc)}">', doc, 1)
    if p.get('cover_image'):
        img = esc(abs_url(p['cover_image']))
        doc = re.sub(r'<meta property="og:image" content="[^"]*">', f'<meta property="og:image" content="{img}">', doc, 1)
        doc = re.sub(r'<meta name="twitter:image" content="[^"]*">', f'<meta name="twitter:image" content="{img}">', doc, 1)
    # drop the template's own breadcrumb schema, add the article's
    doc = re.sub(r'<script type="application/ld\+json">\s*\{\s*"@context": "https://schema.org",\s*"@type": "BreadcrumbList".*?</script>', '', doc, 1, re.S)
    head_ld = ('<script type="application/ld+json">' + json.dumps(schema, ensure_ascii=False) + '</script>\n'
               '<script type="application/ld+json">' + json.dumps(crumbs, ensure_ascii=False) + '</script>\n')
    if p.get('faq_page'):
        items = faq_items(body)
        if not 3 <= len(items) <= 5:
            sys.exit(f'{slug}: FAQPage needs 3 to 5 questions, found {len(items)}')
        for question, answer in items:
            count = len(re.findall(r"[A-Za-z0-9’']+", answer))
            if not 40 <= count <= 60:
                # A slightly short or long answer is a content note, not a broken page:
                # warn and keep building so one answer cannot stop every blog rebuild.
                print(f'WARNING: {slug}: FAQ answer is {count} words (guide is 40 to 60): {question}',
                      file=sys.stderr)
        faq_schema = {
            '@context': 'https://schema.org', '@type': 'FAQPage',
            'mainEntity': [{
                '@type': 'Question', 'name': question,
                'acceptedAnswer': {'@type': 'Answer', 'text': answer},
            } for question, answer in items]}
        head_ld += '<script type="application/ld+json">' + json.dumps(faq_schema, ensure_ascii=False) + '</script>\n'
    doc = doc.replace('</head>', head_ld + '</head>', 1)
    # content — ids are renamed so site.js doesn't try to load the post again
    doc = doc.replace('<span id="postCrumb">Article</span>', f'<span>{esc(title)}</span>', 1)
    doc = doc.replace('<h1 id="postTitle">Loading…</h1>', f'<h1>{esc(title)}</h1>', 1)
    doc = doc.replace('<div class="post-meta" id="postMeta"></div>', f'<div class="post-meta">{meta}</div>', 1)
    doc = doc.replace('<article class="article" id="post"></article>', f'<article class="article">{cover}<div class="prose">{body}</div></article>', 1)
    more = ''.join(card(o) for o in others[:3])
    doc = doc.replace('<section id="morePosts" class="alt" hidden>', '<section id="morePosts" class="alt"' + ('' if more else ' hidden') + '>', 1)
    doc = doc.replace('<div class="blog-grid" id="moreGrid"></div>', f'<div class="blog-grid">{more}</div>', 1)
    doc = rewrite_legacy_hrefs(doc)
    published = p.get('published_at') or ''
    modified = p.get('updated_at') or published
    if published and 'article:published_time' not in doc:
        doc = doc.replace('</head>', f'<meta property="article:published_time" content="{esc(published)}">\n'
                          f'<meta property="article:modified_time" content="{esc(modified)}">\n</head>', 1)
    # post.html itself is noindex (it is only a JS template); built posts must be indexable
    doc = re.sub(r'<meta name="robots" content="noindex[^"]*">\n?', '', doc, 1)
    # the live loader is only needed by post.html; a built page already has the article
    doc = re.sub(r'<script src="https://cdn\.jsdelivr.net/npm/dompurify[^>]*></script>\s*', '', doc)
    doc = re.sub(r'<script>\(function \(\) \{\s*function scrub\(s\) \{.*?\}\)\(\);</script>\s*', '', doc, count=1, flags=re.S)
    return doc


def kl_today():
    """Calendar date in the studio's timezone."""
    return dt.datetime.now(ZoneInfo('Asia/Kuala_Lumpur')).date()


def drop_past_dated_sessions(xml, today=None):
    """Drop /workshops/<format>/<yyyy-mm-dd>/ sitemap entries whose date is before today in KL time.

    Matches build_site.past_session(): compare the URL date, not the session end time.
    The hourly blog job rewrites sitemap.xml and would otherwise keep yesterday's URLs
    when the nightly session roll has not run.
    """
    if today is None:
        today = kl_today()
    pat = re.compile(
        r'\s*<url>\s*<loc>https://masterartist\.co/workshops/[^/]+/(\d{4}-\d{2}-\d{2})/</loc>.*?</url>',
        re.S,
    )
    def keep(m):
        try:
            day = dt.date.fromisoformat(m.group(1))
        except ValueError:
            return m.group(0)
        return '' if day < today else m.group(0)
    return pat.sub(keep, xml)


def update_sitemap(posts):
    path = ROOT / 'sitemap.xml'
    xml = drop_past_dated_sessions(path.read_text())
    xml = re.sub(r'\s*<url>\s*<loc>https://masterartist\.co/blog(?:\.html|/[^<]*)</loc>.*?</url>', '', xml, flags=re.S)
    today = posts[0].get('updated_at') or posts[0].get('published_at') or '' if posts else ''
    entries = (f'\n  <url>\n    <loc>{SITE}/blog/</loc>\n    <lastmod>{today[:10]}</lastmod>\n'
               f'    <changefreq>daily</changefreq>\n    <priority>0.7</priority>\n  </url>')
    entries += ''.join(f'\n  <url>\n    <loc>{SITE}/blog/{esc(p["slug"])}/</loc>\n    <lastmod>{(p.get("updated_at") or p.get("published_at") or "")[:10]}</lastmod>\n'
                       f'    <changefreq>monthly</changefreq>\n    <priority>0.6</priority>\n  </url>' for p in posts)
    xml = xml.replace('\n</urlset>', entries + '\n</urlset>')
    path.write_text(refresh_page_lastmod(xml))


def refresh_page_lastmod(xml):
    """Sets <lastmod> on the non-blog pages to the date of the last git commit that touched each file."""
    def fix(m):
        block, loc = m.group(0), m.group(1)
        rel = loc[len(SITE) + 1:] or 'index.html'
        if rel.startswith('blog/'):
            return block
        try:
            day = subprocess.run(['git', 'log', '-1', '--format=%cs', '--', rel], cwd=ROOT,
                                 capture_output=True, text=True, timeout=30).stdout.strip()
        except Exception:
            day = ''
        if not day:
            return block
        block = re.sub(r'\s*<lastmod>[^<]*</lastmod>', '', block)
        return block.replace('</loc>', f'</loc>\n    <lastmod>{day}</lastmod>', 1)
    return re.sub(r'<url>\s*<loc>([^<]+)</loc>.*?</url>', fix, xml, flags=re.S)


LOCAL_DIR = ROOT / 'content' / 'blog'


def load_local_posts():
    """Drafts that live in the repo, in the same fields blog_public returns."""
    posts = []
    if not LOCAL_DIR.is_dir():
        return posts
    for path in sorted(LOCAL_DIR.glob('*.json')):
        if path.name == 'manifest.json':
            continue
        post = json.loads(path.read_text())
        if re.fullmatch(r'[a-z0-9]+(-[a-z0-9]+)*', post.get('slug') or ''):
            posts.append(post)
    posts.sort(key=lambda p: p.get('published_at') or '', reverse=True)
    return posts


def write_manifest(posts):
    LOCAL_DIR.mkdir(parents=True, exist_ok=True)
    manifest = [{
        'slug': p['slug'],
        'title': p['title'],
        'excerpt': p.get('excerpt') or '',
        'cover_image': p.get('cover_image') or '',
        'cover_alt': p.get('cover_alt') or '',
        'tags': p.get('tags') or [],
        'published_at': p.get('published_at'),
    } for p in posts]
    (LOCAL_DIR / 'manifest.json').write_text(json.dumps(manifest, ensure_ascii=False, indent=2) + '\n')


def merge_posts(remote, local):
    """Published Supabase rows win on a slug clash; local drafts fill the gaps."""
    by_slug = {}
    for post in remote:
        by_slug[post['slug']] = post
    for post in local:
        by_slug.setdefault(post['slug'], post)
    return sorted(by_slug.values(), key=lambda p: p.get('published_at') or '', reverse=True)


def update_index(posts):
    """Fill the post cards in blog/index.html (the page itself is built by scripts/build_site.py)."""
    index = ROOT / 'blog' / 'index.html'
    doc = index.read_text()
    cards = ''.join(card(p) for p in posts) or '<p>New articles are on the way.</p>'
    new = re.sub(r'<!--posts-->.*?<!--/posts-->', lambda m: f'<!--posts-->{cards}<!--/posts-->', doc, count=1, flags=re.S)
    if new != doc:
        index.write_text(new)


def main():
    template = (ROOT / 'post.html').read_text()
    remote = [p for p in fetch_posts() if re.fullmatch(r'[a-z0-9]+(-[a-z0-9]+)*', p.get('slug') or '')]
    local = load_local_posts()
    # "Creative Workshops KL This Week": fill the current seven days from the session data.
    local = this_week_blog.refresh_posts(local)
    write_manifest(local)
    stored = this_week_blog.refresh_posts(merge_posts(remote, local))
    flagged = [p['slug'] for p in stored if mentions_banned(p)]
    posts = [scrub_post(p) for p in stored]
    out_dir = ROOT / 'blog'
    out_dir.mkdir(exist_ok=True)
    keep_dirs, keep_files = set(), {'index.html'}
    for p in posts:
        dest = out_dir / p['slug'] / 'index.html'
        dest.parent.mkdir(parents=True, exist_ok=True)
        dest.write_text(build(template, p, [o for o in posts if o['slug'] != p['slug']]))
        keep_dirs.add(p['slug'])
    for f in out_dir.glob('*.html'):
        if f.name not in keep_files:
            f.unlink()
    for d in out_dir.iterdir():
        if d.is_dir() and d.name not in keep_dirs:
            for child in d.rglob('*'):
                if child.is_file():
                    child.unlink()
            for child in sorted(d.rglob('*'), reverse=True):
                if child.is_dir():
                    child.rmdir()
            d.rmdir()
    update_index(posts)
    update_sitemap(posts)
    if flagged:
        print('stored text still says plant-based or vegan (not written back): ' + ', '.join(flagged))
    print(f'built {len(posts)} post(s)')


if __name__ == '__main__':
    main()

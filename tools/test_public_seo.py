#!/usr/bin/env python3
"""Checks canonicals, the sitemap, lead SQL, and local blog drafts."""
import json, pathlib, re, sys
from html import unescape

ROOT = pathlib.Path(__file__).resolve().parent.parent
SITE = 'https://masterartist.co'
SKIP = {'admin.html', 'post.html', '404.html'}

def is_redirect(path):
    return 'http-equiv="refresh"' in path.read_text()

def public_pages():
    """Root pages and blog posts, plus the rebuilt folder pages (*/index.html); redirect stubs and the styleguide are skipped."""
    pages = []
    for path in ROOT.rglob('*.html'):
        rel = path.relative_to(ROOT).as_posix()
        if rel.startswith(('node_modules/', 'styleguide/', 'handoff/', 'supabase/', '.')) or path.name in SKIP:
            continue
        if rel.startswith('blog/') or path.parent == ROOT or path.name == 'index.html':
            if not is_redirect(path):
                pages.append(rel)
    return sorted(pages)

def canonical_for(rel):
    if rel == 'index.html':
        return SITE + '/'
    if rel.endswith('/index.html'):
        return SITE + '/' + rel[:-len('index.html')]
    return SITE + '/' + rel

def main():
    errors = []
    sitemap = (ROOT / 'sitemap.xml').read_text()
    robots = (ROOT / 'robots.txt').read_text()
    if 'Sitemap: https://masterartist.co/sitemap.xml' not in robots:
        errors.append('robots.txt does not reference the sitemap')
    pages = public_pages()
    if not pages:
        errors.append('no public pages found')
    for rel in pages:
        text = (ROOT / rel).read_text()
        want = canonical_for(rel)
        noindex = 'name="robots" content="noindex' in text
        if not noindex and f'<link rel="canonical" href="{want}">' not in text:
            errors.append(f'{rel} missing canonical {want}')
        if want not in sitemap and not noindex:   # noindex pages (e.g. /booking/thanks/) stay out
            errors.append(f'sitemap missing {want}')
        if rel != 'index.html' and 'http://masterartist.co' in text and not rel.endswith('/index.html'):
            errors.append(f'{rel} has an http canonical or URL')
    # template and admin stay out of the sitemap
    for blocked in ('/admin.html', '/post.html', '/404.html'):
        if f'<loc>{SITE}{blocked}</loc>' in sitemap:
            errors.append(f'sitemap should not list {blocked}')
    if 'name="robots" content="noindex, follow"' not in (ROOT / 'post.html').read_text():
        errors.append('post.html template should stay noindex')

    sql = (ROOT / 'supabase/migrations/20261016115757_trial_leads.sql').read_text().lower()
    for needle in ('enable row level security', 'force row level security', 'trial_leads_anon_insert', "to anon", "default 'new'"):
        if needle not in sql:
            errors.append(f'migration missing {needle}')
    if re.search(r'grant\s+select\s+on\s+public\.trial_leads\s+to\s+anon', sql):
        errors.append('anon must not be granted select on trial_leads')
    if 'for select' in sql or 'for update' in sql or 'for delete' in sql:
        errors.append('trial_leads policies must be insert-only')

    js = (ROOT / 'site.js').read_text()
    for needle in ('AW-18457946758/YaQtCP7vkp8dEIbVt-FE', 'AW-18457946758/3h9QCIHwkp8dEIbVt-FE', "gtag('event', 'whatsapp_click'", "gtag('event', 'generate_lead'", 'value: 50', "currency: 'MYR'", "Prefer: 'return=minimal'", 'insertTrialLead', 'allowLeadHit', 'trial_leads'):
        if needle not in js:
            errors.append(f'site.js missing {needle}')
    if ".from('trial_leads')" in js or '.select()' in js.split('function insertTrialLead')[1].split('function formNote')[0]:
        errors.append('trial insert must not use supabase-js select/returning')
    if 'PLACEHOLDER_' in js:
        errors.append('site.js still has a placeholder Ads label')
    if 'close_convert_lead' in js.split('function adsLead')[1]:
        errors.append('adsLead still sends close_convert_lead')

    sys.path.insert(0, str(ROOT / 'tools'))
    import build_blog
    local = build_blog.load_local_posts()
    slugs = {p['slug'] for p in local}
    expected = {'art-workshop-kl', 'choosing-piano-or-vocal-lessons-mont-kiara', 'benefits-of-kids-art-classes', 'creative-workshops-kl-this-week', 'team-building-activities-kl', 'christmas-year-end-team-party-ideas-kl', 'birthday-workshop-kl-art-or-baking-party', 'sip-and-paint-kl'}
    if slugs != expected:
        errors.append(f'unexpected local posts: {slugs}')
    merged = build_blog.merge_posts([{'slug': 'remote-only', 'published_at': '2026-01-01'}], local)
    merged_slugs = [p['slug'] for p in merged]
    if 'remote-only' not in merged_slugs or 'choosing-piano-or-vocal-lessons-mont-kiara' not in merged_slugs:
        errors.append('merge_posts dropped a post')
    # a remote row with the same slug wins
    overridden = build_blog.merge_posts(
        [{'slug': 'benefits-of-kids-art-classes', 'published_at': '2026-01-01', 'title': 'Remote'}],
        local,
    )
    winner = next(p for p in overridden if p['slug'] == 'benefits-of-kids-art-classes')
    if winner.get('title') != 'Remote':
        errors.append('remote post should win a slug clash')

    for post in local:
        seo = post.get('seo_description') or ''
        if not 140 <= len(seo) <= 155:
            errors.append(f"{post['slug']} seo_description length {len(seo)}")
        body = re.sub(r'<[^>]+>', ' ', post.get('body_html') or '')
        words = re.findall(r"[A-Za-z0-9’']+", body)
        if not 700 <= len(words) <= 1400:
            errors.append(f"{post['slug']} word count {len(words)}")
        page = ROOT / 'blog' / post['slug'] / 'index.html'
        html = page.read_text()
        if 'noindex' in html:
            errors.append(f'{post["slug"]} should be indexable')
        if f'<link rel="canonical" href="{SITE}/blog/{post["slug"]}/">' not in html:
            errors.append(f'{post["slug"]} canonical missing')
        if '"@type": "Article"' not in html and '"Article"' not in html:
            errors.append(f'{post["slug"]} missing Article JSON-LD')
        if post.get('faq_page'):
            blocks = []
            for raw in re.findall(r'<script type="application/ld\+json">(.*?)</script>', html, re.S):
                blocks.append(json.loads(raw))
            faq = next((b for b in blocks if b.get('@type') == 'FAQPage'), None)
            if not faq:
                errors.append(f'{post["slug"]} missing FAQPage JSON-LD')
            else:
                visible = build_blog.faq_items(re.search(r'<article class="article">.*?</article>', html, re.S).group(0))
                schema_pairs = [(q['name'], q['acceptedAnswer']['text']) for q in faq['mainEntity']]
                if schema_pairs != visible:
                    errors.append(f'{post["slug"]} FAQPage does not match the visible FAQ')
                if not 3 <= len(schema_pairs) <= 5:
                    errors.append(f'{post["slug"]} FAQ count {len(schema_pairs)}')
                for question, answer in schema_pairs:
                    count = len(re.findall(r"[A-Za-z0-9’']+", answer))
                    if not 40 <= count <= 60:
                        errors.append(f'{post["slug"]} FAQ answer length {count}: {question}')

    # every JSON-LD block parses
    for path in [ROOT / r for r in pages]:
        for raw in re.findall(r'<script type="application/ld\+json">(.*?)</script>', path.read_text(), re.S):
            try:
                json.loads(raw)
            except json.JSONDecodeError as exc:
                errors.append(f'{path.name} invalid JSON-LD: {exc}')

    # Course JSON-LD on the 7 class pages: offers on the Course (MYR), a CourseInstance with courseMode Onsite,
    # and a plain ListItem (position and url) per class on /classes/. Prices are the ones the page shows.
    course_prices = {
        'kids-art-younger': [320],
        'kids-art-older': [320],
        'adult-art': [320],
        'teen-photo-video': [300],
        'photo-video-adult': [400],
        'baking-course': [450],
        'voice': [80, 100],
    }
    for slug, prices in course_prices.items():
        rel = f'classes/{slug}/index.html'
        html = (ROOT / rel).read_text()
        blocks = [json.loads(raw) for raw in re.findall(r'<script type="application/ld\+json">(.*?)</script>', html, re.S)]
        courses = [b for b in blocks if b.get('@type') == 'Course']
        if len(courses) != 1:
            errors.append(f'{rel} should have exactly one Course JSON-LD block, found {len(courses)}')
            continue
        course = courses[0]
        offers = course.get('offers')
        offers = offers if isinstance(offers, list) else [offers] if offers else []
        if not offers:
            errors.append(f'{rel} Course missing offers')
        for offer in offers:
            if offer.get('@type') != 'Offer' or offer.get('priceCurrency') != 'MYR' or not offer.get('category'):
                errors.append(f'{rel} offers should be an Offer with category and priceCurrency MYR: {offer}')
        if sorted(o.get('price') for o in offers) != prices:
            errors.append(f'{rel} offer prices {[o.get("price") for o in offers]}, expected {prices}')
        instance = course.get('hasCourseInstance') or {}
        if instance.get('@type') != 'CourseInstance':
            errors.append(f'{rel} missing hasCourseInstance CourseInstance')
        if instance.get('courseMode') != 'Onsite':
            errors.append(f'{rel} CourseInstance courseMode should be Onsite')
        if 'offers' in instance:
            errors.append(f'{rel} offers should sit on the Course, not the CourseInstance')
        provider = course.get('provider') or {}
        if provider.get('name') != 'Master Artist' or provider.get('url') != SITE:
            errors.append(f'{rel} provider should be Master Artist, {SITE}')
        if 'aggregateRating' in course or 'review' in course:
            errors.append(f'{rel} Course must not carry ratings or reviews')
    index_blocks = [json.loads(raw) for raw in re.findall(r'<script type="application/ld\+json">(.*?)</script>', (ROOT / 'classes/index.html').read_text(), re.S)]
    for block in (b for b in index_blocks if b.get('@type') == 'ItemList'):
        for item in block['itemListElement']:
            if item.get('@type') != 'ListItem' or not item.get('position') or not item.get('url') or 'item' in item:
                errors.append(f'classes/ ItemList entry should be a plain ListItem with position and url: {item.get("url")}')

    # Voice lessons page from the 7 Dec SEO brief: kids answer, 5 FAQs, FAQPage and BreadcrumbList.
    voice_rel = 'classes/voice/index.html'
    voice_html = (ROOT / voice_rel).read_text()
    def voice_words(text):
        return len(re.findall(r"[A-Za-z0-9’']+", text or ''))
    v_lead = re.search(r'<p class="lead">(.*?)</p>', voice_html, re.S)
    v_lead_text = unescape(re.sub(r'<[^>]+>', '', v_lead.group(1))) if v_lead else ''
    if not v_lead:
        errors.append(f'{voice_rel} missing answer block under the hero')
    elif not 40 <= voice_words(v_lead_text) <= 60:
        errors.append(f'{voice_rel} answer block is {voice_words(v_lead_text)} words')
    v_faq_html = re.search(r'Questions <em>parents ask</em>.*?</section>', voice_html, re.S)
    v_visible = [(unescape(q), unescape(re.sub(r'<[^>]+>', '', a))) for q, a in
                 re.findall(r'<summary>(.*?)</summary><div><p>(.*?)</p></div>', v_faq_html.group(0) if v_faq_html else '', re.S)]
    if len(v_visible) != 5:
        errors.append(f'{voice_rel} visible FAQ count {len(v_visible)}')
    for q, a in v_visible:
        if not 40 <= voice_words(a) <= 60:
            errors.append(f'{voice_rel} FAQ answer length {voice_words(a)}: {q}')
    v_blocks = [json.loads(raw) for raw in re.findall(r'<script type="application/ld\+json">(.*?)</script>', voice_html, re.S)]
    v_faq = next((b for b in v_blocks if b.get('@type') == 'FAQPage'), None)
    v_crumbs = next((b for b in v_blocks if b.get('@type') == 'BreadcrumbList'), None)
    if not v_faq:
        errors.append(f'{voice_rel} missing FAQPage JSON-LD')
    else:
        v_pairs = [(q.get('name'), (q.get('acceptedAnswer') or {}).get('text')) for q in v_faq.get('mainEntity') or []]
        if v_pairs != v_visible:
            errors.append(f'{voice_rel} FAQPage does not match the visible FAQ')
    if not v_crumbs:
        errors.append(f'{voice_rel} missing BreadcrumbList JSON-LD')
    else:
        v_items = [(i.get('position'), i.get('name'), i.get('item')) for i in v_crumbs.get('itemListElement') or []]
        if v_items != [(1, 'Home', f'{SITE}/'), (2, 'Classes', f'{SITE}/classes/'), (3, 'Music & voice lessons', f'{SITE}/classes/voice/')]:
            errors.append(f'{voice_rel} BreadcrumbList items {v_items}')
    v_title = re.search(r'<title>(.*?)</title>', voice_html)
    v_title_text = unescape(v_title.group(1)) if v_title else ''
    if not v_title_text or len(v_title_text) > 60:
        errors.append(f'{voice_rel} title is {len(v_title_text)} characters: {v_title_text}')
    v_meta = re.search(r'<meta name="description" content="(.*?)">', voice_html)
    v_meta_text = unescape(v_meta.group(1)) if v_meta else ''
    if not v_meta_text or len(v_meta_text) > 155:
        errors.append(f'{voice_rel} meta description is {len(v_meta_text)} characters')
    v_new_copy = (v_lead_text + ' ' + ' '.join(q + ' ' + a for q, a in v_visible)).lower()
    for needle in ('exam', 'grade', 'certificate', 'piano lessons are', 'plant', 'vegan'):
        if needle in v_new_copy:
            errors.append(f'{voice_rel} new copy contains {needle}')

    # FAQ + BreadcrumbList on the three format pages from the 3 Dec SEO brief.
    format_faq_pages = {
        'workshops/acrylic-canvas/index.html': 'Acrylic Canvas',
        'workshops/textured-canvas/index.html': 'Textured & Impasto Canvas',
        'workshops/candle-making/index.html': 'Candle Making',
    }
    def word_count(text):
        return len(re.findall(r"[A-Za-z0-9’']+", text or ''))
    for rel, page_name in format_faq_pages.items():
        html = (ROOT / rel).read_text()
        new_copy = ''
        for block in re.findall(r'<section[^>]*id="(?:about-workshop|faq)"[^>]*>.*?</section>', html, re.S):
            new_copy += ' ' + re.sub(r'<script\b[^>]*>.*?</script>', ' ', block, flags=re.S)
        lowered = new_copy.lower()
        for needle in ('book online', 'academy', 'plant-based', 'cheaper than', 'vegan', 'hrdc'):
            if needle in lowered:
                errors.append(f'{rel} new copy contains {needle}')
        for href in ('/groups/', '/birthdays/'):
            if href not in html:
                errors.append(f'{rel} missing internal link {href}')
        lead = re.search(r'<section[^>]*id="about-workshop"[^>]*>.*?<p class="lead">(.*?)</p>', html, re.S)
        if not lead:
            errors.append(f'{rel} missing answer block under the hero')
        else:
            answer = unescape(re.sub(r'<[^>]+>', '', lead.group(1)))
            count = word_count(answer)
            # 40-60 words (3 Dec brief); up to 65 since the 8 Dec single-pricing sentence (#115) made the
            # acrylic and textured answer blocks 63 words.
            if not 40 <= count <= 65:
                errors.append(f'{rel} answer block is {count} words')
        section = re.search(r'<section[^>]*id="faq"[^>]*>(.*?)</section>', html, re.S)
        if not section:
            errors.append(f'{rel} missing Questions section')
            continue
        prose = re.search(r'<div class="prose">(.*?)</div>', section.group(1), re.S)
        visible = [(unescape(q), unescape(a)) for q, a in re.findall(r'<h3>(.*?)</h3>\s*<p>(.*?)</p>', prose.group(1) if prose else '', re.S)] if prose else []
        blocks = [json.loads(raw) for raw in re.findall(r'<script type="application/ld\+json">(.*?)</script>', html, re.S)]
        faq = next((b for b in blocks if b.get('@type') == 'FAQPage'), None)
        crumbs = next((b for b in blocks if b.get('@type') == 'BreadcrumbList'), None)
        if not faq:
            errors.append(f'{rel} missing FAQPage JSON-LD')
        else:
            if faq.get('@context') != 'https://schema.org':
                errors.append(f'{rel} FAQPage missing schema.org context')
            entities = faq.get('mainEntity') or []
            schema_pairs = []
            for q in entities:
                if q.get('@type') != 'Question' or not q.get('name'):
                    errors.append(f'{rel} FAQPage has a Question missing name or type')
                    continue
                ans = q.get('acceptedAnswer') or {}
                if ans.get('@type') != 'Answer' or 'text' not in ans:
                    errors.append(f'{rel} FAQPage Question missing Answer text')
                    continue
                schema_pairs.append((q['name'], ans['text']))
                count = word_count(ans['text'])
                # 40-60 words (3 Dec brief). Later approved copy moved two answers just outside it: "How do I book?"
                # is 63 words with the single-pricing sentence (#115), and the shared change-of-booking answer
                # (4 Dec, 1585d7f) is 38 words. Both are still checked for real content.
                if not 35 <= count <= 65:
                    errors.append(f'{rel} FAQ answer length {count}: {q["name"]}')
            if schema_pairs != visible:
                errors.append(f'{rel} FAQPage does not match the visible FAQ')
            if len(schema_pairs) != 4:
                errors.append(f'{rel} FAQ count {len(schema_pairs)}')
        if not crumbs:
            errors.append(f'{rel} missing BreadcrumbList JSON-LD')
        else:
            items = crumbs.get('itemListElement') or []
            names = [i.get('name') for i in items]
            urls = [i.get('item') for i in items]
            types = {i.get('@type') for i in items}
            positions = [i.get('position') for i in items]
            if crumbs.get('@context') != 'https://schema.org':
                errors.append(f'{rel} BreadcrumbList missing schema.org context')
            if types != {'ListItem'} or positions != [1, 2, 3]:
                errors.append(f'{rel} BreadcrumbList items are not Home / Workshops / page')
            if names != ['Home', 'Workshops', page_name]:
                errors.append(f'{rel} BreadcrumbList names {names}')
            want = [f'{SITE}/', f'{SITE}/workshops/', f'{SITE}/{rel[:-len("index.html")]}']
            if urls != want:
                errors.append(f'{rel} BreadcrumbList urls {urls}')

    # /workshops/painting/: weekend, weeknight, date-night and art jamming answers (7 and 8 Dec SEO briefs). Seven FAQs, not four.
    rel = 'workshops/painting/index.html'
    html = (ROOT / rel).read_text()
    new_copy = ''
    for block in re.findall(r'<section[^>]*id="(?:about-workshop|art-jamming|faq)"[^>]*>.*?</section>', html, re.S):
        new_copy += ' ' + re.sub(r'<script\b[^>]*>.*?</script>', ' ', block, flags=re.S)
    lowered = new_copy.lower()
    for needle in ('academy', 'plant-based', 'plant based', 'cheaper than', 'vegan', 'hrdc', 'hrd corp'):
        if needle in lowered:
            errors.append(f'{rel} new copy contains {needle}')
    lead = re.search(r'<section[^>]*id="about-workshop"[^>]*>.*?<p class="lead">(.*?)</p>', html, re.S)
    if not lead:
        errors.append(f'{rel} missing answer block under the hero')
    else:
        count = word_count(unescape(re.sub(r'<[^>]+>', '', lead.group(1))))
        if not 40 <= count <= 60:
            errors.append(f'{rel} answer block is {count} words')
    jam = re.search(r'<section[^>]*id="art-jamming"[^>]*>.*?<h2>(.*?)</h2>\s*<p class="lead">(.*?)</p>', html, re.S)
    if not jam:
        errors.append(f'{rel} missing art jamming block')
    else:
        if unescape(jam.group(1)) != 'Guided art jamming in Desa Sri Hartamas':
            errors.append(f'{rel} art jamming heading is {unescape(jam.group(1))!r}')
        count = word_count(unescape(re.sub(r'<[^>]+>', '', jam.group(2))))
        if not 50 <= count <= 60:
            errors.append(f'{rel} art jamming block is {count} words')
        if html.find('id="art-jamming"') < html.find('id="about-workshop"'):
            errors.append(f'{rel} art jamming block should come after the answer block')
    section = re.search(r'<section[^>]*id="faq"[^>]*>(.*?)</section>', html, re.S)
    prose = re.search(r'<div class="prose">(.*?)</div>', section.group(1), re.S) if section else None
    visible = [(unescape(q), unescape(a)) for q, a in re.findall(r'<h3>(.*?)</h3>\s*<p>(.*?)</p>', prose.group(1), re.S)] if prose else []
    blocks = [json.loads(raw) for raw in re.findall(r'<script type="application/ld\+json">(.*?)</script>', html, re.S)]
    faq = next((b for b in blocks if b.get('@type') == 'FAQPage'), None)
    crumbs = next((b for b in blocks if b.get('@type') == 'BreadcrumbList'), None)
    if not section:
        errors.append(f'{rel} missing Questions section')
    if not faq:
        errors.append(f'{rel} missing FAQPage JSON-LD')
    else:
        schema_pairs = [(q.get('name'), (q.get('acceptedAnswer') or {}).get('text')) for q in faq.get('mainEntity') or []]
        if faq.get('@context') != 'https://schema.org':
            errors.append(f'{rel} FAQPage missing schema.org context')
        if schema_pairs != visible:
            errors.append(f'{rel} FAQPage does not match the visible FAQ')
        if len(schema_pairs) != 7:
            errors.append(f'{rel} FAQ count {len(schema_pairs)}')
        for name, text in schema_pairs:
            count = word_count(text)
            if not 40 <= count <= 60:
                errors.append(f'{rel} FAQ answer length {count}: {name}')
    if not crumbs:
        errors.append(f'{rel} missing BreadcrumbList JSON-LD')
    else:
        items = crumbs.get('itemListElement') or []
        if [i.get('name') for i in items] != ['Home', 'Workshops', 'Painting']:
            errors.append(f'{rel} BreadcrumbList names {[i.get("name") for i in items]}')
        if [i.get('item') for i in items] != [f'{SITE}/', f'{SITE}/workshops/', f'{SITE}/workshops/painting/']:
            errors.append(f'{rel} BreadcrumbList urls {[i.get("item") for i in items]}')
    found = re.search(r'<title>(.*?)</title>', html)
    title_text = unescape(found.group(1)) if found else ''
    if not title_text or len(title_text) > 60:
        errors.append(f'{rel} title is {len(title_text)} characters: {title_text}')
    found = re.search(r'<meta name="description" content="(.*?)"', html)
    meta_text = unescape(found.group(1)) if found else ''
    if not meta_text or len(meta_text) > 155:
        errors.append(f'{rel} meta description is {len(meta_text)} characters: {meta_text}')
    for needle in ('plant-based', 'plant based', 'cheaper than', 'vegan', 'hrdc', 'hrd corp'):
        if needle in html.lower():
            errors.append(f'{rel} contains banned wording {needle}')

    # Christmas hub. From 25 Dec the page looks ahead to January (CD-20261223-03, 2f5d89d): the kids craft FAQ
    # from the 9 Dec brief was retired, so the checks follow the page's current sections: the kids thank-you
    # block still links to kids birthdays and kids workshops, and the FAQ (January questions included) matches
    # its FAQPage schema.
    xmas = 'christmas-workshops-kl/index.html'
    html = (ROOT / xmas).read_text()
    title = re.search(r'<title>(.*?)</title>', html)
    title_text = unescape(title.group(1)) if title else ''
    if not title_text or len(title_text) > 60:
        errors.append(f'{xmas} title is {len(title_text)} characters: {title_text}')
    desc = re.search(r'<meta name="description" content="(.*?)">', html)
    desc_text = unescape(desc.group(1)) if desc else ''
    if not desc_text or len(desc_text) > 155:
        errors.append(f'{xmas} description is {len(desc_text)} characters')
    kids = re.search(r'<section[^>]*id="kids-christmas"[^>]*>(.*?)</section>', html, re.S)
    if not kids or '<h2>Kids Christmas workshops in KL</h2>' not in kids.group(1):
        errors.append(f'{xmas} missing "Kids Christmas workshops in KL" heading')
    else:
        lead = re.search(r'<p class="lead">(.*?)</p>', kids.group(1), re.S)
        answer = unescape(re.sub(r'<[^>]+>', '', lead.group(1))) if lead else ''
        count = word_count(answer)
        if not lead or not 20 <= count <= 60:
            errors.append(f'{xmas} kids answer block is {count} words')
        for href in ('/workshops/kids/', '/birthdays/'):
            if f'href="{href}"' not in (lead.group(1) if lead else ''):
                errors.append(f'{xmas} kids answer block missing link {href}')
        lowered = answer.lower()
        for needle_word in ('book online', 'academy', 'plant-based', 'cheaper than', 'vegan', 'hrdc'):
            if needle_word in lowered:
                errors.append(f'{xmas} kids answer block uses {needle_word!r}')
    section = re.search(r'<section[^>]*id="faq"[^>]*>(.*?)</section>', html, re.S)
    visible = []
    if section:
        for q, a in re.findall(r'<h3>(.*?)</h3>\s*<p>(.*?)</p>', section.group(1), re.S):
            visible.append((unescape(re.sub(r'<[^>]+>', '', q)), unescape(re.sub(r'<[^>]+>', '', a))))
    blocks = [json.loads(b) for b in re.findall(r'<script type="application/ld\+json">(.*?)</script>', html, re.S)]
    faq = next((b for b in blocks if b.get('@type') == 'FAQPage'), None)
    schema_pairs = [(q['name'], q['acceptedAnswer']['text']) for q in (faq or {}).get('mainEntity', [])]
    if not faq or schema_pairs != visible:
        errors.append(f'{xmas} FAQPage does not match the visible FAQ')
    if not 3 <= len(visible) <= 6:
        errors.append(f'{xmas} FAQ count {len(visible)}')
    for question, answer in visible:
        count = word_count(answer)
        if not 35 <= count <= 70:
            errors.append(f'{xmas} FAQ answer length {count}: {question}')
    questions = [q for q, _ in visible]
    for want_q in ('How do I find out about January workshops in KL?', 'Can I change my booking date?'):
        if want_q not in questions:
            errors.append(f'{xmas} missing FAQ {want_q!r}')

    # Homepage: art studio wording, answer block, and FAQPage from the 4 Dec SEO brief.
    home = 'index.html'
    html = (ROOT / home).read_text()
    lead = re.search(r'<section[^>]*id="about-studio"[^>]*>.*?<p class="lead">(.*?)</p>', html, re.S)
    if not lead:
        errors.append(f'{home} missing answer block under the hero')
    else:
        answer = unescape(re.sub(r'<[^>]+>', '', lead.group(1)))
        count = word_count(answer)
        if not 40 <= count <= 60:
            errors.append(f'{home} answer block is {count} words')
        if 'art studio' not in answer.lower() and 'art and baking studio' not in answer.lower():
            errors.append(f'{home} answer block does not use art studio wording')
    LIVE_HOME_TITLE = 'Art & Baking Workshops, Team Days & Classes in KL · Master Artist'
    title = re.search(r'<title>(.*?)</title>', html)
    title_text = unescape(title.group(1)) if title else ''
    if title_text != LIVE_HOME_TITLE:
        errors.append(f'{home} title must stay the live branded title: {title_text}')
    og = re.search(r'<meta property="og:title" content="(.*?)">', html)
    tw = re.search(r'<meta name="twitter:title" content="(.*?)">', html)
    og_text = unescape(og.group(1)) if og else ''
    tw_text = unescape(tw.group(1)) if tw else ''
    if og_text != LIVE_HOME_TITLE:
        errors.append(f'{home} og:title must stay the live branded title: {og_text}')
    if tw_text != LIVE_HOME_TITLE:
        errors.append(f'{home} twitter:title must stay the live branded title: {tw_text}')
    section = re.search(r'<section[^>]*id="faq"[^>]*>(.*?)</section>', html, re.S)
    if not section:
        errors.append(f'{home} missing Questions section')
    else:
        prose = re.search(r'<div class="prose">(.*?)</div>', section.group(1), re.S)
        visible = []
        for q, a in re.findall(r'<h3>(.*?)</h3>\s*<p>(.*?)</p>', prose.group(1) if prose else '', re.S):
            visible.append((unescape(re.sub(r'<[^>]+>', '', q)), unescape(re.sub(r'<[^>]+>', '', a))))
        new_copy = ''
        for block in re.findall(r'<section[^>]*id="(?:about-studio|faq)"[^>]*>.*?</section>', html, re.S):
            new_copy += ' ' + re.sub(r'<script\b[^>]*>.*?</script>', ' ', block, flags=re.S)
        lowered = new_copy.lower()
        for needle_word in ('book online', 'academy', 'plant-based', 'cheaper than', 'vegan', 'hrdc', 'sip and paint'):
            if needle_word in lowered:
                errors.append(f'{home} new copy contains {needle_word}')
        for href in ('/groups/', '/birthdays/', '/classes/', '/trial/'):
            if href not in (prose.group(1) if prose else ''):
                errors.append(f'{home} FAQ missing internal link {href}')
        if (prose.group(1) if prose else '').count('Weekly art classes') or html.count('>Weekly art classes<') > 1:
            # The #62 classes door card should remain the only "Weekly art classes" heading.
            if html.count('>Weekly art classes<') != 1:
                errors.append(f'{home} should keep exactly one Weekly art classes card, found {html.count(">Weekly art classes<")}')
        blocks = [json.loads(raw) for raw in re.findall(r'<script type="application/ld\+json">(.*?)</script>', html, re.S)]
        faq = next((b for b in blocks if b.get('@type') == 'FAQPage'), None)
        biz = next((b for b in blocks if 'LocalBusiness' in (b.get('@type') or [])), None)
        if not faq:
            errors.append(f'{home} missing FAQPage JSON-LD')
        else:
            if faq.get('@context') != 'https://schema.org':
                errors.append(f'{home} FAQPage missing schema.org context')
            entities = faq.get('mainEntity') or []
            schema_pairs = []
            for q in entities:
                if q.get('@type') != 'Question' or not q.get('name'):
                    errors.append(f'{home} FAQPage has a Question missing name or type')
                    continue
                ans = q.get('acceptedAnswer') or {}
                if ans.get('@type') != 'Answer' or 'text' not in ans:
                    errors.append(f'{home} FAQPage Question missing Answer text')
                    continue
                schema_pairs.append((q['name'], ans['text']))
                count = word_count(ans['text'])
                if not 40 <= count <= 60:
                    errors.append(f'{home} FAQ answer length {count}: {q["name"]}')
            if schema_pairs != visible:
                errors.append(f'{home} FAQPage does not match the visible FAQ')
            if not 4 <= len(schema_pairs) <= 5:
                errors.append(f'{home} FAQ count {len(schema_pairs)}')
        if not biz:
            errors.append(f'{home} missing LocalBusiness JSON-LD')
        else:
            desc = biz.get('description') or ''
            if 'art studio' not in desc.lower() and 'art and baking studio' not in desc.lower():
                errors.append(f'{home} LocalBusiness description missing art studio wording')

    # Adult art class page: answer block, visible FAQs and FAQPage from the 8 Dec SEO brief.
    adult = 'classes/adult-art/index.html'
    html = (ROOT / adult).read_text()
    meta = re.search(r'<meta name="description" content="(.*?)"', html)
    meta_text = unescape(meta.group(1)) if meta else ''
    if not 130 <= len(meta_text) <= 155:
        errors.append(f'{adult} meta description is {len(meta_text)} characters')
    for needle in ('adult art classes in KL', 'beginners welcome', 'Desa Sri Hartamas'):
        if needle not in meta_text:
            errors.append(f'{adult} meta description missing {needle}')
    for prop in ('og:description', 'twitter:description'):
        social = re.search(rf'<meta (?:property|name)="{prop}" content="(.*?)"', html)
        if not social or unescape(social.group(1)) != meta_text:
            errors.append(f'{adult} {prop} does not match the meta description')
    new_copy = ' '.join(re.sub(r'<script\b[^>]*>.*?</script>', ' ', b, flags=re.S)
                        for b in re.findall(r'<section[^>]*id="(?:answer|faq)"[^>]*>.*?</section>', html, re.S)) + ' ' + meta_text
    new_text = unescape(re.sub(r'<[^>]+>', ' ', new_copy)).lower()
    for needle in ('book online', 'academy', 'plant-based', 'cheaper than', 'vegan', 'hrdc', 'sip and paint', 'exam'):
        if needle in new_text:
            errors.append(f'{adult} new copy contains {needle}')
    lead = re.search(r'<section[^>]*id="answer"[^>]*>.*?<p class="lead">(.*?)</p>', html, re.S)
    if not lead:
        errors.append(f'{adult} missing answer block under the hero')
    else:
        answer = unescape(re.sub(r'<[^>]+>', '', lead.group(1)))
        if not 45 <= word_count(answer) <= 60:
            errors.append(f'{adult} answer block is {word_count(answer)} words')
        for needle in ('Desa Sri Hartamas', 'RM320', 'RM50'):
            if needle not in answer:
                errors.append(f'{adult} answer block missing {needle}')
    section = re.search(r'<section[^>]*id="faq"[^>]*>(.*?)</section>', html, re.S)
    visible = [(unescape(q), unescape(a)) for q, a in re.findall(r'<h3>(.*?)</h3>\s*<p>(.*?)</p>', section.group(1), re.S)] if section else []
    blocks = [json.loads(raw) for raw in re.findall(r'<script type="application/ld\+json">(.*?)</script>', html, re.S)]
    faq = next((b for b in blocks if b.get('@type') == 'FAQPage'), None)
    course = next((b for b in blocks if b.get('@type') == 'Course'), None)
    if not faq:
        errors.append(f'{adult} missing FAQPage JSON-LD')
    else:
        pairs = [(q.get('name'), (q.get('acceptedAnswer') or {}).get('text')) for q in faq.get('mainEntity') or []
                 if q.get('@type') == 'Question' and (q.get('acceptedAnswer') or {}).get('@type') == 'Answer']
        if faq.get('@context') != 'https://schema.org' or pairs != visible:
            errors.append(f'{adult} FAQPage does not match the visible FAQ')
        if len(pairs) != 7:
            errors.append(f'{adult} FAQ count {len(pairs)}, expected 7 (5 new plus class size and discounts)')
        for q, a in pairs:
            if not 40 <= word_count(a) <= 60:
                errors.append(f'{adult} FAQ answer length {word_count(a)}: {q}')
    if not course or (course.get('provider') or {}).get('name') != 'Master Artist':
        errors.append(f'{adult} Course schema missing Master Artist as provider')

    banned = ('plant' + '-based', 'plant based', 'cheaper than', 'vegan', 'hrdc', 'hrd corp')
    for rel in pages + ['404.html']:
        visible = re.sub(r'<script\b[^>]*>.*?</script>', ' ', (ROOT / rel).read_text(), flags=re.S).lower()
        for needle in banned:
            if needle in visible:
                errors.append(f'{rel} contains {needle}')

    sample = build_blog.scrub(
        'Beverly, owner of ' + banned[0] + ' restaurant Savor, brought ' + banned[0] + ' expertise. It is ' + banned[0] + ' without any substitutions at all. '
        'Led by vegan baker Ana Castro from Colombia. Ana is a vegan baker from Colombia. Vegan baker Ana Castro. A vegan-friendly table. It is vegan.'
    )
    if any(needle in sample.lower() for needle in banned):
        errors.append(f'scrub left banned wording: {sample}')
    if 'Ana is a baker from Colombia' not in sample or 'Baker Ana Castro' not in sample or 'Led by baker Ana Castro from Colombia' not in sample:
        errors.append(f'scrub changed the baker line: {sample}')

    favicon = ROOT / 'favicon.ico'
    if not favicon.is_file() or favicon.stat().st_size < 100:
        errors.append('favicon.ico is missing')
    stub = ROOT / 'workshops/textured-canvas/2026-11-25/index.html'
    stub_html = stub.read_text() if stub.is_file() else ''
    if 'http-equiv="refresh"' not in stub_html or 'url=/workshops/textured-canvas/' not in stub_html:
        errors.append('25 Nov textured session should refresh to the textured canvas page')
    if f'{SITE}/workshops/textured-canvas/2026-11-25/' in sitemap:
        errors.append('expired 25 Nov session should stay out of the sitemap')
    for rel in pages:
        if not (rel.startswith('blog/') and rel.endswith('/index.html')):
            continue
        html = (ROOT / rel).read_text()
        for bad in ('/art.html', '/gallery.html', '/music.html', '/pricing.html', '/visit.html',
                    '/orchestra.html', '/workshops/textured-canvas/2026-11-25/'):
            if bad in html:
                errors.append(f'{rel} still links {bad}')

    legacy_stubs = {
        'about.html': '/about/',
        'art.html': '/classes/',
        'blog.html': '/blog/',
        'gallery.html': '/showcase/',
        'media.html': '/classes/teen-photo-video/',
        'music.html': '/classes/voice/',
        'orchestra.html': '/classes/voice/',
        'pricing.html': '/prices/',
        'privacy.html': '/privacy/',
        'visit.html': '/about/#visit',
        'workshops.html': '/workshops/',
    }
    stub_titles = []
    for rel, target in legacy_stubs.items():
        stub = ROOT / rel
        html = stub.read_text() if stub.is_file() else ''
        if not html:
            errors.append(f'missing redirect stub {rel}')
            continue
        if 'http-equiv="refresh"' not in html or f'url={target}' not in html:
            errors.append(f'{rel} should refresh to {target}')
        if f'rel="canonical" href="{SITE}{target}"' not in html:
            errors.append(f'{rel} should canonicalize to {SITE}{target}')
        if 'name="robots" content="noindex,follow"' not in html:
            errors.append(f'{rel} should stay noindex')
        found = re.search(r'<title>(.*?)</title>', html)
        got = found.group(1) if found else ''
        if not got or got == 'Moved · Master Artist':
            errors.append(f'{rel} needs a unique title, got {got!r}')
        stub_titles.append(got)
        if f'<loc>{SITE}/{rel}</loc>' in sitemap:
            errors.append(f'sitemap should not list /{rel}')
    if len(stub_titles) != len(set(stub_titles)):
        errors.append(f'redirect stub titles are not unique: {stub_titles}')

    if errors:
        print('\n'.join(errors))
        sys.exit(1)
    print(f'public seo checks passed ({len(pages)} pages)')

if __name__ == '__main__':
    main()

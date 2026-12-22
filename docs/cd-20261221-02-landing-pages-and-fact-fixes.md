# CD-20261221-02: three draft landing pages and site facts to fix

## Purpose and status

- **Status: DRAFT PR only. Nothing is live.** Branch `draft/landing-pages-tb-mm-ev` is pushed as a draft PR (see PR), not merged to `main`.
- Three new landing pages for manager review, one per audience code (TB, MM, EV), built on the existing design system (head, header, footer, section and card markup copied from `date-night-kl/index.html` and the package cards from `groups/index.html`; same `/assets/ma.css`, fonts, nav and footer).
- No existing page, script, sitemap, robots, `llms.txt`, data or style file was changed. Only new files were added.
- Each page has `<meta name="robots" content="noindex, nofollow">`, no canonical tag, no `og:url`, and a red banner at the top of `<main>`: "DRAFT for manager review. Not published." None are in `sitemap.xml`, `llms.txt` or any navigation. No forms; WhatsApp buttons only.
- Tracking removed from the drafts: the copied `<head>` no longer has the GTM script and noscript iframe, GA4/Google Ads gtag, Meta pixel, Ahrefs analytics, Ryze pixel, the inline `generate_lead` beacon filter, or the GTM/Facebook preconnects. `<html>` has `data-direct-tags="0"` and no `data-ads-*` labels (`data-capi="0"` unchanged). CSS, fonts, JSON-LD and `/assets/ma.js` stay, so the WhatsApp buttons still work.
- Note for publishing: put the site's standard tracking head back (from the live template), strip the draft banner, manager note, `[PRICE TBC]` and `[DRAFT]` from titles, remove `noindex`, add a canonical, and add to the sitemap only when a page is approved.

## Files

| File | Page | WhatsApp code |
|---|---|---|
| `drafts/team-building-kl/index.html` | Team building | `[TB]` |
| `drafts/mums-morning/index.html` | Mums' Morning | `[MM]` |
| `drafts/sip-and-paint-midweek-mini/index.html` | Sip-and-paint & Midweek Mini | `[EV]` |
| `docs/cd-20261221-02-landing-pages-and-fact-fixes.md` | This summary | |

## What each page contains

### Team building (`drafts/team-building-kl/`)
- Hero: "A team day you can hang on the office wall: bake, paint or both, at our studio or yours." with WhatsApp CTA.
- Master line, and "every session": Sabrina Hew guides every step, materials and a drink included, everyone takes their work home, 2 to 2.5 hours.
- Package cards matching `/groups/`: Art team day, Baking team day, Mixed team day at RM120 a person, minimum 6 (RM720); Team dinner + evening workshop with Savor from RM165 a person including drinks, minimum 10 (from RM1,650). Subtitles: Team Bake-Off (L1 kitchen, up to 25), Team Canvas (two L2 rooms, up to 28, panels join into one piece for the office).
- Rooms (25 in L1 kitchen, 28 across the two L2 rooms, up to 4 rooms side by side), onsite at your office, times (Mon to Thu 10am or 3pm and evenings; Friday finish by 12:30pm; Closed Saturdays).
- CNY team sessions (pineapple tarts or a CNY canvas; CNY 6 to 7 Feb 2027; no fixed dates, ask on WhatsApp).
- Same-day quote: team size, date, studio or office on WhatsApp.
- 5-question FAQ with FAQPage JSON-LD; Service JSON-LD with the four offers; LocalBusiness JSON-LD; link to `/groups/`; closing WhatsApp CTA.

### Mums' Morning (`drafts/mums-morning/`)
- Hero: "Two hours that are yours: make something, have a coffee, meet the neighbours." with WhatsApp CTA.
- Visible manager note (marked "Manager note, remove before publishing"): proposed public name "Thursday Morning Makers" (CD-20261222-01) and the open 9:30-11:30am question.
- Every Thursday 10am to 12pm, L1 kitchen, up to 20; "Dates on WhatsApp" (no promised first date).
- Example makes: textured mini canvas, focaccia art, chunky yarn, CNY pineapple tarts. Savor coffee included. Bring a friend (no bring-a-friend price). Taught by Sabrina Hew.
- Price shown only as `[PRICE TBC]`. No pass or drop-in price.
- 5-question FAQ with FAQPage JSON-LD; LocalBusiness JSON-LD; closing WhatsApp CTA.

### Sip-and-paint & Midweek Mini (`drafts/sip-and-paint-midweek-mini/`)
- Hero: Wednesday 7:30pm, about 75 minutes, one small canvas, home by nine, drinks included; WhatsApp CTA.
- Midweek Mini: L2 front room, 16 places. Price `[PRICE TBC]` (no RM49).
- Alcohol-free sip and paint, "drinks included", no alcohol wording or imagery.
- Private sip-and-paint evenings Mon to Thu (friend groups, birthdays, team socials); team dinner + evening workshop from RM165 a person, minimum 10, linked to `/groups/`.
- Sunday sip and paint mentioned with links to `/date-night-kl/` and `/workshops/painting/`, no dates.
- Closed Saturdays; Ramadan note (no weekday 7:30pm sessions, about 8 Feb to 9 Mar 2027).
- 5-question FAQ with FAQPage JSON-LD; LocalBusiness JSON-LD; closing WhatsApp CTA.

### All pages
- Master line: "Paint it or bake it: hands-on workshops in Desa Sri Hartamas, beginners welcome, everything included, you take it home."
- Location: 38-2, Jalan 28/70A, Desa Sri Hartamas, upstairs above Savor. No neighbouring-area name is used on any page.
- Footer markup unchanged except the hours note: "Closed from Friday 5pm and all day Saturday. Closed Saturdays." (the disputed Sunday line is not repeated).
- No mention of a lift.

## WhatsApp codes

All buttons (header, hero, closing CTA, footer contact, floating button) use wa.me/60102779426 with `href` + `data-wa-msg`, same pattern as existing pages (`... Source: {source}.` appended):

- TB: "Hi, I'd like a quote for a team building session [TB]"
- MM: "Hi, I'd like to ask about the Thursday Mums' Morning [MM]"
- EV: "Hi, I'd like to ask about sip and paint and the Midweek Mini [EV]"

## Manager decisions still open

1. **MM price**: shown as `[PRICE TBC]`. Manager to set. Passes / drop-in pricing not shown (open R-27 question).
2. **MM public name and time**: "Mums' Morning" (CD-02) vs "Thursday Morning Makers" (CD-20261222-01); 10am-12pm vs proposed 9:30-11:30am.
3. **EV price / RM49 test**: shown as `[PRICE TBC]`. RM49 is a proposal waiting on David (CD-20261221-09 / CD-20261222-02); not written anywhere.
4. **Sunday morning sessions**: do Sunday morning sessions run (Strategy Doc v2 says yes, footer says no workshops before 12pm)? Draft footers drop the Sunday line; the EV page mentions Sunday sip and paint without times.
5. **Lift**: unconfirmed, so no page states whether there is one.
6. First MM Thursday (possibly Thu 14 Jan 2027, studio closed until 8 Jan): page says "dates on WhatsApp".

## Rule compliance checklist

| Rule | Check | Status |
|---|---|---|
| R-23 | Retired R-23 teacher and room lines not used; Sabrina Hew named as the teacher | Pass |
| R-26 | Location given as Desa Sri Hartamas (with full address, above Savor); no neighbouring-area name on any page | Pass |
| R-27 | Single price only; no discount-for-booking-ahead wording, no passes; unset prices shown as `[PRICE TBC]` | Pass |
| R-43 | Rooms named as L1 kitchen / L2 front room / two L2 rooms; teacher "with Sabrina Hew" | Pass |
| R-51 | Banned phrases absent from all three pages (grep below returns no hits in `drafts/`) | Pass |
| R-52 | No gift-card wording or links | Pass |
| CD-20261222-01 item 2 | "Closed Saturdays" on every page (body and footer note) | Pass |
| CD-20261222-01 item 3 | MM public name flagged in a manager note, not decided in the draft | Pass |

Check run before commit: the banned-phrase grep from the CD-20261221-02 brief over `drafts/` and this doc.

Pages: zero hits. This doc: hits only inside the "Site facts to fix" list below, which quotes the live strings that need fixing.

## Site facts to fix

SITE FACTS TO FIX (audit of origin/main 87c05ee, 22 Dec 2026; nothing changed live)

(a) Sunday "no workshops before 12pm on Sundays" footer line: appears 68 times in 66 published files (plus scripts/build_site.py:889):
404.html:95; about/index.html:94,99; birthdays/index.html:116; blog/art-workshop-kl/index.html:138; blog/banana-bread-recipe-kids/index.html:203; blog/benefits-of-kids-art-classes/index.html:126; blog/birthday-workshop-kl-art-or-baking-party/index.html:144; blog/choosing-piano-or-vocal-lessons-mont-kiara/index.html:128; blog/christmas-year-end-team-party-ideas-kl/index.html:139; blog/ciabatta-bread-workshop-kl/index.html:147; blog/creative-workshops-kl-this-week/index.html:135; blog/focaccia-baking-workshop-kl/index.html:161; blog/golden-shores-texture-painting-workshop/index.html:145; blog/index.html:85; blog/piano-lessons-without-exams/index.html:166; blog/singing-lessons-for-kids-kl/index.html:183; blog/sip-and-paint-kl/index.html:141; blog/team-building-activities-kl/index.html:145; blog/what-age-to-start-piano-lessons/index.html:176; booking/thanks/index.html:84; chinese-new-year-workshops-kl/index.html:80; christmas-workshops-kl/index.html:98; classes/adult-art/index.html:101; classes/baking-course/index.html:98; classes/index.html:171; classes/kids-art-older/index.html:101; classes/kids-art-younger/index.html:101; classes/photo-video-adult/index.html:95; classes/teen-photo-video/index.html:95; classes/voice/index.html:100; date-night-kl/index.html:101; groups/index.html:148; holiday-camps/index.html:91; index.html:160,168; llms.txt:87; post.html:160; prices/index.html:99; privacy/index.html:83; reviews/index.html:85; showcase/index.html:105; styleguide/index.html:293,299; teachers/index.html:86; terms/index.html:83; this-sunday/index.html:84; trial/index.html:121; workshops/acrylic-canvas/index.html:108; workshops/bake-lab/2026-12-22/index.html:153; workshops/bake-lab/2026-12-23/index.html:143; workshops/bake-lab/index.html:113; workshops/candle-making/index.html:105; workshops/christmas-quilling/2026-12-23/index.html:141; workshops/christmas-quilling/index.html:99; workshops/crochet-bag/index.html:99; workshops/glow-canvas/index.html:99; workshops/index.html:267; workshops/kids-slime/index.html:99; workshops/kids/index.html:105; workshops/painting/index.html:139; workshops/sing-your-song/index.html:71; workshops/soap-making/2026-12-24/index.html:121; workshops/soap-making/index.html:99; workshops/textured-canvas/2026-12-22/index.html:161; workshops/textured-canvas/index.html:108; workshops/watercolour-botanicals/index.html:102; workshops/wood-slices/index.html:99.
Also in body copy: groups/index.html:65 (FAQ JSON-LD), :101 and :143: "Sunday workshops do not start before 12pm" and "Sunday workshops start from 12pm" (FAQ).
Source of the footer: scripts/build_site.py:889 (template used to regenerate pages); schedule rule comment scripts/expand_sessions.py:14.
Conflict: Strategy Doc v2 says the CRM ran Sunday 10am sessions that sold well, and the proposed schedule from 10 Jan has Sun 10:30am art; the birthdays page lists Sunday 12:15pm. Strategy open question: which is right?
Proposed fix (after a manager confirms Sunday morning sessions run): change the note to "Closed from Friday 5pm and all day Saturday. No workshops after 12:30pm on Fridays. Closed Saturdays." in scripts/build_site.py:889 and llms.txt:87, then regenerate/update the pages.

(b) Weekly classes RM300 vs RM320:
- index.html:87 "From RM300 a month." (home page classes blurb) -> propose "RM320 a month for weekly art classes."
- classes/index.html:80 "From RM300 a month." -> propose "RM320 a month for weekly art classes."
- classes/index.html:132 "RM300/month" is the Teen Photo & Video Club card, which is correct; keep it.
- RM300 is correct only for Teen Photo & Video: prices/index.html:92 and styleguide/index.html:289 (teen photo & video row, RM300/month), classes/teen-photo-video/index.html:78 (RM300/month). Keep those.
- RM320 everywhere else (index.html:64,77,162; classes/index.html:39,48,66,80,165; kids/adult art pages; trial page; blog).
- Proposed wording for the two "From" lines: "Weekly art classes RM320 a month" so the lowest-price "from" does not mix in the RM300 teen photo/video price.

(c) GBP description "up to 20": not in the repo (it lives on the Google Business Profile). Strategy Doc v2 line 587: the profile says team days are "for up to 20 people". Recommended replacement: "Team days for up to 25 in the kitchen and 28 across the L2 rooms, at our studio or your office." Also per the Doc: remove "Weddings" from event venue services unless weddings are offered. GBP change waits for CD-20261221-12 / manager approval.

(d) Other alignment conflicts:
- Retired R-23 line "working artists" / "room with the view" still live on: index.html:38,41,49,63,64,77,158,162; about/index.html:37,38,39,43,47,48,50,82,85,86,92; teachers/index.html:39,48,50; groups/index.html:79 (hero "Taught by working artists."); workshops/index.html:64,79,262; workshops/kids/index.html:98; workshops/bake-lab/index.html:103; workshops/bake-lab/2026-12-22/index.html:115; workshops/bake-lab/2026-12-23/index.html:115; workshops/acrylic-canvas/index.html:98; workshops/textured-canvas/index.html:98; workshops/textured-canvas/2026-12-22/index.html:113; workshops/watercolour-botanicals/index.html:95; booking/thanks/index.html:77; llms.txt:9; styleguide/index.html:76. Proposed: replace with "with Sabrina Hew" / "the L2 front room" (R-43). Source strings in scripts/build_site.py:4880-4895.
- classes/index.html:133 and :144 say "Taught by Alden or Zimin" on the Teen Photo & Video cards, which conflicts with R-43 (Sabrina Hew is the teacher for every class). Proposed: "Taught by Sabrina Hew".
- "Closed Saturdays" (CD-20261222-01) is not on public pages as that phrase; footer says "Saturday Closed" / "all day Saturday".
- Seat-based "early bird" labels (R-27 single price): code only, not rendered on checked live pages. Only early-seats.mjs and assets/ma.js contain the labels; no HTML page loads early-seats, and the live session pages checked (workshops/bake-lab/2026-12-23, workshops/textured-canvas/2026-12-22) show no "early bird" text.
- Gift vouchers: gift-vouchers/index.html is a noindex redirect to /workshops/ (location.replace), so it is already cleaned under R-52. No action needed.
- Mums' Morning public name: CD-02 says "Mums' Morning"; CD-20261222-01 proposes "Thursday Morning Makers" (manager to confirm). Draft uses Mums' Morning with a manager note.
- Mums' Morning page brief in Doc mentions "pass and drop-in price"; passes are an open R-27 question, so the draft shows [PRICE TBC] only.
- Midweek Mini RM49 is a proposal waiting on David (CD-20261221-09 / CD-20261222-02); draft shows [PRICE TBC].

"""Public pages must not bring back the removed pair-price promise (CD-20261231-02)."""
import json, re, subprocess, sys
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
sys.path.insert(0, str(ROOT / 'tools'))
import build_blog

PAT = re.compile(
    r'pair[ _-]?prices?|prices? for two|two seats together|both get 10% off|two of you get 10% off'
    r'|book a pair seat|RM[\d,]+ for (?:two|2|a pair|2 pax)|for two:\s*RM|pair RM[\d,]+',
    re.I)

errors = []
files = subprocess.check_output(['git', 'ls-files', '-co', '--exclude-standard'], cwd=ROOT, text=True).splitlines()
for f in files:
    p = ROOT / f
    if not p.is_file() or f == 'admin.html':
        continue
    if f.endswith('.html') or f == 'llms.txt' or f.startswith('content/blog/'):
        text = p.read_text(errors='ignore')
        for m in PAT.finditer(text):
            errors.append(f'{f}: {text[max(0, m.start()-40):m.end()+40]}')

for name in ('data/workshops.json', 'data/workshops-seed.json'):
    data = json.loads((ROOT / name).read_text())
    for fmt in data['formats']:
        if fmt.get('pair_price'):
            errors.append(f'{name}: {fmt["id"]} still has a pair price')

old = ('<p>Book a pair seat and you both get 10% off. Two of you get 10% off, for example RM160 for two on acrylic. '
       'Acrylic is RM89 a person, or RM160 for two. Textured is RM89, or RM160 for a pair. '
       'Siblings get 10% off. A public holiday session is 10% more.</p>')
clean = build_blog.scrub(old)
if PAT.search(clean):
    errors.append('blog scrubber left: ' + clean)
for keep in ('Each person books their own seat at the price shown on that date.', 'Acrylic is RM89 a person.',
             'Siblings get 10% off.', 'A public holiday session is 10% more.'):
    if keep not in clean:
        errors.append('blog scrubber missing: ' + keep)
if build_blog.scrub(clean) != clean:
    errors.append('blog scrubber is not idempotent')

if errors:
    raise SystemExit('\n'.join(errors))
print('No pair-price promises on public pages; blog rebuilds remove stored ones.')

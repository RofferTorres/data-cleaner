"""Generate the three static pages and their interface dictionaries."""
import datetime
import html
import json
from pathlib import Path
import re
import shutil
import xml.etree.ElementTree as ET

ROOT = Path(__file__).resolve().parents[1]
DIST = ROOT / 'dist'
ORIGIN = 'https://datacleaner.vtstudio.dev'
paths = {'en': '/', 'it': '/it/', 'es': '/es/'}
template = (ROOT / 'src/index.html').read_text()
keys = json.loads((ROOT / 'tools/strings.json').read_text())
scripts = '\n'.join(p.read_text() for p in (ROOT / 'src/assets/js').glob('*.mjs'))
used = set(re.findall(r'{{(\w+)}}', template))
used.update(k for k in keys if re.search(r'\bt\.' + k + r'\b|[\x22\x27]' + k + r'[\x22\x27]', scripts))
used.update(['missing', 'modeLimit', 'memory'])
if set(keys) != used:
    raise SystemExit(f'Unmatched translation identifiers: {used ^ set(keys)}')
locales = {}
for lang in paths:
    translations = json.loads((ROOT / f'i18n/{lang}.json').read_text())
    if set(translations) != set(keys.values()):
        raise SystemExit(f'{lang}: {set(translations) ^ set(keys.values())}')
    locales[lang] = {k: translations[v] for k, v in keys.items()}
if DIST.exists():
    shutil.rmtree(DIST)
shutil.copytree(ROOT / 'src/assets', DIST / 'assets')
shutil.copy(ROOT / 'LICENSE', DIST)
alternates = ''.join(f'<link rel="alternate" hreflang="{lang}" href="{ORIGIN}{path}">' for lang, path in dict(paths, **{'x-default': '/'}).items())
schema = dict(type='WebApplication', name='Data Cleaner', applicationCategory='UtilitiesApplication', operatingSystem='Web', isAccessibleForFree=True)
schema['@type'] = schema.pop('type')
schema.update({'@context': 'https://schema.org', 'offers': {'@type': 'Offer', 'price': '0', 'priceCurrency': 'EUR'}, 'publisher': {'@type': 'Organization', 'name': 'VT Studio', 'url': 'https://vtstudio.dev'}})
sitemap = ET.Element('urlset', xmlns='http://www.sitemaps.org/schemas/sitemap/0.9')
for lang, path in paths.items():
    strings = locales[lang]
    folder = DIST / path.strip('/')
    folder.mkdir(exist_ok=True)
    page = re.sub(r'{{(\w+)}}', lambda m: html.escape(strings[m[1]]), template)
    for k, v in dict(lang=lang, url=ORIGIN+path, alternates=alternates, schema=json.dumps(schema), studio='https://vtstudio.dev'+path).items():
        page = page.replace('@@'+k, v)
    (folder / 'index.html').write_text(page)
    (DIST / f'assets/js/{lang}.mjs').write_text('export default '+json.dumps(strings, ensure_ascii=False)+'\n')
    url = ET.SubElement(sitemap, 'url')
    ET.SubElement(url, 'loc').text = ORIGIN+path
    ET.SubElement(url, 'lastmod').text = datetime.date.today().isoformat()
ET.ElementTree(sitemap).write(DIST / 'sitemap.xml', encoding='utf-8', xml_declaration=True)
(DIST / 'robots.txt').write_text('User-agent: *\nAllow: /\nSitemap: '+ORIGIN+'/sitemap.xml\n')
(DIST / '404.html').write_text('<!doctype html><html lang="en"><meta charset="utf-8"><title>404</title><h1>'+locales['en']['missing']+'</h1><a href="/">Data Cleaner</a></html>')
if (ROOT / 'src/og.png').exists():
    shutil.copy(ROOT / 'src/og.png', DIST)
else:
    print('Warning: og.png missing')

# Check the complete local dependency graph, including runtime-selected modules.
references = {DIST / name for name in ('robots.txt', 'sitemap.xml', '404.html')}
references.update(DIST / paths[lang].strip('/') / 'index.html' for lang in paths)
references.update(DIST / f'assets/js/{lang}.mjs' for lang in paths)
if (DIST / 'og.png').is_file():
    references.add(DIST / 'og.png')
pending = list(references)
while pending:
    page = pending.pop()
    if page.suffix == '.html':
        urls = re.findall(r'(?:href|src)="([^"]+)"', page.read_text())
    elif page.suffix == '.css':
        urls = re.findall(r'url\(([^)]+)\)', page.read_text())
    elif page.suffix == '.mjs':
        urls = re.findall(r"(?:from |new URL\()'([^']+)'", page.read_text())
    else:
        continue
    for target in urls:
        if target.startswith('https://'):
            continue
        dest = (DIST / target[1:] if target.startswith('/') else page.parent / target).resolve()
        if dest.is_dir():
            dest /= 'index.html'
        if not dest.is_file():
            raise SystemExit(f'Missing local reference in {page.name}: {target}')
        if dest not in references:
            references.add(dest)
            pending.append(dest)
unused = {p for p in DIST.rglob('*') if p.is_file()} - references
if unused:
    raise SystemExit(f'Unreferenced files: {unused}')
print('Built 3 languages in dist/')

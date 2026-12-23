"""Generate and validate the three static pages and their dictionaries."""

import html
import json
from pathlib import Path
import re
import shutil
import xml.etree.ElementTree as ET

ROOT = Path(__file__).resolve().parents[1]
DIST = ROOT / 'dist'
ORIGIN = 'https://datacleaner.vtstudio.dev'
PATHS = {'en': '/', 'it': '/it/', 'es': '/es/'}
# Update a date only when that page changes: search engines read it as a change signal.
LASTMOD = {'en': '2026-12-18', 'it': '2026-12-18', 'es': '2026-12-23'}
SCHEMA = {
  '@context': 'https://schema.org',
  '@type': 'WebApplication',
  'name': 'Data Cleaner',
  'applicationCategory': 'UtilitiesApplication',
  'operatingSystem': 'Web',
  'isAccessibleForFree': True,
  'offers': {'@type': 'Offer', 'price': '0', 'priceCurrency': 'EUR'},
  'publisher': {
    '@type': 'Organization', 'name': 'VT Studio', 'url': 'https://vtstudio.dev'
  }
}


def schema_for(lang, path, strings):
  return {
    **SCHEMA,
    'url': ORIGIN + path,
    'description': strings['metaDesc'],
    'inLanguage': lang,
    'screenshot': ORIGIN + '/og.png',
    'featureList': [strings[f'fix{n}'] for n in range(1, 7)],
  }


def read_locales(template):
  keys = json.loads((ROOT / 'tools/strings.json').read_text())
  scripts = '\n'.join(path.read_text() for path in (ROOT / 'src/assets/js').glob('*.mjs'))
  used = set(re.findall(r'{{(\w+)}}', template))
  for key in keys:
    if re.search(rf"""\bstrings\.{key}\b|["']{key}["']""", scripts):
      used.add(key)
  used.update(['missing', 'modeLimit', 'memory'])
  if set(keys) != used:
    raise SystemExit(f'Unmatched translation identifiers: {used ^ set(keys)}')

  locales = {}
  for lang in PATHS:
    translations = json.loads((ROOT / f'i18n/{lang}.json').read_text())
    unmatched = set(translations) ^ set(keys.values())
    if unmatched:
      raise SystemExit(f'{lang}: {unmatched}')
    locales[lang] = {key: translations[source] for key, source in keys.items()}
  return locales


def write_pages(template, locales):
  alternates = '\n'.join(
    f'<link rel="alternate" hreflang="{lang}" href="{ORIGIN}{path}">'
    for lang, path in {**PATHS, 'x-default': '/'}.items()
  )
  sitemap = ET.Element('urlset', xmlns='http://www.sitemaps.org/schemas/sitemap/0.9')
  for lang, path in PATHS.items():
    strings = locales[lang]
    folder = DIST / path.strip('/')
    folder.mkdir(exist_ok=True)
    page = template.replace(f'<a lang="{lang}"', f'<a aria-current="page" lang="{lang}"')
    page = re.sub(r'{{(\w+)}}', lambda match: html.escape(strings[match[1]]), page)
    replacements = {
      'lang': lang, 'url': ORIGIN + path, 'alternates': alternates,
      'schema': json.dumps(schema_for(lang, path, strings), ensure_ascii=False),
      'studio': 'https://vtstudio.dev' + path,
    }
    for key, value in replacements.items():
      page = page.replace('@@' + key, value)
    # A page in src/previous/ replaces the generated one: /es/ is back to its 2 December
    # version to compare search rankings with /it/. Delete it and assets/style-previous.css to undo.
    previous = ROOT / f'src/previous/{lang}.html'
    if previous.exists():
      page = previous.read_text()
    (folder / 'index.html').write_text(page)
    dictionary = json.dumps(strings, ensure_ascii=False, indent=2)
    (DIST / f'assets/js/{lang}.mjs').write_text(f'export default {dictionary};\n')
    url = ET.SubElement(sitemap, 'url')
    ET.SubElement(url, 'loc').text = ORIGIN + path
    ET.SubElement(url, 'lastmod').text = LASTMOD[lang]
  ET.ElementTree(sitemap).write(DIST / 'sitemap.xml', encoding='utf-8', xml_declaration=True)


def validate_references():
  references = {DIST / name for name in ('robots.txt', 'sitemap.xml', '404.html')}
  references.update(DIST / path.strip('/') / 'index.html' for path in PATHS.values())
  references.update(DIST / f'assets/js/{lang}.mjs' for lang in PATHS)
  if (DIST / 'og.png').is_file():
    references.add(DIST / 'og.png')
  patterns = {
    '.html': r'(?:href|src)="([^"]+)"',
    '.css': r'url\(([^)]+)\)',
    '.mjs': r"""(?:from\s+|new URL\(\s*)['"]([^'"]+)['"]""",
  }
  pending = list(references)
  while pending:
    page = pending.pop()
    if page.suffix not in patterns:
      continue
    for target in re.findall(patterns[page.suffix], page.read_text()):
      target = target.strip('\'"')
      if target.startswith(('https://', 'data:', '#')):
        continue
      base = DIST if target.startswith('/') else page.parent
      dest = (base / target.lstrip('/')).resolve()
      if dest.is_dir():
        dest /= 'index.html'
      if not dest.is_file():
        raise SystemExit(f'Missing local reference in {page.name}: {target}')
      if dest not in references:
        references.add(dest)
        pending.append(dest)
  unused = {path for path in DIST.rglob('*') if path.is_file()} - references
  if unused:
    raise SystemExit(f'Unreferenced files: {unused}')


def build():
  template = (ROOT / 'src/index.html').read_text()
  locales = read_locales(template)
  if DIST.exists():
    shutil.rmtree(DIST)
  shutil.copytree(ROOT / 'src/assets', DIST / 'assets')
  shutil.copy(ROOT / 'LICENSE', DIST)
  write_pages(template, locales)
  (DIST / 'robots.txt').write_text(f'User-agent: *\nAllow: /\nSitemap: {ORIGIN}/sitemap.xml\n')
  (DIST / '404.html').write_text(
    '<!doctype html><html lang="en"><meta charset="utf-8"><title>404</title>'
    f'<h1>{locales["en"]["missing"]}</h1><a href="/">Data Cleaner</a></html>'
  )
  if (ROOT / 'src/og.png').exists():
    shutil.copy(ROOT / 'src/og.png', DIST)
  else:
    print('Warning: og.png missing')
  validate_references()
  print('Built 3 languages in dist/')


if __name__ == '__main__':
  build()

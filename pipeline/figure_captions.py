"""Figure captions for a text recipe (pipeline/texts/*.json), taken from each image's description on Wikimedia
Commons. The scan's OCR captions are often missing, misread ("embrj'onic") or belong to another figure; the
Commons descriptions are transcribed from the printed captions. They go into the recipe as
"figures": {"captions": {"5": "...", ...}}, which ocr_text.ocr_blocks prefers to the OCR caption.

  python pipeline/figure_captions.py pipeline/texts/gray-anatomy-1.json [site/books/<id>/book.json ...]

Book files named after the recipe get their figure captions updated in place, so no new sync is needed.
"""
import html
import json
import re
import sys
import time
import urllib.error
import urllib.parse
import urllib.request
from pathlib import Path

API = 'https://commons.wikimedia.org/w/api.php'
UA = 'ReadAndListen/1.0 (figure captions; https://github.com/hartj77-blip/Read-and-Listen)'


def clean(s):
    s = html.unescape(re.sub(r'<[^>]+>', ' ', s or ''))
    if re.search(r'Ã.|â\x80', s):            # UTF-8 read as Latin-1 somewhere upstream ("KÃ¶lliker")
        try:
            s = s.encode('latin-1').decode('utf-8')
        except (UnicodeEncodeError, UnicodeDecodeError):
            pass
    s = re.sub(r'\ben:(?=\w)', '', s)         # interwiki prefixes left in some descriptions ("en:embryo")
    s = re.sub(r'\s+', ' ', s).strip()
    s = re.sub(r'\s+([,.;:)])', r'\1', s).replace('( ', '(')    # spaces left where links were taken out
    return s


def descriptions(names):
    out = {}
    for k in range(0, len(names), 50):
        batch = names[k:k + 50]
        q = urllib.parse.urlencode({'action': 'query', 'format': 'json', 'prop': 'imageinfo', 'iiprop': 'extmetadata',
                                    'iiextmetadatafilter': 'ImageDescription', 'titles': '|'.join('File:' + n for n in batch)})
        for wait in (5, 15, 45, 90, 0):       # Commons answers 429 to quick runs of requests: wait and try again
            try:
                r = json.load(urllib.request.urlopen(urllib.request.Request(f'{API}?{q}', headers={'User-Agent': UA}), timeout=60))
                break
            except urllib.error.HTTPError as e:
                if e.code != 429 or not wait:
                    raise
                time.sleep(int(e.headers.get('Retry-After') or wait))
        for p in r.get('query', {}).get('pages', {}).values():
            info = (p.get('imageinfo') or [{}])[0].get('extmetadata') or {}
            d = clean(info.get('ImageDescription', {}).get('value', ''))
            if d:
                out[p['title'][5:].replace(' ', '_')] = d
        time.sleep(3)
    return out


def main(recipe_path, *books):
    recipe = json.loads(Path(recipe_path).read_text())
    files = recipe['figures']['files']
    desc = descriptions(sorted({v[0] for v in files.values()}))
    caps = {n: desc[v[0]] for n, v in files.items() if v[0] in desc}
    recipe['figures']['captions'] = dict(sorted(caps.items(), key=lambda x: int(x[0])))
    Path(recipe_path).write_text(json.dumps(recipe, ensure_ascii=False, indent=1) + '\n')
    print(f'{len(caps)} of {len(files)} figures have a caption on Commons')
    for b in books:
        book = json.loads(Path(b).read_text())
        n = 0
        for f in book.get('figures', []):
            c = caps.get(str(f['fig']))
            if c and c != f.get('cap'):
                f['cap'] = c; n += 1
        Path(b).write_text(json.dumps(book, ensure_ascii=False, separators=(',', ':')))
        print(f'{b}: {n} captions updated')


if __name__ == '__main__':
    main(*sys.argv[1:])

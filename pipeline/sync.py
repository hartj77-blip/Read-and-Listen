#!/usr/bin/env python3
"""Turn a LibriVox recording + its Project Gutenberg text into a read-along book.

  python pipeline/sync.py giftofmagi                      # finds the Gutenberg text itself
  python pipeline/sync.py giftofmagi --gutenberg 7256     # or name it
  python pipeline/sync.py giftofmagi --model tiny.en      # faster, a bit less exact

Steps: archive.org metadata -> download the 64 kbps mp3s -> Gutenberg EPUB -> book text
(paragraphs, headings, sentences) -> faster-whisper word timestamps -> align the spoken
words to the printed words -> site/books/<id>/book.json + site/books/index.json.

The site streams the mp3s straight from archive.org, so only the text + timings are stored.
"""
import argparse, bisect, collections, difflib, json, os, re, subprocess, sys, tempfile, time, unicodedata
import urllib.parse, urllib.request, zipfile
from pathlib import Path
from xml.etree import ElementTree as ET

ROOT = Path(__file__).resolve().parent.parent
BOOKS = ROOT / 'site' / 'books'
UA = {'User-Agent': 'librivox-read-along/1.0 (+https://github.com)'}


# Languages the sync handles: ISO 639-1 code (also Whisper's) -> Gutenberg's English name, and the
# values archive.org uses for it in a LibriVox item's "language" field. Scripts without spaces between
# words (Chinese, Japanese) and right-to-left ones are not handled yet.
LANGS = {
    'en': ('English', 'eng english en'), 'de': ('German', 'deu ger german de'),
    'fr': ('French', 'fre fra french fr'), 'es': ('Spanish', 'spa spanish es'),
    'it': ('Italian', 'ita italian it'), 'nl': ('Dutch', 'nld dut dutch nl'),
    'pt': ('Portuguese', 'por portuguese pt'), 'ru': ('Russian', 'rus russian ru'),
    'pl': ('Polish', 'pol polish pl'), 'fi': ('Finnish', 'fin finnish fi'),
    'sv': ('Swedish', 'swe swedish sv'), 'da': ('Danish', 'dan danish da'),
    'no': ('Norwegian', 'nor nob nno norwegian no'), 'el': ('Greek', 'ell gre greek el'),
    'la': ('Latin', 'lat latin la'), 'ca': ('Catalan', 'cat catalan ca'),
    'cs': ('Czech', 'ces cze czech cs'), 'hu': ('Hungarian', 'hun hungarian hu'),
    'ro': ('Romanian', 'ron rum romanian ro'), 'uk': ('Ukrainian', 'ukr ukrainian uk'),
}
LANG_OF = {v: code for code, (_, vals) in LANGS.items() for v in vals.split()}


def fold(s):
    """Lower case, accents off, letters and digits of any alphabet kept: 'Größe' -> 'grosse'."""
    t = unicodedata.normalize('NFKD', s.casefold())
    return ''.join(c for c in t if not unicodedata.combining(c))


def log(*a):
    print(*a, flush=True)


def get(url, timeout=120, tries=5):
    for n in range(tries):   # archive.org throws the odd 5xx on big downloads
        try:
            with urllib.request.urlopen(urllib.request.Request(url, headers=UA), timeout=timeout) as r:
                return r.read()
        except Exception as e:
            if n == tries - 1 or getattr(e, 'code', 500) in (400, 403, 404):
                raise
            log(f'   retry {n + 1}: {e}')
            time.sleep(8 * (n + 1))


# ------------------------------------------------------------------ LibriVox (archive.org)
def clean_html(s):
    s = re.sub(r'<[^>]+>', ' ', s or '')
    return re.sub(r'\s+', ' ', html_unescape(s)).strip()


def html_unescape(s):
    import html
    return html.unescape(s)


def part_title(t):
    """archive.org file titles are often slugs ("gift_of_the_magi", "01 - chapter_1"): make them readable."""
    t = re.sub(r'[_]+', ' ', t).strip()
    if t and t == t.lower():
        t = re.sub(r"(^|\s)([a-z])", lambda m: m.group(1) + m.group(2).upper(), t)
    return t


def cover_file(files):
    """The name of the recording's full-size cover picture, for link previews."""
    pics = [f for f in files if f['name'].lower().endswith(('.jpg', '.jpeg')) and not re.search(r'thu[mn]b', f['name'], re.I)]
    pics.sort(key=lambda f: (f.get('format') != 'Item Image', -int(f.get('size') or 0)))
    return pics[0]['name'] if pics else None


def librivox_item(ident):
    meta = json.loads(get(f'https://archive.org/metadata/{urllib.parse.quote(ident)}'))
    if not meta.get('metadata'):
        sys.exit(f'archive.org has no item "{ident}"')
    md = meta['metadata']
    one = lambda v: (v[0] if isinstance(v, list) else v) or ''
    coll = md.get('collection') or []
    coll = [coll] if isinstance(coll, str) else coll
    if 'librivoxaudio' not in coll:
        sys.exit(f'"{ident}" is not a LibriVox recording (only the archive.org librivoxaudio collection is supported).')
    files = [f for f in meta.get('files', []) if f.get('format') == '64Kbps MP3' or f['name'].endswith('_64kb.mp3')]
    if not files:
        sys.exit(f'{ident}: no 64 kbps mp3 files')

    def nat(s):
        return [int(t) if t.isdigit() else t.lower() for t in re.split(r'(\d+)', s)]
    files.sort(key=lambda f: nat(f['name']))
    desc = clean_html(one(md.get('description')))
    up, low = "A-ZÀ-ÖØ-ÞĀ-ŽА-ЯЁΑ-Ω", "a-zß-öø-ÿā-žа-яёα-ω'’-"
    name = rf"(?:[{up}][{low}]+|[{up}]\.)"
    said = (r"Read by|Gelesen von|Sprecher(?:in)?|Lu par|Lue par|Lecture par|Le[ií]d[oa] por|Narrad[oa] por|"
            r"Letto da|Letta da|Gelezen door|Voorgelezen door|Lid[oa] por|Читает|Читала|Читал|Czyta|Läst av|Lukija|Læst af|Lest av")
    nxt = r"\s+(?!(?:The|This|That|A|An|In|It|His|Her|When|One|After|On|For|Der|Die|Das|Le|La|Les|El|Il)\b)"
    m = re.search(rf"(?:{said}):?\s+({name}(?:{nxt}[{up}]\.)?(?:{nxt}{name})?)(?![\w'’])", desc)
    reader = m.group(1).strip() if m else ''
    raw_lang = [x.strip() for x in (md.get('language') if isinstance(md.get('language'), list) else [md.get('language') or 'eng'])]
    lang = next((LANG_OF[x.lower()] for x in raw_lang if x.lower() in LANG_OF), None)
    return {
        'id': ident, 'art': cover_file(meta['files']),
        # "… (version 3)", "… (solo version 2)", "… (dramatic reading)" -> "…"
        'title': re.sub(r'\s*\((?:[\w ]*\b)?(?:version|v\.?)\s*\d+\)\s*$|\s*\(dramati[cz] reading[^)]*\)\s*$|,\s*version\s*\d+\s*$', '',
                        one(md.get('title')), flags=re.I).strip(),
        'author': one(md.get('creator')),
        'reader': reader,
        'lang': lang, 'lang_raw': ', '.join(raw_lang),
        'files': [{'name': f['name'], 'title': part_title(f.get('title') or '')} for f in files],
        'hours': sum(clock(f.get('length')) for f in files) / 3600,
    }


# LibriVox catalog genre -> the site's genres (books/genres.json lists them; curate a book there to override)
LV_GENRES = [
    (r'detective|mystery|crime|suspense|espionage', 'Mystery'),
    (r'romance', 'Romance'),
    (r'horror|supernatural|gothic|ghost', 'Horror'),
    (r'science fiction|dystopi', 'Science fiction'),
    (r'fantas', 'Fantasy'),
    (r'adventure|nautical|war & military fiction|westerns?', 'Adventure'),
    (r"children", "Children's"),
    (r'myth|legend|fairy|folk|epic', 'Fairy tales & myths'),
    (r'humor|humour|satire|comed', 'Humour'),
    (r'short stor|short works', 'Short stories'),
    (r'poetry|poem|verse', 'Poetry'),
    (r'\bdrama\b|\bplays?\b', 'Plays'),
    (r'philosoph|self-help|religio|ethic', 'Philosophy'),
    (r'history|biograph|memoir|autobiograph|letters|science(?! fiction)|nature|travel(?! fiction)|politic', 'History & lives'),
    (r'christmas|holiday', 'Christmas & holidays'),
    (r'classics|literary fiction|published 1[5-8]', 'Classics'),
]


def librivox_genres(ident, title):
    """The site's genres for this recording, from the LibriVox catalog's genres for it. Best effort: [] if unknown."""
    try:
        t = re.sub(r'[:;(].*', '', title).strip()
        d = json.loads(get('https://librivox.org/api/feed/audiobooks/?format=json&extended=1&limit=50&title='
                           + urllib.parse.quote('^' + t), timeout=60, tries=2))
        names = next(([g['name'] for g in b.get('genres') or []] for b in d.get('books', [])
                      if (b.get('url_iarchive') or '').rstrip('/').split('/')[-1] == ident), [])
    except Exception as e:
        log(f'   no LibriVox genres: {e}')
        return []
    out = []
    for n in names:
        for pat, g in LV_GENRES:
            if re.search(pat, n, re.I) and g not in out:
                out.append(g)
    log(f"LibriVox genres {names} -> {out}")
    return out


def clock(v):
    """archive.org lengths come as seconds ("802.51") or clock time ("13:22", "1:02:03")."""
    try:
        t = 0.0
        for x in str(v or 0).split(':'):
            t = t * 60 + float(x)
        return t
    except ValueError:
        return 0.0


# ------------------------------------------------------------------ Project Gutenberg
def main_title(t):
    # 'Taras Bulba; a Tale of the Cossacks' -> 'Taras Bulba'
    return re.split(r'\s*[;:(]|,\s+(?:and|or)\b|\s+-\s+', t, maxsplit=1)[0].strip() or t


def gutenberg_search(title, author, lang='en'):
    out, seen = [], set()
    short, surname = main_title(title), (author or '').split()[-1:] or ['']
    words = lambda q: ' '.join(re.findall(r'\w+', q))
    queries = [words(q) for q in (f'{title} {author}' if author else title, f'{short} {surname[0]}', title, short)]
    if lang != 'en':   # Gutenberg's search takes a language filter, "l.de"
        queries = [f'{q} l.{lang}' for q in queries] + queries[1:2]
    for q in dict.fromkeys(queries):   # in order, without repeats
        try:
            s = get('https://www.gutenberg.org/ebooks/search.opds/?' + urllib.parse.urlencode(
                {'query': q, 'sort_order': 'downloads'}), tries=3).decode('utf-8', 'replace')
        except Exception as e:   # the search page goes down for hours at a time; the catalogue file stays up
            log(f'Gutenberg search is down ({e}); looking in the catalogue file instead')
            return catalogue_search(title, author, lang)
        for m in re.finditer(r'<entry>(.*?)</entry>', s, re.S):
            e = m.group(1)
            i = re.search(r'/ebooks/(\d+)\.opds', e)
            t = re.search(r'<title>(.*?)</title>', e, re.S)
            c = re.search(r'<content[^>]*>(.*?)</content>', e, re.S)
            if i and t and int(i.group(1)) not in seen:
                seen.add(int(i.group(1)))
                out.append({'id': int(i.group(1)), 'title': html_unescape(t.group(1)),
                            'by': html_unescape(c.group(1)) if c else ''})
        if len(out) >= 3:
            break
    return out


def catalogue_search(title, author, lang='en'):
    """Gutenberg's whole catalogue (one CSV, ~15 MB), for when its search page is down. Same result shape as
    gutenberg_search: books whose title has every word of the main title, by the author's surname first."""
    import csv, gzip, io
    path = os.path.join(os.path.expanduser('~/.cache/readalong'), 'pg_catalog.csv.gz')
    if not os.path.exists(path) or time.time() - os.path.getmtime(path) > 7 * 86400:
        os.makedirs(os.path.dirname(path), exist_ok=True)
        data = get('https://www.gutenberg.org/cache/epub/feeds/pg_catalog.csv.gz', timeout=300)
        with open(path + '.part', 'wb') as f:
            f.write(data)
        os.replace(path + '.part', path)
    key = lambda s: set(re.findall(r'\w+', fold(s).lower()))
    want = key(main_title(title)) - {'the', 'a', 'an', 'of', 'and'}
    surname = (key(author.split()[-1]) if author else set())
    out = []
    with gzip.open(path, 'rt', encoding='utf-8', newline='') as f:
        for r in csv.DictReader(f):
            if r.get('Type') != 'Text' or lang not in (r.get('Language') or '').split('; '):
                continue
            if want and want <= key(r['Title']):
                out.append({'id': int(r['Text#']), 'title': r['Title'].replace('\n', ' '),
                            'by': r['Authors'], 'mine': bool(surname & key(r['Authors']))})
    out.sort(key=lambda c: not c['mine'])
    return out[:12]


def gutenberg_shortlist(title, author, n=4, lang='en'):
    """Gutenberg books that look like this title by this author, best first (ties keep the
    most-downloaded first). Several, because editions and translations differ."""
    key = lambda s: ' '.join(re.findall(r'\w+', fold(s)))
    cands = gutenberg_search(title, author, lang)
    lname = LANGS.get(lang, ('English',))[0]
    surname = key(author).split()[-1] if author else ''
    def score(c):
        tag = re.search(r'\(((?:[^()]|\([^()]*\))*)\)\s*$', c['title'])   # "(German)", "(Modern Greek (1453-))"
        tag = tag.group(1) if tag and re.match(r'[A-Z]', tag.group(1)) else ''
        if (lname not in tag) if lang != 'en' else (tag and 'English' not in tag and re.fullmatch(r'[A-Z][a-z]+(?: [A-Z][a-z]+)*(?: \(.*\))?', tag)):
            return 0          # another language
        r = max(difflib.SequenceMatcher(None, key(title), key(c['title'])).ratio(),
                difflib.SequenceMatcher(None, key(main_title(title)), key(main_title(c['title']))).ratio())
        return r + (0.3 if surname and surname in key(c['by']) else 0)
    log('Gutenberg candidates: ' + '; '.join(f"#{c['id']} {c['title'][:40]} ({c['by'][:20]}) {score(c):.2f}" for c in cands[:6]))
    good = sorted((c for c in cands if score(c) >= 0.75), key=score, reverse=True)
    return [c['id'] for c in good[:n]]


# ------------------------------------------------------------------ EPUB -> blocks
BLOCK_TAGS = {'p', 'h1', 'h2', 'h3', 'h4', 'h5', 'h6', 'li', 'pre', 'dt', 'dd', 'blockquote', 'div'}
HEAD_TAGS = {'h1', 'h2', 'h3', 'h4'}


def epub_blocks(path):
    """[(text, is_heading, doc_index, after_break, images)] in reading order, Gutenberg boilerplate removed.
    after_break: the block follows a scene break (<hr>, or a line like "* * *").
    images: illustrations (paths inside the EPUB) that come just before this block."""
    import warnings
    from bs4 import BeautifulSoup, XMLParsedAsHTMLWarning
    warnings.filterwarnings('ignore', category=XMLParsedAsHTMLWarning)
    z = zipfile.ZipFile(path)
    cont = ET.fromstring(z.read('META-INF/container.xml'))
    opf_path = cont.find('.//{*}rootfile').get('full-path')
    opf = ET.fromstring(z.read(opf_path))
    base = os.path.dirname(opf_path)
    items = {i.get('id'): i.get('href') for i in opf.iter('{http://www.idpf.org/2007/opf}item')}
    spine = [items[r.get('idref')] for r in opf.iter('{http://www.idpf.org/2007/opf}itemref') if r.get('idref') in items]
    blocks = []
    brk = False
    imgs = []
    taken = set()        # pictures already attached to the paragraph they open
    for di, href in enumerate(spine):
        name = os.path.normpath(os.path.join(base, urllib.parse.unquote(href))).replace('\\', '/')
        try:
            soup = BeautifulSoup(z.read(name), 'lxml')
        except KeyError:
            continue
        body = soup.body
        if not body:
            continue
        for sel in ['#pg-header', '#pg-footer', '[id^=pg-machine]', '.pagenum', 'span.pagenum', 'script', 'style',
                    'sup.fnanchor', 'a.pginternal[href*="#Footnote"]', '.toc', 'table']:
            for el in body.select(sel):
                el.decompose()
        # innermost block elements only, so text is never taken twice
        for el in body.find_all(BLOCK_TAGS | {'hr', 'img'}):
            if el.name == 'hr':
                brk = True
                continue
            if el.name == 'img':
                if id(el) in taken:
                    continue
                src = el.get('src') or ''
                small = any(int(re.sub(r'\D', '', el.get(a) or '0') or 0) in range(1, 60) for a in ('width', 'height'))
                if src and not small and not src.startswith('data:'):
                    floats = 'float' in (el.get('style') or '') or 'float' in ' '.join(el.get('class') or [])
                    imgs.append((os.path.normpath(os.path.join(os.path.dirname(name), urllib.parse.unquote(src))).replace('\\', '/'),
                                 floats, (el.get('alt') or '').strip()))
                continue
            if el.find(BLOCK_TAGS):
                if el.name == 'div' or el.name == 'blockquote':
                    continue
            if any(p.name in BLOCK_TAGS - {'div', 'blockquote'} for p in el.parents):
                continue
            text = re.sub(r'[ \t\r\n]+', ' ', el.get_text(' ')).strip()
            text = re.sub(r' +([,.;:!?’”)])', r'\1', text)
            text = re.sub(r'([“‘(])\s+', r'\1', text)
            if re.match(r'(?i)the project gutenberg e-?book\b', text):
                continue
            if not text or not re.search(r'\w', text):
                if text:
                    brk = True    # "* * *", "———"
                continue
            head = el.name in HEAD_TAGS
            # a picture inside the paragraph, before any of its text (a drop cap), belongs before it
            for im in el.find_all('img'):
                before = ''.join(t for t in im.find_all_previous(string=True) if el in t.parents)
                if before.strip():
                    break
                src = im.get('src') or ''
                if src and not src.startswith('data:'):
                    floats = 'float' in (im.get('style') or '') or 'float' in ' '.join(im.get('class') or [])
                    imgs.append((os.path.normpath(os.path.join(os.path.dirname(name), urllib.parse.unquote(src))).replace('\\', '/'),
                                 floats, (im.get('alt') or '').strip()))
                    taken.add(id(im))
            blocks.append((text, head, di, brk and not head, imgs))
            brk = False
            imgs = []
    # older Gutenberg files keep the licence inline: cut at the START/END markers
    s = next((i for i, b in enumerate(blocks) if re.search(r'\*\*\*\s*START OF (THE|THIS) PROJECT GUTENBERG', b[0], re.I)), None)
    e = next((i for i, b in enumerate(blocks) if re.search(r'\*\*\*\s*END OF (THE|THIS) PROJECT GUTENBERG', b[0], re.I)), None)
    if s is not None or e is not None:
        blocks = blocks[(s + 1 if s is not None else 0):(e if e is not None else len(blocks))]
    return blocks


def repair_dropcaps(blocks, gid, work):
    """Illustrated editions often draw a chapter's first letter as a picture ("A" + "LICE was beginning"),
    so the text alone reads "LICE". Put the letter back: from the picture's alt text when it is a letter,
    else from Gutenberg's plain-text edition, which also tells whether the letter joins the next word
    ("ALICE") or stands alone ("A LARGE rose-tree"). Those pictures are then dropped."""
    txt = None
    def plain():
        nonlocal txt
        if txt is None:
            f = Path(work) / f'pg{gid}.txt'
            try:
                if not f.exists():
                    f.write_bytes(get(f'https://www.gutenberg.org/ebooks/{gid}.txt.utf-8'))
                txt = f.read_text(errors='replace')
            except Exception:
                txt = ''
        return txt
    words = None
    def vocab():
        nonlocal words
        if words is None:
            words = collections.Counter(w.lower() for b in blocks for w in re.findall(r"[A-Za-z']+", b[0]))
        return words
    out, fixed = [], 0
    for text, head, doc, brk, imgs in blocks:
        low = re.match(r'([a-z]+)\b', text)
        if imgs and not head and low:
            a = re.fullmatch(r'([“"‘\']?)([A-Z])', imgs[-1][2].replace('&quot;', '"'))
            t = plain() if a else ''
            hits = list(re.finditer(r"([‘’'“\"]?)" + a.group(2) + re.escape(low.group(1)) + r'\b', t)) if a and t else []
            hit = next((h for h in hits if h.group(1)), hits[0] if hits else None)   # prefer "’Twas" to a title's "Twas"
            if hit:
                text = hit.group(1) + a.group(2) + text
                imgs = imgs[:-1]
                fixed += 1
                out.append((text, head, doc, brk, imgs))
                continue
        m = re.match(r'([“"‘\']?)([A-Z][A-Z\']*)\b', text)
        # the rest of the word in small letters ("T" + "he children"): only when the picture says which letter
        low = re.match(r'([“"‘\']?)([a-z][a-z\']*)\b', text)
        if imgs and not head and low and not m:
            a = re.fullmatch(r'([“"‘\']?)([A-Z])', imgs[-1][2].replace('&quot;', '"'))
            if a:
                text = (a.group(1) or low.group(1)) + a.group(2) + text[len(low.group(1)):]
                imgs = imgs[:-1]
                fixed += 1
        if imgs and not head and m:
            path, floats, alt = imgs[-1]
            word = m.group(2)
            a = re.fullmatch(r'([“"‘\']?)([A-Z])', alt.replace('&quot;', '"'))
            letter, quote = (a.group(2), a.group(1)) if a else (None, '')
            if letter or floats:
                t = plain()
                if not letter and t:
                    hit = re.search(r'\b([A-Z])\s?' + re.escape(word) + r'\b', t)
                    letter = hit.group(1) if hit else None
                if not letter:   # the plain text lost it too: the letter that makes the book's commonest word
                    counts = vocab()
                    best = max('ABCDEFGHIJKLMNOPQRSTUVWXYZ', key=lambda c: counts.get((c + word).lower(), 0))
                    letter = best if counts.get((best + word).lower(), 0) >= 2 else None
                    t = ''
                if letter:
                    joined = bool(re.search(r'\b' + letter + re.escape(word) + r'\b', t)) if t else True
                    if t and not joined and not re.search(r'\b' + letter + r'\s' + re.escape(word) + r'\b', t):
                        joined = True
                    rest = text[len(m.group(1)):]
                    text = (quote or m.group(1)) + letter + ('' if joined else ' ') + rest
                    imgs = imgs[:-1]
                    fixed += 1
        out.append((text, head, doc, brk, imgs))
    if fixed:
        log(f'  restored {fixed} drop-cap letter(s)')
    return out


ABBR = ''.join(rf'(?<!\b{a}\.)' for a in (
    'Mr', 'Mrs', 'Ms', 'Dr', 'St', 'Jr', 'Sr', 'vs', 'Mt', 'Messrs', 'Capt', 'Col', 'Gen', 'Rev', 'Prof',
    'Mme', 'Mlle', 'Mgr', 'MM', 'Ste', 'Hr', 'Hrn', 'Fr', 'Frl', 'Nr', 'Sig', 'Sra', 'Srta', 'Dra', 'Dña', 'Dott',
    'Sta', 'Sto', 'Exc', 'Ilmo', 'gosp', 'ul', 'ca', 'bzw', 'usw', 'vgl', 'etc'))
ABBR += r'(?<!\b[A-ZÀ-ÞА-ЯΑ-Ω]\.)(?<!\b[a-zß-ÿа-яα-ω]\.)'


def sentences(text):
    parts = re.split(r'(?<=[.!?…])' + ABBR + r'([’”"\')\]»]*)\s+(?=[“"‘\'(\[«„¡¿—–-]?\s?\w)', text)
    out, buf = [], ''
    for k, p in enumerate(parts):
        if k % 2 == 0:
            # a fragment that starts in lower case continues the sentence ("z. B. so", "!» dit-il")
            first = next((c for c in p if c.isalpha()), '')
            if out and not buf and first.islower():
                buf = out.pop() + ' '
            buf += p
        else:
            out.append(buf + p); buf = ''
    if buf.strip():
        out.append(buf)
    # very long sentences (lists, run-ons) read badly as one highlight: split at ; or :
    final = []
    for s in out:
        if len(s) > 400:
            final += [x for x in re.split(r'(?<=[;:])\s+', s) if x]
        else:
            final.append(s)
    return [s.strip() for s in final if s.strip()]


PIECES = re.compile(r"[—–‐'’-]+|--")   # dashes, hyphens and apostrophes split a word into pieces


def norm(tok):
    return ''.join(c for c in fold(tok) if c.isalnum())


# ------------------------------------------------------------------ audio
def probe_duration(path):
    """Decoded length of an mp3 (packets x 1152 / rate), what a browser's timeline shows."""
    r = subprocess.run(['ffprobe', '-v', 'error', '-select_streams', 'a:0', '-count_packets', '-of', 'json',
                        '-show_entries', 'stream=sample_rate,nb_read_packets:format=duration', str(path)],
                       capture_output=True, text=True, check=True)
    j = json.loads(r.stdout)
    st = j['streams'][0]
    sr, pk = int(st['sample_rate']), int(st.get('nb_read_packets') or 0)
    return pk * (1152 if sr >= 32000 else 576) / sr if pk else float(j['format']['duration'])


def transcribe(path, model, cache, lang='en'):
    key = cache / (Path(path).name + f'.{model.model_name}.{lang}.json')
    if lang == 'en' and not key.exists() and (cache / (Path(path).name + f'.{model.model_name}.json')).exists():
        key = cache / (Path(path).name + f'.{model.model_name}.json')   # cache from before languages
    if key.exists():
        return json.loads(key.read_text())
    segs, _ = model.whisper.transcribe(str(path), language=lang, word_timestamps=True, beam_size=1,
                                       condition_on_previous_text=False, vad_filter=True)
    words = [[w.start, w.end, w.word.strip()] for s in segs for w in (s.words or [])]
    key.write_text(json.dumps(words))
    return words


class Model:
    def __init__(self, name, threads):
        from faster_whisper import WhisperModel
        self.model_name = name
        self.whisper = WhisperModel(name, device='cpu', compute_type='int8', cpu_threads=threads)


# ------------------------------------------------------------------ alignment
def lis(pairs):
    """Longest chain of pairs increasing in both i and j (pairs sorted by i)."""
    tails, tail_idx, prev = [], [], [-1] * len(pairs)
    for k, (_, j) in enumerate(pairs):
        p = bisect.bisect_left(tails, j)
        if p == len(tails):
            tails.append(j); tail_idx.append(k)
        else:
            tails[p] = j; tail_idx[p] = k
        prev[k] = tail_idx[p - 1] if p else -1
    out, k = [], tail_idx[-1] if tail_idx else -1
    while k >= 0:
        out.append(pairs[k]); k = prev[k]
    return out[::-1]


def align(a, b):
    """Map book tokens a[i] -> transcript tokens b[j]. Returns dict i -> j."""
    match = {}

    def rec(alo, ahi, blo, bhi, n):
        if alo >= ahi or blo >= bhi:
            return
        if (ahi - alo) * (bhi - blo) <= 250_000:
            sm = difflib.SequenceMatcher(None, a[alo:ahi], b[blo:bhi], autojunk=False)
            for bl in sm.get_matching_blocks():
                for k in range(bl.size):
                    match[alo + bl.a + k] = blo + bl.b + k
            return
        if n < 2:
            return
        ga, gb = {}, {}
        for i in range(alo, ahi - n + 1):
            ga.setdefault(tuple(a[i:i + n]), []).append(i)
        for j in range(blo, bhi - n + 1):
            gb.setdefault(tuple(b[j:j + n]), []).append(j)
        pairs = sorted((v[0], gb[g][0]) for g, v in ga.items() if len(v) == 1 and len(gb.get(g, ())) == 1)
        chain = lis(pairs)
        if not chain:
            return rec(alo, ahi, blo, bhi, n - 1) if n > 2 else None
        pi, pj = alo, blo
        for i, j in chain:
            if i < pi or j < pj:
                continue
            rec(pi, i, pj, j, n)
            for k in range(n):
                match[i + k] = j + k
            pi, pj = i + n, j + n
        rec(pi, ahi, pj, bhi, n)

    rec(0, len(a), 0, len(b), 6)
    return match


# ------------------------------------------------------------------ main
def check(ident, max_hours=None):
    """Cheap checks before any download: a LibriVox item, not too long. Returns the item."""
    item = librivox_item(ident)
    log(f"LibriVox {ident}: {item['title']} by {item['author']}, read by {item['reader'] or '?'}, "
        f"{len(item['files'])} files, {item['hours']:.1f} h, language {item['lang'] or item['lang_raw']}")
    if not item['lang']:
        sys.exit(f"Recordings in {item['lang_raw']} aren't supported yet. Supported: "
                 + ', '.join(n for n, _ in LANGS.values()) + '.')
    if max_hours and item['hours'] > max_hours:
        sys.exit(f"{item['title']} is {item['hours']:.1f} hours long; requests are limited to {max_hours:g} hours.")
    return item


def align_book(blocks, spoken, parts):
    """Line the printed words up with the spoken ones. Returns cues, chapters and the match
    (share of the words in the paragraphs that were read aloud that matched the transcript)."""
    # book tokens
    paras = []      # [{'h': bool, 'sents': [[token strings]], 'doc': int}]
    btok, bref = [], []   # normalized token, (para, sent, word)
    for pi, (text, head, doc, brk, pimgs) in enumerate(blocks):
        sents = [s.split() for s in sentences(text)] if not head else [text.split()]
        paras.append({'h': head, 'sents': sents, 'doc': doc, 'brk': brk, 'imgs': pimgs})
        for si, ws in enumerate(sents):
            for wi, w in enumerate(ws):
                # "men—wonderfully", "j’oserai", "là-bas": align each piece, time the word by its first
                for sub in PIECES.split(w):
                    n = norm(sub)
                    if n:
                        btok.append(n); bref.append((pi, si, wi))
    # Whisper writes the same words in pieces too ("j 'oserai", "là -bas"); every piece keeps its word's index
    stok, sref = [], []
    for j, (_, _, w) in enumerate(spoken):
        for sub in PIECES.split(w):
            n = norm(sub)
            if n:
                stok.append(n); sref.append(j)
    pm = align(btok, stok)
    m = {i: sref[k] for i, k in pm.items()}
    log(f'aligned {len(m)}/{len(btok)} book words to {len(stok)} spoken words')
    if not m:
        return None
    # keep the main run of matches: a story read from a big collection otherwise picks up stray matches of
    # common words far away, and the book would run on through the other stories' headings
    idx = sorted(m)
    runs, cur = [], [idx[0]]
    for a, b in zip(idx, idx[1:]):
        if b - a > 250:
            runs.append(cur); cur = []
        cur.append(b)
    runs.append(cur)
    # only small clusters are strays (a handful of common words); a long novel can have real sections split by a long
    # unmatched stretch (a different edition's preface, a passage the reader skipped), and those must stay
    biggest = max(runs, key=len)
    keep = [r for r in runs if len(r) >= 40 or r is biggest]
    if len(keep) < len(runs):
        keep_i = {i for r in keep for i in r}
        log(f'  dropped {len(runs) - len(keep)} stray run(s) of matches ({len(idx) - len(keep_i)} of {len(idx)} matched words)')
        m = {i: j for i, j in m.items() if i in keep_i}

    # time for every book token: matched -> spoken start; others interpolated
    ti = [None] * len(btok)
    for i, j in m.items():
        ti[i] = spoken[j][0]
    known = sorted(m)
    first, last = known[0], known[-1]
    for i in range(len(btok)):
        if ti[i] is None:
            k = bisect.bisect_left(known, i)
            lo, hi = (known[k - 1] if k else None), (known[k] if k < len(known) else None)
            if lo is None:
                ti[i] = spoken[m[hi]][0]
            elif hi is None:
                ti[i] = spoken[m[lo]][1]
            else:
                a, b = spoken[m[lo]][1], spoken[m[hi]][0]
                ti[i] = a + (b - a) * (i - lo) / (hi - lo)
    # per paragraph: matched share; keep paragraphs inside the read span that were actually read
    pstat = {}
    for k, (pi, si, wi) in enumerate(bref):
        s = pstat.setdefault(pi, [0, 0, k, k])
        s[0] += 1; s[1] += k in m; s[3] = k
    span_lo, span_hi = bref[first][0], bref[last][0]

    cues, chapters, pending_heads = [], [], []
    kept_n = kept_hit = 0
    images, pend_imgs = [], []
    tok_at = {}
    for k, r in enumerate(bref):
        tok_at.setdefault(r, k)
    for pi, P in enumerate(paras):
        st = pstat.get(pi)
        # a picture whose paragraph isn't shown moves to the next one that is. Before the story starts that means
        # a book's frontispiece; but when the story starts deep inside a collection, only the pictures just before
        # it belong to it (the others illustrate earlier stories)
        if pi >= span_lo or span_lo <= 60 or pi >= span_lo - 5:
            pend_imgs += P['imgs']
        if not st or pi > span_hi:
            continue
        if pi < span_lo:
            continue
        n, hit = st[0], st[1]
        if not P['h'] and (hit == 0 or n >= 6 and hit / n < 0.15):   # nobody read it (title-page small print too)
            continue          # a table of contents, illustration list, transcriber's note...
        kept_n += n; kept_hit += hit
        for si, ws in enumerate(P['sents']):
            times, hit_n = [], 0
            for wi, w in enumerate(ws):
                k = tok_at.get((pi, si, wi))
                times.append(ti[k] if k is not None else None)
                hit_n += k is not None and k in m
            # punctuation-only tokens borrow the next/previous time
            for x in range(len(times)):
                if times[x] is None:
                    times[x] = next((t for t in times[x:] if t is not None), None) or (times[x - 1] if x else None)
            if not times or times[0] is None:
                continue
            for x in range(1, len(times)):      # keep monotonic
                times[x] = max(times[x], times[x - 1])
            start = times[0]
            if cues and start < cues[-1]['start']:
                start = cues[-1]['start']
                times = [max(t, start) for t in times]
            if pend_imgs:
                images += [{'c': len(cues), 'zip': z} for z in dict.fromkeys(pend_imgs)]
                pend_imgs = []
            if P['h']:
                pending_heads.append((len(cues), ' '.join(ws)))   # index of the cue about to be added
            cues.append({'start': start, 'para': pi, 'h': 1 if P['h'] else 2 if P['brk'] and si == 0 else 0,
                         'text': ' '.join(ws), 'w': times, 'hit': hit_n})

    # at either end, sentences with no word matched were never read: the next story's title in a collection,
    # a Gutenberg title line. (A heading at the very end is never read either.)
    while cues and (cues[-1]['hit'] == 0 or cues[-1]['h'] == 1):
        cues.pop()
    lead = 0
    while lead < len(cues) - 1 and cues[lead]['hit'] == 0 and cues[lead]['h'] != 1:
        lead += 1
    if lead:
        cues = cues[lead:]
        pending_heads = [(c - lead, t) for c, t in pending_heads if c >= lead]
        images = [dict(im, c=max(0, im['c'] - lead)) for im in images]
    pending_heads = [(c, t) for c, t in pending_heads if c < len(cues)]
    images = [im for im in images if im['c'] < len(cues)]
    # a heading nobody read, with no read text after it before the next heading ("KATE GREENAWAY" on a title
    # page, an "ILLUSTRATIONS" list), is dropped; renumber the chapter starts and pictures to match
    drop = set()
    for i, c in enumerate(cues):
        if c['h'] == 1 and c['hit'] == 0:
            j = i + 1
            while j < len(cues) and cues[j]['h'] != 1 and cues[j]['hit'] == 0:
                j += 1
            if j >= len(cues) or cues[j]['h'] == 1:
                drop.update(range(i, j))
    if drop:
        new_at, n = {}, 0
        for i in range(len(cues)):
            new_at[i] = n
            n += i not in drop
        cues = [c for i, c in enumerate(cues) if i not in drop]
        pending_heads = [(new_at[c], t) for c, t in pending_heads if c not in drop]
        images = [dict(im, c=min(new_at[im['c']], len(cues) - 1)) for im in images]

    # chapters: runs of consecutive headings become one chapter title
    k = 0
    while k < len(pending_heads):
        c, t = pending_heads[k]
        title = [t]
        while k + 1 < len(pending_heads) and pending_heads[k + 1][0] == pending_heads[k][0] + 1 and len(title) < 3:
            k += 1; title.append(pending_heads[k][1])
        chapters.append({'c': c, 't': ' · '.join(title)})
        k += 1
    if len(chapters) < 2 and len(parts) > 1:       # no headings: one chapter per audio file
        chapters, acc = [], 0.0
        starts = [c['start'] for c in cues]
        for p in parts:
            c = bisect.bisect_left(starts, acc + 1.0)
            if c < len(cues) and (not chapters or chapters[-1]['c'] != c):
                chapters.append({'c': c, 't': p['t'] or f'Part {len(chapters) + 1}'})
            acc += p['d']
    if chapters and chapters[0]['c'] != 0:
        chapters.insert(0, {'c': 0, 't': 'Opening'})

    return {'cues': cues, 'chapters': chapters, 'images': images, 'match': round(kept_hit / max(1, kept_n), 3)}


MIN_MATCH = 0.8


def image_size(path):
    r = subprocess.run(['ffprobe', '-v', 'error', '-select_streams', 'v:0', '-show_entries', 'stream=width,height',
                        '-of', 'csv=p=0', str(path)], capture_output=True, text=True)
    try:
        w, h = (int(x) for x in r.stdout.strip().split(',')[:2])
        return w, h
    except ValueError:
        return 0, 0


def save_images(epub, images, dest):
    """Copy the illustrations out of the EPUB into dest/img, scaled down to at most 900 px wide.
    Skipped: tiny images, small floating ones (drop caps, ornaments) and repeats of a picture already used."""
    out, z, seen = [], zipfile.ZipFile(epub), set()
    (dest / 'img').mkdir(parents=True, exist_ok=True)
    for f in (dest / 'img').iterdir():
        f.unlink()
    n = 0
    for im in images:
        path, floats = im['zip'][:2]
        if path in seen:
            continue
        seen.add(path)
        try:
            data = z.read(path)
        except KeyError:
            continue
        with tempfile.NamedTemporaryFile(suffix=Path(path).suffix) as tf:
            tf.write(data); tf.flush()
            w, h = image_size(tf.name)
        if w and h and (min(w, h) < 120 or floats and max(w, h) < 400):
            log(f'  skipping {Path(path).name} ({w}x{h}{", floating" if floats else ""}): decoration')
            continue
        n += 1
        im = {'c': im['c'], 'zip': path}
        ext = Path(im['zip']).suffix.lower()
        ext = '.png' if ext in ('.png', '.gif') else '.jpg'
        target = dest / 'img' / f'{n:02d}{ext}'
        with tempfile.NamedTemporaryFile(suffix=Path(im['zip']).suffix) as tf:
            tf.write(data); tf.flush()
            r = subprocess.run(['ffmpeg', '-v', 'error', '-y', '-i', tf.name, '-vf', "scale='min(900,iw)':-2",
                                *(['-q:v', '4'] if ext == '.jpg' else []), str(target)], capture_output=True)
        if r.returncode or not target.exists():
            target.write_bytes(data)
        out.append({'c': im['c'], 'src': f'img/{target.name}'})
    return out


def build(ident, gutenberg=None, model_name=None, threads=4, work=None, keep_audio=False, max_hours=None,
          min_match=MIN_MATCH, parts_wanted=None, book_id=None, title=None, with_images=False, text_recipe=None):
    t0 = time.time()
    item = check(ident, max_hours)
    if parts_wanted:   # only some files of the recording, e.g. one story of a collection
        item['files'] = [f for k, f in enumerate(item['files'], 1) if k in parts_wanted]
        log('Using parts ' + ', '.join(f"{k}: {f['title']}" for k, f in zip(parts_wanted, item['files'])))
    if title:
        item['title'] = title
    lang = item['lang']
    # English: the English-only base model. Other languages: the multilingual small model (the base one
    # mishears too much to align well); an English-only model name is swapped for its multilingual twin.
    model_name = model_name or ('base.en' if lang == 'en' else 'small')
    if lang != 'en' and model_name.endswith('.en'):
        model_name = model_name[:-3]
    log(f'Language {LANGS[lang][0]}, Whisper model {model_name}')
    recipe = None
    if text_recipe:    # a text that isn't on Project Gutenberg (see pipeline/ocr_text.py)
        import ocr_text
        recipe = ocr_text.load_recipe(text_recipe)
        cands = ['text']
    else:
        cands = [gutenberg] if gutenberg else gutenberg_shortlist(item['title'], item['author'], lang=lang)
    if not cands:
        sys.exit('No Project Gutenberg book with this title and author was found. '
                 'Request it again with a Gutenberg number on the gutenberg: line.')
    log('Texts to try: ' + ', '.join(f'#{g}' if isinstance(g, int) else g for g in cands))

    work = Path(work or tempfile.mkdtemp(prefix='rasync-'))
    (work / 'audio').mkdir(parents=True, exist_ok=True)
    cache = work / 'transcripts'; cache.mkdir(exist_ok=True)

    model = Model(model_name, threads)
    parts, spoken, offset = [], [], 0.0
    for k, f in enumerate(item['files']):
        p = work / 'audio' / f['name']
        url = f"https://archive.org/download/{ident}/{urllib.parse.quote(f['name'])}"
        if not p.exists():
            p.with_suffix('.part').write_bytes(get(url, 900))
            p.with_suffix('.part').rename(p)
        d = probe_duration(p)
        ts = time.time()
        words = transcribe(p, model, cache, lang)
        log(f'  [{k + 1}/{len(item["files"])}] {f["name"]}  {d / 60:.1f} min, {len(words)} words, '
            f'{d / max(0.1, time.time() - ts):.0f}x realtime')
        for s, e, w in words:
            spoken.append((offset + s, offset + e, w))
        parts.append({'url': url, 'd': round(d, 3), 't': f['title']})
        offset += d
        if not keep_audio:
            p.unlink()

    # the transcript is done once; each candidate text only costs a download and an alignment
    best, tried = None, []
    for gid in cands:
        epub = work / f'pg{gid}.epub'
        try:
            if recipe:
                blocks = ocr_text.ocr_blocks(recipe, work, get)
            else:
                if not epub.exists():
                    epub.write_bytes(get(f'https://www.gutenberg.org/ebooks/{gid}.epub3.images'))
                blocks = repair_dropcaps(epub_blocks(epub), gid, work)
        except Exception as e:
            log(f'  Gutenberg #{gid}: could not read it ({e})'); tried.append((gid, None)); continue
        r = align_book(blocks, spoken, parts)
        if r:
            r['epub'] = epub
        pct = r['match'] if r else 0.0
        log(f'  Gutenberg #{gid}: {len(blocks)} text blocks, {pct * 100:.1f}% matched')
        tried.append((gid, pct))
        if r and (not best or pct > best[1]['match']):
            best = (gid, r)
        if pct >= 0.9:
            break          # clearly the right text
    if not best or best[1]['match'] < min_match:
        got = ', '.join(f'#{g} {p * 100:.0f}%' if p is not None else f'#{g} unreadable' for g, p in tried)
        sys.exit(f'No text matched the recording well enough (needs {min_match * 100:.0f}%; tried {got}). '
                 'The reading probably follows another edition or translation. Find the one it uses '
                 '(the LibriVox page links its source text) and request again with that Gutenberg number.')
    gid, r = best
    cues, chapters = r['cues'], r['chapters']

    cs = lambda t: int(round(t * 100))
    words_total = sum(len(c['text'].split()) for c in cues)
    out = {
        'v': 1, 'id': book_id or ident, 'item': ident, 'title': item['title'], 'author': item['author'],
        'reader': item['reader'], 'lang': lang, 'genres': librivox_genres(ident, item['title']),
        'gutenberg': None if recipe else gid, 'duration': round(offset, 2), 'match': r['match'],
        'parts': parts, 'chapters': chapters,
        # cue = [start cs, paragraph, kind (0 text, 1 heading, 2 first sentence after a scene break), text,
        #        word starts as cs offsets from the cue start]
        'cues': [[cs(c['start']), c['para'], c['h'], c['text'], [cs(t) - cs(c['start']) for t in c['w']]] for c in cues],
    }
    if item['art']:
        out['art'] = item['art']      # the cover on archive.org, for link previews (books synced earlier: covers.json)
    dest = BOOKS / (book_id or ident)
    dest.mkdir(parents=True, exist_ok=True)
    if recipe:
        out['text'] = recipe.get('source')
        # figures are linked, not copied: {c: first cue it goes with, src: image URL, fig: number, cap: caption}
        out['figures'] = [{'c': im['c'], 'src': ocr_text.figure_url(recipe, int(im['zip'][0][4:])),
                           'th': ocr_text.figure_thumb(recipe, int(im['zip'][0][4:])),
                           'fig': int(im['zip'][0][4:]), 'cap': im['zip'][2]} for im in r['images']]
        log(f"{len(out['figures'])} figures linked")
    elif with_images and r['images']:
        out['images'] = save_images(r['epub'], r['images'], dest)
        out['cover'] = out['images'][0]['src'] if out['images'] else None
        log(f"{len(out['images'])} illustrations saved")
    (dest / 'book.json').write_text(json.dumps(out, ensure_ascii=False, separators=(',', ':')))
    update_index()
    log(f"done: {len(cues)} sentences, {len(chapters)} chapters, {words_total} words, "
        f"{out['match'] * 100:.1f}% matched, {offset / 3600:.2f} h audio in {(time.time() - t0) / 60:.1f} min")
    return out


def update_index():
    books = []
    gf = BOOKS / 'genres.json'     # curated genres win over the ones the sync guessed from LibriVox
    curated = json.loads(gf.read_text()).get('books', {}) if gf.exists() else {}
    for f in sorted(BOOKS.glob('*/book.json')):
        j = json.loads(f.read_text())
        books.append({k: j[k] for k in ('id', 'title', 'author', 'reader', 'duration', 'match', 'gutenberg')}
                     | {k: j[k] for k in ('item', 'cover') if j.get(k)}
                     | {'lang': j.get('lang', 'en'), 'genres': curated.get(j['id']) or j.get('genres') or [],
                        'chapters': len(j['chapters']), 'added': int(f.stat().st_mtime)})
    prev = {}
    idx = BOOKS / 'index.json'
    if idx.exists():   # keep the first "added" time (git checkouts reset mtimes)
        prev = {b['id']: b.get('added') for b in json.loads(idx.read_text())}
    for b in books:
        b['added'] = prev.get(b['id']) or b['added']
    books.sort(key=lambda b: b['title'].lower())
    idx.write_text(json.dumps(books, ensure_ascii=False, indent=1))


def main():
    ap = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    ap.add_argument('librivox', nargs='?', help='archive.org identifier of the LibriVox recording (or its URL)')
    ap.add_argument('--gutenberg', type=int, help='Project Gutenberg ebook number (default: search by title)')
    ap.add_argument('--model', help='faster-whisper model (default: base.en for English, small for other languages)')
    ap.add_argument('--threads', type=int, default=os.cpu_count() or 4)
    ap.add_argument('--work', help='working folder (downloads + transcript cache)')
    ap.add_argument('--keep-audio', action='store_true')
    ap.add_argument('--max-hours', type=float, help='refuse recordings longer than this')
    ap.add_argument('--min-match', type=float, default=MIN_MATCH,
                    help=f'publish only if at least this share of the read text matched (default {MIN_MATCH})')
    ap.add_argument('--check', action='store_true', help='only check the recording (LibriVox? length?) and exit')
    ap.add_argument('--reindex', action='store_true', help='only rebuild site/books/index.json from the book folders')
    ap.add_argument('--parts', help='use only these files of the recording, 1-based: "1" or "1,2,5"')
    ap.add_argument('--id', help='book id (default: the archive.org identifier); for one story out of a collection')
    ap.add_argument('--title', help='title to show (default: the recording\'s)')
    ap.add_argument('--text', help='JSON recipe for a text that is not on Project Gutenberg (pipeline/texts/)')
    ap.add_argument('--images', action='store_true', help='keep the EPUB\'s illustrations (kids\' books)')
    a = ap.parse_args()
    if a.reindex:
        update_index()
        return
    if not a.librivox:
        ap.error('give an archive.org identifier')
    ident = re.sub(r'^.*archive\.org/(details|download)/', '', a.librivox).strip('/').split('/')[0]
    if not re.fullmatch(r'[A-Za-z0-9._-]+', ident):
        sys.exit(f'not an archive.org identifier: {a.librivox}')
    if a.check:
        check(ident, a.max_hours)
        return
    if a.id and not re.fullmatch(r'[A-Za-z0-9._-]{1,120}', a.id):
        sys.exit('--id: letters, digits, . _ - only')
    parts = [int(x) for x in re.findall(r'\d+', a.parts)] if a.parts else None
    build(ident, a.gutenberg, a.model, a.threads, a.work, a.keep_audio, a.max_hours, a.min_match,
          parts, a.id, a.title, a.images, a.text)


if __name__ == '__main__':
    main()

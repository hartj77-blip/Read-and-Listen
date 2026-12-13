"""Text for books that are not on Project Gutenberg: the OCR text of a scanned edition on archive.org,
cleaned into the same blocks `sync.epub_blocks` returns, with figures linked to image files hosted elsewhere.

A recipe (JSON, in pipeline/texts/) says where the text is and which part of it the recording reads:
  { "url": "<archive.org _djvu.txt>",
    "start": {"re": "^EMBRYOLOGY\\.", "nth": 2},        # first line of the text (nth match, 1-based)
    "end":   {"re": "^SYNDESMOLOGY\\.", "nth": 2},      # first line after it
    "figures": {"base": "https://upload.wikimedia.org/wikipedia/commons/", "thumb_width": 250,
                "files": {"1": ["Gray1.jpg", 360], ...},      # figure number -> file name and width
                "captions": {"1": "Diagram of a cell.", ...}},  # optional: from pipeline/figure_captions.py
    "source": "Gray's Anatomy, 1918" }
"""
import json
import re
from pathlib import Path

FIG_REF = re.compile(r'\bFigs?\.\s*(\d{1,4})(?:\s*(?:,|and|&|–|-)\s*(\d{1,4}))?', re.I)
CAPTION = re.compile(r'^F\S{1,3}\.?\s*(\d{1,4})\s*[.,]?\s*[—–-]+\s*(.*)$', re.I)
RUNNING = re.compile(r'^(?:\d{1,4}\s+[A-Z][A-Z ,\'.&-]{3,}|[A-Z][A-Z ,\'.&-]{3,}\s+\d{1,4})\s*$')
SENT_END = re.compile(r'[.?!:;)\]"”’]\s*$')


def _slice(lines, rule_start, rule_end):
    def find(rule, begin=0):
        rx, n = re.compile(rule['re']), rule.get('nth', 1)
        for i in range(begin, len(lines)):
            if rx.search(lines[i].strip()):
                n -= 1
                if not n:
                    return i
        raise SystemExit(f"OCR text: no line matches {rule['re']!r} (match {rule.get('nth', 1)})")
    a = find(rule_start)
    return lines[a:find(rule_end, a + 1)]


def _is_head(s):
    letters = [c for c in s if c.isalpha()]
    if len(letters) < 4 or any(c.islower() for c in letters):
        return False
    words = s.split()
    return len(words) <= 14 and (s.rstrip().endswith('.') or len(words) >= 3)


def clean_blocks(raw_lines):
    """[(kind, text)] kind 'p' (paragraph), 'h' (heading) or 'cap' (figure caption), in reading order."""
    paras, cur = [], []
    for ln in raw_lines + ['']:
        ln = re.sub(r'\s+', ' ', ln.replace('­', '')).strip()
        if not ln:
            if cur:
                paras.append(cur); cur = []
            continue
        if re.fullmatch(r'\(?\d{1,4}\)?', ln) or RUNNING.match(ln):
            continue                       # page numbers and running heads
        ln = re.sub(r'^(?:\d{1,4}\s+)?(?:OSTEOLOGY|EMBRYOLOGY|THE [A-Z ]{3,40}?)\s+(?=[a-z])', '', ln)   # head glued to text
        cur.append(ln)
    out = []
    for lines in paras:
        txt = ''
        for ln in lines:
            if txt.endswith('-') and ln[:1].islower() and not txt.endswith(' -'):
                txt = txt[:-1] + ln         # "devel- oped": a word broken at the end of a line
            else:
                txt = (txt + ' ' + ln).strip()
        out.append(txt)
    # a paragraph that runs over a page break was split in two: glue a lower-case start onto an open end
    glued = []
    for t in out:
        if glued and t[:1].islower() and not SENT_END.search(glued[-1]) and not _is_head(glued[-1]):
            glued[-1] += ' ' + t
        else:
            glued.append(t)
    res, last_head = [], ('', -99)
    for t in glued:
        m = CAPTION.match(t)
        if m:
            res.append(('cap', f'{int(m.group(1))}\t{m.group(2).strip()}'))
        elif _is_head(t):
            key = re.sub(r'\W+', ' ', t.lower()).strip()
            if key == last_head[0] and len(res) - last_head[1] < 60:
                continue                    # the running head at the top of each page
            last_head = (key, len(res))
            res.append(('h', t.title() if t.isupper() else t))
        elif len(t.split()) < 7 and not SENT_END.search(t):
            continue                        # labels from inside a figure
        else:
            res.append(('p', t))
    return res


def _upload_path(recipe, name):
    import hashlib
    h = hashlib.md5(name.encode()).hexdigest()
    return h[0], h[:2]


def figure_url(recipe, n):
    """The image file itself on upload.wikimedia.org (a CDN path, so no thumbnail has to be made)."""
    f = recipe['figures']
    if str(n) not in f['files']:
        return None
    name = f['files'][str(n)][0]
    a, b = _upload_path(recipe, name)
    return f"{f['base']}{a}/{b}/{name}"


def figure_thumb(recipe, n):
    f = recipe['figures']
    if str(n) not in f['files']:
        return None
    name, w = f['files'][str(n)]
    a, b = _upload_path(recipe, name)
    tw = f['thumb_width']
    if not name.endswith('.svg') and w <= tw:
        return figure_url(recipe, n)
    return f"{f['base']}thumb/{a}/{b}/{name}/{tw}px-{name}" + ('.png' if name.endswith('.svg') else '')


def ocr_blocks(recipe, work, get):
    """Blocks in sync.epub_blocks' shape: (text, is_heading, doc_index, after_break, images), where an image
    is ('fig:<n>', False, caption). A figure goes before the first paragraph that mentions it."""
    f = Path(work) / 'ocr.txt'
    if not f.exists():
        f.write_bytes(get(recipe['url'], 600))
    lines = f.read_text(errors='replace').splitlines()
    items = clean_blocks(_slice(lines, recipe['start'], recipe['end']))
    captions = {}
    for kind, t in items:
        if kind == 'cap':
            n, cap = t.split('\t', 1)
            captions.setdefault(int(n), cap)
    captions.update({int(n): c for n, c in recipe['figures'].get('captions', {}).items()})   # Commons beats OCR
    blocks, placed, pending = [], set(), []
    for kind, t in items:
        if kind == 'cap':
            n = int(t.split('\t', 1)[0])
            if n not in placed and n not in {p for p in pending}:
                pending.append(n)          # not mentioned in the text so far: goes with the next paragraph
            continue
        imgs = []
        if kind == 'p':
            for m in FIG_REF.finditer(t):
                lo, hi = int(m.group(1)), int(m.group(2) or m.group(1))
                nums = range(lo, hi + 1) if 0 <= hi - lo <= 4 else (lo, hi)
                for n in nums:
                    if n not in placed and figure_url(recipe, n):
                        imgs.append((f'fig:{n}', False, captions.get(n, ''))); placed.add(n)
            for n in pending:
                if n not in placed and figure_url(recipe, n):
                    imgs.append((f'fig:{n}', False, captions.get(n, ''))); placed.add(n)
            pending = []
        blocks.append((t, kind == 'h', 0, False, imgs))
    return blocks


def load_recipe(path):
    return json.loads(Path(path).read_text())

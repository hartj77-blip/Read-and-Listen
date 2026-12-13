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
# a figure number the OCR misread: letters for digits ("Fig. S3", "1G9", "ITO"), "()" for 0, a stray dot ("1.35")
FIG_LIST = re.compile(r'\bFigs?\.\s+(?:\((?!\)))?(?:\(\)|[^)]){0,40}')       # "Fig. 12" or "Figs. S7 and SS, 89"
FIG_NUM = re.compile(r'(^|\(|\s|,)((?:\(\)|[0-9IlSGOoBT]){1,5}(?:\.\d{1,3})?)(?=[)\].,;:\s]|$)')
OCR_DIGITS = str.maketrans({'I': '1', 'l': '1', 'S': '8', 'B': '8', 'G': '6', 'O': '0', 'o': '0', 'T': '7'})


def fix_figure_refs(text, have, fixes=()):
    """Repairs figure numbers in a paragraph. A repaired number is kept only if that figure exists (have); misreads
    that are still digits ("Fig. 60" printed as 69) can't be told apart, so the recipe lists those as "text_fixes":
    [[old, new], ...], plain replacements with the same number of words."""
    for old, new in fixes:
        text = text.replace(old, new)

    def repair(m):
        tok = m.group(2)
        num = tok.replace('()', '0').replace('.', '').translate(OCR_DIGITS)
        if num == tok or len(tok) < 2 or not num.isdigit() or num.startswith('0') or int(num) not in have:
            return m.group(0)                       # a lone letter is a part label ("Fig. 65, A and B")
        return m.group(1) + num

    def in_list(m):   # the numbers after "Fig." / "Figs.", up to the closing bracket
        head = re.match(r'Figs?\.\s+(?:\((?!\)))?', m.group(0)).group(0)
        return head + FIG_NUM.sub(repair, m.group(0)[len(head):])
    return FIG_LIST.sub(in_list, text)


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
    have = {int(n) for n in recipe['figures']['files']}
    fixes = recipe.get('text_fixes', [])
    blocks, placed, pending = [], set(), []
    for kind, t in items:
        if kind == 'p':
            t = fix_figure_refs(t, have, fixes)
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


def first_mentions(paras, have):
    """{figure number: index of the first paragraph that mentions it}, as ocr_blocks places them."""
    first = {}
    for k, t in enumerate(paras):
        for m in FIG_REF.finditer(t):
            lo, hi = int(m.group(1)), int(m.group(2) or m.group(1))
            for n in (range(lo, hi + 1) if 0 <= hi - lo <= 4 else (lo, hi)):
                if n in have:
                    first.setdefault(n, k)
    return first


def repair_book(recipe_path, book_path):
    """Applies fix_figure_refs to a book already synced from this recipe, without a new sync: each paragraph's
    sentences are joined, repaired and split again at the same word counts, so every word keeps its time. A figure
    that a repaired reference mentions earlier than where it was placed moves there."""
    recipe, book = load_recipe(recipe_path), json.loads(Path(book_path).read_text())
    have, fixes = {int(n) for n in recipe['figures']['files']}, recipe.get('text_fixes', [])
    cues, groups = book['cues'], []
    for i, c in enumerate(cues):
        if c[2] == 1:
            continue
        if groups and cues[groups[-1][-1]][1] == c[1] and groups[-1][-1] == i - 1:
            groups[-1].append(i)
        else:
            groups.append([i])
    have_before = first_mentions([' '.join(cues[i][3] for i in g) for g in groups], have)
    changed = 0
    for g in groups:
        words = [cues[i][3].split(' ') for i in g]
        old = ' '.join(' '.join(w) for w in words)
        new = fix_figure_refs(old, have, fixes)
        if new == old:
            continue
        nw = new.split(' ')
        if len(nw) != sum(len(w) for w in words):
            print('skipped (word count changed):', new[:80]); continue
        k = 0
        for i, w in zip(g, words):
            cues[i][3] = ' '.join(nw[k:k + len(w)]); k += len(w)
        changed += 1
    # a figure moves only when a repaired reference now mentions it before where it was placed (placements made at
    # sync time follow the printed paragraphs, which these sentence groups sometimes split, so they are left alone)
    first = first_mentions([' '.join(cues[i][3] for i in g) for g in groups], have)
    moved = 0
    for f in book.get('figures', []):
        n = f['fig']
        if n in first and first[n] != have_before.get(n) and groups[first[n]][0] < f['c']:
            f['c'] = groups[first[n]][0]; moved += 1
    book['figures'].sort(key=lambda f: (f['c'], f['fig']))
    Path(book_path).write_text(json.dumps(book, ensure_ascii=False, separators=(',', ':')))
    print(f'{changed} paragraphs repaired, {moved} figures moved')


if __name__ == '__main__':
    import sys
    repair_book(*sys.argv[1:3])

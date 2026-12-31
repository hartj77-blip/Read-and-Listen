#!/usr/bin/env python3
"""Pages for search engines, built into the site folder just before it is published (see pages.yml).

The app itself lives behind #/ links, which search engines don't index. This writes plain HTML pages
that they can read, each linking into the app:
  book/<id>/index.html     one page per book: title, author, reader, length, genres, chapters, the opening lines
  genre/<slug>/index.html  one page per genre, listing its books
  author/<name>/           one page per author with two books or more, and author/ listing them
  collection/<slug>/       the lists in collections.json (by length, for English learners, for kids)
  guide/                   how to use the site in class and for learning English
  library/index.html       every book (books/ already holds the book data)
  privacy/                 what is counted and what isn't
  sitemap.xml              every page above, plus the home page
and puts a "Browse by genre" list of links into index.html (in place of <!-- seo:genres -->).

    python3 pipeline/seo.py site --base https://<owner>.github.io/<repo>/
"""
import argparse, html, json, re, unicodedata, urllib.parse
from pathlib import Path

SITE_NAME = 'Read & Listen'


def esc(s):
    return html.escape(str(s or ''), quote=True)


def slug(g):
    return re.sub(r'^-|-$', '', re.sub(r'[^a-z0-9]+', '-', re.sub(r"['’]", '', g.lower()).replace('&', 'and')))


def hours(sec):
    h, m = int(sec // 3600), int(sec % 3600 // 60)
    return f'{h} h {m} min' if h else f'{m} min'


def iso_duration(sec):
    sec = int(sec)
    return f'PT{sec // 3600}H{sec % 3600 // 60}M{sec % 60}S'


def excerpt(book, words=120):
    """The opening lines of the book (after its title page), for the page and its description."""
    start = book['chapters'][0]['c'] if book.get('chapters') else 0
    out, n, para = [], 0, None
    for c in book['cues'][start:]:
        if c[2] == 1:          # headings
            continue
        if para is not None and c[1] != para:
            out.append('\n')
        para = c[1]
        out.append(c[3])
        n += len(c[3].split())
        if n >= words:
            break
    text = re.sub(r' *\n *', '\n', ' '.join(out)).strip()
    return [p for p in text.split('\n') if p.strip()]


# the catalog's author names come from archive.org, which spells some of them several ways
AUTHORS = {
    'Arthur Conan Doyle': 'Sir Arthur Conan Doyle', 'Clement Clarke Moore': 'Clement C. Moore',
    'LeFanu, Joseph Sheridan': 'Joseph Sheridan Le Fanu', 'Vergilius Maro, Publius': 'Virgil',
    'Anne Bronte': 'Anne Brontë', 'Emily Bronte': 'Emily Brontë', 'Charlotte Bronte': 'Charlotte Brontë',
}


def author_name(a):
    """One spelling per author: "H.G. Wells" -> "H. G. Wells", "… (transl. Helen Zimmern)" -> "…"."""
    a = re.sub(r'\s*\((?:transl\.|pere)[^)]*\)|[,;]\s*(?:translated by|ed\.)\s.*$', '', a.replace('_', ' ')).strip()
    a = re.sub(r'\b([A-Z])\.(?=[A-Z])', r'\1. ', a)
    return AUTHORS.get(a, a)


def author_slug(a):
    return slug(unicodedata.normalize('NFKD', a).encode('ascii', 'ignore').decode())   # Brontë -> bronte


def related(b, books, n=8):
    """Books to go on with: up to 4 by the same author, then the ones sharing the most (and the rarest) genres."""
    size = {}
    for x in books:
        for g in x['genres']:
            size[g] = size.get(g, 0) + 1
    others = [x for x in books if x['id'] != b['id'] and x['title'] != b['title']]
    near = lambda x: abs(x['duration'] - b['duration'])
    same = sorted((x for x in others if x['by'] == b['by'] and b['by'] not in NOBODY), key=near)[:4]
    score = lambda x: sum(1 / size[g] for g in set(x['genres']) & set(b['genres']))
    rest = sorted((x for x in others if x not in same and x['by'] != b['by'] and x['lang'] == b['lang'] and score(x)),
                  key=lambda x: (-score(x), near(x)))
    seen, out = {x['title'] for x in same}, list(same)
    for x in rest:
        if len(out) == n:
            break
        if x['title'] not in seen:
            seen.add(x['title']); out.append(x)
    return out


NOBODY = ('Various', 'Unknown', 'Anonymous')

SHARE = '''<button class="share" type="button" hidden>Share</button>
<script>(() => { const b = document.querySelector('.share'), url = document.querySelector('link[rel=canonical]').href;
if (!navigator.share && !navigator.clipboard) return; b.hidden = false;
b.onclick = () => navigator.share ? navigator.share({ title: document.title, url }).catch(() => {})
  : navigator.clipboard.writeText(url).then(() => { b.textContent = 'Link copied'; }, () => {}); })();</script>
'''


def page(base, path, title, desc, body, extra_head='', image=None):
    url = base + path
    rel = '../' * path.count('/')
    return f'''<!doctype html>
<html lang="en">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<meta name="color-scheme" content="dark light">
<title>{esc(title)}</title>
<meta name="description" content="{esc(desc)}">
<link rel="canonical" href="{esc(url)}">
<meta property="og:type" content="website">
<meta property="og:site_name" content="{SITE_NAME}">
<meta property="og:title" content="{esc(title)}">
<meta property="og:description" content="{esc(desc)}">
<meta property="og:url" content="{esc(url)}">
<meta property="og:image" content="{esc(image or base + 'icon-512.png')}">
<meta name="twitter:card" content="summary">
<link rel="icon" href="{rel}icon.svg" type="image/svg+xml">
<link rel="stylesheet" href="{rel}style.css">
<style>
.seo{{max-width:760px;margin:0 auto;padding:28px 20px 60px;font-family:var(--ui);line-height:1.55}}
.seo h1{{font-family:var(--serif, Georgia, serif);font-size:32px;line-height:1.2;margin:8px 0 4px}}
.seo .by{{opacity:.8;margin:0 0 16px}}
.seo .cta{{display:inline-block;margin:12px 10px 16px 0;padding:12px 22px;border-radius:999px;background:var(--accent);color:#000;text-decoration:none;font-weight:600}}
.seo blockquote{{margin:16px 0;padding:0 0 0 16px;border-left:3px solid var(--line);font-family:var(--serif, Georgia, serif)}}
.seo .share{{margin-bottom:16px;padding:11px 20px;border-radius:999px;border:1px solid var(--line);background:none;color:inherit;font:inherit;cursor:pointer}}
.seo .share[hidden]{{display:none}} .seo .cover{{float:right;width:150px;margin:0 0 12px 20px;border-radius:6px}}
@media (max-width:480px){{.seo .cover{{width:104px}}}}
.seo p a,.seo li a{{color:var(--accent)}}
.seo ul.books{{list-style:none;padding:0}} .seo ul.books li{{margin:10px 0}}
.seo .tags a{{display:inline-block;margin:0 6px 6px 0;padding:4px 10px;border:1px solid var(--line);border-radius:999px;color:inherit;text-decoration:none;font-size:14px}}
.seo nav.crumbs{{font-size:14px;opacity:.8}} .seo nav.crumbs a{{color:inherit}}
.seo footer{{margin-top:40px;font-size:14px;opacity:.75}}
</style>
{extra_head}</head>
<body>
<main class="seo">
<nav class="crumbs"><a href="{rel}">{SITE_NAME}</a> · <a href="{rel}library/">All books</a> · <a href="{rel}author/">Authors</a> · <a href="{rel}guide/">For teachers and learners</a></nav>
{body}
<footer>Free public-domain audiobooks recorded by <a href="https://librivox.org/">LibriVox</a> volunteers, with
the <a href="https://www.gutenberg.org/">Project Gutenberg</a> text lit up word by word as it is read. Audio streams
from the <a href="https://archive.org/">Internet Archive</a>. No account, no ads, no sign-up.
<a href="{rel}privacy/">Privacy</a></footer>
</main>
<script src="{rel}config.js"></script><script src="{rel}count.js"></script>
<script>counter.count('/{path}', document.title)</script>
</body>
</html>
'''


def ld(obj):
    return '<script type="application/ld+json">' + json.dumps(obj, ensure_ascii=False).replace('</', '<\\/') + '</script>\n'


GUIDE = '''<h1>Read-along audiobooks for teachers and learners</h1>
<p>Read &amp; Listen plays a free audiobook while each word of the text lights up as it is spoken. There are {n} books,
nothing to install, no account and no ads. It works in the browser on phones, tablets and computers.</p>
<h2>In class</h2><ul>
<li>Every book has its own page. Press <b>Share</b> there, or in the reader, and post the link for your class.</li>
<li>On a projector, open <b>Aa</b> to make the text bigger, then fill the screen with the ⤢ button.</li>
<li>Tap any sentence to hear it again from there.</li></ul>
<h2>Learning English</h2><ul>
<li>Start with <a href="../collection/english-learners/">books in plainer English</a>.</li>
<li>Tap the speed (<b>1×</b>) to slow the voice down to 0.75×.</li>
<li>Press and hold a sentence to look up a word, copy the sentence or bookmark it.</li></ul>
<h2>Reading practice</h2><ul>
<li>In <b>Aa</b>, <b>Easy reading</b> sets short lines, wide spacing and Atkinson Hyperlegible, a typeface made for
low-vision readers.</li>
<li><b>Focus</b> lights only the sentence being read. Under <b>Customize</b>, the <b>Word</b> layout shows one word at a time.</li></ul>
<h2>Young children</h2><ul>
<li><a href="../#/kids">Kids mode</a> is a separate library with only children's books. See
<a href="../collection/read-along-for-kids/">all the read-along books for kids</a>.</li></ul>
<h2>Is it really free and legal?</h2>
<p>Yes. The recordings are made by LibriVox volunteers and given to the public domain, and the books are in the public
domain in the USA. Elsewhere, check your own country's rules. The site is
<a href="https://github.com/hartj77-blip/Read-and-Listen">open source</a>. Reading progress stays in your browser.</p>
'''


PRIVACY = '''<h1>Privacy</h1>
<p>There are no accounts, no ads and no tracking cookies. Your shelf, bookmarks, settings and place in each book are
kept in your own browser and are never sent to us.</p>
<h2>Visitor counts</h2>
<p>To know whether anyone uses the site, we count visits with <a href="https://www.goatcounter.com/">GoatCounter</a>.
It counts which pages and books are opened, when a book is first played, the site a visitor came from, and the country,
language, browser, system and screen width as totals. It sets no cookies and doesn't store IP addresses. To count a
person once, it keeps a code made from their IP address and browser in memory for up to 8 hours. Its own
<a href="https://www.goatcounter.com/help/privacy">privacy page</a> has the details.</p>
<p><b>Kids mode is never counted.</b></p>
<p><button id="cnt" class="share" type="button"></button></p>
<script>addEventListener('load', () => { const b = document.getElementById('cnt'); let on = localStorage.getItem('ra:nocount') !== '1';
const show = () => { b.textContent = on ? "Don't count me on this device" : "Not counted on this device. Count me again"; }; show();
b.onclick = () => { on = !on; counter.set(on); show(); }; });</script>
<h2>Other sites involved</h2>
<p>These see your IP address when your browser fetches something from them, as any website does:</p><ul>
<li>GitHub hosts this site and lists the book requests.</li>
<li>The Internet Archive streams the audio and most covers, and answers searches in Find.</li>
<li>Google Fonts supplies the typefaces.</li>
<li>Wiktionary is asked for a word when you look one up, and Wikimedia Commons supplies the figures in Gray's Anatomy.</li></ul>
'''


def build(site, base):
    books_dir = site / 'books'
    index = json.loads((books_dir / 'index.json').read_text())
    gfile = books_dir / 'genres.json'
    gj = json.loads(gfile.read_text()) if gfile.exists() else {}
    order = gj.get('order', [])
    for b in index:                      # curated genres win, as in the app
        b['genres'] = gj.get('books', {}).get(b['id']) or b.get('genres') or []
    covers = json.loads((books_dir / 'covers.json').read_text()) if (books_dir / 'covers.json').exists() else {}
    kids = [k['id'] for k in json.loads((books_dir / 'kids.json').read_text())] if (books_dir / 'kids.json').exists() else []
    for b in index:
        b['author'] = b['author'].replace('_', ' ')
        b['by'] = author_name(b['author'])
    by_author = {}
    for b in index:
        if b['by'] not in NOBODY:
            by_author.setdefault(b['by'], []).append(b)
    by_author = {a: bs for a, bs in by_author.items() if len(bs) > 1}   # one book is no list: its own page does

    def cover(b, art=None):
        """The book's cover at full size, for link previews (Facebook ignores pictures under 200 px)."""
        if b.get('cover'):
            return f"{base}books/{urllib.parse.quote(b['id'])}/{b['cover']}"
        item, name = b.get('item') or b['id'], art or covers.get(b.get('item') or b['id'])
        return (f'https://archive.org/download/{item}/{urllib.parse.quote(name)}' if name
                else f'https://archive.org/services/img/{item}')

    by_genre = {}
    for b in index:
        for g in b.get('genres') or []:
            by_genre.setdefault(g, []).append(b)
    genres = [g for g in order if g in by_genre] + sorted(g for g in by_genre if g not in order)
    urls = ['']

    def tag_links(gs, rel):
        return ''.join(f'<a href="{rel}genre/{slug(g)}/">{esc(g)}</a>' for g in gs)

    def book_list(bs, rel, key=lambda b: b['title'].lower()):
        return '<ul class="books">' + ''.join(
            f'<li><a href="{rel}book/{esc(b["id"])}/"><b>{esc(b["title"])}</b></a> by {esc(b["author"])}'
            f' · {hours(b["duration"])}</li>' for b in (sorted(bs, key=key) if key else bs)) + '</ul>'

    def list_page(path, title, desc, body, bs):
        """A page that is a list of books: a genre, an author, a collection."""
        data = {'@context': 'https://schema.org', '@type': 'CollectionPage', 'name': title, 'url': base + path,
                'hasPart': [{'@type': 'Audiobook', 'name': b['title'], 'url': f"{base}book/{b['id']}/"} for b in bs]}
        out = site / path
        out.mkdir(parents=True, exist_ok=True)
        (out / 'index.html').write_text(page(base, path, f'{title} – {SITE_NAME}', desc, body, ld(data), cover(bs[0])))
        urls.append(path)

    # one page per book
    for b in index:
        book = json.loads((books_dir / b['id'] / 'book.json').read_text())
        path = f"book/{b['id']}/"
        lines = excerpt(book)
        gs = b.get('genres') or []
        title = f"{b['title']} by {b['author']} – free audiobook with read-along text"
        desc = (f"Listen to {b['title']} by {b['author']} free, read by {b['reader'] or 'a LibriVox volunteer'} "
                f"({hours(b['duration'])}), and follow the text as each word lights up. "
                + (' '.join(lines)[:150].rsplit(' ', 1)[0] + '…' if lines else ''))
        art = cover(b, book.get('art'))
        by = esc(b['author'])
        if b['by'] in by_author:
            by = f'<a href="../../author/{author_slug(b["by"])}/">{by}</a>'
        item = esc(b.get('item') or b['id'])
        files = f'the recording’s MP3s from the <a href="https://archive.org/details/{item}">Internet Archive</a>'
        if b.get('gutenberg'):
            files = (f'the EPUB or Kindle file from <a href="https://www.gutenberg.org/ebooks/{b["gutenberg"]}">Project Gutenberg</a>'
                     f' and {files}')
        more = related(b, index)
        chapters = [c['t'] for c in book.get('chapters', []) if c.get('t')]
        body = f'''<img class="cover" src="{esc(art)}" alt="Cover of {esc(b['title'])}" loading="lazy">
<h1>{esc(b['title'])}</h1>
<p class="by">by {by} · read by {esc(b['reader'] or 'LibriVox volunteers')} · {hours(b['duration'])}</p>
<p class="tags">{tag_links(gs, '../../')}</p>
<a class="cta" href="../../#/read/{esc(b['id'])}">Listen and read along, free</a>
{SHARE}<p>A free audiobook: the public-domain LibriVox recording of <i>{esc(b['title'])}</i> with the
Project Gutenberg text on screen, each word highlighted as it is read aloud. Read along on your phone, tablet or
computer, change the speed, pick up where you left off.</p>
{'<h2>How it begins</h2><blockquote>' + ''.join(f'<p>{esc(p)}</p>' for p in lines) + '</blockquote>' if lines else ''}
{'<h2>Chapters</h2><ol>' + ''.join(f'<li>{esc(t)}</li>' for t in chapters[:80]) + '</ol>' if len(chapters) > 1 else ''}
<h2>Take it with you</h2><p>Want the files themselves? Download {files}, free.</p>
{'<h2>More like this</h2>' + book_list(more, '../../', None) if more else ''}
'''
        data = {
            '@context': 'https://schema.org', '@type': 'Audiobook', 'name': b['title'],
            'author': {'@type': 'Person', 'name': b['by']}, 'url': base + path, 'image': art,
            'inLanguage': b.get('lang', 'en'), 'duration': iso_duration(b['duration']),
            'isAccessibleForFree': True, 'genre': gs, 'publisher': {'@type': 'Organization', 'name': 'LibriVox'},
            'license': 'https://creativecommons.org/publicdomain/mark/1.0/',
        }
        if b.get('reader'):
            data['readBy'] = {'@type': 'Person', 'name': b['reader']}
        out = site / path
        out.mkdir(parents=True, exist_ok=True)
        (out / 'index.html').write_text(page(base, path, title, desc, body, ld(data), art))
        urls.append(path)

    # one page per genre
    for g in genres:
        path = f'genre/{slug(g)}/'
        bs = by_genre[g]
        desc = (f'{len(bs)} free {g.lower()} audiobooks to listen to while the text lights up word by word: '
                + ', '.join(b['title'] for b in bs[:6]) + ' and more.')
        body = (f'<h1>Free {esc(g.lower())} audiobooks</h1><p>{len(bs)} public-domain {esc(g.lower())} books, read aloud by '
                f'LibriVox volunteers, with the text on screen as it is read. <a href="../../#/catalog/{slug(g)}">Open them in the app</a>.</p>'
                f'<p class="tags">{tag_links([x for x in genres if x != g], "../../")}</p>{book_list(bs, "../../")}')
        list_page(path, f'Free {g.lower()} audiobooks with read-along text', desc, body, bs)

    # one page per author with two books or more, and a list of them
    names = sorted(by_author, key=lambda a: a.split()[-1].lower())
    for a in names:
        bs = sorted(by_author[a], key=lambda b: b['title'].lower())
        list_page(f'author/{author_slug(a)}/', f'Free {a} audiobooks with read-along text',
                  f'{len(bs)} free audiobooks by {a}, with the text lighting up word by word: '
                  + ', '.join(b['title'] for b in bs[:6]) + (' and more.' if len(bs) > 6 else '.'),
                  f'<h1>Free audiobooks by {esc(a)}</h1><p>{len(bs)} public-domain recordings by LibriVox volunteers, '
                  f'with the text on screen as it is read.</p>{book_list(bs, "../../")}', bs)
    path = 'author/'
    body = ('<h1>Free audiobooks by author</h1><ul class="books">'
            + ''.join(f'<li><a href="{author_slug(a)}/"><b>{esc(a)}</b></a> · {len(by_author[a])} audiobooks</li>' for a in names)
            + '</ul><p>Authors with one book are in <a href="../library/">all books</a>.</p>')
    (site / path / 'index.html').write_text(page(base, path, f'Free audiobooks by author – {SITE_NAME}',
        'Free audiobooks with read-along text by ' + ', '.join(sorted(by_author, key=lambda a: -len(by_author[a]))[:8]) + ' and more.', body))
    urls.append(path)

    # hand-picked and by-length collections (collections.json, next to this file)
    colls = []
    for c in json.loads((Path(__file__).parent / 'collections.json').read_text()):
        if c.get('kids'):
            bs = [b for b in index if b['id'] in kids]
        elif 'titles' in c:
            bs = [b for b in index if b['id'] in c['books'] or b['title'] in c['titles']]
        else:
            bs = [b for b in index if c.get('min', 0) <= b['duration'] < c.get('max', 1e9)]
        if not bs:
            continue
        bs.sort(key=lambda b: b['duration'])
        colls.append(c)
        others = f'<p><a class="cta" href="../../#/kids">Open Kids mode</a></p>' if c.get('kids') else ''
        list_page(f"collection/{c['slug']}/", c['title'], f"{len(bs)} free audiobooks with read-along text. {c['intro']}",
                  f"<h1>{esc(c['title'])}</h1><p>{esc(c['intro'])}</p>{others}{book_list(bs, '../../', None)}", bs)

    # how to use it for class, language learning and reading practice
    path = 'guide/'
    (site / path).mkdir(parents=True, exist_ok=True)
    (site / path / 'index.html').write_text(page(base, path, f'Free read-along audiobooks for teachers and learners – {SITE_NAME}',
        f'How to use {len(index)} free read-along audiobooks in class, at home and for learning English. No account, no ads.',
        GUIDE.format(n=len(index))))
    urls.append(path)

    # every book
    path = 'library/'
    body = (f'<h1>All {len(index)} free audiobooks</h1><p class="tags">{tag_links(genres, "../")}</p>'
            + book_list(index, '../'))
    (site / path).mkdir(parents=True, exist_ok=True)
    (site / path / 'index.html').write_text(page(base, path, f'All free audiobooks with read-along text – {SITE_NAME}',
        f'{len(index)} free public-domain audiobooks, from Pride and Prejudice to Sherlock Holmes, with the text highlighted as it is read.', body))
    urls.append(path)

    path = 'privacy/'
    (site / path).mkdir(parents=True, exist_ok=True)
    (site / path / 'index.html').write_text(page(base, path, f'Privacy – {SITE_NAME}',
        'What Read & Listen counts, what stays in your browser, and how to opt out.', PRIVACY))
    urls.append(path)

    # sitemap, and the genre links on the home page
    (site / 'sitemap.xml').write_text('<?xml version="1.0" encoding="UTF-8"?>\n<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">\n'
                                      + ''.join(f'<url><loc>{esc(base + u)}</loc></url>\n' for u in urls) + '</urlset>\n')
    home = site / 'index.html'
    links = (f'<nav class="browse" aria-label="Browse by genre"><h2>Browse free audiobooks by genre</h2><p>'
             + ' · '.join(f'<a href="genre/{slug(g)}/">{esc(g)}</a>' for g in genres)
             + f' · <a href="library/">All {len(index)} books</a></p><p>'
             + ' · '.join(f'<a href="collection/{c["slug"]}/">{esc(c["title"])}</a>' for c in colls)
             + ' · <a href="author/">Free audiobooks by author</a> · <a href="guide/">For teachers and learners</a></p></nav>')
    home.write_text(home.read_text().replace('<!-- seo:genres -->', links))
    print(f'{len(index)} book pages, {len(genres)} genre pages, {len(by_author)} author pages, {len(colls)} collections, sitemap with {len(urls)} pages')


if __name__ == '__main__':
    ap = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    ap.add_argument('site', help='the site folder to build into (a copy that is about to be published)')
    ap.add_argument('--base', required=True, help='the site\'s public address, ending in /')
    a = ap.parse_args()
    build(Path(a.site), a.base if a.base.endswith('/') else a.base + '/')

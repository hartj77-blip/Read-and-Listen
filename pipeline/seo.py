#!/usr/bin/env python3
"""Pages for search engines, built into the site folder just before it is published (see pages.yml).

The app itself lives behind #/ links, which search engines don't index. This writes plain HTML pages
that they can read, each linking into the app:
  book/<id>/index.html     one page per book: title, author, reader, length, genres, chapters, the opening lines
  genre/<slug>/index.html  one page per genre, listing its books
  library/index.html       every book (books/ already holds the book data)
  sitemap.xml              every page above, plus the home page
and puts a "Browse by genre" list of links into index.html (in place of <!-- seo:genres -->).

    python3 pipeline/seo.py site --base https://<owner>.github.io/<repo>/
"""
import argparse, html, json, re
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


def page(base, path, title, desc, body, extra_head=''):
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
<meta property="og:image" content="{esc(base)}icon-512.png">
<meta name="twitter:card" content="summary">
<link rel="icon" href="{rel}icon.svg" type="image/svg+xml">
<link rel="stylesheet" href="{rel}style.css">
<style>
.seo{{max-width:760px;margin:0 auto;padding:28px 20px 60px;font-family:var(--ui);line-height:1.55}}
.seo h1{{font-family:var(--serif, Georgia, serif);font-size:32px;line-height:1.2;margin:8px 0 4px}}
.seo .by{{opacity:.8;margin:0 0 16px}}
.seo .cta{{display:inline-block;margin:12px 0 20px;padding:12px 22px;border-radius:999px;background:var(--accent);color:#000;text-decoration:none;font-weight:600}}
.seo blockquote{{margin:16px 0;padding:0 0 0 16px;border-left:3px solid var(--line);font-family:var(--serif, Georgia, serif)}}
.seo ul.books{{list-style:none;padding:0}} .seo ul.books li{{margin:10px 0}}
.seo .tags a{{display:inline-block;margin:0 6px 6px 0;padding:4px 10px;border:1px solid var(--line);border-radius:999px;color:inherit;text-decoration:none;font-size:14px}}
.seo nav.crumbs{{font-size:14px;opacity:.8}} .seo nav.crumbs a{{color:inherit}}
.seo footer{{margin-top:40px;font-size:14px;opacity:.75}}
</style>
{extra_head}</head>
<body>
<main class="seo">
<nav class="crumbs"><a href="{rel}">{SITE_NAME}</a> · <a href="{rel}library/">All books</a></nav>
{body}
<footer>Free public-domain audiobooks recorded by <a href="https://librivox.org/">LibriVox</a> volunteers, with
the <a href="https://www.gutenberg.org/">Project Gutenberg</a> text lit up word by word as it is read. Audio streams
from the <a href="https://archive.org/">Internet Archive</a>. No account, no ads, no sign-up.</footer>
</main>
</body>
</html>
'''


def ld(obj):
    return '<script type="application/ld+json">' + json.dumps(obj, ensure_ascii=False).replace('</', '<\\/') + '</script>\n'


def build(site, base):
    books_dir = site / 'books'
    index = json.loads((books_dir / 'index.json').read_text())
    gfile = books_dir / 'genres.json'
    gj = json.loads(gfile.read_text()) if gfile.exists() else {}
    order = gj.get('order', [])
    for b in index:                      # curated genres win, as in the app
        b['genres'] = gj.get('books', {}).get(b['id']) or b.get('genres') or []
    by_genre = {}
    for b in index:
        for g in b.get('genres') or []:
            by_genre.setdefault(g, []).append(b)
    genres = [g for g in order if g in by_genre] + sorted(g for g in by_genre if g not in order)
    urls = ['']

    def tag_links(gs, rel):
        return ''.join(f'<a href="{rel}genre/{slug(g)}/">{esc(g)}</a>' for g in gs)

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
        chapters = [c['t'] for c in book.get('chapters', []) if c.get('t')]
        body = f'''<h1>{esc(b['title'])}</h1>
<p class="by">by {esc(b['author'])} · read by {esc(b['reader'] or 'LibriVox volunteers')} · {hours(b['duration'])}</p>
<p class="tags">{tag_links(gs, '../../')}</p>
<a class="cta" href="../../#/read/{esc(b['id'])}">Listen and read along, free</a>
<p>A free audiobook: the public-domain LibriVox recording of <i>{esc(b['title'])}</i> with the
Project Gutenberg text on screen, each word highlighted as it is read aloud. Read along on your phone, tablet or
computer, change the speed, pick up where you left off.</p>
{'<h2>How it begins</h2><blockquote>' + ''.join(f'<p>{esc(p)}</p>' for p in lines) + '</blockquote>' if lines else ''}
{'<h2>Chapters</h2><ol>' + ''.join(f'<li>{esc(t)}</li>' for t in chapters[:80]) + '</ol>' if len(chapters) > 1 else ''}
'''
        data = {
            '@context': 'https://schema.org', '@type': 'Audiobook', 'name': b['title'],
            'author': {'@type': 'Person', 'name': b['author']}, 'url': base + path,
            'inLanguage': b.get('lang', 'en'), 'duration': iso_duration(b['duration']),
            'isAccessibleForFree': True, 'genre': gs, 'publisher': {'@type': 'Organization', 'name': 'LibriVox'},
            'license': 'https://creativecommons.org/publicdomain/mark/1.0/',
        }
        if b.get('reader'):
            data['readBy'] = {'@type': 'Person', 'name': b['reader']}
        out = site / path
        out.mkdir(parents=True, exist_ok=True)
        (out / 'index.html').write_text(page(base, path, title, desc, body, ld(data)))
        urls.append(path)

    def book_list(bs, rel):
        return '<ul class="books">' + ''.join(
            f'<li><a href="{rel}book/{esc(b["id"])}/"><b>{esc(b["title"])}</b></a> by {esc(b["author"])}'
            f' · {hours(b["duration"])}</li>' for b in sorted(bs, key=lambda b: b['title'].lower())) + '</ul>'

    # one page per genre
    for g in genres:
        path = f'genre/{slug(g)}/'
        bs = by_genre[g]
        title = f'Free {g.lower()} audiobooks with read-along text – {SITE_NAME}'
        desc = (f'{len(bs)} free {g.lower()} audiobooks to listen to while the text lights up word by word: '
                + ', '.join(b['title'] for b in bs[:6]) + ' and more.')
        body = (f'<h1>Free {esc(g.lower())} audiobooks</h1><p>{len(bs)} public-domain {esc(g.lower())} books, read aloud by '
                f'LibriVox volunteers, with the text on screen as it is read. <a href="../../#/catalog/{slug(g)}">Open them in the app</a>.</p>'
                f'<p class="tags">{tag_links([x for x in genres if x != g], "../../")}</p>{book_list(bs, "../../")}')
        data = {'@context': 'https://schema.org', '@type': 'CollectionPage', 'name': f'Free {g.lower()} audiobooks',
                'url': base + path, 'hasPart': [{'@type': 'Audiobook', 'name': b['title'], 'url': f"{base}book/{b['id']}/"} for b in bs]}
        out = site / path
        out.mkdir(parents=True, exist_ok=True)
        (out / 'index.html').write_text(page(base, path, title, desc, body, ld(data)))
        urls.append(path)

    # every book
    path = 'library/'
    body = (f'<h1>All {len(index)} free audiobooks</h1><p class="tags">{tag_links(genres, "../")}</p>'
            + book_list(index, '../'))
    (site / path).mkdir(parents=True, exist_ok=True)
    (site / path / 'index.html').write_text(page(base, path, f'All free audiobooks with read-along text – {SITE_NAME}',
        f'{len(index)} free public-domain audiobooks, from Pride and Prejudice to Sherlock Holmes, with the text highlighted as it is read.', body))
    urls.append(path)

    # sitemap, and the genre links on the home page
    (site / 'sitemap.xml').write_text('<?xml version="1.0" encoding="UTF-8"?>\n<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">\n'
                                      + ''.join(f'<url><loc>{esc(base + u)}</loc></url>\n' for u in urls) + '</urlset>\n')
    home = site / 'index.html'
    links = (f'<nav class="browse" aria-label="Browse by genre"><h2>Browse free audiobooks by genre</h2><p>'
             + ' · '.join(f'<a href="genre/{slug(g)}/">{esc(g)}</a>' for g in genres)
             + f' · <a href="library/">All {len(index)} books</a></p></nav>')
    home.write_text(home.read_text().replace('<!-- seo:genres -->', links))
    print(f'{len(index)} book pages, {len(genres)} genre pages, sitemap with {len(urls)} pages')


if __name__ == '__main__':
    ap = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    ap.add_argument('site', help='the site folder to build into (a copy that is about to be published)')
    ap.add_argument('--base', required=True, help='the site\'s public address, ending in /')
    a = ap.parse_args()
    build(Path(a.site), a.base if a.base.endswith('/') else a.base + '/')

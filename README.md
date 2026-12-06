# ReadListn

Free LibriVox audiobooks with the Project Gutenberg text on screen, each word lighting up as the reader says it.
It runs entirely on GitHub: the site is GitHub Pages, and syncing a new book is a GitHub Action.

**How it works**

1. **Find on LibriVox** (in the site) searches archive.org's LibriVox collection right from the browser.
2. **Request** opens a prefilled GitHub issue, `Sync: <archive.org id>`. Submitting it starts the
   [sync workflow](.github/workflows/sync.yml). Only issues opened by the repository owner run.
3. The Action ([`pipeline/sync.py`](pipeline/sync.py)):
   - reads the recording's file list from archive.org and downloads the 64 kbps mp3s;
   - finds the book on Project Gutenberg (or uses the number you gave) and pulls the text out of its EPUB;
   - transcribes the audio with [faster-whisper](https://github.com/SYSTRAN/faster-whisper) (word timestamps, CPU);
   - lines the spoken words up with the printed words (unique n-gram anchors, then a diff between them),
     so every printed word gets a time, and drops text nobody reads (contents pages, licence, notes);
   - writes `site/books/<id>/book.json` (text, word timings, chapters) and commits it.
4. The site redeploys and the book shows up in **My books**. The audio streams straight from archive.org,
   so the repo only stores text and timings (a few hundred KB to a few MB per book).

Progress, speed, text size and theme are kept in the browser (localStorage), per device.

## Use

- Site: https://hartj77-blip.github.io/ReadListn/ (forks: `https://<owner>.github.io/<repo>/`)
- Request a book from the site, or run the **Sync a LibriVox book** workflow by hand from the Actions tab
  (fields: archive.org id, optional Gutenberg number, Whisper model).
- If the match is poor (a different translation or edition), request again with a Gutenberg number on the
  `gutenberg:` line of the issue. The match percentage is shown in the reader's **Aa** sheet.
- Very long books: `base.en` runs at roughly 10–20× real time on a GitHub runner, so even a 40-hour book fits in
  the 6-hour job limit. Put `model: tiny.en` in the issue body to go faster.

## Run the pipeline locally

```
python3 -m venv .venv && .venv/bin/pip install -r pipeline/requirements.txt   # also needs ffmpeg
.venv/bin/python pipeline/sync.py giftofmagi --gutenberg 7256
cd site && python3 -m http.server 8000                                         # then open localhost:8000
```

## Book format (`book.json`)

```
{ "v":1, "id", "title", "author", "reader", "gutenberg", "duration", "match",
  "parts":    [{ "url": archive.org mp3, "d": seconds, "t": part title }],
  "chapters": [{ "c": first cue index, "t": title }],
  "cues":     [[start (1/100 s), paragraph, heading 0/1, "sentence text", [word start offsets (1/100 s)]]] }
```

## Credits

Recordings: [LibriVox](https://librivox.org) volunteers, hosted by the [Internet Archive](https://archive.org).
Texts: [Project Gutenberg](https://www.gutenberg.org). Both are public domain in the USA.
Font: Literata (Google Fonts).

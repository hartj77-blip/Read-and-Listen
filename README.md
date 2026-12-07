# Read & Listen

LISTEN HERE: https://hartj77-blip.github.io/Read-and-Listen/

Free LibriVox audiobooks with the Project Gutenberg text on screen, each word lighting up as the reader says it.
It runs entirely on GitHub: the site is GitHub Pages, and syncing a new book is a GitHub Action.

**Everyone shares one catalog; everyone has their own shelf**

- **Catalog**: every book anyone has synced. A synced book is the same for every listener, so it is only ever
  synced once. Adding it to your shelf is instant.
- **My books**: your own shelf, kept in your browser along with your progress, speed, text size and theme.
  Playing a book puts it on your shelf; **Edit** removes books; **Copy library link** carries the shelf to
  another device.
- **Find** searches archive.org's LibriVox collection right from the browser. For a recording that isn't in the
  catalog, **Request** opens a prefilled GitHub issue, `Sync: <archive.org id>` (needs a free GitHub account).
  The book goes on the requester's shelf at once, shown as *Syncing…* until it is ready.

**Request limits** (the repository owner is exempt): LibriVox recordings only, at most 30 hours long,
3 requests per person per 24 hours, and no new books once the books folder passes 900 MB.

**Minimum match:** a book is only published if at least 80% of the text that was read aloud matched the
recording. Without a Gutenberg number, the sync tries up to 4 likely Gutenberg texts (editions and
translations differ) and keeps the best; the audio is transcribed once, so each extra try takes seconds.
If none reaches 80%, nothing is published and the issue explains which texts were tried. The owner can
lower the bar for one request with a `min_match: 0.6` line in the issue. Books already in the
catalog are not synced again. Change the limits in the `env:` block of [sync.yml](.github/workflows/sync.yml).

**Languages:** English, German, French, Spanish, Italian, Dutch, Portuguese, Russian, Polish, Finnish,
Swedish, Danish, Norwegian, Greek, Latin, Catalan, Czech, Hungarian, Romanian and Ukrainian. The recording's
language comes from archive.org; the Gutenberg search looks for a text in that language, and the audio is
transcribed with Whisper's multilingual `small` model (English uses the faster English-only `base.en`).
Find has a language picker, the Catalog shows each book's language, and the reader sets the page language
(hyphenation, screen readers) and looks words up in that language's Wiktionary entries. Languages written
without spaces (Chinese, Japanese) and right-to-left scripts aren't supported yet.

**Kids mode** (`#/kids`, or the Kids button in the library): a separate home and reader for children, on a
phone or tablet. Only books listed in [`site/books/kids.json`](site/books/kids.json) appear there, each with an
age band; edit that file to add or remove books.

| Band | Pages | Effects |
|---|---|---|
| `baby` (0–3) | one short line, the picture fills the screen | words appear one at a time as they're read, a gentle pop on the key words; tap the picture to hear the page |
| `4-8` | one or two sentences (long ones split at commas), big type | words appear one at a time; action words move (jump bounces, shake shakes, spin spins…), BANG is big, whispers are small, every *small* shrinks |
| `8-12` | about 100 words (60 on a phone), bigger than the adult reader | subtler movement, chapter progress, and an **Aa** sheet of reading options |

The two younger bands read at 0.85× so new readers can follow. Older readers choose in **Aa**: speed
(0.7×–1.5×, 0.9× to start), text size, words (one at a time, highlight the sentence, or plain page), paper or
dark room, typeface (Andika, Literata, Atkinson), spacing and width. Each page fits the screen of any phone
or tablet without scrolling (longer 8–12 pages scroll and follow the voice); turned sideways, the picture
sits on the left and the words on the right.

Tap any word to hear the reader say it. Controls: play/pause, read the page again, previous/next page, a
dark-room switch. A gold star marks each finished book. Kids mode survives a reload; a grown-up leaves it by
holding "Hold to leave" for 3 seconds. English only for now.

Kids' books keep their illustrations: sync them with `--images` (or an `images: yes` line in a request issue,
owner only). Decorations (drop caps, ornaments, repeats) are skipped and the first picture becomes the cover.
`--parts 1 --id <id> --title "<title>"` takes one story out of a LibriVox collection.

**How a book is synced**

1. Submitting a request issue starts the [sync workflow](.github/workflows/sync.yml), which checks the limits
   (cheaply, before downloading anything).
2. The Action ([`pipeline/sync.py`](pipeline/sync.py)):
   - reads the recording's file list from archive.org and downloads the 64 kbps mp3s;
   - finds the book on Project Gutenberg (or uses the number you gave) and pulls the text out of its EPUB;
   - transcribes the audio with [faster-whisper](https://github.com/SYSTRAN/faster-whisper) (word timestamps, CPU);
   - lines the spoken words up with the printed words (unique n-gram anchors, then a diff between them),
     so every printed word gets a time, and drops text nobody reads (contents pages, licence, notes);
   - writes `site/books/<id>/book.json` (text, word timings, chapters) and commits it. Several requests can
     run at once; each rebuilds `index.json` on the newest `main` and retries its push.
3. The site redeploys, the issue is closed with a link, and the book shows up in the Catalog and on the
   requester's shelf. The audio streams straight from archive.org,
   so the repo only stores text and timings (a few hundred KB to a few MB per book).

## Use

- Site: https://hartj77-blip.github.io/Read-and-Listen/ (forks: `https://<owner>.github.io/<repo>/`)
- Request a book from the site, or run the **Sync a LibriVox book** workflow by hand from the Actions tab
  (fields: archive.org id, optional Gutenberg number, Whisper model).
- If the match is poor (a different translation or edition), request again with a Gutenberg number on the
  `gutenberg:` line of the issue. The match percentage is shown in the reader's **Aa** sheet.
- Speed: `base.en` ran at about 35× real time on a GitHub runner (The Call of the Wild, 3.4 h, synced in 6 min), so even a 40-hour book fits in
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

## Starter catalog

[`pipeline/starter-books.txt`](pipeline/starter-books.txt) lists 30 public-domain LibriVox recordings with the
Gutenberg text each one was read from (all checked at 93–98% word match). The owner runs
`pipeline/seed.sh` once to queue a sync for each book that isn't in the catalog yet. The books then
publish themselves one by one, like any other request.

## Credits and thanks

ReadListn stands on the work of three free libraries, and we're grateful to all of them:

- **[LibriVox](https://librivox.org)**: volunteers record every audiobook here and release it into the
  public domain. If you enjoy a reading, think about [volunteering](https://librivox.org/pages/volunteer-for-librivox/).
- **[Project Gutenberg](https://www.gutenberg.org)**: volunteers transcribed and proofread the texts shown on the
  page. [Donate to Project Gutenberg](https://www.gutenberg.org/donate/).
- **[Internet Archive](https://archive.org)**: hosts the LibriVox recordings, and the player streams them straight
  from there. [Donate to the Internet Archive](https://archive.org/donate).

The recordings and texts are public domain in the USA. ReadListn is not affiliated with LibriVox, Project
Gutenberg or the Internet Archive. Each book's reading options sheet links its exact recording and text.
Gutenberg texts are used without the Project Gutenberg trademark header and licence, which the sync drops.
Fonts: Literata, EB Garamond, Atkinson Hyperlegible, Andika (Google Fonts); kids-mode word effects use Germania One,
Lilita One, Titan One, Fredoka, Big Shoulders Display, Racing Sans One, Shantell Sans, Poiret One, Black Ops One and
IM Fell English SC, all free under the SIL Open Font License from [Google Fonts](https://fonts.google.com).

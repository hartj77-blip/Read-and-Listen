# Read & Listen

LISTEN HERE: https://hartj77-blip.github.io/Read-and-Listen/

Free LibriVox audiobooks with the Project Gutenberg text on screen, each word lighting up as the reader says it.
It runs entirely on GitHub: the site is GitHub Pages, and syncing a new book is a GitHub Action.

**Everyone shares one catalog; everyone has their own shelf**

- **Catalog**: every book anyone has synced. A synced book is the same for every listener, so it is only ever
  synced once. Adding it to your shelf is instant. The Catalog opens on a shelf of recently added books and one
  shelf per genre (classics, romance, mystery, adventure, horror, science fiction, fantasy, children's, fairy
  tales & myths, humour, short stories, poetry, plays, philosophy, self-help, history & lives, Christmas &
  holidays), each scrolling sideways with **See all** for the full list (`#/catalog/<genre>`); the dropdown beside
  the filter jumps to a genre.
- **My books**: your own shelf, kept in your browser along with your progress, speed, text size and theme.
  Playing a book puts it on your shelf; **Edit** removes books; **Copy library link** carries the shelf to
  another device.
- **Find** searches archive.org's LibriVox collection right from the browser. For a recording that isn't in the
  catalog, **Request** opens a prefilled GitHub issue, `Sync: <archive.org id>` (needs a free GitHub account).
  The book goes on the requester's shelf at once, shown as *Syncing…* until it is ready.

**Reading layouts** (the reader's **Aa** sheet, kept per device):

| Layout | What it does |
|---|---|
| Scroll | one long column that follows the voice (the default) |
| Pages | pages like an e-reader that turn by themselves as the voice reaches the next one; tap the outer edge or swipe (or ←/→, Page Up/Down) to go back or ahead and the voice follows. The footer shows the page and the time left in the chapter, from the recording; tap it for percent of the book |
| Book | two pages on a spine, on a wide screen (a phone held upright gets Pages). The cloth cover opens as the reading starts and closes at the end |
| Lines | the line being read rolls to the middle of the screen |
| Word | one word at a time, one of its letters held on a fixed mark so the eye stays still, with the sentence under it |

Pages and Book open on the book's cover; it swings open when you press play or tap it. The ⤢ button in the top bar (or
the F key) fills the screen with the book, in any layout; the bars come back over it when you touch the screen or move
the mouse. **Page turn** chooses how a
page turns: Flip, Slide (the default), Fade, E-ink (a flash, as on an e-ink reader) or None. **View** chooses the
highlight: Live, Highlight, Marker (a marker stroke under each word as it's read), Spotlight (only the sentence being
read is lit) or Page. **Light** has Auto, Candle, Daylight, Night and E-ink (grey paper, black type, nothing moves).

**Voice** in **Aa** switches between *Read to me* (the default) and *I'll read*, which turns the voice off so you
read at your own pace. Run a finger (or the mouse) along a line and the word or sentence under it is highlighted or
underlined (**Finger**: Word or Sentence; **Mark**: Highlight or Underline). The mark stays when you lift your finger,
so you keep your place. **Tap to hear** plays the reader saying just the word or sentence you tap, from the
recording (Word, Sentence or Off). While the voice is off, the player shows only the chapter buttons, a vertical drag
still scrolls, a swipe that starts off the words still turns the page, and the place you've reached is remembered.
Lines and Word move with the voice, so they show as Scroll and Pages until it's back on.

**Aa** starts with ready-made looks: *Classic*, *Bedtime* (black page, wider spacing), *Focus* (only the sentence being
read is lit) and *Easy reading* (Atkinson Hyperlegible, short lines, a marker under each word). Everything above is under
**Customize**; a mix of your own is kept as *My own*.

**Aa** opens beside the book on a wide screen and under it on a phone (with its own play button), so the page
shows every change as you make it, even while the voice reads on; **Done** or **Aa** again closes it. The small
⌄ tab on the top edge of the player lowers the controls out of the way, leaving a play button on the tab, and
the page takes the room; ⌃ raises them again. The choice is kept per device.

**Listening**
- **The slider** covers the current chapter, with the percent and time left in the book under the chapter's name. Tap the
  time left to make it cover the whole book. The lock screen's slider covers the same stretch.
- **Back to…** After any jump (a tapped sentence, the slider, a chapter, a bookmark, a search result) a button offers the
  way back for 12 seconds. **Chapters › Recent** keeps the last 12 places: where you jumped from, where you started
  listening, and where a sleep timer started and stopped.
- **Mini-player:** leave a book you're playing and it plays on, at the bottom of My books, Catalog and Find. × stops it.
- **After a pause** it starts 3 to 20 seconds earlier, further the longer you were away (**Aa › Customize** turns it off).
- **Sleep timer:** ☾ remembers the last choice: one tap starts it again, another changes it, *Off* forgets it. When it
  stops the book, **5 more minutes** carries on.
- **First visit:** with nothing on the shelf, My books shows a book to start with, short ones and well-loved ones.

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
| `4-8` | one or two sentences (long ones split at commas), big type | words appear one at a time; action words move (jump bounces, shake shakes, spin spins…), BANG is big, whispers are small, a stressed *so small* shrinks; many words also get a typeface that looks like them (prickly is spiky, leaves are leafy, snow is frosty, tears drip, sparkle glitters; a *thorn* has thorns, *sword* and *castle* are in knightly blackletter, a *ghost* is spooky, *treasure* is piratical, *stone* is chiselled, *wood* is made of planks, *cake* is sweet and *magic* curls), and some take the shape of the thing they name: *grass* stands in blades that blow in the wind, *hill* rises to a peak, *river* rolls, *snake* thins to its tail and slithers, a *bird*'s ends beat like wings, *fire* flickers, *smoke* curls away |
| `8-12` | about 100 words (60 on a phone), bigger than the adult reader | subtler movement, chapter progress, and an **Aa** sheet of reading options |

The two younger bands read at 0.85× so new readers can follow. Older readers choose in **Aa**: speed
(0.7×–1.5×, 0.9× to start), text size, words (one at a time, highlight the sentence, or plain page), paper or
dark room, typeface (Andika, Literata, Atkinson), spacing and width. Each page fits the screen of any phone
or tablet without scrolling (longer 8–12 pages scroll and follow the voice); turned sideways, the picture
sits on the left and the words on the right.

Tap any word to hear the reader say it. Controls: play/pause, read the page again, previous/next page, a
dark-room switch. A gold star marks each finished book. Kids mode survives a reload; a grown-up leaves it by
holding "Hold to leave" for 3 seconds. English only for now.

A word only moves when it means what it says where it stands. The reader looks at the words around it: nothing
moves when it didn't happen ("did not even *bark*", "we cannot *fly*"), when the word is part of another phrase
("*grew* to like it", "her eye *fell* upon", "*burst* into laughter", "a *long* time", "*round* the corner") or
when it is a name (Little Benjamin). Size words (*little*, *big*, *long*…) move when they are stressed ("so
big", "longer and longer"); one that only describes ("the little door") moves once a page. Shape words (grass,
tree, hill, sea, snake, fish, bird, fire, rain, wind, smoke, rainbow, ladder and their kin) are drawn with letters
only, no pictures, and each shape plays once a page. The word lists and
the context rules are at the top of [`site/kids.js`](site/kids.js). [`tests/effects.txt`](tests/effects.txt)
holds about 750 sentences from the books, each marked by hand with the effect its word should get; `node --test`
checks them (also in CI), and `node tests/effects-audit.js main` lists every effect in every kids' book that a
change added or took away.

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

## YouTube videos of the kids' books

[`video/make.js`](video/make.js) turns a kids' book into a read-along video (1920×1080, 30 fps) with the LibriVox recording:
by default an open picture book that opens, turns its pages as the words are read, and closes (the book look, below);
`--look kids` records the kids reader exactly as on the site instead.

```
cd video && npm install          # Playwright; also needs ffmpeg, curl and the pipeline's Python packages (faster-whisper)
npx playwright install chromium
node make.js peter_rabbit_potter                     # → video/out/peter_rabbit_potter/peter_rabbit_potter-book.mp4
node make.js peter_rabbit_potter --preview 10-40     # just seconds 10–40, to check the look
node make.js wizardofoz_pc_librivox --episode 3      # one chapter of a long book
node make.js peter_rabbit_potter --look kids            # the kids reader instead, at the recording's speed
```

- **Sync:** the reader is played in headless Chromium on a virtual clock. Every frame is taken at the exact
  audio time it will be heard at (from the word timings in `book.json`), and every animation is stepped to that
  time too, so the words keep in step with the voice however slowly the frames are taken (about 20 a second).
  The audio is then cut from the archive.org mp3s, levelled and added with ffmpeg.
- **Cards and announcements:** the title card shows the cover, title, author, illustrator and reader while the reader says
  the title and author; the voice starts 1.5 seconds in. LibriVox's spoken announcements ("This is a LibriVox recording…", "End of chapter 3…") are cut:
  [`video/speech.py`](video/speech.py) has Whisper listen to the first and last minute of each file once (cached in
  `video/cache/<id>/speech.json`), and only the reading is kept. When a reader says the title and author only before the
  announcement, that sentence is kept. A story recorded as part of a LibriVox collection starts at its own title: the
  reader's "Peter Rabbit and Other Tales, by Beatrix Potter" before "The Tale of Squirrel Nutkin" is cut too. The title
  is found even where the transcript spells it a little differently ("The Tater of Gloucester"), and never where it is
  the story's own first line (*'Twas the Night Before Christmas*). The end card (story, pictures, reader, LibriVox) lasts 15 seconds, room for
  YouTube's end-screen elements. The reader's on-screen buttons are hidden, and pictures and type are larger for a TV.
- **One video or episodes:** a book longer than 35 minutes with more than one chapter becomes one video per
  chapter (`--single` or `--episodes` to choose); a chapter with under 4 minutes of reading (a title page, a closing
  note) joins its neighbour. Title-page lines the reader skipped are left out.
- **Speed:** the book look reads at 0.75 of the recording's speed, so new readers can follow (the voice is slowed with
  ffmpeg, keeping its pitch); the kids look keeps the recording's own speed. `--rate` sets another (`--rate 0.85` is the
  site's speed for the younger bands). `--band` picks another age band's look in the kids look.
- **Book look** (the default, [`video/book.js`](video/book.js)): an open picture book on a
  dark table, the picture on the left page and the words on the right. The whole page is printed faintly; each word inks
  in as it is read, with a yellow marker under the word being read. Between pages the right-hand page swings over on its
  spine, with the next picture on its back, in the pause the reader leaves there. A new page starts at every picture and
  chapter, and holds at most 48 words. The video fades from the title card into the closed book, whose cover swings open onto the first page as the reading starts; at the end the book closes again. The title and end cards look like a cloth-bound book: green cloth, gold lettering
  inside a gold border, the cover picture on the left with soft edges, and a red ribbon bookmark. The files are named `<id>-book.mp4` and so on, next to any kids-look video. The words between pages
  are spaced wide, and the description says the story is shown as a picture book, read slowly.
  A poem (`"kind": "poem"` in `video/credits.json`) is set line by line: `book.json` keeps sentences, so the lines are
  matched to the poem's Project Gutenberg text (downloaded once into `video/cache/<id>/gutenberg.txt`), and a long line wraps
  with its continuation indented. Each picture goes with the text that follows it in the book's source; where a book prints
  a picture after the text it shows, `"move": {"img/04.jpg": -1}` in `video/credits.json` moves it back a page (*'Twas the
  Night Before Christmas* moves seven). `"skip": ["img/01.jpg"]` leaves a picture out, such as a photo of the printed
  book's cover that a Gutenberg edition includes as its first picture (*Tom Kitten* moves its last two). Title-page lines the
  reader never says in the video (the publisher, "BY", a date, "Boston", a caption under the frontispiece) are left
  out, so they don't flash up as pages: before the story's first sentence a line stays only if the transcript of the
  recording's opening has it near its time, after the collection's name is cut. A small picture is shown at up to 1.8 times its own size, so it stays sharp.
- **Each video gets** `<name>.mp4`, a 1280×720 thumbnail from the book's own picture (`.jpg`; not in the book look,
  whose front cover, the video's opening frame, is the thumbnail), a description with credits and the LibriVox catalog
  link (`.txt`), and the upload data (`.json`). The reader for each part comes
  from the LibriVox catalog; who drew the pictures is in [`video/credits.json`](video/credits.json), which can also
  correct the author (`author`) when the LibriVox recording files a poem under its anthology's editor.
- **Holiday scenes** (`--scene`, or `scene` in `video/credits.json`): the page sits on a paper panel in front of
  a real fire in a real fireplace (`fireplace`, public-domain film by the National Park Service), a real photo of a lit
  menorah (`menorah`, CC BY 2.0, credited in the video and description), or a scene drawn in code: falling snow
  (`snow`) or Hanukkah candles that light one by one as the story goes on (`candles`). `credits.json` can also
  set `holiday` ("Christmas", "Hanukkah") for the title, tags and description, and `kind` ("poem").
  Holiday books so far: *'Twas the Night Before Christmas* (Clement C. Moore, pictures by Jessie Willcox Smith,
  read by Kara Shallenberg), the same poem and pictures read by another LibriVox reader, and Emma Lazarus's Hanukkah
  poem *The Feast of Lights* (read by Lucy Perry; menorah).
- **Rules the videos keep:** public domain only (the original illustrations, LibriVox audio, the NPS fire), except the menorah photo, which is CC BY and credited; credits for
  LibriVox and the reader, the author and the illustrator; the text's source library is not named or branded;
  word effects act out what the word means, with no emoji, symbols or mood colours.

**Uploading** with [`video/upload.js`](video/upload.js), to YouTube (marked *Made for Kids*) and to Google Drive:

1. In Google Cloud, enable the *YouTube Data API v3* and the *Google Drive API*, create an OAuth client of type
   *Desktop app*, and save its JSON as `video/youtube-client.json`.
2. `node upload.js auth` and sign in with the YouTube channel's account (the token stays in `video/.youtube-token.json`).
3. `node upload.js out/peter_rabbit_potter/peter_rabbit_potter.json` uploads it as **private** (check it in
   YouTube Studio, then publish), sets the thumbnail (needs a verified channel) and, for episodes, adds it to the
   book's playlist. `--privacy unlisted|public` and `--publish-at <time>` change that. The video id is written
   back to the `.json`, so nothing is uploaded twice. The default API quota allows about six uploads a day.
   Behind a proxy, Node needs `NODE_USE_ENV_PROXY=1`.
4. **Google Drive copies, full quality:** `node upload.js auth drive` (once; any Google account, separate from the
   YouTube one), then `node upload.js drive out/*/*.json` puts each video, its thumbnail and its description in a
   *Read-Along Videos* folder in My Drive (`--folder` picks another name). Files already there are skipped. It uses
   Drive's `drive.file` permission, so it sees only the files and folder it made itself; the token stays in
   `video/.drive-token.json`.

## Genres

[`site/books/genres.json`](site/books/genres.json) holds the genre list (`order`, the order the shelves appear in)
and each book's genres (`books`). Edit it to add, rename or regroup genres; a book can be in several. A newly synced
book that isn't in it yet gets its genres from the LibriVox catalog's own genres for that recording, mapped onto
the site's list (`LV_GENRES` in [`pipeline/sync.py`](pipeline/sync.py)) and stored as `genres` in its `book.json`;
an entry in `genres.json` overrides them.

## Search engines

The app lives behind `#/` links, which search engines don't index. So every deploy runs
[`pipeline/seo.py`](pipeline/seo.py) on the site before publishing it, which writes plain pages they can read:
`book/<id>/` for each book (title, author, reader, length, genres, chapters and its opening lines, with
schema.org `Audiobook` data, "More like this", and links to the book's own files at Project Gutenberg and the Internet
Archive), `genre/<genre>/` for each genre, `author/<name>/` for each author with two books or more, `collection/<name>/`
for each list in [`pipeline/collections.json`](pipeline/collections.json) (for English learners, under 1 hour, 1 to 3
hours, 20 hours and more, for kids), `guide/` for teachers and learners, `library/` with every book, and `sitemap.xml`.
Each links into the app. Author names spelled several ways in the catalog are joined by `AUTHORS` in `seo.py`.

It also puts a "Browse free audiobooks by genre" list of links on the home page, whose
title, description, keywords and social-sharing tags are in [`site/index.html`](site/index.html). To be listed
sooner, add the site to [Google Search Console](https://search.google.com/search-console) and submit
`https://hartj77-blip.github.io/Read-and-Listen/sitemap.xml` (a project site can't use its own `robots.txt`).
Run it locally on a copy: `cp -r site /tmp/s && python3 pipeline/seo.py /tmp/s --base http://localhost:8000/`.

**Shared links** show the book's cover and title: **Share** in the reader's top bar (and on each book's page) shares the
book's own page, `book/<id>/`. The cover is the book's first picture, or the recording's full-size cover on archive.org,
whose file name is in [`site/books/covers.json`](site/books/covers.json) (or `art` in `book.json` for newly synced books).

## Visitor counts

[`site/count.js`](site/count.js) counts visits with [GoatCounter](https://www.goatcounter.com): pages and books opened,
the first play of a book (`play/<id>`), and the site a visitor came from. No cookies, no ids and no outside script. Nothing
in Kids mode is counted, nor are forks or local copies. The `privacy/` page (written by `seo.py`) explains it and has an
opt-out button. Put your account name in `READALONG_COUNTER` in [`site/config.js`](site/config.js); empty turns it off.
To see which post or email brought people, add `?utm_source=<name>` to the link, before any `#`.

## Book format (`book.json`)

```
{ "v":1, "id", "title", "author", "reader", "gutenberg", "duration", "match", "genres", "art" (optional), "figures" (optional),
  "parts":    [{ "url": archive.org mp3, "d": seconds, "t": part title }],
  "chapters": [{ "c": first cue index, "t": title }],
  "cues":     [[start (1/100 s), paragraph, heading 0/1, "sentence text", [word start offsets (1/100 s)]]] }
```

## Starter catalog

[`pipeline/starter-books.txt`](pipeline/starter-books.txt) lists 30 public-domain LibriVox recordings with the
Gutenberg text each one was read from (all checked at 93–98% word match). The owner runs
`pipeline/seed.sh` once to queue a sync for each book that isn't in the catalog yet. The books then
publish themselves one by one, like any other request.

[`pipeline/popular-books.txt`](pipeline/popular-books.txt) lists 173 of the most popular public-domain books, by
genre, in two batches. The first 72 are the most-downloaded LibriVox recordings on archive.org in each genre. The
second 101 are the next most popular, with plays (Shakespeare), self-help and history, and books that have
recently entered the US public domain (*The Great Gatsby*, *Winnie-the-Pooh*, *Mrs. Dalloway*, *The Sun Also
Rises*). Each is paired with the Gutenberg text (and translation) it was read from; a line with no number lets the
sync search for it. Queue them with `pipeline/seed.sh pipeline/popular-books.txt`.
A book that matches less than 80% is not published, as with any request.

**Christmas books:** the ten most-downloaded Christmas books on Project Gutenberg (December 2026) are in the
catalog, on the *Christmas & holidays* shelf, wherever LibriVox has a recording: *A Christmas Carol*, *The Gift of
the Magi* and *'Twas the Night Before Christmas* (already there), Washington Irving's *Old Christmas*, Beatrix
Potter's *The Tailor of Gloucester* (with its pictures, also in Kids mode, ages 4–8), L. Frank Baum's *The Life and
Adventures of Santa Claus* and *A Kidnapped Santa Claus* (one story out of the *Christmas Short Works Collection
2020*), and Charles Dickens's *Some Short Christmas Stories* and *The Cricket on the Hearth*. The tenth, Clement A.
Miles's *Christmas in Ritual and Tradition*, has no LibriVox recording yet.

**More books (December 2026):** about 110 more, each checked at 80% or better like any other sync:

- *Famous characters:* all fourteen Oz books, more Holmes (*The Case-Book*), Tarzan (*The Return*, *The Beasts*),
  John Carter (*The Warlord of Mars*, *Thuvia*), Zorro (*The Curse of Capistrano*), "Dracula's Guest", "The Call of
  Cthulhu", King Arthur (*Le Morte d'Arthur* vol. 1, *Idylls of the King*), Peter Pan (*Kensington Gardens*, *The
  Little White Bird*), Perrault's fairy tales, *The Arabian Nights*, Hesiod, and Milne's *When We Were Very Young*
  and *Now We Are Six*.
- *Picture books*, with their pictures and in Kids mode: eight more Beatrix Potter tales, *The Aesop for Children*,
  *The Baby's Own Aesop*, *The Golden Goose Book* and *A Child's Garden of Verses*.
- *Romance:* *The Enchanted April*, *Madame Bovary*, *Villette*, *The Portrait of a Lady*, *The House
  of Mirth*, *Daddy-Long-Legs*, *The Blue Castle*, *Lorna Doone*, *Cranford* and *The Sheik*.
- *School and college reading:* seven more Shakespeare plays, Greek drama (*Oedipus Rex*, *Antigone*, *Medea*), *The
  Aeneid*, *Everyman*, *Doctor Faustus*, *Faust*, *A Doll's House*, *The Cherry Orchard*, *Utopia*, *Leviathan*, *The
  Federalist Papers*, Plato's *Apology*, every volume of *Les Misérables*, *War and Peace* and *Don Quixote*, American
  classics (*The Red Badge of Courage*, *My Ántonia*, *Main Street*, *Leaves of Grass*, *Billy Budd* and more), slave
  narratives (Harriet Jacobs, Solomon Northup, Sojourner Truth), and essays and short works taken out of LibriVox
  collections ("Self-Reliance", "Civil Disobedience", "The Tell-Tale Heart", "The Yellow Wallpaper", "The Necklace",
  "The Open Boat" and others).

Some popular titles are not in the catalog because no recording matches a Gutenberg text well enough (*Anna Karenina*, *The
Canterbury Tales*, *Sir Gawain*, Ovid's *Metamorphoses*, *Nicomachean Ethics*, *To the Lighthouse*, *The Real Mother
Goose*, *Struwwelpeter* and four Potter tales) or because LibriVox has no recording yet (*Lady Chatterley's Lover*,
"The Lady, or the Tiger?", "The Most Dangerous Game").

## Books with figures (Gray's Anatomy)

Some books aren't on Project Gutenberg, or are mostly pictures. [`pipeline/ocr_text.py`](pipeline/ocr_text.py)
takes the OCR text of a scanned edition on archive.org, cuts out the part the recording reads, drops running heads,
page numbers and the labels inside figures, joins words broken at line ends, and hands the paragraphs to the same
aligner. A **recipe** in [`pipeline/texts/`](pipeline/texts/) names the text, where it starts and ends, and where each
figure image lives:

```
python pipeline/sync.py anatomy_humanbody_1_0901_librivox --text pipeline/texts/gray-anatomy-1.json
```

Figures are linked, not copied (the repo stays small): `book.json` gets `"figures": [{"c": first cue, "src": image URL,
"fig": number, "cap": caption, "th": thumbnail URL}]` and a `"text"` credit line (`gutenberg` is `null`). A figure goes with the first
paragraph that mentions it ("Fig. 225"); one nobody mentions goes with the paragraph after its caption. In the reader,
the figure for the passage being read sits beside the text, in a pane on the left (on top on a phone), and changes as the
voice reaches the next one; ‹ › step through them. In Book the figure takes the left-hand page and the text the right,
like a picture book. Every "Fig. 12" in the text is underlined: tap it to show that figure. Tapping a figure, or the
picture button in the top bar, opens it large with its caption, previous/next, **Go to this passage** and a grid of
every figure.

Captions come from each image's description on Wikimedia Commons, which is transcribed from the printed caption; the
scan's OCR caption is used only where Commons has none (the OCR captions were often missing, misread or, for Fig. 5,
another figure's). [`pipeline/figure_captions.py`](pipeline/figure_captions.py) fetches them into the recipe
(`"captions"` under `"figures"`) and updates a synced book in place:

```
python pipeline/figure_captions.py pipeline/texts/gray-anatomy-1.json site/books/anatomy_humanbody_1_0901_librivox/book.json
```

The OCR also misreads figure numbers in the text: letters for digits ("Fig. S3", "1G9", "ITO"), "()" for 0, a stray
dot ("1.35"). The sync repairs a number when the repaired one is a real figure; one misread as other digits (the scan
prints "Fig. 60" where the book has 69) goes in the recipe's `"text_fixes"` as `[old, new]`. A book already synced is
repaired in place, each word keeping its time, and a figure that a repaired reference mentions earlier moves there:

```
python pipeline/ocr_text.py pipeline/texts/gray-anatomy-1.json site/books/anatomy_humanbody_1_0901_librivox/book.json
```

*Anatomy of the Human Body, Part 1* (embryology and osteology, Figs. 1–292) is the first: the 1918 US edition, the
LibriVox recording, the scan's OCR text from the Internet Archive, and the figures from Wikimedia Commons
([Gray's Anatomy plates](https://commons.wikimedia.org/wiki/Category:Gray%27s_Anatomy_plates)). Project Gutenberg has
no edition of it, and Wikisource has only the embryology chapter transcribed.

## Credits and thanks

Read & Listen stands on the work of three free libraries, and we're grateful to all of them:

- **[LibriVox](https://librivox.org)**: volunteers record every audiobook here and release it into the
  public domain. If you enjoy a reading, think about [volunteering](https://librivox.org/pages/volunteer-for-librivox/).
- **[Project Gutenberg](https://www.gutenberg.org)**: volunteers transcribed and proofread the texts shown on the
  page. [Donate to Project Gutenberg](https://www.gutenberg.org/donate/).
- **[Internet Archive](https://archive.org)**: hosts the LibriVox recordings, and the player streams them straight
  from there. [Donate to the Internet Archive](https://archive.org/donate).

The recordings and texts are public domain in the USA. Read & Listen is not affiliated with LibriVox, Project
Gutenberg or the Internet Archive. Each book's reading options sheet links its exact recording and text.
Gutenberg texts are used without the Project Gutenberg trademark header and licence, which the sync drops.
Visits are counted by [GoatCounter](https://www.goatcounter.com) (open source, by Martin Tournoij).
Fonts: Literata, EB Garamond, Atkinson Hyperlegible, Andika (Google Fonts); kids-mode word effects use Germania One,
Lilita One, Titan One, Fredoka, Big Shoulders Display, Racing Sans One, Shantell Sans, Poiret One, Black Ops One,
IM Fell English SC, Rubik Glitch, Rubik Wet Paint, Rubik Gemstones, Rubik 80s Fade, Rubik Bubbles, Rubik Distressed,
Rubik Vinyl, Rubik Spray Paint, Rubik Beastly, Comfortaa, Akronim, Krona One, Sniglet, Mystery Quest, Henny Penny,
Snowburst One, Eater, Pirata One, Creepster, Trade Winds, Piedra, Hanalei Fill, Spicy Rice and Aladin, all free under the SIL Open Font License from [Google Fonts](https://fonts.google.com).
The YouTube videos are made with [Playwright](https://playwright.dev) (Chromium) and [FFmpeg](https://ffmpeg.org), with
[faster-whisper](https://github.com/SYSTRAN/faster-whisper) finding LibriVox's spoken announcements to cut,
uploaded through the [YouTube Data API](https://developers.google.com/youtube/v3) and copied to Google Drive through the
[Google Drive API](https://developers.google.com/drive/api); the readers' names come from
the [LibriVox API](https://librivox.org/api/info). The fireplace is cut from
[Valley Forge Yule Log](https://archive.org/details/nps-video-vafo-valley-forge-yule-log) (National Park Service,
public domain); the menorah photo is
["Eighth (and Final) Night of Chanukah"](https://commons.wikimedia.org/wiki/File:Eighth_(and_Final)_Night_of_Chanukah_(6584852045).jpg)
by slgckgc, [CC BY 2.0](https://creativecommons.org/licenses/by/2.0/).
*Anatomy of the Human Body* (Henry Gray, illustrated by Henry Vandyke Carter, edited by Warren H. Lewis, 1918) is public
domain: its text comes from the [Internet Archive's scan](https://archive.org/details/anatomyofhumanbo1918gray) and its
figures and their captions from [Wikimedia Commons](https://commons.wikimedia.org/wiki/Category:Gray%27s_Anatomy_plates)
(the file descriptions, read through the [MediaWiki API](https://www.mediawiki.org/wiki/API:Main_page)), loaded from there
when you open the book.

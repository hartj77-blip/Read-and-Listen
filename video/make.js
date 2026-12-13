#!/usr/bin/env node
'use strict';
/* Read & Listen video maker: one YouTube video per kids' book, or one per chapter for long books.

   node video/make.js <book id> [options]

   It plays the book in the kids reader (site/kids.js) in headless Chromium and photographs every frame on a
   virtual clock: frame f shows the reader at exactly the audio time it will be heard at, so the words stay in
   sync with the voice however slowly the frames are taken. The LibriVox audio is then added with ffmpeg.
   A title card plays over LibriVox's spoken introduction and an end card with credits closes the video.

   Writes video/out/<id>/[NN-]<name>.mp4, .jpg (thumbnail, 1280x720; not in the book look), .txt (description) and .json
   (for upload.js).

   Options:
     --single / --episodes   one video, or one per chapter (default: episodes when the book is longer than 35 min
                             and has more than one chapter)
     --episode N             make only episode N (1-based); may be repeated
     --rate R                reading speed (default 0.75 in the book look, 1 = as recorded in the kids look; the site
                             reads the youngest band at 0.85)
     --band B                baby, 4-8 or 8-12 (default: the book's band in site/books/kids.json)
     --look L                book (the default: an open picture book; faint words ink in as they are read under a
                             yellow marker, the pages turn on their spine, and the book opens and closes; video/book.js)
                             or kids (the kids reader, as on the site)
     --scene S               a holiday scene behind the page, or none (default: the book's scene in video/credits.json):
                             fireplace (a real fire, NPS film), menorah (a real photo), snow or candles (drawn)
     --preview A-B           only seconds A to B of the video, to check the look quickly
     --fps N --crf N         frame rate (30) and x264 quality (18)
     --no-video              only the thumbnail, description and upload data                                   */

const fs = require('fs'), path = require('path'), http = require('http'), crypto = require('crypto'), { spawn, spawnSync, execFileSync } = require('child_process');

const { drawScene, SCENE_INSET, FOOTAGE, SCENES } = require('./scenes.js');
const { openBook, coverHtml, endCoverHtml, CLOSE } = require('./book.js');
const HERE = __dirname, ROOT = path.resolve(HERE, '..'), SITE = path.join(ROOT, 'site');
const CACHE = path.join(HERE, 'cache'), OUT = path.join(HERE, 'out');
const W = 1920, H = 1080;
const SITE_URL = 'https://hartj77-blip.github.io/Read-and-Listen/';
const BOOK_RATE = 0.75;      // the book look reads at three quarters of the recorded speed, for new readers
const COVER_MIN = 3.5;      // seconds the book look's cover shows at least
const SOUND_AT = 1.5;       // the voice starts this many seconds into the video, under the title card
const END_LEN = 15;         // seconds of end card (room for YouTube's end-screen elements)
const SPLIT_AFTER = 35 * 60;
const MIN_EPISODE = 4 * 60;  // seconds of reading below which a chapter joins its neighbour

/* ---------- options ---------- */
function parseArgs(argv) {
  const o = { id: null, mode: null, episodes: [], rate: null, band: null, look: 'book', scene: undefined, preview: null, fps: 30, crf: 18, video: true };
  for (let i = 0; i < argv.length; i++) {
    const a = argv[i], next = () => argv[++i];
    if (a === '--single') o.mode = 'single';
    else if (a === '--episodes') o.mode = 'episodes';
    else if (a === '--episode') o.episodes.push(+next());
    else if (a === '--rate') o.rate = +next();
    else if (a === '--band') o.band = next();
    else if (a === '--look') o.look = next();
    else if (a === '--scene') o.scene = next() === 'none' ? null : argv[i];
    else if (a === '--preview') { const [x, y] = next().split('-').map(Number); o.preview = [x, y]; }
    else if (a === '--fps') o.fps = +next();
    else if (a === '--crf') o.crf = +next();
    else if (a === '--no-video') o.video = false;
    else if (!a.startsWith('-') && !o.id) o.id = a;
    else throw new Error('Unknown option ' + a);
  }
  if (!o.id) throw new Error('Usage: node video/make.js <book id> [--single|--episodes] [--episode N] [--rate R] [--preview A-B]');
  if (o.rate == null) o.rate = o.look === 'book' ? BOOK_RATE : 1;
  if (!(o.rate >= 0.5 && o.rate <= 2)) throw new Error('--rate must be between 0.5 and 2');
  if (!['kids', 'book'].includes(o.look)) throw new Error('--look must be kids or book');
  if (o.scene && !SCENES.includes(o.scene)) throw new Error('--scene must be ' + SCENES.join(', ') + ' or none');
  return o;
}

/* ---------- small helpers ---------- */
const log = (...a) => console.log('[video]', ...a);
const readJSON = f => JSON.parse(fs.readFileSync(f, 'utf8'));
const esc = s => String(s ?? '').replace(/[&<>"]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
const SMALL = new Set('a an and as at by for in of on or the to with'.split(' '));
// "THE TALE OF PETER RABBIT" -> "The Tale of Peter Rabbit"; titles already in mixed case are kept
const titleCase = t => t !== t.toUpperCase() ? t : t.toLowerCase().split(' ')
  .map((w, k) => k && SMALL.has(w.replace(/\W/g, '')) ? w : w.replace(/\p{L}/u, c => c.toUpperCase())).join(' ');
function stamp(s) {
  s = Math.max(0, Math.floor(s));
  const h = Math.floor(s / 3600), m = Math.floor(s / 60) % 60, x = String(s % 60).padStart(2, '0');
  return h ? `${h}:${String(m).padStart(2, '0')}:${x}` : `${m}:${x}`;
}
// downloads go through curl, which follows the system's proxy settings
function curl(url, file, quiet) {
  fs.mkdirSync(path.dirname(file), { recursive: true });
  execFileSync('curl', ['-fsSL', '--retry', '4', '--retry-delay', '3', '-A', 'read-along-video/1.0 (+https://librivox.org)', '-o', file + '.part', url], { stdio: quiet ? 'ignore' : 'inherit' });
  fs.renameSync(file + '.part', file);
  return file;
}
const getJSON = (url, file) => { if (!fs.existsSync(file)) curl(url, file, true); return readJSON(file); };
function run(cmd, args) {
  return new Promise((ok, no) => {
    const p = spawn(cmd, args, { stdio: ['ignore', 'inherit', 'inherit'] });
    p.on('close', c => c ? no(new Error(`${cmd} exited with ${c}`)) : ok());
  });
}

/* ---------- the book and its credits ---------- */
function loadBook(o) {
  const dir = path.join(SITE, 'books', o.id);
  const raw = readJSON(path.join(dir, 'book.json'));
  const book = dropUnread(raw);
  const kid = readJSON(path.join(SITE, 'books', 'kids.json')).find(k => k.id === o.id);
  if (!kid && !o.band) throw new Error(`${o.id} is not in site/books/kids.json; give --band to record it anyway`);
  const extra = (fs.existsSync(path.join(HERE, 'credits.json')) ? readJSON(path.join(HERE, 'credits.json')) : {})[o.id] || {};
  const lv = librivox(book);
  if (extra.author) book.author = extra.author;   // e.g. a poem the LibriVox anthology lists under its editor
  const readers = book.parts.map((p, i) => (extra.reader || lv.readers[i] || book.reader || '').replace(/\s*\(\d{4}\s*-\s*\d{4}\)/g, '').trim());
  const cover = (kid && kid.cover) || book.cover || (book.images && book.images[0] && book.images[0].src) || null;
  const scene = o.scene !== undefined ? o.scene : extra.scene || null;
  return { book, raw, band: o.band || kid.age, illustrator: extra.illustrator || '', readers, catalog: lv.catalog, scene,
           kind: extra.kind || 'story', holiday: extra.holiday || '', moves: extra.move || {}, skip: extra.skip || [],
           cover, coverAt: (kid && kid.coverAt) || 'center' };
}
// Title-page lines the reader skipped (publisher, "First published") were aligned to a few hundredths of a second;
// in a video they would flash by as pages. So was a caption whose words all sit at the instant the line before ends
// (Benjamin Bunny's "BUNNY", the end of "OLD MR. BUNNY"). Leave them out, and move their pictures and chapter marks to the next line.
// The book look also leaves out title-page lines the reader never says in the video ("Boston", "1908", "BY", the
// publisher), which the aligner can still give a second or so: before the story's first sentence, a line goes if it is
// timed to end more than a second before the reading starts (a collection's name, cut with the announcement), or unless at
// least half its words are in the transcript of the recording's opening (cache/<id>/speech.json) within a second and a
// half of its time. A line that is heard stays, however short the aligner made it ("The Tale of" in a third of a second).
// After the story's first sentence only headings, lines in capitals and lines of one or two words are checked
// (The Pie and the Patty-Pan's "FREDERICK WARNE" after its rhyme).
const bare = w => String(w).toLowerCase().replace(/[^\p{L}\p{N}]/gu, '');
function unheard(book, start) {
  try {
    const sp = readJSON(path.join(CACHE, book.id, 'speech.json')), x = sp[path.basename(audioFile(book, 0))];
    if (!x || !x.head.length) return null;
    const end = x.head[x.head.length - 1][0], c = book.cues, out = new Set(), said = new Set();
    let begun = false;
    for (let i = 0; i < c.length; i++) {
      const t = c[i][0] / 100, ws = c[i][3].split(/\s+/).map(bare).filter(Boolean);
      if (t > end - 5 || t > book.parts[0].d) break;
      // past the story's first sentence only a heading, a line in capitals or one of two words is checked
      if (begun && !c[i][2] && ws.length > 2 && /\p{Ll}/u.test(c[i][3])) continue;
      const near = new Set(x.head.filter(h => h[0] >= start - 1 && h[0] > t - 1.5 && h[0] < t + 1.5 + ws.length * 0.6).map(h => bare(h[2])));
      const heard = (c[i][0] + Math.max(...c[i][4])) / 100 >= start - 1 ? ws.filter(w => near.has(w)).length : 0;
      if (heard * 2 < ws.length) out.add(i);
      else { said.add(i); if (ws.length >= 6 && !c[i][2]) begun = true; }
    }
    return { out, said };
  } catch (err) { return null; }
}
function dropUnread(book, gone) {
  const c = book.cues, keep = c.map((q, i) => {
    if (gone && gone.out.has(i)) return false;
    const next = i + 1 < c.length ? c[i + 1][0] : q[0] + 1e9, words = q[3].split(' ').length;
    const prev = c[i - 1], said = !prev || q[0] > prev[0] + Math.max(...prev[4]) || Math.max(...q[4]) > 0;
    if (!said) return false;
    if (gone && gone.said.has(i)) return true;   // heard, however quickly ("The Tale of" in a third of a second)
    return next - q[0] >= Math.min(120, 20 * words);    // a fifth of a second a word, in hundredths
  });
  if (keep.every(Boolean)) return book;
  const map = [], cues = [];
  c.forEach((q, i) => { if (keep[i]) cues.push(q); map[i] = keep[i] ? cues.length - 1 : cues.length; });   // old index -> first kept at or after it
  const to = i => Math.min(map[i], cues.length - 1);
  const images = [], seen = new Map();
  for (const m of book.images || []) { const k = to(m.c); seen.set(k, { ...m, c: k }); }   // a later picture wins
  images.push(...seen.values());
  const chapters = [], chs = new Set();
  for (const ch of book.chapters || []) { const k = to(ch.c); if (!chs.has(k)) { chs.add(k); chapters.push({ ...ch, c: k }); } }
  log(`leaving out ${c.length - cues.length} line(s) the reader skipped`);
  return { ...book, cues, images, chapters };
}
// Who read each part: the LibriVox catalog lists a reader per section; the sections' files match book.json's parts.
function librivox(book) {
  const res = { readers: [], catalog: '' };
  try {
    const dir = path.join(CACHE, book.id);
    // older books have no item; their mp3s are at archive.org/download/<item>/...
    const item = book.item || (/\/download\/([^/]+)\//.exec(book.parts[0].url) || [])[1] || book.id;
    const meta = getJSON(`https://archive.org/metadata/${encodeURIComponent(item)}/metadata`, path.join(dir, 'archive.json')).result || {};
    const m = /href="(https?:\/\/librivox\.org\/[^"]+)"/.exec(meta.description || '');
    if (m) res.catalog = m[1].replace(/^http:/, 'https:');
    // a recording with one reader names them in its description; the catalog has the reader of every section
    const one = /Read (?:in [A-Z]\w+ )?by ([^<;]+?)\s*<br/.exec(meta.description || '');
    if (one) res.readers = book.parts.map(() => one[1]);
    const title = String(Array.isArray(meta.title) ? meta.title[0] : meta.title || '');
    let lb = null;
    // LibriVox sometimes files a title without its leading article ("Visit From Saint Nicholas")
    const bare = title.replace(/\s*\([^)]*\)\s*$/, '');
    for (const t of [...new Set([title, bare, bare.replace(/^(A|An|The)\s+/i, '')])]) {
      let api = {};
      try { api = getJSON('https://librivox.org/api/feed/audiobooks/?format=json&extended=1&title=' + encodeURIComponent('^' + t),
                          path.join(dir, 'librivox-' + crypto.createHash('md5').update(t).digest('hex').slice(0, 8) + '.json')); } catch (e) { continue; }
      lb = (api.books || []).find(b => (b.url_iarchive || '').replace(/\/$/, '').endsWith('/' + item));
      if (lb) break;
    }
    if (!lb) return res;
    res.catalog = lb.url_librivox || res.catalog;
    const file = u => decodeURIComponent(u.split('/').pop()).replace(/_(64|128)kb\.mp3$/, '').replace(/\.mp3$/, '');
    const byFile = new Map(lb.sections.map(s => [file(s.listen_url || ''), s.readers.map(r => r.display_name).join(', ')]));
    res.readers = book.parts.map((p, i) => byFile.get(file(p.url)) || res.readers[i] || '');
  } catch (e) { log('LibriVox lookup failed, using book.json reader:', e.message); }
  return res;
}

/* ---------- a poem's lines ---------- */
// book.json keeps sentences, not lines, so a poem's line breaks come from its Project Gutenberg text: each word of the book
// is matched to the source in order, and a word that ends a line there ends one on the page. Returns a Set of "cue:word".
function poemLines(book) {
  const out = new Set();
  if (!book.gutenberg) return out;
  let text;
  try { text = fs.readFileSync(getText(book), 'utf8'); } catch (e) { log('no Gutenberg text for the poem\'s lines:', e.message); return out; }
  const norm = w => w.toLowerCase().replace(/[^\p{L}\p{N}]/gu, '');
  // the text between Project Gutenberg's start and end lines, as words that know whether they end a line
  const body = text.split(/\*\*\* ?START OF[^\n]*\n/)[1]?.split(/\*\*\* ?END OF/)[0] ?? text;
  const src = [];
  for (const line of body.split(/\r?\n/)) {
    const ws = line.split(/\s+/).map(norm).filter(Boolean);
    ws.forEach((w, k) => src.push({ w, end: k === ws.length - 1 }));
  }
  const mine = [];
  book.cues.forEach((c, i) => c[3].split(' ').forEach((w, k) => { const n = norm(w); if (n) mine.push({ n, key: i + ':' + k }); }));
  // the longest common run of words between the two, so title pages and notes on either side don't throw it off
  const A = mine.length, S = src.length, L = Array.from({ length: A + 1 }, () => new Uint16Array(S + 1));
  for (let a = A - 1; a >= 0; a--) for (let b = S - 1; b >= 0; b--)
    L[a][b] = mine[a].n === src[b].w ? L[a + 1][b + 1] + 1 : Math.max(L[a + 1][b], L[a][b + 1]);
  for (let a = 0, b = 0; a < A && b < S; ) {
    if (mine[a].n === src[b].w) { if (src[b].end) out.add(mine[a].key); a++; b++; }
    else if (L[a + 1][b] >= L[a][b + 1]) a++; else b++;
  }
  // a "line" of three words or fewer that doesn't end in punctuation is a title page's break matched by mistake
  for (const [i, c] of book.cues.entries()) {
    let run = 0;
    c[3].split(' ').forEach((w, k) => { run++; const key = i + ':' + k;
      if (out.has(key)) { if (run <= 3 && !/[.,;:!?'"’”—-]$/.test(w) && k < c[3].split(' ').length - 1) out.delete(key); else run = 0; } });
  }
  log(`set the poem in ${out.size} lines from Project Gutenberg's text`);
  return out;
}
function getText(book) {
  const f = path.join(CACHE, book.id, 'gutenberg.txt');
  if (!fs.existsSync(f)) curl(`https://www.gutenberg.org/cache/epub/${book.gutenberg}/pg${book.gutenberg}.txt`, f, true);
  return f;
}

/* ---------- LibriVox's spoken announcements ---------- */
function audioFile(book, i) {
  const p = book.parts[i], name = decodeURIComponent(p.url.split('/').pop()), local = path.join(CACHE, book.id, 'audio', name);
  if (!fs.existsSync(local)) { log('downloading', name); curl(p.url, local); }
  return local;
}
// Every LibriVox file opens with "Chapter 3 of <book> by <author>. This is a LibriVox recording. All LibriVox recordings are
// in the public domain. For more information or to volunteer, please visit librivox.org. Read by <reader>." and closes with
// "End of chapter 3. Read by <reader>. This recording is in the public domain." Whisper listens to the first and last
// minute of each file once (video/speech.py; cached in video/cache/<id>/speech.json), and the video keeps only the reading:
// from the word after the announcement (most readers then say the title and author) to the end of the book's last line in
// the file. When the reader says the title and author only before the announcement, that sentence is kept too.
const ANNOUNCE = [
  /\b(li|la|le)\w{0,3} ?-?v[oa]x\b/, /\bpublic domain\b/, /\bvolunteer/, /\bmore information\b/, /\bthis is an? \w+ recording\b/,
  /\.(org|com|net)\b/, /\bwww\b/, /\b(website|blog|blogspot|podcast)\b/, /\b(l -?i -?b -?r -?i -?v -?o -?x)\b/,
  /\b(read|red|reading|recording|recorded|narrated)( \w+){0,3} by\b/, /\b(read|red|reading|recorded) for\b/,
];
const norm = w => w.toLowerCase().replace(/[^\p{L}\p{N}.'-]/gu, '');
// the words of `ws` covered by any pattern: [first index, last index] of each match
function matches(ws, res) {
  let text = '', at = [];
  ws.forEach((w, k) => { if (k) text += ' '; for (const _ of norm(w[2]) + (k + 1 < ws.length ? ' ' : '')) at.push(k); text += norm(w[2]); });
  const out = [];
  for (const re of res) { const g = new RegExp(re.source, 'g'); let m; while ((m = g.exec(text))) out.push([at[m.index], at[m.index + m[0].length - 1]]); }
  return out.sort((x, y) => x[0] - y[0]);
}
const ends = w => /[.!?,;:]["”’]?$/.test(w[2]) && !/^(st|mr|mrs|ms|dr|jr|sr|\p{L})\.$/iu.test(w[2]);
const titleWords = t => String(t).toLowerCase().split(/[\s-]+/).map(w => w.replace(/[^\p{L}\p{N}]/gu, '')).filter(w => w.length > 2 && !['the', 'and', 'tale', 'story', 'of'].includes(w));
function spokenWindow(sp, d, info) {
  if (!sp) return { s: 0, e: d };
  const H = sp.head.filter(w => w[0] < 50), T = sp.tail, segs = [];
  const firstCue = info.first ?? Infinity, lastCue = info.lastStart ?? -Infinity, lastEnd = info.lastEnd ?? -Infinity;
  // start: after the announcement (its phrases follow each other from the top of the file, none more than 12 s after the
  // last) and after a reader's name that ends it ("… by Kara Shallenberg")
  let s = sp.head.length ? Math.max(0, sp.head[0][0] - 0.3) : 0;
  const hm = [];
  for (const m of matches(H, ANNOUNCE))
    if (hm.length ? H[m[0]][0] - H[Math.max(...hm.map(x => x[1]))][1] < 12 : H[m[0]][0] < 30) hm.push(m);
  if (hm.length) {
    let k = Math.max(...hm.map(m => m[1]));
    const by = norm(H[k][2]) === 'by' ? k : k + 1 < H.length && norm(H[k + 1][2]) === 'by' ? k + 1 : -1;
    if (by >= 0 && !ends(H[k])) { k = by; for (let n = 0; n < 2 && k + 1 < H.length; n++) { k++; if (ends(H[k])) break; }
      // "… by Phil Chenevert, August and September 2011, Baton Rouge, Louisiana." runs on to the end of the sentence
      if (/,$/.test(H[k][2])) for (let n = 0, j = k; n < 10 && j + 1 < H.length; n++) { j++; if (/[.!?]["”’]?$/.test(H[j][2])) { k = j; break; } } }
    s = (k + 1 < sp.head.length ? sp.head[k + 1][0] : H[k][1] + 0.3) - 0.2;
    // the title and author said only before the announcement ("The Pied Piper of Hamelin by Robert Browning. From the …")
    const after = sp.head.filter(w => w[0] >= s && w[0] < firstCue + 1).map(w => norm(w[2])).join(' ');
    const author = norm(info.author.split(' ').pop());
    if (author && !after.includes(author)) {
      const before = H.slice(0, Math.min(...hm.map(m => m[0])));
      const at = before.findIndex(w => norm(w[2]).replace(/[.,;:!?]+$/, '') === author);
      if (at >= 0) {
        let i = at; while (i > 0 && !ends(H[i - 1])) i--;
        // a short sentence naming the book just before it ("Little Red Riding Hood. In Children's Hour … edited by …")
        const tw = titleWords(info.title), clean = ws => ws.map(w => norm(w[2]).replace(/[.,;:!?]+$/, ''));
        let i0 = i; if (i > 0) { let p = i - 1; while (p > 0 && !ends(H[p - 1])) p--;
          if (i - p <= 6 && tw.some(w => clean(H.slice(p, i)).includes(w)) && !matches(H.slice(p, i), ANNOUNCE).length) i0 = p; }
        // "A Visit from St. Nicholas by Clement Clarke Moore", but not "Chapter 2 of Nonsense Verses, by Edward Lear"
        const name = info.author.trim().split(/\s+/).length;
        if (at - i - (name - 1) >= 3 && !matches(H.slice(i0, at + 1), [/\b(chapter|section|part|story|poem)\b \w+ of\b/]).length)
          segs.push([Math.max(0, H[i0][0] - 0.2), H[at][1] + 0.4]);
      }
    }
  }
  // end: at the first sign-off word after the book's last line ("End of …", "read by …", "recorded in …"), else after the last word
  let e = T.length ? Math.min(d, T[T.length - 1][1] + 0.6) : d;
  const tm = matches(T, [/\bend o(f|ff)\b/, /\band of (part|chapter|section)\b/, /\brecord(ed|ing)\b/, /\b(read|recorded) (on|in|at)\b/, ...ANNOUNCE])
    .filter(([i]) => T[i][0] > Math.max(s, lastCue + 0.5));
  if (tm.length) e = Math.min(e, T[tm[0][0]][0] - 0.3);
  // "End of the Velveteen Rabbit" misheard as "and of the Velveteen Rabbit": the book's title, said after its last line
  const tw = titleWords(info.title);
  // where the reader says the last words of the book's last line (its timing in the book can run on into the sign-off)
  const lw = String(info.lastText || '').toLowerCase().split(/\s+/).map(w => w.replace(/[^\p{L}\p{N}']/gu, '')).filter(Boolean).pop();
  const said = lw ? T.filter(w => w[0] > lastCue - 1 && w[0] < e && norm(w[2]).replace(/[^\p{L}\p{N}']/gu, '') === lw).pop() : null;
  const after = Math.max(s, said ? said[1] : Math.max(lastCue + 0.5, lastEnd - 0.3));
  for (let j = 0; tw.length && j < T.length && T[j][0] < e; j++) {
    if (T[j][0] <= after) continue;
    const win = T.slice(j, j + 6).map(w => norm(w[2]).replace(/[.,;:!?]+$/, ''));
    if (!tw.includes(win[0]) || tw.filter(w => win.includes(w)).length < Math.ceil(tw.length * 2 / 3)) continue;
    // cut from the first word after the story's last one: "…happily ever after, | into the story of the Three Little Pigs"
    let k = j; while (k > 0 && j - k < 5 && T[k - 1][0] > after) k--;
    e = Math.min(e, T[k][0] - 0.3); break;
  }
  segs.push([s, Math.max(s + 1, e)]);
  return { s, e: Math.max(s + 1, e), segs };
}
// where the voice really starts after time s in an mp3: the end of any quiet (under -40 dB) at s, less a breath
function voiceAt(file, s, e) {
  try {
    const out = spawnSync('ffmpeg', ['-hide_banner', '-ss', s.toFixed(3), '-t', String(Math.min(4, e - s)), '-i', file,
      '-af', 'silencedetect=n=-40dB:d=0.1', '-f', 'null', '-'], { encoding: 'utf8' }).stderr || '';
    const st = /silence_start: (-?[\d.]+)/.exec(out), en = /silence_end: ([\d.]+)/.exec(out);
    if (st && en && +st[1] < 0.05) return Math.min(e - 1, s + Math.max(0, +en[1] - 0.08));
  } catch (err) { /* keep s */ }
  return s;
}
function editDistance(a, b) {
  let row = Array.from({ length: b.length + 1 }, (_, j) => j);
  for (let i = 1; i <= a.length; i++) {
    const next = [i];
    for (let j = 1; j <= b.length; j++) next[j] = Math.min(row[j] + 1, next[j - 1] + 1, row[j - 1] + (a[i - 1] === b[j - 1] ? 0 : 1));
    row = next;
  }
  return row[b.length];
}
async function spoken(B) {
  const { book } = B, file = path.join(CACHE, book.id, 'speech.json');
  const files = book.parts.map((_, i) => audioFile(book, i));
  const have = fs.existsSync(file) ? readJSON(file) : {};
  if (files.some(f => !have[path.basename(f)])) {
    const py = process.env.PYTHON || [path.join(ROOT, '.venv', 'bin', 'python')].find(f => fs.existsSync(f)) || 'python3';
    await run(py, [path.join(HERE, 'speech.py'), file, ...files]);
  }
  const sp = readJSON(file), cues = book.cues;
  let off = 0;
  return book.parts.map((p, i) => {
    // the book's lines heard in this file, in its own time
    const inP = cues.filter(c => c[0] / 100 >= off && c[0] / 100 < off + p.d), x = sp[path.basename(files[i])];
    // the first line of the story itself (not a title), and the last one that isn't "THE END" (often timed onto "End of …")
    // and not a next chapter's heading timed into this file's last minute, with the lines after it
    let mine = inP; const h = inP.findLastIndex((c, k) => k && c[2] && c[0] / 100 - off > p.d - 60);
    if (h > 0) mine = inP.slice(0, h);
    const story = mine.filter(c => !/^\W*the end\W*$/i.test(c[3])), last = story[story.length - 1];
    const info = { author: book.author || '', title: book.title || '', first: inP[0] && inP[0][0] / 100 - off,
      lastStart: last ? last[0] / 100 - off : null, lastText: last ? last[3] : '', lastEnd: last ? (last[0] + last[4][last[4].length - 1]) / 100 - off + 0.6 : null };
    off += p.d;
    const w = spokenWindow(x, x ? x.d : p.d, info);
    // a story recorded as part of a collection: the reader names the collection first ("Peter Rabbit and Other Tales, by
    // Beatrix Potter. The Tale of Squirrel Nutkin."), so the reading starts at the story's own title, said in full
    const tw = String(book.title).toLowerCase().split(/\s+/).map(t => t.replace(/[^\p{L}\p{N}]/gu, '')).filter(Boolean);
    if (x && tw.length >= 2) {
      // said in full, or near enough for the transcript's spelling ("The Tater of Gloucester", "Miss Mopit", "Mr. Todd")
      const H = x.head, want = tw.join(''), joined = (k, n) => H.slice(k, k + n).map(h => norm(h[2]).replace(/[^\p{L}\p{N}]/gu, '')).join('');
      let at = -1, best = Math.floor(want.length / 5) + 1;
      H.forEach((h, k) => { if (h[0] <= w.s + 1 || h[0] >= w.s + 20) return;
        const d = Math.min(...[tw.length - 1, tw.length, tw.length + 1].filter(n => n > 0).map(n => editDistance(joined(k, n), want)));
        if (d < best) { best = d; at = k; } });
      const main = w.segs && w.segs.find(sg => Math.abs(sg[0] - w.s) < 0.01);
      // not when those words are the story's own first line ("'Twas the night before Christmas, when all through …")
      const at0 = off - p.d, line = inP.find(c => !c[2] && tw.every((t, j) => (c[3].toLowerCase().split(/\s+/)[j] || '').replace(/[^\p{L}\p{N}]/gu, '') === t));
      if (at >= 0 && !(line && H[at][0] > line[0] / 100 - at0 - 3)) { log(`starting the reading at the title, after the collection's name (${(H[at][0] - w.s).toFixed(1)} s)`);
        if (main) main[0] = H[at][0] - 0.15; w.s = H[at][0] - 0.15; }
    }
    // each kept stretch starts with the voice itself, not the pause before it, so the voice comes in on time
    if (w.segs) for (const sg of w.segs) sg[0] = voiceAt(files[i], sg[0], sg[1]);
    else w.s = voiceAt(files[i], w.s, w.e);
    return w;
  });
}

/* ---------- what goes in each video ---------- */
// "01 - Part 1" -> "Part 1"; "Contents. · The Happy Prince." -> "The Happy Prince"; "HOW THE CAMEL GOT HIS HUMP · NOW this is…" ->
// "How the Camel Got His Hump": a heading joins the lines run together with it, of which contents lists and body text are dropped
function chapterName(t) {
  const bits = String(t).split(' · ').map(b => b.replace(/^\d+\s*[-.:]?\s*/, '').replace(/[.:]\s*$/, '').trim())
    .filter(b => b && b.length <= 60 && !/^(contents|illustrations|list of illustrations)$/i.test(b));
  return (bits.length ? bits : [String(t)]).map(titleCase).join(' · ');
}
// Times on the book's audio timeline (all parts end to end, in seconds) and on the video's own clock.
function plan(B, o) {
  const { book } = B, cues = book.cues, total = book.parts.reduce((s, p) => s + p.d, 0);
  const offs = []; let acc = 0; for (const p of book.parts) { offs.push(acc); acc += p.d; }
  const partAt = t => { let k = 0; while (k + 1 < offs.length && offs[k + 1] <= t + 1e-6) k++; return k; };
  const cueT = i => cues[i][0] / 100;
  const cueEnd = i => (cues[i][0] + cues[i][4][cues[i][4].length - 1]) / 100 + 0.6;
  const chapters = (book.chapters || []).filter(c => c.c < cues.length);
  // When a heading is timed into the end of the previous file (LibriVox's closing words), the chapter really starts
  // with the file its first line is in.
  const startT = c => { const n = c + 1 < cues.length ? c + 1 : c, q = partAt(cueT(n));
    return cues[c][2] && q > partAt(cueT(c)) ? offs[q] : cueT(c); };
  const mode = o.mode || (total > SPLIT_AFTER && chapters.length > 1 ? 'episodes' : 'single');
  let groups = mode === 'single' || chapters.length < 2 ? [{ c0: 0, c1: cues.length, chs: chapters }]
    : chapters.map((c, k) => ({ c0: c.c, c1: k + 1 < chapters.length ? chapters[k + 1].c : cues.length, chs: [c] }));
  // a title page, contents or a one-minute chapter is no episode of its own: it joins the next one (the last, the one before)
  const spoken = g => cueEnd(g.c1 - 1) - startT(g.c0);
  for (let k = 0; groups.length > 1 && k < groups.length; ) {
    if (spoken(groups[k]) >= MIN_EPISODE) { k++; continue; }
    const j = k + 1 < groups.length ? k + 1 : k - 1, [a, b] = j > k ? [groups[k], groups[j]] : [groups[j], groups[k]];
    groups.splice(Math.min(j, k), 2, { c0: a.c0, c1: b.c1, chs: [...a.chs, ...b.chs] });
    k = Math.max(0, Math.min(j, k) - 1);
  }
  if (groups.length > 1) groups.forEach((g, k) => { g.n = k + 1;
    // the episode is named after its longest chapter
    const len = c => { const i = g.chs.indexOf(c), e = i + 1 < g.chs.length ? g.chs[i + 1].c : g.c1; return cueEnd(e - 1) - cueT(c.c); };
    g.main = g.chs.reduce((m, c) => len(c) > len(m) ? c : m, g.chs[0]); });
  // a part opens with LibriVox's spoken introduction; a chapter that starts near the top of a part plays it under the title card
  const near = (g, p) => startT(g.c0) - offs[p] < 45;
  const vids = groups.map((g, k) => {
    // start where the part starts when the chapter opens it (its spoken announcement is cut below)
    const p = partAt(startT(g.c0));
    const opens = near(g, p) && !groups.some((h, j) => j < k && partAt(startT(h.c0)) === p);
    const a0 = k === 0 ? 0 : opens ? offs[p] : Math.max(0, startT(g.c0) - 1);
    const a1 = k + 1 < groups.length ? (() => { const h = groups[k + 1], q = partAt(startT(h.c0));
      return q !== p && near(h, q) && !groups.some((x, j) => j <= k && partAt(startT(x.c0)) === q) ? offs[q] : Math.max(startT(h.c0) - 1, cueEnd(g.c1 - 1)); })() : total;
    // the stretches of audio that are kept: each part's reading, without LibriVox's announcements before and after it
    const segs = [];
    book.parts.forEach((pt, i) => {
      for (const [ws, we] of (B.spoken[i] || { segs: [[0, pt.d]] }).segs) {
        const s = Math.max(a0, offs[i] + ws), e = Math.min(a1, offs[i] + we);
        if (e - s > 0.3) segs.push([s, e]);
      }
    });
    if (!segs.length) segs.push([a0, a1]);
    const kept = a => segs.reduce((t, [s, e]) => t + Math.min(Math.max(a - s, 0), e - s), 0);
    const first = Math.max(segs[0][0], startT(g.c0)), last = Math.min(cueEnd(g.c1 - 1), segs[segs.length - 1][1]);
    // the video clock: v = lead + (audio kept before a) / rate
    const lead = SOUND_AT;
    const toV = a => lead + kept(a) / o.rate;
    const titleEnd = toV(first) - 0.25;
    const endStart = Math.min(toV(last) + 1.8, toV(a1));
    const length = Math.max(endStart + END_LEN, toV(a1) + 1.5);
    const chs = g.chs.map(c => ({ t: chapterName(c.t), v: Math.max(titleEnd, toV(startT(c.c)) - 0.6) }));
    const readers = [...new Set(book.parts.map((_, i) => i).filter(i => offs[i] < a1 && offs[i] + book.parts[i].d > a0)
      .map(i => B.readers[i]).filter(Boolean))];
    return { n: g.n || 0, a0: segs[0][0], a1: segs[segs.length - 1][1], segs, lead, titleEnd, endStart, length, chs, readers, picAt: g.c0,
             chapter: g.n ? chapterName(g.main.t) || `Chapter ${g.n}` : null, last: k === groups.length - 1, count: groups.length };
  });
  return { total, offs, vids };
}

// the audio time heard at video time `now` (the inverse of plan's toV)
function audioAt(v, now, rate) {
  let x = Math.max(0, now - v.lead) * rate;
  for (const [s, e] of v.segs) { if (x <= e - s) return s + x; x -= e - s; }
  return v.a1;
}

/* ---------- text: titles, chapters, description ---------- */
function names(B) {
  const { book, illustrator } = B;
  // who drew the pictures: the illustrator, or the author when the book has pictures and nobody else is named
  const pictures = illustrator || ((book.images || []).length ? book.author : '');
  return { title: book.title, author: book.author, illustrator, pictures, same: illustrator && illustrator === book.author };
}
function videoTitle(B, v) {
  const N = names(B);
  const t = v.chapter ? `${N.title}, Chapter ${v.n}: ${v.chapter}` : `${N.title} by ${N.author}`;
  const kind = B.kind[0].toUpperCase() + B.kind.slice(1), hol = B.holiday ? B.holiday + ' ' : '';
  for (const tail of [` | ${hol}Read-Along ${kind} for Kids`, ` | Read-Along ${kind} for Kids`, ' | Read-Along for Kids', ' | Read-Along', '']) if ((t + tail).length <= 100) return t + tail;
  return t.slice(0, 99) + '…';
}
function chapterMarks(B, v) {
  const marks = [{ v: 0, t: v.chapter ? `Title: ${v.chapter}` : 'Title' }, ...v.chs.map(c => ({ v: c.v, t: c.t })), { v: v.endStart, t: 'The End and credits' }];
  if (v.chapter) marks.splice(1, 1, { v: v.titleEnd, t: 'Story' });
  // YouTube shows chapters only with at least three, the first at 0:00, each 10 seconds or longer
  const ok = marks.length >= 3 && marks.every((m, k) => k === 0 || m.v - marks[k - 1].v >= 10) && v.length - marks[marks.length - 1].v >= 10;
  return ok ? marks : [];
}
function description(B, v) {
  const N = names(B), r = v.readers.join(', ') || 'a LibriVox volunteer';
  const L = [];
  const what = `a ${B.holiday ? B.holiday + ' ' : ''}read-along ${B.kind} for kids`;
  L.push(v.chapter ? `${N.title}, Chapter ${v.n} of ${v.count}: ${v.chapter}. ${what[0].toUpperCase() + what.slice(1)}.`
                   : `${N.title}, ${what}.`);
  L.push('', B.look === 'book'
    ? `The ${B.kind} is shown as an open picture book, read slowly: each word lights up as it is read, so children can follow along and learn to read, and the pages turn as the story goes on.`
    : `Each word appears as it is read, so children can follow the ${B.kind} and learn to read along. ` +
      (B.band === 'baby' ? 'Action words like hop and big pop out as they are read.' : 'Action words move the way they say: a hop hops, a word that is small shrinks.'));
  L.push('', `${B.kind === 'poem' ? 'Poem' : 'Story'}: ${N.author}`, ...(N.pictures ? [`Pictures: ${N.pictures}`] : []), `Read by: ${r}, for LibriVox`);
  L.push('', 'Credits',
    `The reading is a LibriVox recording by ${r}. LibriVox volunteers record books in the public domain and give their recordings to the public domain.`,
    '', B.catalog || 'https://librivox.org',
    ...(N.pictures ? [`The pictures are ${N.pictures}'s original illustrations, now in the public domain.`] : []),
    ...(FOOTAGE[B.scene] ? [FOOTAGE[B.scene].credit + ' ' + FOOTAGE[B.scene].page]
      : B.scene ? [{ snow: 'The falling snow is', candles: 'The candles are' }[B.scene] + ' drawn for this video.'] : []),
    '', `The ${B.kind}${N.pictures ? ', the pictures' : ''} and the recording are all in the public domain.`);
  return L.join('\n');
}

/* ---------- a tiny web server for the site ---------- */
const TYPES = { '.html': 'text/html', '.js': 'text/javascript', '.css': 'text/css', '.json': 'application/json', '.svg': 'image/svg+xml',
                '.png': 'image/png', '.jpg': 'image/jpeg', '.jpeg': 'image/jpeg', '.gif': 'image/gif', '.webp': 'image/webp' };
function serve() {
  const srv = http.createServer((q, s) => {
    if (q.url === '/__blank') { s.writeHead(200, { 'content-type': 'text/html' }); s.end('<!DOCTYPE html><title></title>'); return; }
    const p = path.join(SITE, decodeURIComponent(new URL(q.url, 'http://x').pathname));
    const f = p.endsWith(path.sep) ? path.join(p, 'index.html') : p;
    if (!f.startsWith(SITE) || !fs.existsSync(f) || fs.statSync(f).isDirectory()) { s.writeHead(404); s.end(); return; }
    s.writeHead(200, { 'content-type': TYPES[path.extname(f).toLowerCase()] || 'application/octet-stream' });
    fs.createReadStream(f).pipe(s);
  });
  return new Promise(ok => srv.listen(0, '127.0.0.1', () => ok(srv)));
}

/* ---------- the cards ---------- */
const CARD_CSS = `
#vcard{position:fixed;inset:0;z-index:100;background:var(--kbg,#fff6e6);color:var(--kink,#2b2118);display:flex;align-items:center;
  justify-content:center;gap:90px;padding:90px 120px;box-sizing:border-box;font-family:Andika,system-ui,sans-serif;text-align:left}
#vcard[hidden]{display:none}
#vcard .vpic{flex:0 0 auto;height:100%;max-height:820px;max-width:760px;display:flex;align-items:center;justify-content:center}
#vcard .vpic img{max-height:100%;max-width:760px;border-radius:22px;box-shadow:0 18px 50px rgba(43,33,24,.22)}
#vcard .vtx{flex:0 1 860px}
#vcard h1{font-size:96px;line-height:1.08;margin:0 0 28px;font-weight:700}
#vcard .vch{font-size:40px;color:var(--kacc,#e8743b);font-weight:700;margin:0 0 18px}
#vcard p{font-size:42px;line-height:1.35;margin:0 0 10px}
#vcard .vdim{color:var(--kdim,#8a7a66);font-size:32px;margin-top:34px}
#vcard.end{flex-direction:column;gap:0;text-align:center}
#vcard.end h1{font-size:120px;margin-bottom:46px}
#vcard.end dl{display:grid;grid-template-columns:auto auto;gap:14px 34px;font-size:42px;margin:0 0 50px;text-align:left}
#vcard.end dt{color:var(--kdim,#8a7a66);text-align:right}#vcard.end dd{margin:0;font-weight:700}
#vcard.end .vdim{margin:6px 0;font-size:30px}
.kids.reading .ktop,.kids.reading .kctl{display:none!important}
.kids.reading{padding:64px 90px!important}
.kids.reading .kpage{gap:70px}
.kids.reading .kpic{flex:1 1 0}
.kids.reading .kpic~.ktext{flex:1.1 1 0}
.kids.reading .kpic img{width:100%;height:100%;object-fit:contain;border-radius:0}
.kids.band-baby .ktext{font-size:calc(74px * var(--fit,1))}
.kids.band-4_8 .ktext{font-size:calc(62px * var(--fit,1))}
.kids.band-8_12 .ktext{font-size:calc(46px * var(--kscale,1))}
.kids.band-8_12 .kpage{align-items:safe center}`;

// a holiday scene: the drawing fills the screen, and the reader and the cards sit on a paper panel in front of it
function sceneCss(scene) {
  if (!scene) return '';
  const [t, r, b, l] = SCENE_INSET[scene], inset = `${t}px ${r}px ${b}px ${l}px`;
  return `
body.vscene{background:#000}${FOOTAGE[scene] ? '\nhtml,body.vscene,body.vscene.kidsmode{background:transparent!important}' : ''}
#vscene{position:fixed;left:0;top:0;width:100vw;height:100vh;z-index:0}
body.vscene .kids.reading{inset:${inset}!important;z-index:1;border-radius:36px;box-shadow:0 18px 60px rgba(0,0,0,.45);padding:34px 56px!important}
body.vscene #vcard{inset:${inset};border-radius:36px;box-shadow:0 18px 60px rgba(0,0,0,.45);padding:44px 90px}
body.vscene #vcard.end h1{font-size:96px;margin-bottom:26px}
body.vscene #vcard.end dl{margin-bottom:24px}${Math.max(r, l) > 400 ? `
body.vscene #vcard:not(.end){flex-direction:column;gap:26px;text-align:center}
body.vscene #vcard:not(.end) .vpic{height:40%}
body.vscene #vcard:not(.end) .vtx{flex:none}
body.vscene #vcard:not(.end) h1{font-size:76px;margin-bottom:18px}
body.vscene #vcard p{font-size:36px}
body.vscene .kids.reading .kpage{flex-direction:column;gap:28px}
body.vscene .kids.reading .kpic{flex:1 1 0;width:100%;min-height:0}
body.vscene .kids.reading .kpic~.ktext{flex:none;width:100%}
body.vscene .kids.band-baby .ktext,body.vscene .kids.band-4_8 .ktext{font-size:calc(54px * var(--fit,1))}` : ''}`;
}

function titleHtml(B, v) {
  const N = names(B), r = v.readers.join(', ');
  const pic = v.chapter ? picFor(B, v.picAt) || B.cover : B.cover;
  return `${pic ? `<div class="vpic"><img src="books/${encodeURIComponent(B.book.id)}/${esc(pic)}" alt=""></div>` : ''}
    <div class="vtx">${v.chapter ? `<p class="vch">Chapter ${v.n}</p>` : ''}<h1>${esc(v.chapter || N.title)}</h1>
    ${v.chapter ? `<p>from <b>${esc(N.title)}</b></p>` : ''}
    <p>${N.same ? 'Words and pictures by' : 'By'} <b>${esc(N.author)}</b></p>
    ${N.illustrator && !N.same ? `<p>Pictures by <b>${esc(N.illustrator)}</b></p>` : ''}
    ${r ? `<p>Read by <b>${esc(r)}</b></p>` : ''}</div>`;
}
// the book look's title card: the same facts as titleHtml, on a cloth cover with gold lettering
function bookCover(B, v) {
  const N = names(B), pic = v.chapter ? picFor(B, v.picAt) || B.cover : B.cover;
  return coverHtml({ title: N.title, author: N.author, illustrator: N.illustrator, same: N.same, reader: v.readers.join(', '),
    chapter: v.chapter, n: v.n, pic: pic ? `books/${encodeURIComponent(B.book.id)}/${pic}` : null });
}
// the book look's end card: the cover again, with The End and the credits
function bookEnd(B, v) {
  const N = names(B), pic = B.cover;
  return endCoverHtml({ heading: v.chapter && !v.last ? `End of Chapter ${v.n}` : 'The End', author: N.author, pictures: N.pictures,
    same: N.same || N.pictures === N.author, reader: v.readers.join(', ') || 'a LibriVox volunteer', extra: FOOTAGE[B.scene] ? FOOTAGE[B.scene].card : '',
    pd: `${B.kind === 'poem' ? 'Poem' : 'Story'}${N.pictures ? ', pictures' : ''} and recording are in the public domain.`,
    pic: pic ? `books/${encodeURIComponent(B.book.id)}/${pic}` : null });
}
function endHtml(B, v) {
  const N = names(B), r = v.readers.join(', ') || 'a LibriVox volunteer';
  return `<h1>${v.chapter && !v.last ? `End of Chapter ${v.n}` : 'The End'}</h1>
    <dl><dt>${B.kind === 'poem' ? 'Poem' : 'Story'}</dt><dd>${esc(N.author)}</dd>${N.pictures ? `<dt>Pictures</dt><dd>${esc(N.pictures)}</dd>` : ''}
    <dt>Read by</dt><dd>${esc(r)}</dd></dl>
    <p class="vdim">Recorded for LibriVox, librivox.org. Thank you, volunteers!</p>
    ${FOOTAGE[B.scene] ? `<p class="vdim">${esc(FOOTAGE[B.scene].card)}</p>` : ''}
    <p class="vdim">${B.kind === 'poem' ? 'Poem' : 'Story'}${N.pictures ? ', pictures' : ''} and recording are in the public domain.</p>
    <p class="vdim">Read along at hartj77-blip.github.io/Read-and-Listen</p>`;
}
// the picture showing at cue c: the last one attached at or before it
function picFor(B, c) { let p = null; for (const m of B.book.images || []) if (m.c <= c) p = m.src; return p; }

/* ---------- in the page: the reader on a virtual clock ---------- */
// Runs inside the page. Replaces the audio element with a stand-in whose time is window.__vt, and makes every
// CSS animation and smooth scroll follow the video clock instead of the wall clock.
function shim(css) {
  const st = document.createElement('style'); st.textContent = css; document.head.appendChild(st);
  window.__vt = 0; window.__now = 0;
  const audio = document.getElementById('au');
  for (const [k, v] of Object.entries({ paused: false, ended: false, error: null }))
    Object.defineProperty(audio, k, { configurable: true, get: () => v });
  Object.defineProperty(audio, 'src', { configurable: true, get: () => '', set: () => {} });
  audio.load = () => {}; audio.play = () => Promise.resolve(); audio.pause = () => {};
  Object.defineProperty(chain, 'time', { configurable: true, get: () => window.__vt });
  const starts = new WeakMap(), scrolls = new Map(), scrollTo = Element.prototype.scrollTo;
  Element.prototype.scrollTo = function (o) {
    if (o && typeof o === 'object' && o.behavior === 'smooth') scrolls.set(this, { from: this.scrollTop, to: o.top, t0: window.__now });
    else scrollTo.apply(this, arguments);
  };
  window.__step = async (t, now, lit) => {
    window.__vt = t; window.__now = now;
    if (window.__scene) window.__scene(now, lit);
    if (kids.active) kids.tick();
    for (const [e, s] of scrolls) {
      const u = Math.min(1, (now - s.t0) / 0.45), k = u < 0.5 ? 2 * u * u : 1 - (-2 * u + 2) ** 2 / 2;
      e.scrollTop = s.from + (s.to - s.from) * k; if (u >= 1) scrolls.delete(e);
    }
    for (const a of document.getAnimations()) {
      if (!starts.has(a)) starts.set(a, now);
      a.pause(); a.currentTime = (now - starts.get(a)) * 1000;
    }
    await Promise.all([...document.images].map(i => i.complete ? 0 : i.decode().catch(() => {})));
    for (const i of document.querySelectorAll('.kpic img'))   // pictures grow to fill the frame, but at most 1.8 times
      if (i.naturalWidth && !i.style.maxWidth) { i.style.maxWidth = i.naturalWidth * 1.8 + 'px'; i.style.maxHeight = i.naturalHeight * 1.8 + 'px'; }
  };
  window.__card = (html, cls, opacity, zoom) => {
    let c = document.getElementById('vcard');
    if (!c) { c = document.createElement('div'); c.id = 'vcard'; c.className = 'kids'; document.body.appendChild(c); }
    if (html != null && c.dataset.key !== cls + html.length) { c.innerHTML = html; c.dataset.key = cls + html.length; }
    c.className = 'kids ' + (cls || ''); c.hidden = opacity <= 0; c.style.opacity = opacity;
    const img = c.querySelector('.vpic img'); if (img) img.style.transform = `scale(${zoom || 1})`;
  };
}

async function openReader(browser, base, B, o) {
  const page = await browser.newPage({ viewport: { width: W, height: H }, deviceScaleFactor: 1 });
  page.on('pageerror', e => log('page error:', e.message));
  await page.route(/\.mp3(\?|#|$)/, r => r.abort());           // the sound is added afterwards
  await page.route(`**/books/${encodeURIComponent(B.book.id)}/book.json`, r => r.fulfill({ json: B.book }));
  await page.goto(base + '#/kids', { waitUntil: 'networkidle' });
  if (o.band) await page.evaluate(([id, band]) => { const k = kids._K; k.list = (k.list || []).filter(x => x.id !== id).concat({ id, age: band }); }, [B.book.id, o.band]);
  await page.evaluate(shim, CARD_CSS + sceneCss(B.scene));
  if (B.scene && FOOTAGE[B.scene]) {          // film goes underneath in ffmpeg: the page is shot with a clear background
    await page.evaluate(() => document.body.classList.add('vscene'));
    const cdp = await page.context().newCDPSession(page);
    await cdp.send('Emulation.setDefaultBackgroundColorOverride', { color: { r: 0, g: 0, b: 0, a: 0 } });
  } else if (B.scene) {
    await page.addScriptTag({ content: drawScene.toString() });
    await page.evaluate(scene => {
      const c = document.createElement('canvas'); c.id = 'vscene'; c.width = innerWidth; c.height = innerHeight;
      document.body.prepend(c); document.body.classList.add('vscene');
      const ctx = c.getContext('2d');
      window.__scene = (now, lit) => drawScene(ctx, c.width, c.height, now, { scene, lit });
    }, B.scene);
  }
  // every picture and typeface ready before the first frame, so nothing pops in late
  await page.evaluate(async srcs => {
    kids.loadFonts();
    await new Promise(ok => { const l = document.getElementById('kidsFonts'); l.sheet ? ok() : l.addEventListener('load', ok); setTimeout(ok, 8000); });
    const fams = ['Andika', ...kids.fonts];
    await Promise.all(fams.flatMap(f => ['400', '600', '700', '800'].map(w => document.fonts.load(`${w} 40px "${f}"`).catch(() => {}))));
    await Promise.all(srcs.map(s => { const i = new Image(); i.src = s; return i.decode().catch(() => {}); }));
    await document.fonts.ready;
  }, [...new Set([B.cover, ...(B.book.images || []).map(m => m.src)].filter(Boolean))].map(s => `books/${B.book.id}/${s}`));
  await page.evaluate(id => { location.hash = '#/kids/' + encodeURIComponent(id); }, B.book.id);
  await page.waitForFunction(() => kids.active && document.querySelector('.kpage .ktext'));
  await page.evaluate(rate => { kids._K.rate = rate; }, o.rate);
  return page;
}

/* ---------- frames ---------- */
// the film for a scene, cut once from its source and made into a seamless loop at the video's frame rate
function footage(scene, fps) {
  const F = FOOTAGE[scene], dir = path.join(CACHE, 'footage'), src = path.join(dir, scene + '-src.mp4');
  const loop = path.join(dir, `${scene}-loop-${fps}.mp4`);
  if (fs.existsSync(loop)) return loop;
  fs.mkdirSync(dir, { recursive: true });
  if (F.image) {        // a photograph: scaled to 1080 lines, placed at x, held still
    const img = path.join(dir, scene + '.jpg');
    if (!fs.existsSync(img)) { log(`downloading the ${scene} photo from ${F.page}`); curl(F.url, img); }
    execFileSync('ffmpeg', ['-y', '-loglevel', 'error', '-loop', '1', '-framerate', String(fps), '-i', img, '-t', String(F.length),
      // the photo sharp at x, over a blurred, darker copy of itself that fills the rest of the frame
      '-filter_complex', `[0:v]scale=-2:1080,split[a][b];[b]scale=1920:-2,crop=1920:1080,boxblur=30,eq=brightness=-0.25[bg];` +
        `[bg][a]overlay=${F.x}:0,format=yuv420p`,
      '-c:v', 'libx264', '-crf', '16', '-preset', 'medium', '-tune', 'stillimage', loop], { stdio: 'inherit' });
    return loop;
  }
  if (!fs.existsSync(src)) {
    log(`cutting ${F.length + 1} s of ${scene} film from ${F.page}`);
    execFileSync('ffmpeg', ['-y', '-loglevel', 'error', '-ss', String(F.start), '-i', F.url, '-t', String(F.length + 1), '-an',
      '-c:v', 'libx264', '-crf', '16', '-preset', 'fast', src], { stdio: 'inherit' });
  }
  const L = F.length;
  execFileSync('ffmpeg', ['-y', '-loglevel', 'error', '-i', src, '-filter_complex',
    `[0:v]fps=${fps},scale=1920:1080,split[a][b];[a]trim=1:${L},setpts=PTS-STARTPTS[m];[b]trim=0:1,setpts=PTS-STARTPTS[h];` +
    `[m][h]xfade=transition=fade:duration=1:offset=${L - 2},crop=${1920 - F.shift}:1080:0:0,pad=1920:1080:${F.shift}:0:black[v]`,
    '-map', '[v]', '-an', '-c:v', 'libx264', '-crf', '16', '-preset', 'medium', '-pix_fmt', 'yuv420p', loop], { stdio: 'inherit' });
  return loop;
}

async function record(browser, base, B, v, o, file) {
  const page = o.look === 'book' ? await openBook(browser, base, B, o, CARD_CSS) : await openReader(browser, base, B, o);
  const cdp = await page.context().newCDPSession(page);
  const [from, to] = o.preview ? [Math.max(0, o.preview[0]), Math.min(v.length, o.preview[1])] : [0, v.length];
  const n = Math.round((to - from) * o.fps);
  const film = B.scene && FOOTAGE[B.scene] ? footage(B.scene, o.fps) : null;
  const under = film ? ['-stream_loop', '-1', '-ss', (from % (FOOTAGE[B.scene].length - 1)).toFixed(3), '-i', film] : [];
  const mix = film ? ['-filter_complex', '[0:v][1:v]overlay=0:0:format=auto:shortest=0,format=yuv420p[v]', '-map', '[v]', '-frames:v', String(n)] : [];
  const ff = spawn('ffmpeg', ['-y', '-loglevel', 'error', ...under, '-f', 'image2pipe', '-framerate', String(o.fps), '-c:v', 'png', '-i', '-',
    ...mix, '-c:v', 'libx264', '-preset', 'medium', '-crf', String(o.crf), '-pix_fmt', 'yuv420p', '-r', String(o.fps), file], { stdio: ['pipe', 'inherit', 'inherit'] });
  const done = new Promise((ok, no) => ff.on('close', c => c ? no(new Error('ffmpeg (frames) failed')) : ok()));
  const book = o.look === 'book', title = book ? bookCover(B, v) : titleHtml(B, v), end = book ? bookEnd(B, v) : endHtml(B, v), t0 = Date.now();
  // the book look closes the book first, then its cover fills the frame as the end card
  const endAt = book ? v.endStart + CLOSE + 0.5 : v.endStart;
  // and opens it at the start: the title card fades into the closed book, whose cover opens just as the reading starts
  // the cover stays up at least COVER_MIN seconds, even when the reader says the title at once (it is on the cover too)
  const openAt = book ? Math.max(COVER_MIN, v.titleEnd - CLOSE) : v.titleEnd;
  if (book) await page.evaluate(([c, o]) => { window.__closeAt = c; window.__openAt = o; }, [v.endStart, openAt]);
  for (let f = 0; f < n; f++) {
    const now = from + f / o.fps;
    const a = audioAt(v, now, o.rate);
    // title card until the reading starts (a slow push in on the picture), fading into the reader; end card fading in
    let card = null, op = 0, cls = '';
    if (now < (book ? openAt : v.titleEnd)) { card = title; cls = book ? 'cover' : ''; op = book ? Math.min(1, (openAt - now) / 0.6) : Math.min(1, (v.titleEnd - now) / 0.7); }
    else if (now >= endAt) { card = end; cls = book ? 'cover' : 'end'; op = Math.min(1, (now - endAt) / 0.8); }
    const lit = now < v.titleEnd ? 1 : 2 + Math.min(7, Math.floor(8 * (now - v.titleEnd) / Math.max(1, v.endStart - v.titleEnd)));
    await page.evaluate(([a, now, card, cls, op, z, lit]) => { window.__card(card, cls, op, z); return window.__step(a, now, lit); },
      [Math.min(a, v.a1 - 0.05), now, card, cls, op, 1 + 0.04 * Math.min(1, now / Math.max(1, v.titleEnd)), lit]);
    const { data } = await cdp.send('Page.captureScreenshot', { format: 'png', optimizeForSpeed: true });
    if (!ff.stdin.write(Buffer.from(data, 'base64'))) await new Promise(ok => ff.stdin.once('drain', ok));
    if (f % (o.fps * 10) === 0 || f === n - 1) {
      const el = (Date.now() - t0) / 1000, left = f ? el / f * (n - f) : 0;
      process.stdout.write(`\r[video] frame ${f + 1}/${n} (${stamp(now)} of ${stamp(to)}), ${stamp(left)} left   ${f === n - 1 ? '\n' : ''}`);
    }
  }
  ff.stdin.end(); await done; await page.close();
  return [from, to];
}

/* ---------- sound ---------- */
async function audio(B, plan, v, o, [from, to], file) {
  const { book } = B, ins = [], parts = [];
  // the kept stretches of the parts this video covers, end to end
  for (const [s, e] of v.segs) {
    let i = 0; while (i + 1 < plan.offs.length && plan.offs[i + 1] <= s + 1e-6) i++;
    ins.push('-ss', (s - plan.offs[i]).toFixed(3), '-t', (e - s).toFixed(3), '-i', audioFile(book, i)); parts.push(parts.length);
  }
  // the silence under the title card before the reading starts: real samples, because adelay only shifts timestamps here
  // and the reading came out `lead` seconds ahead of its words
  const fmt = 'aformat=sample_fmts=fltp:sample_rates=48000:channel_layouts=stereo';
  if (v.lead > 0) ins.push('-f', 'lavfi', '-t', v.lead.toFixed(3), '-i', 'anullsrc=r=48000:cl=stereo');
  const tempo = o.rate === 1 ? '' : `,atempo=${o.rate}`;
  const f = `${parts.map(k => `[${k}:a]`).join('')}concat=n=${parts.length}:v=0:a=1,aresample=48000${tempo},` +
    `loudnorm=I=-16:TP=-1.5:LRA=11,aresample=48000,${fmt}[r];` +
    (v.lead > 0 ? `[${parts.length}:a]${fmt}[z];[z][r]concat=n=2:v=0:a=1,` : '[r]') +
    `apad,atrim=${from.toFixed(3)}:${to.toFixed(3)},asetpts=N/SR/TB[a]`;
  await run('ffmpeg', ['-y', '-loglevel', 'error', ...ins, '-filter_complex', f, '-map', '[a]', '-c:a', 'aac', '-b:a', '192k', '-ac', '2', file]);
}

/* ---------- thumbnail: the cover picture and the title, 1280x720 ---------- */
async function thumbnail(browser, base, B, v, file) {
  const page = await browser.newPage({ viewport: { width: 1280, height: 720 } });
  await page.goto(base + '__blank');
  const N = names(B), pic = v.chapter ? picFor(B, v.picAt) || B.cover : B.cover;
  const big = v.chapter || N.title;
  const size = big.length > 40 ? 64 : big.length > 24 ? 80 : 96;
  const film = FOOTAGE[B.scene] ? footage(B.scene, 30) : null;
  const still = film ? 'data:image/jpeg;base64,' + execFileSync('ffmpeg', ['-loglevel', 'error', '-ss', '20', '-i', film, '-frames:v', '1',
    '-vf', 'scale=1280:720', '-f', 'image2pipe', '-c:v', 'mjpeg', '-q:v', '3', '-']).toString('base64') : null;
  const k = 720 / 1080, ins = B.scene ? SCENE_INSET[B.scene].map(x => Math.round(x * k)) : [0, 0, 0, 0];
  await page.setContent(`<!DOCTYPE html><html><head><base href="${base}">
    <link href="https://fonts.googleapis.com/css2?family=Andika:wght@400;700&display=swap" rel="stylesheet">
    <style>body{margin:0;width:1280px;height:720px;overflow:hidden;background:#000 ${still ? `url(${still}) center/cover` : ''}}
      canvas{position:fixed;left:0;top:0}
      .w{position:fixed;inset:${ins.map(x => x + 'px').join(' ')};background:#fff6e6;color:#2b2118;font-family:Andika,sans-serif;display:flex;
        align-items:center;justify-content:center;gap:48px;padding:0 ${B.scene ? 40 : 64}px;box-sizing:border-box;overflow:hidden;
        ${B.scene ? 'border-radius:26px;box-shadow:0 12px 40px rgba(0,0,0,.45)' : ''}}
      .p{flex:0 1 auto;height:88%;width:540px;display:flex;align-items:center;justify-content:center}
      .p img{max-height:100%;max-width:100%;border-radius:18px;box-shadow:0 12px 34px rgba(43,33,24,.25)}
      .t{flex:0 1 auto}${pic ? '' : '.t{text-align:center}'}
      h1{font-size:${size}px;line-height:1.05;margin:0 0 22px}p{font-size:40px;margin:0;color:#e8743b;font-weight:700}
      .c{font-size:36px;color:#8a7a66;margin:0 0 14px}</style></head>
    <body>${B.scene && !film ? '<canvas width="1280" height="720"></canvas>' : ''}<div class="w">
    ${pic ? `<div class="p"><img src="books/${encodeURIComponent(B.book.id)}/${esc(pic)}"></div>` : ''}
    <div class="t">${v.chapter ? `<p class="c">${esc(N.title)}, Chapter ${v.n}</p>` : ''}<h1>${esc(big)}</h1>
    <p>${B.holiday ? esc(B.holiday) + ' read-along' : 'Read-along ' + esc(B.kind)}</p></div></div></body></html>`,
    { waitUntil: 'networkidle' });
  if (B.scene && !film) {
    await page.addScriptTag({ content: drawScene.toString() });
    await page.evaluate(scene => { const c = document.querySelector('canvas'); drawScene(c.getContext('2d'), c.width, c.height, 4, { scene, lit: 9 }); }, B.scene);
  }
  await page.evaluate(() => document.fonts.ready);
  await page.screenshot({ path: file, type: 'jpeg', quality: 90 });
  await page.close();
}

// where the reading starts in each file and, in the book look, the title-page lines heard there (see unheard)
async function listen(B) {
  B.spoken = await spoken(B);
  if (B.look === 'book' && B.spoken[0]) {
    const gone = unheard(B.raw, B.spoken[0].segs ? Math.min(...B.spoken[0].segs.map(sg => sg[0])) : B.spoken[0].s);
    if (gone) { const d = dropUnread(B.raw, gone); B.book = { ...B.book, cues: d.cues, images: d.images, chapters: d.chapters }; }
  }
  return B;
}

/* ---------- main ---------- */
async function main() {
  const o = parseArgs(process.argv.slice(2));
  const B = loadBook(o);
  B.look = o.look;
  if (B.kind === 'poem' && o.look === 'book') B.breaks = poemLines(B.book);
  await listen(B);
  const P = plan(B, o);
  const dir = path.join(OUT, o.id); fs.mkdirSync(dir, { recursive: true });
  const todo = P.vids.filter(v => !o.episodes.length || o.episodes.includes(v.n));
  log(`${B.book.title}: ${P.vids.length} video(s), band ${B.band}, rate ${o.rate}, read by ${[...new Set(B.readers)].join(', ') || '?'}`);
  const { chromium } = require('playwright');
  const browser = await chromium.launch();
  const srv = await serve(), base = `http://127.0.0.1:${srv.address().port}/`;
  try {
    for (const v of todo) {
      const stem = path.join(dir, (v.n ? String(v.n).padStart(2, '0') + '-' : '') + o.id + (o.look === 'book' ? '-book' : '') + (o.preview ? `-preview-${o.preview.join('-')}` : ''));
      log(`${videoTitle(B, v)}: ${stamp(v.length)} (book ${stamp(v.a0)}–${stamp(v.a1)})`);
      fs.writeFileSync(stem + '.txt', description(B, v) + '\n');
      // the book look has no thumbnail file: the video's own front cover is the picture to use
      const thumb = o.look === 'book' ? null : path.basename(stem) + '.jpg';
      if (thumb) await thumbnail(browser, base, B, v, stem + '.jpg');
      fs.writeFileSync(stem + '.json', JSON.stringify({
        file: path.basename(stem) + '.mp4', thumbnail: thumb, title: videoTitle(B, v),
        description: description(B, v), playlist: v.chapter ? `${B.book.title} (read-along)` : null, episode: v.n || null,
        tags: ['read along', 'read-along', 'story for kids', 'learn to read', 'audiobook', 'public domain', B.book.title, B.book.author,
               B.illustrator, 'LibriVox', B.holiday, B.holiday && B.holiday + ' story for kids'].filter(Boolean),
        madeForKids: true, categoryId: '27', language: B.book.lang || 'en', length: +v.length.toFixed(2),
      }, null, 1) + '\n');
      if (!o.video) continue;
      const tmpV = stem + '.video.mp4', tmpA = stem + '.audio.m4a';
      const span = await record(browser, base, B, v, o, tmpV);
      await audio(B, P, v, o, span, tmpA);
      await run('ffmpeg', ['-y', '-loglevel', 'error', '-i', tmpV, '-i', tmpA, '-map', '0:v', '-map', '1:a', '-c', 'copy',
        '-movflags', '+faststart', '-metadata', `title=${videoTitle(B, v)}`, stem + '.mp4']);
      fs.rmSync(tmpV); fs.rmSync(tmpA);
      log('wrote', path.relative(ROOT, stem + '.mp4'));
    }
  } finally { await browser.close(); srv.close(); }
}

if (require.main === module) main().catch(e => { console.error(e.message || e); process.exit(1); });
module.exports = { listen, serve, openReader, loadBook, parseArgs, plan, poemLines, description, chapterMarks, videoTitle, titleCase, stamp, spoken };

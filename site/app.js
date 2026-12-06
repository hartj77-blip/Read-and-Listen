'use strict';
/* ReadListn: LibriVox audio + Project Gutenberg text, highlighted word by word.
   Static site: books/index.json lists the synced books, books/<id>/book.json holds the text + timings,
   and the audio streams straight from archive.org, one mp3 per part, played back to back. */

const $ = id => document.getElementById(id);
const esc = s => String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const store = {
  get(k) { try { return localStorage.getItem('ra:' + k); } catch (e) { return null; } },
  set(k, v) { try { localStorage.setItem('ra:' + k, v); } catch (e) {} },
  del(k) { try { localStorage.removeItem('ra:' + k); } catch (e) {} },
};
const fmt = t => { t = Math.max(0, t | 0); const h = t / 3600 | 0, m = (t % 3600) / 60 | 0, s = t % 60;
  return (h ? h + ':' + String(m).padStart(2, '0') : m) + ':' + String(s).padStart(2, '0'); };
const fmtLong = t => { const m = Math.max(1, Math.round(t / 60)); return m < 60 ? m + ' min' : (m / 60 | 0) + ' h ' + (m % 60 ? (m % 60) + ' min' : ''); };
const coverUrl = id => 'https://archive.org/services/img/' + encodeURIComponent(id);
const REPO = window.READALONG_REPO || (location.hostname.endsWith('.github.io')
  ? location.hostname.split('.')[0] + '/' + (location.pathname.split('/')[1] || location.hostname) : '');
const body = document.body, au = $('au'), page = $('page');

let toastT = 0;
function toast(msg) { const t = $('toast'); t.textContent = msg; t.classList.add('show');
  clearTimeout(toastT); toastT = setTimeout(() => t.classList.remove('show'), 2200); }

/* ================= settings ================= */
const FS = [16, 18, 20, 23, 26, 29, 32, 36, 40, 45, 50, 56, 63, 72];   // A−/A+ steps
let fs = +store.get('fs') || (Math.min(screen.width, screen.height) >= 700 ? 26 : 20);
function applyFs() { document.documentElement.style.setProperty('--fs', fs + 'px');
  $('fsOut').textContent = `${FS.filter(x => x <= fs).length || 1} / ${FS.length}`; }
const LOOK = { view: 'glow', theme: 'auto', font: 'literata', lh: '1.65', width: '32' };
{ const t = store.get('theme'); if (t === 'dark') store.set('theme', 'candle'); if (t === 'light') store.set('theme', 'day'); }
const look = k => store.get(k) || LOOK[k];
function applyLook() {
  const root = document.documentElement, th = look('theme');
  if (th === 'auto') delete root.dataset.theme; else root.dataset.theme = th;
  root.dataset.font = look('font');
  root.style.setProperty('--lh', look('lh'));
  root.style.setProperty('--col', look('width') + 'em');
  body.classList.remove('v-live', 'v-glow', 'v-page'); body.classList.add('v-' + look('view'));
  document.querySelectorAll('#aaSheet .seg[data-k]').forEach(g =>
    g.querySelectorAll('button').forEach(b => b.classList.toggle('on', b.dataset.v === look(g.dataset.k))));
  const bg = getComputedStyle(root).getPropertyValue('--bg').trim();
  document.querySelector('meta[name=theme-color]').content = bg || '#15130f';
}
applyFs(); applyLook();
matchMedia('(prefers-color-scheme: light)').addEventListener?.('change', applyLook);
$('fsDown').onclick = () => { fs = [...FS].reverse().find(x => x < fs) ?? fs; store.set('fs', fs); applyFs(); recenter(); };
$('fsUp').onclick = () => { fs = FS.find(x => x > fs) ?? fs; store.set('fs', fs); applyFs(); recenter(); };
$('aaSheet').addEventListener('click', e => {
  const b = e.target.closest('.seg[data-k] button'); if (!b) return;
  store.set(b.parentElement.dataset.k, b.dataset.v); applyLook(); recenter();
});

/* ================= sheets ================= */
function openSheet(id) {
  closeSheets();
  if (id === 'chSheet') buildChapters();
  if (id === 'rateSheet') buildRates();
  if (id === 'sleepSheet') syncSleep();
  $(id).classList.add('show'); $('scrim').hidden = false; body.classList.remove('idle');
  if (id === 'chSheet') requestAnimationFrame(() => $('chList').querySelector('.here')?.scrollIntoView({ block: 'center' }));
}
function closeSheets() { document.querySelectorAll('.sheet.show').forEach(s => s.classList.remove('show')); $('scrim').hidden = true; }
const sheetOpen = () => !!document.querySelector('.sheet.show');
$('scrim').onclick = closeSheets;

/* ================= library ================= */
let library = [], pending = [], failed = [];

/* ---------- my shelf: the books this person added, kept on this device (a library link moves it) ---------- */
function shelfIds() {
  try { const v = JSON.parse(store.get('shelf') || '[]'); return Array.isArray(v) ? v.filter(x => typeof x === 'string') : []; }
  catch (e) { return []; }
}
function setShelf(ids) { store.set('shelf', JSON.stringify([...new Set(ids)])); }
const onShelf = id => shelfIds().includes(id);
function addToShelf(id, quiet) {
  if (onShelf(id)) return;
  setShelf([...shelfIds(), id]);
  if (!quiet) toast('Added to My books');
}
function removeFromShelf(id) { setShelf(shelfIds().filter(x => x !== id)); }
if (store.get('shelf') == null) {   // first visit since shelves: keep the books already listened to here
  const ids = [];
  try { for (let k = 0; k < localStorage.length; k++) { const m = (localStorage.key(k) || '').match(/^ra:last:(.+)$/); if (m) ids.push(m[1]); } } catch (e) {}
  setShelf(ids);
}

async function loadLibrary() {
  try { library = await (await fetch('books/index.json', { cache: 'no-cache' })).json(); }
  catch (e) { library = []; }
  return library;
}
// requests in flight = open GitHub issues "Sync: <id>"; failed ones are retitled "Sync failed: <id>".
// Cached briefly: GitHub allows 60 unauthenticated API calls an hour per visitor.
async function loadPending(fresh) {
  if (!REPO) return [];
  const c = JSON.parse(sessionStorage.getItem('pending') || 'null');
  if (c && !fresh && Date.now() - c.at < 90000) { ({ pending, failed } = c); return pending; }
  try {
    const r = await fetch(`https://api.github.com/repos/${REPO}/issues?state=open&per_page=100`, { headers: { Accept: 'application/vnd.github+json' } });
    if (!r.ok) throw 0;
    const issues = (await r.json()).filter(i => !i.pull_request);
    const pick = re => issues.filter(i => re.test(i.title)).map(i => ({ id: i.title.replace(re, '').trim().split(/\s/)[0], url: i.html_url }));
    pending = pick(/^sync:\s*/i); failed = pick(/^sync failed:\s*/i);
    sessionStorage.setItem('pending', JSON.stringify({ at: Date.now(), pending, failed }));
  } catch (e) { pending = pending || []; failed = failed || []; }
  return pending;
}
function bookState(b) {
  const pos = +store.get('pos:' + b.id) || 0, done = !!store.get('done:' + b.id);
  return { pos, done, last: +store.get('last:' + b.id) || 0, pct: done ? 100 : b.duration ? Math.min(100, pos / b.duration * 100) : 0 };
}
const stateLine = b => b.s.done ? 'Finished' : b.s.pos > 30 ? Math.round(b.s.pct) + '% · ' + fmtLong(b.duration - b.s.pos) + ' left' : fmtLong(b.duration);
const progBar = b => b.s.pos > 30 && !b.s.done ? `<div class="prog"><i style="width:${b.s.pct.toFixed(1)}%"></i></div>` : '';
const issuesFor = id => `https://github.com/${REPO}/issues?q=${encodeURIComponent('is:issue ' + id)}`;

let editing = false;
async function showMine() {
  const el = $('mine');
  if (!library.length) el.innerHTML = '<p class="empty">Loading…</p>';
  await Promise.all([loadLibrary(), loadPending()]);
  if (route().view !== 'mine') return;
  const byId = Object.fromEntries(library.map(b => [b.id, b]));
  const pend = Object.fromEntries(pending.map(p => [p.id, p])), fail = Object.fromEntries(failed.map(p => [p.id, p]));
  const ids = shelfIds();
  const books = ids.filter(id => byId[id]).map(id => ({ ...byId[id], s: bookState(byId[id]) }));
  books.sort((a, b) => b.s.last - a.s.last || a.title.localeCompare(b.title));
  const waiting = ids.filter(id => !byId[id]).map(id => {
    const asked = +store.get('req:' + id) || 0;
    const state = pend[id] ? 'sync' : fail[id] ? 'failed' : Date.now() - asked < 15 * 60000 ? 'asked' : 'missing';
    return { id, title: store.get('title:' + id) || id, state, url: (pend[id] || fail[id] || {}).url || issuesFor(id) };
  });
  const hero = !editing && books.find(b => b.s.pos > 30 && !b.s.done && b.s.last);
  let html = '';
  if (hero) html += `<a class="hero" href="#/read/${encodeURIComponent(hero.id)}"><img class="cover" src="${coverUrl(hero.id)}" alt="" loading="lazy">
    <div><p class="k">Continue · ${Math.round(hero.s.pct)}%</p><p class="t">${esc(hero.title)}</p>
    <small>${fmtLong(hero.duration - hero.s.pos)} left</small><div class="prog"><i style="width:${hero.s.pct.toFixed(1)}%"></i></div></div></a>`;
  if (ids.length) html += `<div class="shelfbar"><span>${ids.length} book${ids.length > 1 ? 's' : ''}</span>
    <button id="shareShelf">Copy library link</button><button id="editShelf" class="${editing ? 'on' : ''}">${editing ? 'Done' : 'Edit'}</button></div>`;
  const label = { sync: '<span class="spin"></span>Syncing…', asked: 'Requested — submit the issue on GitHub',
                  failed: 'Sync failed · see GitHub', missing: 'Not synced · tap to see why' };
  const x = id => editing ? `<button class="x" data-rm="${esc(id)}" aria-label="Remove from My books">×</button>` : '';
  html += `<div class="shelf${editing ? ' editing' : ''}">` + books.map(b => `<div class="slot">${x(b.id)}<a class="book" href="#/read/${encodeURIComponent(b.id)}">
      <img class="cover" src="${coverUrl(b.id)}" alt="" loading="lazy"><div class="t">${esc(b.title)}</div>
      <small>${esc(b.author)}</small><small>${stateLine(b)}</small>${progBar(b)}</a></div>`).join('')
    + waiting.map(w => `<div class="slot">${x(w.id)}<a class="book pending ${w.state}" href="${esc(w.url)}" target="_blank" rel="noopener">
      <img class="cover" src="${coverUrl(w.id)}" alt="" loading="lazy"><div class="t">${esc(w.title)}</div>
      <small>${label[w.state]}</small></a></div>`).join('') + '</div>';
  if (!ids.length) html = `<div class="empty"><p>Your shelf is empty.</p>
    <p>${library.length ? `The <a href="#/catalog">Catalog</a> has ${library.length} book${library.length > 1 ? 's' : ''} ready to play — add any of them in one tap. ` : ''}
    Can't find one? <a href="#/find">Find it on LibriVox</a> and request it.</p></div>`;
  el.innerHTML = html;
  clearTimeout(showMine.t);   // keep "Syncing…" fresh
  if (waiting.some(w => w.state === 'sync' || w.state === 'asked'))
    showMine.t = setTimeout(() => { if (route().view === 'mine') { loadPending(true).then(showMine); } }, 60000);
}
$('mine').addEventListener('click', e => {
  const rm = e.target.closest('[data-rm]');
  if (rm) { e.preventDefault(); removeFromShelf(rm.dataset.rm); showMine(); return; }
  if (e.target.closest('#editShelf')) { editing = !editing; showMine(); return; }
  if (e.target.closest('#shareShelf')) {
    const link = location.origin + location.pathname + '#/import/' + shelfIds().map(encodeURIComponent).join(',');
    copyText(link).then(() => toast('Link copied. Open it on another device to get the same shelf.'), () => prompt('Copy this link:', link));
  }
});
function copyText(t) {
  if (navigator.clipboard && window.isSecureContext) return navigator.clipboard.writeText(t);
  return Promise.reject();
}

/* ---------- catalog: every book anyone has synced ---------- */
let catQ = '';
async function showCatalog() {
  const el = $('catalog');
  if (!library.length) $('catList').innerHTML = '<p class="empty">Loading…</p>';
  await loadLibrary();
  if (route().view !== 'catalog') return;
  $('catCount').textContent = `${library.length} book${library.length === 1 ? '' : 's'}, synced by everyone who uses this site. Adding one is instant.`;
  renderCatalog();
  void el;
}
function renderCatalog() {
  const q = catQ.trim().toLowerCase(), mine = new Set(shelfIds());
  const list = library.filter(b => !q || (b.title + ' ' + b.author + ' ' + (b.reader || '')).toLowerCase().includes(q))
    .sort((a, b) => (b.added || 0) - (a.added || 0) || a.title.localeCompare(b.title));
  $('catList').innerHTML = list.length ? '<div class="shelf">' + list.map(b => `<div class="slot"><a class="book" href="#/read/${encodeURIComponent(b.id)}">
      <img class="cover" src="${coverUrl(b.id)}" alt="" loading="lazy"><div class="t">${esc(b.title)}</div>
      <small>${esc(b.author)}</small><small>${fmtLong(b.duration)}${b.reader ? ' · ' + esc(b.reader) : ''}</small></a>
      ${mine.has(b.id) ? '<span class="added">✓ On my shelf</span>' : `<button class="add" data-add="${esc(b.id)}">Add</button>`}</div>`).join('') + '</div>'
    : `<p class="empty">${q ? `Nothing in the catalog matches “${esc(catQ)}”. <a href="#/find">Search LibriVox</a> instead.` : 'The catalog is empty so far.'}</p>`;
}
$('catQ').oninput = () => { catQ = $('catQ').value; renderCatalog(); };
$('catList').onclick = e => { const b = e.target.closest('[data-add]'); if (!b) return;
  addToShelf(b.dataset.add); b.outerHTML = '<span class="added">✓ On my shelf</span>'; };

/* ---------- LibriVox search (archive.org's search API allows cross-site requests) ---------- */
let lastResults = [];
async function search(q) {
  const words = q.toLowerCase().replace(/[^\p{L}\p{N}\s'-]/gu, ' ').split(/\s+/).filter(w => w.length > 1).slice(0, 8);
  if (!words.length) return;
  $('results').innerHTML = '<p class="empty">Searching LibriVox…</p>';
  const terms = words.map(w => `(title:${w} OR creator:${w})`).join(' AND ');
  const p = new URLSearchParams({ q: `collection:librivoxaudio AND (language:eng OR language:English) AND ${terms}`, rows: 40, output: 'json' });
  ['identifier', 'title', 'creator', 'runtime', 'downloads', 'description'].forEach(f => p.append('fl[]', f));
  p.append('sort[]', 'downloads desc');
  try {
    const r = await (await fetch('https://archive.org/advancedsearch.php?' + p)).json();
    lastResults = r.response.docs;
  } catch (e) { $('results').innerHTML = '<p class="empty">LibriVox search isn’t answering. Try again in a minute.</p>'; return; }
  renderResults();
}
function readerOf(d) {
  const desc = (Array.isArray(d.description) ? d.description.join(' ') : d.description || '').replace(/<[^>]+>/g, ' ');
  // a name = capitalised words and initials: "Mark F. Smith", not "Mark F. Smith. Dr."
  const m = desc.match(/Read by:?\s+((?:[A-Z][\p{Ll}'’-]+|[A-Z]\.)(?:\s+(?!(?:The|This|That|A|An|In|It|His|Her|When|One|After|On)\b)(?:[A-Z][\p{Ll}'’-]+|[A-Z]\.)){0,3})/u);
  return m ? m[1] : /volunteers|various|collaborative/i.test(desc) ? 'Several readers' : '';
}
const hoursOf = rt => { const p = String(rt || '').split(/[:.]/).map(Number); return p.length >= 3 ? p[0] + p[1] / 60 : p.length === 2 ? p[0] / 60 : 0; };
async function renderResults() {
  await Promise.all([library.length ? 0 : loadLibrary(), loadPending()]);
  const have = new Set(library.map(b => b.id)), asked = new Set(pending.map(p => p.id)), mine = new Set(shelfIds());
  $('results').innerHTML = lastResults.length ? lastResults.map(d => {
    const id = d.identifier, rd = readerOf(d), title = Array.isArray(d.title) ? d.title[0] : d.title;
    const long = hoursOf(d.runtime) > 30;
    const act = have.has(id) ? (mine.has(id) ? `<a href="#/read/${encodeURIComponent(id)}"><button>Open</button></a>` : `<button data-add="${esc(id)}">Add</button>`)
      : asked.has(id) ? (mine.has(id) ? '<span class="in">Syncing…</span>' : `<button data-add="${esc(id)}">Add</button>`)
      : mine.has(id) && Date.now() - (+store.get('req:' + id) || 0) < 15 * 60000 ? '<span class="in">Requested</span>'
      : long ? '<span class="in" title="Requests are limited to 30 hours">Too long</span>'
      : `<button data-req="${esc(id)}" data-title="${esc(title)}">Request</button>`;
    return `<div class="res"><img class="cover" src="${coverUrl(id)}" alt="" loading="lazy">
      <div class="info"><p class="t">${esc(title)}</p>
      <small>${esc(Array.isArray(d.creator) ? d.creator.join(', ') : d.creator || '')}</small>
      <small>${[d.runtime, rd && 'read by ' + rd].filter(Boolean).map(esc).join(' · ')}${have.has(id) ? ' · <b class="in">in the catalog</b>' : ''}</small>
      <a class="more" href="https://archive.org/details/${encodeURIComponent(id)}" target="_blank" rel="noopener">archive.org ↗</a></div>
      <div class="act">${act}</div></div>`;
  }).join('') : '<p class="empty">No LibriVox recordings match. Try fewer words, or just the author’s surname.</p>';
}
$('findForm').onsubmit = e => { e.preventDefault(); $('findQ').blur(); search($('findQ').value); };
function requestBook(id, title) {
  if (!REPO) { toast('Set READALONG_REPO in config.js first.'); return false; }
  const bodyTxt = `librivox: ${id}\ngutenberg: \n\n<!-- Press "Submit new issue" to start the sync. It needs a free GitHub account.\n` +
    `Leave "gutenberg:" empty to let it find the text, or put a Project Gutenberg book number there\n` +
    `if the reading follows a particular edition or translation.\n` +
    `Limits: LibriVox recordings up to 30 hours, 3 requests per person per day. -->`;
  window.open(`https://github.com/${REPO}/issues/new?` + new URLSearchParams({ title: 'Sync: ' + id, body: bodyTxt }), '_blank', 'noopener');
  addToShelf(id, true); store.set('req:' + id, Date.now()); if (title) store.set('title:' + id, title);
  sessionStorage.removeItem('pending');
  return true;
}
$('results').onclick = e => {
  const a = e.target.closest('[data-add]');
  if (a) { addToShelf(a.dataset.add); a.outerHTML = '<span class="in">On my shelf</span>'; return; }
  const b = e.target.closest('[data-req]'); if (!b) return;
  if (requestBook(b.dataset.req, b.dataset.title)) {
    b.outerHTML = '<span class="in">Requested</span>';
    toast('Submit the issue on GitHub to start. The book is on your shelf meanwhile.');
  }
};

/* ================= player: one book = several archive.org mp3s on one timeline ================= */
const chain = {
  parts: [], offs: [], total: 0, i: -1, want: null, rate: 1,
  load(parts, t) {
    this.parts = parts; this.offs = []; let o = 0;
    for (const p of parts) { this.offs.push(o); o += p.d; }
    this.total = o; this.i = -1; this.want = null; this.seek(t || 0, false);
  },
  idx(t) { let k = 0; while (k + 1 < this.offs.length && this.offs[k + 1] <= t) k++; return k; },
  get time() { return this.i < 0 ? 0 : this.offs[this.i] + (this.want ?? au.currentTime); },
  seek(t, play = !au.paused) {
    t = Math.max(0, Math.min(this.total - 0.1, t));
    const k = this.idx(t), local = t - this.offs[k];
    if (k !== this.i) {
      this.i = k; this.want = local;
      au.src = this.parts[k].url + (local > 0.5 ? '#t=' + local.toFixed(1) : '');   // #t= lets iOS start there itself
      au.load();
      if (play) au.play().catch(() => {});
    } else if (this.want != null) this.want = local;
    else au.currentTime = local;
    tick(true);
  },
  play() { if (this.i < 0) return; return au.play().catch(() => {}); },
  pause() { au.pause(); },
  setRate(r) { this.rate = r; au.playbackRate = r; au.defaultPlaybackRate = r; },
};
au.addEventListener('loadedmetadata', () => {
  if (chain.want != null) { const w = chain.want; chain.want = null; if (Math.abs(au.currentTime - w) > 0.4) au.currentTime = w; }
  au.playbackRate = chain.rate;
});
au.addEventListener('ended', () => {
  if (chain.i + 1 < chain.parts.length) chain.seek(chain.offs[chain.i + 1] + 0.01, true);
  else bookEnded();
});

/* ================= book ================= */
let book = null, cues = [], sections = [], secOf = null, curSec = -1, curCue = -1;
let W = [], WT = [], cueEls = new Map(), ptr = 0, nowEl = null, follow = true, curBlock = null;

function cueStart(i) { return cues[i][0] / 100; }
function cueAt(t) {   // last cue starting at or before t
  let lo = 0, hi = cues.length - 1, r = -1;
  while (lo <= hi) { const m = (lo + hi) >> 1; if (cues[m][0] / 100 <= t) { r = m; lo = m + 1; } else hi = m - 1; }
  return r;
}
function buildSections() {
  const ch = (book.chapters || []).filter(c => c.c < cues.length);
  if (!ch.length || ch[0].c !== 0) ch.unshift({ c: 0, t: book.title });
  sections = [];
  ch.forEach((c, k) => {
    const end = k + 1 < ch.length ? ch[k + 1].c : cues.length;
    // very long chapters render in pieces (at paragraph starts) to keep the page light
    let a = c.c, piece = 0;
    while (a < end) {
      let b = Math.min(end, a + 1200);
      if (b < end) { while (b > a + 300 && cues[b][1] === cues[b - 1][1]) b--; }
      sections.push({ first: a, last: b - 1, title: c.t + (piece ? ' (cont.)' : ''), chapter: !piece, start: cueStart(a) });
      a = b; piece++;
    }
  });
  secOf = new Int32Array(cues.length);
  sections.forEach((S, k) => { for (let i = S.first; i <= S.last; i++) secOf[i] = k; });
  // each piece knows its whole chapter: start, end, title
  let c = 0;
  sections.forEach((S, k) => { if (S.chapter) c = k; S.chap = c; });
  sections.forEach(S => { const n = sections.findIndex((T, j) => j > S.chap && T.chapter);
    S.chStart = sections[S.chap].start; S.chEnd = n > 0 ? sections[n].start : book.duration; S.chTitle = sections[S.chap].title; });
  const d = book.duration || 1;
  $('ticks').innerHTML = sections.filter((S, k) => k && S.chapter).map(S => `<i style="left:${(S.start / d * 100).toFixed(2)}%"></i>`).join('');
}

async function openBook(id) {
  closeSheets();
  if (book?.id === id) return;
  $('libView').hidden = true; $('readView').hidden = false; body.classList.add('reading');
  page.innerHTML = '<p class="opening">Loading…</p>';
  try { book = await (await fetch(`books/${encodeURIComponent(id)}/book.json`)).json(); }
  catch (e) { page.innerHTML = '<p class="opening">This book couldn’t be loaded. <a href="#/">Back to the library</a></p>'; book = null; return; }
  cues = book.cues; buildSections();
  document.title = book.title;
  $('credits').innerHTML = `<b>${esc(book.title)}</b> by ${esc(book.author)}${book.reader ? ', read by ' + esc(book.reader) : ''}.
    Audio: <a href="https://archive.org/details/${encodeURIComponent(book.id)}" target="_blank" rel="noopener">LibriVox</a> (public domain).
    Text: <a href="https://www.gutenberg.org/ebooks/${book.gutenberg}" target="_blank" rel="noopener">Project Gutenberg #${book.gutenberg}</a>.
    ${Math.round((book.match || 0) * 100)}% of the words were matched to the recording.`;
  curSec = -1; curCue = -1; follow = true; $('followBtn').hidden = true;
  chain.setRate(+store.get('rate') || 1); $('rateBtn').textContent = chain.rate + '×';
  const pos = store.get('done:' + id) ? 0 : +store.get('pos:' + id) || 0;
  chain.load(book.parts, pos);
  setMeta();
}
function closeBook() {
  if (!book) return;
  savePos(true); au.pause(); au.removeAttribute('src'); au.load();
  book = null; chain.i = -1; setSleep(0); body.classList.remove('reading', 'idle');
  $('readView').hidden = true; document.title = 'ReadListn';
}

function renderSection(k) {
  const S = sections[k];
  W = []; WT = []; cueEls = new Map(); ptr = 0; nowEl = null; curCue = -1; curBlock = null;
  const frag = document.createDocumentFragment();
  if (k === 0) {
    const o = document.createElement('div'); o.className = 'opening';
    o.innerHTML = `<b>${esc(book.title)}</b>by ${esc(book.author)}${book.reader ? '<br>read by ' + esc(book.reader) : ''}`;
    frag.appendChild(o);
  }
  let block = null, para = null;
  for (let i = S.first; i <= S.last; i++) {
    const [st, pa, head, text, wo] = cues[i];
    if (!block || pa !== para || !!head !== (block.tagName === 'H3')) {
      block = document.createElement(head ? 'h3' : 'p'); para = pa; frag.appendChild(block);
    } else block.append(' ');
    const s = document.createElement('span'); s.className = 's'; s.dataset.i = i;
    const words = text.split(' ');
    words.forEach((w, j) => {
      if (j) s.append(' ');
      const e = document.createElement('span'); e.className = 'w'; e.textContent = w;
      s.appendChild(e); W.push(e); WT.push((st + (wo[j] ?? wo[wo.length - 1] ?? 0)) / 100);
    });
    block.appendChild(s); cueEls.set(i, s);
  }
  page.replaceChildren(frag);
}

function showTitle() {
  const S = sections[curSec];
  $('chTitleText').textContent = book.title;
  $('chName').textContent = S ? S.chTitle : 'Chapters';
}
function chapterStep(dir) {   // "previous" restarts this chapter unless you're near its start
  const S = sections[curSec]; if (!S) return;
  let k;
  if (dir < 0 && chain.time - S.chStart > 4) k = S.chap;
  else if (dir < 0) { k = S.chap - 1; while (k > 0 && !sections[k].chapter) k--; k = Math.max(0, k); }
  else { k = sections.findIndex((T, j) => j > curSec && T.chapter); if (k < 0) return; }
  follow = true; $('followBtn').hidden = true;
  chain.seek(sections[k].start + 0.01);
}
$('chPrev').onclick = () => chapterStep(-1);
$('chNext').onclick = () => chapterStep(1);
$('chName').onclick = () => openSheet('chSheet');
function setMeta() {
  if (!('mediaSession' in navigator) || !book) return;
  try {
    navigator.mediaSession.metadata = new MediaMetadata({ title: sections[curSec]?.title || book.title, artist: book.author,
      album: book.title, artwork: [{ src: coverUrl(book.id), sizes: '180x180' }] });
  } catch (e) {}
}

/* ---------- per-frame update ---------- */
let raf = 0, seeking = false;
function tick(force) {
  if (!book) return;
  const t = chain.time;
  if (!seeking) {
    $('tEl').textContent = fmt(t); $('tLeft').textContent = '−' + fmt((chain.total - t) / chain.rate);
    $('seek').value = chain.total ? Math.round(t / chain.total * 1000) : 0;
  }
  const raw = cueAt(t + 0.05), i = Math.max(0, raw);
  const k = secOf[i];
  if (k !== curSec) { curSec = k; renderSection(k); showTitle(); setMeta(); force = true; }
  // spoken words: everything up to t
  let p = ptr;
  while (p < W.length && WT[p] <= t + 0.05) p++;
  while (p > 0 && WT[p - 1] > t + 0.05) p--;
  const arrive = !force && p - ptr <= 6;   // speech, not a seek: words fade in (Live view)
  for (let x = ptr; x < p; x++) arrive ? W[x].classList.add('r', 'arr') : W[x].classList.add('r');
  for (let x = p; x < ptr; x++) W[x].classList.remove('r', 'arr');
  ptr = p;
  const n = t >= cueStart(sections[curSec].first) ? W[p - 1] || null : null;
  if (n !== nowEl) { nowEl?.classList.remove('now'); n?.classList.add('now'); nowEl = n; }
  if (raw !== curCue) {
    cueEls.get(curCue)?.classList.remove('cur'); curCue = raw; cueEls.get(raw)?.classList.add('cur');
    const blk = cueEls.get(raw)?.parentElement || null;   // paragraphs above the one being read dim (Live view)
    if (blk !== curBlock) { let past = !!blk; for (const el of page.children) { if (el === blk) past = false; el.classList.toggle('old', past); } curBlock = blk; }
  }
  const S = sections[curSec];
  const w = Math.max(0, Math.min(100, (t - S.chStart) / Math.max(1, S.chEnd - S.chStart) * 100)).toFixed(1) + '%';
  if ($('chprog').style.width !== w) $('chprog').style.width = w;
  if (follow) glide(force);
  checkSleep(t);
}
function loop() { tick(); raf = au.paused ? 0 : requestAnimationFrame(loop); }
// keep the word being read at ~38% of the screen height
function glide(instant) {
  const el = nowEl || cueEls.get(curCue) || page.firstElementChild; if (!el) return;
  const target = scrollY + el.getBoundingClientRect().top - innerHeight * 0.38;
  const dy = target - scrollY;
  if (instant || Math.abs(dy) > innerHeight * 0.8) scrollTo(0, target);
  else if (Math.abs(dy) > 1) scrollTo(0, scrollY + dy * 0.08);
}
function recenter() { requestAnimationFrame(() => glide(true)); }

/* ---------- progress ---------- */
let lastSave = 0;
function savePos(now) {
  if (!book || chain.i < 0) return;
  if (!now && Date.now() - lastSave < 2000) return;
  lastSave = Date.now(); store.set('pos:' + book.id, chain.time.toFixed(1));
}
function bookEnded() {
  store.set('done:' + book.id, 1); store.set('pos:' + book.id, 0); setSleep(0);
  $('playBtn').textContent = '▶'; toast('The end. That was ' + book.title + '.');
}

/* ---------- audio events ---------- */
const busy = on => $('playBtn').classList.toggle('busy', on);
au.addEventListener('play', () => {
  $('playBtn').textContent = '❚❚'; $('playBtn').setAttribute('aria-label', 'Pause');
  if (book) { store.set('last:' + book.id, Date.now()); store.del('done:' + book.id); addToShelf(book.id, true); }
  if (!raf) raf = requestAnimationFrame(loop); wake(true); poke();
});
au.addEventListener('pause', () => {
  if (au.ended && chain.i + 1 < chain.parts.length) return;   // between parts
  $('playBtn').textContent = '▶'; $('playBtn').setAttribute('aria-label', 'Play');
  busy(false); wake(false); body.classList.remove('idle'); savePos(true); tick();
});
au.addEventListener('waiting', () => busy(true));
['playing', 'canplay', 'seeked'].forEach(ev => au.addEventListener(ev, () => busy(false)));
au.addEventListener('seeked', () => tick(true));
let lastPS = 0;
au.addEventListener('timeupdate', () => {
  savePos(); if (au.paused) tick();
  if (navigator.mediaSession?.setPositionState && Date.now() - lastPS > 5000 && chain.total) {
    lastPS = Date.now();
    try { navigator.mediaSession.setPositionState({ duration: chain.total, playbackRate: chain.rate, position: Math.min(chain.time, chain.total) }); } catch (e) {}
  }
});
au.addEventListener('error', () => { if (book && au.error) { busy(false); toast('The audio didn’t load. Check the connection, then press play.'); } });

/* ---------- controls ---------- */
$('playBtn').onclick = () => au.paused ? chain.play() : chain.pause();
$('backBtn').onclick = () => chain.seek(chain.time - 15);
$('fwdBtn').onclick = () => chain.seek(chain.time + 30);
$('seek').oninput = () => { seeking = true; const t = $('seek').value / 1000 * chain.total;
  $('tEl').textContent = fmt(t); $('tLeft').textContent = '−' + fmt((chain.total - t) / chain.rate); };
$('seek').onchange = () => { seeking = false; follow = true; $('followBtn').hidden = true; chain.seek($('seek').value / 1000 * chain.total); };
page.addEventListener('click', e => {
  const s = e.target.closest('.s'); if (!s) { poke(); return; }
  const i = +s.dataset.i; follow = true; $('followBtn').hidden = true;
  chain.seek(cueStart(i) + 0.01); if (au.paused) chain.play();
  s.classList.add('flash'); setTimeout(() => s.classList.remove('flash'), 1500);
});
$('chTitle').onclick = () => openSheet('chSheet');
$('aaBtn').onclick = () => openSheet('aaSheet');
$('rateBtn').onclick = () => openSheet('rateSheet');
$('sleepBtn').onclick = () => openSheet('sleepSheet');
$('followBtn').onclick = () => { follow = true; $('followBtn').hidden = true; glide(true); };
const handScroll = () => { if (!book || au.paused || sheetOpen()) return; follow = false; $('followBtn').hidden = false; };
addEventListener('touchmove', handScroll, { passive: true });
addEventListener('wheel', handScroll, { passive: true });

function buildChapters() {
  const t = chain.time;
  $('chList').innerHTML = sections.map((S, k) => !S.chapter && k !== curSec ? '' :
    `<button class="item${k === curSec ? ' here' : ''}${k < curSec ? ' done' : ''}" data-k="${k}"><span class="n">${esc(S.title)}</span>
     <span class="tm">${fmt(S.start)}</span></button>`).join('');
  void t;
}
$('chList').onclick = e => { const b = e.target.closest('.item'); if (!b) return;
  closeSheets(); follow = true; chain.seek(sections[+b.dataset.k].start + 0.01); if (au.paused) chain.play(); };

const RATES = [0.8, 0.9, 1, 1.1, 1.25, 1.5, 1.75, 2];
function buildRates() { $('rateChips').innerHTML = RATES.map(r => `<button data-r="${r}" class="${r === chain.rate ? 'on' : ''}">${r}×</button>`).join(''); }
$('rateChips').onclick = e => { const b = e.target.closest('button'); if (!b) return;
  chain.setRate(+b.dataset.r); store.set('rate', chain.rate); $('rateBtn').textContent = chain.rate + '×'; buildRates(); tick(); };

/* ---------- sleep timer ---------- */
let sleep = null;
function setSleep(m) {
  if (!m || m === '0') sleep = null;
  else if (m === 'ch') { const k = sections.findIndex((S, j) => j > curSec && S.chapter); sleep = { at: k > 0 ? sections[k].start - 0.2 : chain.total }; }
  else sleep = { until: Date.now() + m * 60000, m: +m };
  syncSleep();
}
function syncSleep() {
  const b = $('sleepBtn'); b.classList.toggle('on', !!sleep);
  let txt = '☾', note = 'Playback stops by itself.';
  if (sleep?.until) { const m = Math.max(1, Math.ceil((sleep.until - Date.now()) / 60000)); txt = `☾ ${m}m`; note = `Stopping in ${m} min.`; }
  if (sleep?.at != null) { txt = '☾ ch'; note = 'Stopping at the end of this chapter.'; }
  b.textContent = txt; $('sleepNote').textContent = note;
  $('sleepChips').querySelectorAll('button').forEach(c => c.classList.toggle('on',
    sleep ? (sleep.at != null ? c.dataset.m === 'ch' : +c.dataset.m === sleep.m) : c.dataset.m === '0'));
}
function checkSleep(t) {
  if (!sleep || au.paused) return;
  if (sleep.until && Date.now() >= sleep.until) { chain.pause(); setSleep(0); }
  else if (sleep.at != null && t >= sleep.at) { chain.pause(); setSleep(0); }
}
$('sleepChips').onclick = e => { const b = e.target.closest('button'); if (!b) return; setSleep(b.dataset.m); setTimeout(closeSheets, 200); };
setInterval(() => { if (sleep?.until) { syncSleep(); checkSleep(chain.time); } }, 15000);

/* ---------- chrome hides while listening; screen stays on ---------- */
let idleT = 0;
function poke() { body.classList.remove('idle'); clearTimeout(idleT);
  idleT = setTimeout(() => { if (book && !au.paused && !sheetOpen()) body.classList.add('idle'); }, 4000); }
['touchstart', 'mousemove', 'keydown'].forEach(ev => addEventListener(ev, poke, { passive: true }));
let lock = null;
async function wake(on) {
  try { if (on && 'wakeLock' in navigator) lock = await navigator.wakeLock.request('screen');
        else if (!on && lock) { await lock.release(); lock = null; } } catch (e) {}
}
document.addEventListener('visibilitychange', () => {
  if (document.hidden) savePos(true);
  else if (book && !au.paused) { wake(true); glide(true); }
});
addEventListener('pagehide', () => savePos(true));

document.addEventListener('keydown', e => {
  if (!book || e.metaKey || e.ctrlKey || e.altKey || e.target.tagName === 'INPUT') return;
  if (e.key === ' ') { e.preventDefault(); $('playBtn').click(); }
  else if (e.key === 'ArrowLeft') { e.preventDefault(); $('backBtn').click(); }
  else if (e.key === 'ArrowRight') { e.preventDefault(); $('fwdBtn').click(); }
  else if (e.key === 'c') sheetOpen() ? closeSheets() : openSheet('chSheet');
  else if (e.key === 'Escape') closeSheets();
});
if ('mediaSession' in navigator) {
  const h = (a, f) => { try { navigator.mediaSession.setActionHandler(a, f); } catch (e) {} };
  h('play', () => chain.play()); h('pause', () => chain.pause());
  h('seekbackward', () => chain.seek(chain.time - 15)); h('seekforward', () => chain.seek(chain.time + 30));
  h('seekto', d => chain.seek(d.seekTime));
  h('previoustrack', () => chapterStep(-1));
  h('nexttrack', () => chapterStep(1));
}

/* ================= routing ================= */
function route() {
  const h = location.hash.replace(/^#\/?/, '');
  if (h.startsWith('read/')) return { view: 'read', id: decodeURIComponent(h.slice(5)) };
  if (h.startsWith('find')) return { view: 'find' };
  if (h.startsWith('catalog')) return { view: 'catalog' };
  if (h.startsWith('import/')) return { view: 'import', ids: h.slice(7).split(',').map(decodeURIComponent).filter(x => /^[\w.-]{1,120}$/.test(x)) };
  return { view: 'mine' };
}
function go() {
  const r = route();
  if (r.view === 'read') { openBook(r.id); return; }
  if (r.view === 'import') {
    const before = shelfIds().length; setShelf([...shelfIds(), ...r.ids]);
    const n = shelfIds().length - before;
    location.replace('#/'); toast(n ? `Added ${n} book${n > 1 ? 's' : ''} to My books.` : 'Those books are already on your shelf.'); return;
  }
  closeBook(); closeSheets();
  $('libView').hidden = false;
  for (const v of ['mine', 'catalog', 'find']) {
    $(v).hidden = r.view !== v; $('tab' + v[0].toUpperCase() + v.slice(1)).classList.toggle('on', r.view === v);
  }
  if (r.view === 'mine') showMine();
  else if (r.view === 'catalog') showCatalog();
  else { if (lastResults.length) renderResults(); if (matchMedia('(hover: hover)').matches) setTimeout(() => $('findQ').focus(), 50); }
  scrollTo(0, 0);
}
addEventListener('hashchange', go);
go();

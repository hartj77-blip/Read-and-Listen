'use strict';
/* Read & Listen: LibriVox audio + Project Gutenberg text, highlighted word by word.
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
// a book with its own pictures uses the first as its cover; others use the recording's cover on archive.org
const coverFor = b => b && b.cover ? `books/${encodeURIComponent(b.id)}/${b.cover}` : coverUrl(b.item || b.id);
const REPO = window.READALONG_REPO || (location.hostname.endsWith('.github.io')
  ? location.hostname.split('.')[0] + '/' + (location.pathname.split('/')[1] || location.hostname) : '');
const body = document.body, au = $('au'), page = $('page'), stage = $('stage'), figPane = $('figPane');

// "CHAPTER IV. THE CALL" -> "Chapter IV. The Call"; mixed-case titles are left alone
const tidy = t => { t = String(t || '').replace(/[.\s]+$/, '');
  return /[A-Z]{2}/.test(t) && t === t.toUpperCase()
    ? t.toLowerCase().replace(/(^|[\s“"(—-])(\p{L})/gu, (m, a, b) => a + b.toUpperCase())
        .replace(/\b([ivxlc]+)\b(?=\s*(?:[.:·]|$))/gi, r => r.toUpperCase()) : t; };
function copyText(t) {
  if (navigator.clipboard && window.isSecureContext) return navigator.clipboard.writeText(t);
  const ta = document.createElement('textarea'); ta.value = t; ta.style.cssText = 'position:fixed;opacity:0';
  document.body.appendChild(ta); ta.select(); let ok = false; try { ok = document.execCommand('copy'); } catch (e) {} ta.remove();
  return ok ? Promise.resolve() : Promise.reject();
}

/* ---------- listening time per day (this device) ---------- */
const today = () => new Date().toLocaleDateString('en-CA');
function stats() { try { return JSON.parse(store.get('stats') || '{}'); } catch (e) { return {}; } }
let pendSecs = 0, lastTick = 0;
function flushStats() {
  if (pendSecs < 1) return;
  const st = stats(), d = today(); st[d] = Math.round((st[d] || 0) + pendSecs); pendSecs = 0;
  const keys = Object.keys(st).sort(); while (keys.length > 90) delete st[keys.shift()];
  store.set('stats', JSON.stringify(st));
}
function weekLine() {
  flushStats();
  const st = stats(), day = k => { const d = new Date(); d.setDate(d.getDate() - k); return d.toLocaleDateString('en-CA'); };
  let week = 0; for (let k = 0; k < 7; k++) week += st[day(k)] || 0;
  let streak = 0, k = (st[day(0)] || 0) >= 60 ? 0 : 1;
  while ((st[day(k)] || 0) >= 60) { streak++; k++; }
  if (week < 60) return '';
  return `<p class="week"><b>${fmtLong(week)}</b> of listening this week${streak > 1 ? `, ${streak} days in a row` : ''}.</p>`;
}

let toastT = 0;
function toast(msg) { const t = $('toast'); t.textContent = msg; t.classList.add('show');
  clearTimeout(toastT); toastT = setTimeout(() => t.classList.remove('show'), 2200); }

/* ================= settings ================= */
const FS = [16, 18, 20, 23, 26, 29, 32, 36, 40, 45, 50, 56, 63, 72];   // A−/A+ steps
let fs = +store.get('fs') || (Math.min(screen.width, screen.height) >= 700 ? 26 : 20);
function applyFs() { document.documentElement.style.setProperty('--fs', fs + 'px');
  $('fsOut').textContent = `${FS.filter(x => x <= fs).length || 1} / ${FS.length}`; }
let stopAt = 0, sayT = 0;   // "I'll read": the end of the word or sentence being said
const trace = { el: null, down: false, moved: false, x: 0 };   // and the one under the finger
const LOOK = { voice: 'on', trace: 'word', tmark: 'hl', tap: 'word', view: 'glow', theme: 'auto', font: 'literata', lh: '1.65', width: '32', skip: 'on', rew: 'on', scrub: 'ch', lay: 'scroll', turn: 'slide' };
{ const t = store.get('theme'); if (t === 'dark') store.set('theme', 'candle'); if (t === 'light') store.set('theme', 'day'); }
const look = k => store.get(k) || LOOK[k];
function applyLook() {
  const root = document.documentElement, th = look('theme');
  if (th === 'auto') delete root.dataset.theme; else root.dataset.theme = th;
  root.dataset.font = look('font');
  root.style.setProperty('--lh', look('lh'));
  root.style.setProperty('--col', look('width') + 'em');
  body.classList.remove('v-live', 'v-glow', 'v-page', 'v-marker', 'v-spot'); body.classList.add('v-' + look('view'));
  const sil = look('voice') === 'off';
  body.classList.toggle('silent', sil); body.classList.toggle('m-ul', look('tmark') === 'ul');
  if (!sil) clearTrace();
  document.querySelectorAll('#aaSheet .silentOpt').forEach(o => { o.hidden = !sil; });
  document.querySelectorAll('#aaSheet .voiceOpt').forEach(o => { o.hidden = sil; });
  $('turnOpt').hidden = !['pages', 'book'].includes(look('lay'));
  document.querySelectorAll('#aaSheet .seg[data-k]').forEach(g =>
    g.querySelectorAll('button').forEach(b => b.classList.toggle('on', b.dataset.v === look(g.dataset.k))));
  showPresets();
  const bg = getComputedStyle(root).getPropertyValue('--bg').trim();
  document.querySelector('meta[name=theme-color]').content = bg || '#15130f';
}
// one tap for a whole look; anything else you set up is kept as "My own"
const PRESETS = {
  Classic: { view: 'glow', theme: 'auto', font: 'literata', lh: '1.65', width: '32', lay: 'scroll' },
  Bedtime: { view: 'glow', theme: 'night', font: 'literata', lh: '1.9', width: '32', lay: 'scroll' },
  Focus: { view: 'spot', theme: 'auto', font: 'literata', lh: '1.65', width: '26', lay: 'scroll' },
  'Easy reading': { view: 'marker', theme: 'auto', font: 'atkinson', lh: '1.9', width: '26', lay: 'scroll' },
};
function mine() { try { return JSON.parse(store.get('mine') || 'null'); } catch (e) { return null; } }
function showPresets() {
  const keys = Object.keys(PRESETS.Classic), is = v => v && keys.every(k => v[k] === look(k));
  let on = Object.keys(PRESETS).find(n => is(PRESETS[n]));
  if (!on) { on = 'My own'; if (!is(mine())) store.set('mine', JSON.stringify(Object.fromEntries(keys.map(k => [k, look(k)])))); }
  $('presets').innerHTML = [...Object.keys(PRESETS), ...(mine() ? ['My own'] : [])].map(n =>
    `<button data-p="${n}" class="${n === on ? 'on' : ''}" aria-pressed="${n === on}"><i class="sw ${n.split(' ')[0].toLowerCase()}" aria-hidden="true"><b>Aa</b></i>${n}</button>`).join('');
}
$('presets').onclick = e => { const n = e.target.closest('button')?.dataset.p; if (!n) return;
  for (const [k, v] of Object.entries(PRESETS[n] || mine())) store.set(k, v);
  applyLook(); relayout(); };
function showCustom(on) { $('aaCustom').hidden = !on; $('aaMore').setAttribute('aria-expanded', String(on)); }
$('aaMore').onclick = () => { const on = $('aaCustom').hidden; store.set('aaMore', on ? '1' : '0'); showCustom(on); };
showCustom(store.get('aaMore') === '1');
applyFs(); applyLook();
matchMedia('(prefers-color-scheme: light)').addEventListener?.('change', applyLook);
$('fsDown').onclick = () => { fs = [...FS].reverse().find(x => x < fs) ?? fs; store.set('fs', fs); applyFs(); relayout(); };
$('fsUp').onclick = () => { fs = FS.find(x => x > fs) ?? fs; store.set('fs', fs); applyFs(); relayout(); };
$('aaSheet').addEventListener('click', e => {
  const b = e.target.closest('.seg[data-k] button'); if (!b) return;
  store.set(b.parentElement.dataset.k, b.dataset.v); applyLook(); relayout();
  if (b.dataset.v === 'off' && b.parentElement.dataset.k === 'voice' && !au.paused) chain.pause();   // reading yourself
});

/* ================= sheets ================= */
function openSheet(id) {
  closeSheets();
  hidePop();
  if (id === 'aaSheet' && book) {   // docked beside (or under) the book, no scrim, so every change shows as it's made
    $(id).classList.add('show', 'dock'); body.classList.add('aa-dock'); body.classList.remove('idle'); relayout(); return;
  }
  if (id === 'chSheet') { showTab(arguments[1] || 'ch'); buildChapters(); buildMarks(); buildPlaces(); }
  if (id === 'rateSheet') buildRates();
  if (id === 'sleepSheet') syncSleep();
  $(id).classList.add('show'); $('scrim').hidden = false; body.classList.remove('idle');
  if (id === 'searchSheet') { $('bookQ').focus(); $('bookQ').select(); }
  if (id === 'chSheet') requestAnimationFrame(() => $('chList').querySelector('.here')?.scrollIntoView({ block: 'center' }));
}
function closeSheets() {
  document.querySelectorAll('.sheet.show').forEach(s => s.classList.remove('show')); $('scrim').hidden = true;
  if (body.classList.contains('aa-dock')) {
    body.classList.remove('aa-dock', 'aa-side', 'aa-bot'); $('aaSheet').classList.remove('dock'); if (book) relayout();
  }
}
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

// nothing on the shelf yet: show what this is, one book to start with and some short ones, instead of an empty shelf
const FIRST = 'adventures_holmes', SHORT = ['giftofmagi', 'tell_tale_heart_poe', 'necklace_maupassant', 'monkeys_paw_librivox',
  'peter_rabbit_potter', 'velveteen_rabbit_librivox', 'yellow_wallpaper_gilman'];
const LOVED = ['pride_and_prejudice_librivox', 'alices_adventures_1003', 'greatgatsby_2101_librivox', 'dracula_librivox',
  'call_of_the_wild', 'time_machine_ms_librivox', 'treasure_island_ap_librivox', 'winniethepooh_2201_librivox'];
function welcome(byId) {
  const first = byId[FIRST] || library[0], pick = ids => ids.map(id => byId[id]).filter(Boolean);
  const row = (title, bs) => bs.length ? `<section class="genrerow"><h3>${title}</h3><div class="strip">${bs.map(b =>
    `<a class="sbook" data-start="${esc(b.id)}" href="#/read/${encodeURIComponent(b.id)}"><img class="cover" src="${coverFor(b)}" alt="" loading="lazy"><span class="t">${esc(b.title)}</span><small>${fmtLong(b.duration)}</small></a>`).join('')}</div></section>` : '';
  const plain = t => t.toLowerCase().replace(/[^a-z]/g, '');
  const xmas = new Date().getMonth() === 11 ? library.filter(b => (genreOf[b.id] || b.genres || []).includes('Christmas & holidays') && (b.lang || 'en') === 'en')
    .sort((a, b) => a.duration - b.duration).filter((b, i, l) => l.findIndex(x => plain(x.title) === plain(b.title)) === i).slice(0, 10) : [];
  const line = 'To Sherlock Holmes she is always the woman.'.split(' ');
  return `<div class="welcome"><h2>Hear a book while you read it</h2>
    <p class="demo" aria-hidden="true">${line.map((w, i) => `<span style="--i:${i}">${w}</span>`).join(' ')}</p>
    <p>${library.length} free audiobooks. Each word lights up as the reader says it. No account, no ads.</p>
    <div class="first"><img class="cover" src="${coverFor(first)}" alt=""><div><b>${esc(first.title)}</b><small>${esc(first.author)}</small>
      <a class="go" data-start="${esc(first.id)}" href="#/read/${encodeURIComponent(first.id)}">▶ Start listening</a></div></div></div>
    ${row('For Christmas', xmas)}${row('Short ones to start with', pick(SHORT))}${row('Well loved', pick(LOVED))}
    <p class="morebooks"><a href="#/catalog">See all ${library.length} books</a><a href="#/kids">Books for kids</a></p>`;
}

let editing = false, libFilter = store.get('libFilter') || 'all', libQ = '', shelfData = null;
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
  shelfData = { books, waiting };
  const hero = !editing && books.find(b => b.s.pos > 30 && !b.s.done && b.s.last);
  let html = '';
  if (hero) html += `<a class="hero" href="#/read/${encodeURIComponent(hero.id)}"><img class="cover" src="${coverFor(hero)}" alt="" loading="lazy">
    <div><p class="k">Continue · ${Math.round(hero.s.pct)}%</p><p class="t">${esc(hero.title)}</p>
    <small>${fmtLong(hero.duration - hero.s.pos)} left</small><div class="prog"><i style="width:${hero.s.pct.toFixed(1)}%"></i></div></div></a>`;
  html += weekLine();
  if (ids.length) {
    const counts = { all: ids.length, listening: books.filter(b => b.s.pos > 30 && !b.s.done).length,
                     new: books.filter(b => b.s.pos <= 30 && !b.s.done).length, done: books.filter(b => b.s.done).length };
    const names = { all: 'All', listening: 'Listening', new: 'Not started', done: 'Finished' };
    if (!counts[libFilter]) libFilter = 'all';
    html += `<div class="shelfbar"><span>${ids.length} book${ids.length > 1 ? 's' : ''}</span>
      <button id="shareShelf">Copy library link</button><button id="editShelf" class="${editing ? 'on' : ''}">${editing ? 'Done' : 'Edit'}</button></div>`;
    html += '<div class="filters">' + Object.keys(names).filter(k => k === 'all' || counts[k]).map(k =>
      `<button data-f="${k}" class="${k === libFilter ? 'on' : ''}">${names[k]}</button>`).join('')
      + (ids.length > 8 ? `<input id="libQ" type="search" placeholder="Find a title" value="${esc(libQ)}" aria-label="Find a title on my shelf">` : '') + '</div>';
    html += '<div id="shelfGrid"></div>';
  } else if (library.length) html = welcome(byId);
  else html = `<div class="empty"><p>Your shelf is empty.</p>
    <p>${library.length ? `The <a href="#/catalog">Catalog</a> has ${library.length} book${library.length > 1 ? 's' : ''} ready to play — add any of them in one tap. ` : ''}
    Can't find one? <a href="#/find">Find it on LibriVox</a> and request it.</p></div>`;
  el.innerHTML = html;
  if (ids.length) renderShelf();
  const q = $('libQ'); if (q) q.oninput = () => { libQ = q.value; renderShelf(); };
  clearTimeout(showMine.t);   // keep "Syncing…" fresh
  if (waiting.some(w => w.state === 'sync' || w.state === 'asked'))
    showMine.t = setTimeout(() => { if (route().view === 'mine') { loadPending(true).then(showMine); } }, 60000);
}
function renderShelf() {
  const { books, waiting } = shelfData, f = libFilter, q = libQ.trim().toLowerCase();
  const label = { sync: '<span class="spin"></span>Syncing…', asked: 'Requested — submit the issue on GitHub',
                  failed: 'Sync failed · see GitHub', missing: 'Not synced · tap to see why' };
  const x = id => editing ? `<button class="x" data-rm="${esc(id)}" aria-label="Remove from My books">×</button>` : '';
  const show = books.filter(b => (f === 'all' || (f === 'listening' ? b.s.pos > 30 && !b.s.done : f === 'new' ? b.s.pos <= 30 && !b.s.done : b.s.done))
    && (!q || (b.title + ' ' + b.author).toLowerCase().includes(q)));
  const wait = f === 'all' ? waiting.filter(w => !q || w.title.toLowerCase().includes(q)) : [];
  $('shelfGrid').innerHTML = (show.length || wait.length) ? `<div class="shelf${editing ? ' editing' : ''}">`
    + show.map(b => `<div class="slot">${x(b.id)}<a class="book${b.s.done ? ' done' : ''}" href="#/read/${encodeURIComponent(b.id)}">
      <img class="cover" src="${coverFor(b)}" alt="" loading="lazy"><div class="t">${esc(b.title)}</div>
      <small>${esc(b.author)}</small><small>${stateLine(b)}</small>${langTag(b.lang)}${progBar(b)}</a></div>`).join('')
    + wait.map(w => `<div class="slot">${x(w.id)}<a class="book pending ${w.state}" href="${esc(w.url)}" target="_blank" rel="noopener">
      <img class="cover" src="${coverUrl(w.id)}" alt="" loading="lazy"><div class="t">${esc(w.title)}</div>
      <small>${label[w.state]}</small></a></div>`).join('') + '</div>'
    : `<p class="empty">${q ? `No book on your shelf matches “${esc(libQ)}”.` : 'Nothing here yet.'}</p>`;
}
$('mine').addEventListener('click', e => {
  const rm = e.target.closest('[data-rm]');
  if (rm) { e.preventDefault(); removeFromShelf(rm.dataset.rm); showMine(); return; }
  if (e.target.closest('#editShelf')) { editing = !editing; showMine(); return; }
  const fb = e.target.closest('.filters button');
  if (fb) { libFilter = fb.dataset.f; store.set('libFilter', libFilter);
    $('mine').querySelectorAll('.filters button').forEach(x => x.classList.toggle('on', x === fb)); renderShelf(); return; }
  if (e.target.closest('#shareShelf')) {
    const link = location.origin + location.pathname + '#/import/' + shelfIds().map(encodeURIComponent).join(',');
    copyText(link).then(() => toast('Link copied. Open it on another device to get the same shelf.'), () => prompt('Copy this link:', link));
  }
});

/* ---------- catalog: every book anyone has synced, browsable by genre ---------- */
// genres come with each book in index.json; books/genres.json gives their order (and is where they are curated)
let catQ = '', catLang = store.get('catLang') || 'all', catGenre = 'all', genreOrder = [], genreOf = {};
const genreSlug = g => g.toLowerCase().replace(/['’]/g, '').replace(/&/g, 'and').replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '');
async function loadGenres() {
  if (genreOrder.length) return;
  try { const j = await (await fetch('books/genres.json', { cache: 'no-cache' })).json(); genreOrder = j.order || []; genreOf = j.books || {}; } catch (e) {}
}
async function showCatalog() {
  const el = $('catalog');
  await Promise.all([kids.loadList(), loadGenres()]);
  if (!library.length) $('catList').innerHTML = '<p class="empty">Loading…</p>';
  await loadLibrary();
  const r = route();
  if (r.view !== 'catalog') return;
  catGenre = r.genre ? ([...genreOrder, ...library.flatMap(b => b.genres || [])].find(g => genreSlug(g) === r.genre) || 'all') : 'all';
  $('catCount').textContent = `${library.length} book${library.length === 1 ? '' : 's'}, synced by everyone who uses this site. Adding one is instant.`;
  renderCatalog();
  void el;
}
// no genre chosen: one shelf per genre, scrolling sideways; a genre (#/catalog/<genre>) or a search: every match
function renderCatalog() {
  const q = catQ.trim().toLowerCase(), mine = new Set(shelfIds());
  const langs = [...new Set(library.map(b => b.lang || 'en'))];
  if (!langs.includes(catLang)) catLang = 'all';
  $('catLangs').hidden = langs.length < 2;
  $('catLangs').innerHTML = ['all', ...langs.sort()].map(l => `<button data-l="${l}" class="${l === catLang ? 'on' : ''}">${l === 'all' ? 'All languages' : esc(LANGS[l]?.[0] || l)}</button>`).join('');
  library.forEach(b => { if (genreOf[b.id]) b.genres = genreOf[b.id]; });   // curated genres, even before the index is rebuilt
  const inLang = library.filter(b => catLang === 'all' || (b.lang || 'en') === catLang);
  const of = g => inLang.filter(b => (b.genres || []).includes(g));
  const count = {};
  inLang.forEach(b => (b.genres || []).forEach(g => { count[g] = (count[g] || 0) + 1; }));
  const genres = [...genreOrder.filter(g => count[g]), ...Object.keys(count).filter(g => !genreOrder.includes(g)).sort()];
  if (catGenre !== 'all' && !count[catGenre]) catGenre = 'all';
  $('catGenre').innerHTML = `<option value="">${catGenre === 'all' ? 'Jump to a genre…' : 'All genres'}</option>` + genres.map(g =>
    `<option value="${genreSlug(g)}"${g === catGenre ? ' selected' : ''}>${esc(g)} (${count[g]})</option>`).join('');
  $('catGenre').hidden = !genres.length;
  const plain = t => t.replace(/^['‘’"]*(the|a|an)\s+/i, '').replace(/^['‘’"]+/, '');
  const newest = (a, b) => (b.added || 0) - (a.added || 0) || plain(a.title).localeCompare(plain(b.title));
  const tag = b => `${langTag(b.lang)}${kids.bandOf(b.id) ? `<span class="lang kidtag">Kids ${kids.bandOf(b.id) === 'baby' ? '0–3' : kids.bandOf(b.id).replace('-', '–')}</span>` : ''}`;
  const slot = b => `<div class="slot"><a class="book" href="#/read/${encodeURIComponent(b.id)}">
      <img class="cover" src="${coverFor(b)}" alt="" loading="lazy"><div class="t">${esc(b.title)}</div>
      <small>${esc(b.author)}</small><small>${fmtLong(b.duration)}${b.reader ? ' · ' + esc(b.reader) : ''}</small>${tag(b)}</a>
      ${mine.has(b.id) ? '<span class="added">✓ On my shelf</span>' : `<button class="add" data-add="${esc(b.id)}">Add</button>`}</div>`;
  if (catGenre === 'all' && !q && genres.length) {
    const row = (title, bs, slug) => `<section class="genrerow" id="g-${slug}"><h3>${esc(title)}${slug !== 'new' ? ` <a href="#/catalog/${slug}">See all ${bs.length} ›</a>` : ''}</h3>
      <div class="strip">${bs.slice(0, 12).map(b => `<a class="sbook" href="#/read/${encodeURIComponent(b.id)}"><img class="cover" src="${coverFor(b)}" alt="" loading="lazy"><span class="t">${esc(b.title)}</span><small>${esc(b.author)}</small></a>`).join('')}</div></section>`;
    const other = inLang.filter(b => !(b.genres || []).length);
    $('catList').innerHTML = row('Recently added', [...inLang].sort(newest), 'new')
      + genres.map(g => row(g, of(g).sort(newest), genreSlug(g))).join('')
      + (other.length ? row('Other books', other.sort(newest), 'other') : '');
    return;
  }
  const list = (catGenre === 'all' ? inLang : of(catGenre)).filter(b => !q || (b.title + ' ' + b.author + ' ' + (b.reader || '') + ' ' + (b.genres || []).join(' ')).toLowerCase().includes(q)).sort(newest);
  const head = catGenre === 'all' ? '' : `<h3 class="genrehead"><a href="#/catalog" aria-label="All genres">‹</a> ${esc(catGenre)} <small>${list.length}</small></h3>`;
  $('catList').innerHTML = head + (list.length ? '<div class="shelf">' + list.map(slot).join('') + '</div>'
    : `<p class="empty">${q ? `Nothing in the catalog matches “${esc(catQ)}”. <a href="#/find">Search LibriVox</a> instead.` : 'The catalog is empty so far.'}</p>`);
}
$('catQ').oninput = () => { catQ = $('catQ').value; renderCatalog(); };
$('catGenre').onchange = () => {
  const v = $('catGenre').value, row = catGenre === 'all' && !catQ.trim() && v && $('g-' + v);
  if (row) { row.scrollIntoView({ behavior: 'smooth', block: 'start' }); $('catGenre').value = ''; }
  else location.hash = '#/catalog' + (v ? '/' + v : '');
};
$('catLangs').onclick = e => { const b = e.target.closest('[data-l]'); if (!b) return; catLang = b.dataset.l; store.set('catLang', catLang); renderCatalog(); };
$('catList').onclick = e => { const b = e.target.closest('[data-add]'); if (!b) return;
  addToShelf(b.dataset.add); b.outerHTML = '<span class="added">✓ On my shelf</span>'; };

/* ---------- languages the sync handles: code -> [name in that language, archive.org's language values] ---------- */
const LANGS = {
  en: ['English', 'eng English'], de: ['Deutsch', 'deu ger German'], fr: ['Français', 'fre fra French'],
  es: ['Español', 'spa Spanish'], it: ['Italiano', 'ita Italian'], nl: ['Nederlands', 'nld dut Dutch'],
  pt: ['Português', 'por Portuguese'], ru: ['Русский', 'rus Russian'], pl: ['Polski', 'pol Polish'],
  fi: ['Suomi', 'fin Finnish'], sv: ['Svenska', 'swe Swedish'], da: ['Dansk', 'dan Danish'],
  no: ['Norsk', 'nor nob nno Norwegian'], el: ['Ελληνικά', 'ell gre Greek'], la: ['Latina', 'lat Latin'],
  ca: ['Català', 'cat Catalan'], cs: ['Čeština', 'ces cze Czech'], hu: ['Magyar', 'hun Hungarian'],
  ro: ['Română', 'ron rum Romanian'], uk: ['Українська', 'ukr Ukrainian'],
};
const WIKT = { en: 'English', de: 'German', fr: 'French', es: 'Spanish', it: 'Italian', nl: 'Dutch', pt: 'Portuguese',
  ru: 'Russian', pl: 'Polish', fi: 'Finnish', sv: 'Swedish', da: 'Danish', no: 'Norwegian', el: 'Greek', la: 'Latin',
  ca: 'Catalan', cs: 'Czech', hu: 'Hungarian', ro: 'Romanian', uk: 'Ukrainian' };
const langOfValue = v => Object.keys(LANGS).find(k => LANGS[k][1].toLowerCase().split(' ').includes(String(v || '').toLowerCase()));
const langTag = l => l && l !== 'en' && LANGS[l] ? `<span class="lang" lang="${l}">${esc(LANGS[l][0])}</span>` : '';
{ const sel = $('findLang'), dev = (navigator.language || 'en').slice(0, 2);
  sel.innerHTML = Object.entries(LANGS).map(([k, [n]]) => `<option value="${k}">${esc(n)}</option>`).join('') + '<option value="all">All languages</option>';
  sel.value = store.get('findLang') || (LANGS[dev] ? dev : 'en');
  sel.onchange = () => { store.set('findLang', sel.value); if ($('findQ').value.trim()) search($('findQ').value); }; }

/* ---------- LibriVox search (archive.org's search API allows cross-site requests) ---------- */
let lastResults = [];
async function search(q) {
  const words = q.toLowerCase().replace(/[^\p{L}\p{N}\s]/gu, ' ').split(/\s+/).filter(w => w.length > 1).slice(0, 8);
  if (!words.length) return;
  $('results').innerHTML = '<p class="empty">Searching LibriVox…</p>';
  const terms = words.map(w => `(title:${w} OR creator:${w})`).join(' AND ');
  const fl = $('findLang').value, vals = (fl === 'all' ? Object.values(LANGS).map(l => l[1]).join(' ') : LANGS[fl][1]).split(' ');
  const p = new URLSearchParams({ q: `collection:librivoxaudio AND language:(${vals.join(' OR ')}) AND ${terms}`, rows: 40, output: 'json' });
  ['identifier', 'title', 'creator', 'runtime', 'downloads', 'description', 'language'].forEach(f => p.append('fl[]', f));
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
  const name = "(?:\\p{Lu}[\\p{Ll}'’-]+|\\p{Lu}\\.)";
  const said = 'Read by|Gelesen von|Sprecher(?:in)?|Lu par|Lue par|Lecture par|Le[ií]d[oa] por|Narrad[oa] por|Letto da|Letta da|Gelezen door|Voorgelezen door|Lid[oa] por|Читает|Читала|Читал|Czyta|Läst av|Lukija|Læst af|Lest av';
  const m = desc.match(new RegExp(`(?:${said}):?\\s+(${name}(?:\\s+(?!(?:The|This|That|A|An|In|It|His|Her|When|One|After|On|Der|Die|Das|Le|La|Les|El|Il)\\b)${name}){0,3})`, 'u'));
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
      <small>${esc(Array.isArray(d.creator) ? d.creator.join(', ') : d.creator || '')} ${$('findLang').value === 'all' ? langTag(langOfValue([].concat(d.language)[0])) : ''}</small>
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
    this.total = o; this.i = -1; this.want = null; this.skips = []; this.seek(t || 0, false);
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
  // LibriVox's spoken announcements ("Chapter 3 of …, read by …, this is a LibriVox recording…", "End of chapter 3")
  // come before the first and after the last aligned word of each file. Short stretches there are skipped; longer
  // ones are reading the text didn't match, and stay.
  skips: [],
  findSkips(cues) {
    const first = [], last = [], sp = [];
    for (const q of cues) for (const w of q[4]?.length ? q[4] : [0]) {   // by word: a sentence can run on into the next file
      const t = (q[0] + w) / 100, k = this.idx(t);
      if (first[k] == null || t < first[k]) first[k] = t;
      last[k] = Math.max(last[k] ?? 0, t);
    }
    this.parts.forEach((p, k) => {
      if (first[k] == null) return;   // nothing aligned in this file: leave it all
      const o = this.offs[k], end = o + p.d;
      if (first[k] - o > 1.5 && first[k] - o < 75) sp.push([o, first[k] - 0.5]);
      if (end - last[k] > 3 && end - last[k] < 45) sp.push([last[k] + 1.2, end]);
    });
    this.skips = sp.reduce((m, s) => { const z = m[m.length - 1];   // an outro running into the next intro: one jump
      if (z && s[0] - z[1] < 0.05) z[1] = s[1]; else m.push(s); return m; }, []);
  },
  hop(t) {   // while playing: inside an announcement, jump to its end
    if (au.paused || this.want != null || look('skip') === 'off') return false;
    const s = this.skips.find(([a, b]) => t >= a && t < b - 0.1);
    if (!s) return false;
    this.seek(s[1], true); return true;
  },
  // a few tenths of a second before a file ends, start the next one while still playing. A locked phone
  // (or a page in the background) may refuse to start a player that has stopped, so waiting for 'ended' there
  // left the book silent at the end of the file.
  edge() {
    if (au.paused || this.want != null || this.i + 1 >= this.parts.length) return false;
    const d = au.duration;
    if (!(d > 1) || !isFinite(d) || d - au.currentTime > 0.6) return false;
    this.seek(this.offs[this.i + 1] + 0.01, true); return true;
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
  else if (book) bookEnded();
  else kids.ended();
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
const firstWords = (i, n = 32) => { const t = cues[i][3]; return t.length > n + 2 ? t.slice(0, n).replace(/\s+\S*$/, '') + '…' : t; };
function buildSections() {
  const given = (book.chapters || []).filter(c => c.c < cues.length).map(c => ({ c: c.c, t: tidy(c.t) }));
  if (!given.length || given[0].c !== 0) given.unshift({ c: 0, t: given.length ? 'Opening' : book.title });
  // a stretch longer than 45 min becomes ~20 min parts, cut at a scene break (cue flag 2) or a paragraph start
  const ch = [];
  given.forEach((c, k) => {
    const end = k + 1 < given.length ? given[k + 1].c : cues.length;
    const t0 = cueStart(c.c), t1 = end < cues.length ? cueStart(end) : book.duration;
    ch.push(c);
    if (t1 - t0 <= 45 * 60) return;
    const n = Math.round((t1 - t0) / (20 * 60));
    for (let j = 1; j < n; j++) {
      const target = t0 + (t1 - t0) * j / n;
      let best = -1, score = Infinity;
      for (let i = Math.max(c.c + 1, cueAt(target - 300)); i < end && cueStart(i) < target + 300; i++) {
        const brk = cues[i][2] === 2, para = cues[i][1] !== cues[i - 1][1];
        if (!brk && !para) continue;
        const sc = Math.abs(cueStart(i) - target) / (brk ? 4 : 1);
        if (sc < score) { best = i; score = sc; }
      }
      if (best > ch[ch.length - 1].c) ch.push({ c: best, t: c.t + ' · ' + firstWords(best), cont: true });
    }
  });
  sections = [];
  ch.forEach((c, k) => {
    const end = k + 1 < ch.length ? ch[k + 1].c : cues.length;
    // very long chapters render in pieces (at paragraph starts) to keep the page light
    let a = c.c, piece = 0;
    while (a < end) {
      let b = Math.min(end, a + 1200);
      if (b < end) { while (b > a + 300 && cues[b][1] === cues[b - 1][1]) b--; }
      sections.push({ first: a, last: b - 1, title: c.t + (piece ? ' (cont.)' : ''), chapter: !piece, cont: !!c.cont, start: cueStart(a) });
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

// the book's own page (pipeline/seo.py writes it), whose link shows the cover and title when shared; #/ links can't
$('shareBtn').onclick = () => {
  if (!book) return;
  const url = new URL(`book/${encodeURIComponent(book.id)}/`, location.href.split('#')[0]).href;
  const copy = () => copyText(url).then(() => toast('Link copied'), () => prompt('Copy this link:', url));
  if (navigator.share) navigator.share({ title: `${book.title} by ${book.author}`, url }).catch(e => { if (e.name !== 'AbortError') copy(); });
  else copy();
};
let away = false, played = false, autoplay = '';   // away: the book plays on while its reader is out of sight, behind the library
document.addEventListener('click', e => { const a = e.target.closest?.('[data-start]'); if (a) autoplay = a.dataset.start; }, true);
async function openBook(id) {
  closeSheets();
  if (book?.id === id) { if (away) comeBack(); return; }
  closeBook();
  $('libView').hidden = true; $('readView').hidden = false; body.classList.add('reading');
  page.innerHTML = '<p class="opening">Loading…</p>';
  let got;
  try { got = await (await fetch(`books/${encodeURIComponent(id)}/book.json`)).json(); }
  catch (e) { if (route().id !== id) return; page.innerHTML = '<p class="opening">This book couldn’t be loaded. <a href="#/">Back to the library</a></p>'; book = null; return; }
  const now = route(); if (now.view !== 'read' || now.id !== id) return;   // left while it was loading
  book = got; cues = book.cues; buildSections(); loadMarks(); initFigs();
  page.lang = book.lang || 'en';
  document.title = book.title;
  $('credits').innerHTML = `<b>${esc(book.title)}</b> by ${esc(book.author)}${book.reader ? ', read by ' + esc(book.reader) : ''}.
    Audio: <a href="https://archive.org/details/${encodeURIComponent(book.item || book.id)}" target="_blank" rel="noopener">LibriVox</a> (public domain).
    ${book.gutenberg ? `Text: <a href="https://www.gutenberg.org/ebooks/${book.gutenberg}" target="_blank" rel="noopener">Project Gutenberg #${book.gutenberg}</a>.`
      : `Text: ${esc(book.text || '')}.`}
    ${book.figures?.length ? 'Figures: <a href="https://commons.wikimedia.org/wiki/Category:Gray%27s_Anatomy_plates" target="_blank" rel="noopener">Wikimedia Commons</a> (public domain).' : ''}
    ${Math.round((book.match || 0) * 100)}% of the words were matched to the recording.`;
  curSec = -1; curCue = -1; follow = true; $('followBtn').hidden = true;
  L.cover = true; lay.setup();   // Pages and Book start on the closed cover
  chain.setRate(+store.get('rate') || 1); $('rateBtn').textContent = chain.rate + '×';
  const pos = store.get('done:' + id) ? 0 : +store.get('pos:' + id) || 0;
  chain.load(book.parts, pos); pausedAt = pos || -1;
  chain.findSkips(cues);
  setMeta(); counter.count('/read/' + id, book.title);
  if (autoplay === id && !silent()) chain.play();   // a phone may refuse this; then it waits for the play button
  autoplay = '';
}
// back to the library with the book still going: only the mini-player shows, and nothing is drawn on the page
function leaveBook() {
  if (!book) { $('readView').hidden = true; body.classList.remove('reading', 'idle'); return; }
  if (away) return;
  if (!played || silent() || store.get('done:' + book.id)) { closeBook(); return; }
  closeSheets(); hidePop(); setFull(false); savePos(true); lay.teardown();
  away = true; body.classList.add('away'); body.classList.remove('reading', 'idle');
  $('readView').hidden = true; $('nowBar').hidden = false; document.title = 'Read & Listen'; wake(false);
  $('nowOpen').href = '#/read/' + encodeURIComponent(book.id); $('nowCover').src = coverFor(book); $('nowT').textContent = book.title;
  tick(true);
}
function comeBack() {
  away = false; body.classList.remove('away'); body.classList.add('reading');
  $('nowBar').hidden = $('libView').hidden = true; $('readView').hidden = false; document.title = book.title;
  curSec = -1; curCue = -1; follow = true; $('followBtn').hidden = true;
  L.cover = false; lay.setup(); tick(true); wake(!au.paused); poke();
}
$('nowPlay').onclick = () => $('playBtn').click();
$('nowX').onclick = () => { closeBook(); if (route().view === 'mine') showMine(); };
function closeBook() {
  hideHint(); $('nowBar').hidden = true; away = played = false; body.classList.remove('away');
  if (!book) return;
  savePos(true); au.pause(); au.removeAttribute('src'); au.load();
  book = null; figs = []; $('figBtn').hidden = $('figCard').hidden = true; chain.i = -1; setSleep(0); body.classList.remove('reading', 'idle');
  lay.teardown(); setFull(false);
  $('readView').hidden = true; document.title = 'Read & Listen';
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
  const lines = L.mode === 'lines', figNums = new Set(figs.map(f => String(f.fig)));
  for (let i = S.first; i <= S.last; i++) {
    const [st, pa, head, text, wo] = cues[i];
    const h = head === 1;   // 2 = first sentence after a scene break
    const words = text.split(' ');
    // Lines: each sentence in pieces of at most 8 words, cut at punctuation where it can be
    const cuts = [0];
    if (lines) for (let a = 0; a < words.length;) {
      let b = Math.min(words.length, a + 8);
      if (b < words.length) { for (let q = b; q > a + 3; q--) if (/[,;:—–]$/.test(words[q - 1])) { b = q; break; } if (words.length - b < 3) b = words.length; }
      if (b < words.length) cuts.push(b); a = b;
    }
    let s = null;
    words.forEach((w, j) => {
      if (j === 0 || lines && cuts.includes(j)) {
        if (lines) { block = document.createElement('div'); block.className = 'ln' + (h ? ' h' : '') + (j === 0 && pa !== para ? ' gap' : ''); para = pa; frag.appendChild(block); }
        else if (!block || pa !== para || h !== (block.tagName === 'H3')) {
          block = document.createElement(h ? 'h3' : 'p'); para = pa; frag.appendChild(block);
          if (head === 2) block.classList.add('brk');
        } else block.append(' ');
        s = document.createElement('span'); s.className = 's' + (markSet.has(i) ? ' marked' : ''); s.dataset.i = i;
        block.appendChild(s); if (!j) cueEls.set(i, s);
      } else s.append(' ');
      const e = document.createElement('span'); e.className = 'w'; e.textContent = w;
      // "Fig. 12" in a book with figures: the number shows that figure
      const m = figNums.size && /^\(?Figs?\.$/.test(words[j - 1] || '') && w.match(/^(\d+)/);
      if (m && figNums.has(m[1])) { e.classList.add('fref'); e.dataset.f = m[1]; }
      s.appendChild(e); W.push(e); WT.push((st + (wo[j] ?? wo[wo.length - 1] ?? 0)) / 100);
    });
  }
  page.replaceChildren(frag);
}

function showTitle() {
  const S = sections[curSec];
  $('chTitleText').textContent = book.title;
  $('chNameT').textContent = S ? S.chTitle : 'Chapters';
}
function chapterStep(dir) {   // "previous" restarts this chapter unless you're near its start
  const S = sections[curSec]; if (!S) return;
  let k;
  if (dir < 0 && chain.time - S.chStart > 4) k = S.chap;
  else if (dir < 0) { k = S.chap - 1; while (k > 0 && !sections[k].chapter) k--; k = Math.max(0, k); }
  else { k = sections.findIndex((T, j) => j > curSec && T.chapter); if (k < 0) return; }
  follow = true; $('followBtn').hidden = true;
  jump(sections[k].start + 0.01);
}
$('chPrev').onclick = () => chapterStep(-1);
$('chNext').onclick = () => chapterStep(1);
$('chName').onclick = () => openSheet('chSheet');
function setMeta() {
  if (!('mediaSession' in navigator) || !book) return;
  try {
    navigator.mediaSession.metadata = new MediaMetadata({ title: sections[curSec]?.title || book.title, artist: book.author,
      album: book.title, artwork: [{ src: new URL(coverFor(book), location.href).href }] });
  } catch (e) {}
}

/* ---------- per-frame update ---------- */
let raf = 0, drag = null;   // drag: the stretch the slider covers while it's being dragged
// the slider covers this chapter, or the whole book (tap the time left to switch)
function span() {
  const S = sections[Math.max(0, curSec)];
  return !S || look('scrub') === 'book' ? { a: 0, b: chain.total } : { a: S.chStart, b: Math.min(chain.total, S.chEnd) };
}
function showTimes(t, { a, b }) {
  const set = (id, v) => { if ($(id).textContent !== v) $(id).textContent = v; };
  set('tEl', fmt(Math.max(0, t - a))); set('tLeft', '−' + fmt(Math.max(0, b - t) / chain.rate));
  const S = sections[Math.max(0, curSec)], pct = Math.min(100, Math.floor(t / Math.max(1, chain.total) * 100));
  set('bookLeft', look('scrub') === 'book' ? (S ? `${fmtLong(Math.max(0, S.chEnd - t) / chain.rate)} left in chapter` : '')
    : `Book ${pct}% · ${fmtLong(Math.max(0, chain.total - t) / chain.rate)} left`);
}
function tick(force) {
  if (!book) return;
  const t = chain.time;
  if (chain.hop(t)) return;
  const raw = cueAt(t + 0.05), i = Math.max(0, raw);
  const k = secOf[i];
  if (away) {   // the mini-player
    if (k !== curSec) { curSec = k; showTitle(); setMeta(); }
    curCue = raw; const C = sections[k], left = `${C.chTitle} · ${fmtLong(Math.max(0, C.chEnd - t) / chain.rate)} left`;
    if ($('nowS').textContent !== left) $('nowS').textContent = left;
    $('nowBar').style.setProperty('--p', (t / Math.max(1, chain.total) * 100).toFixed(1) + '%');
    checkSleep(t); return;
  }
  let snap = null, dir = 1, newSec = false;
  if (k !== curSec) {
    newSec = true;
    if (store.get('done:' + book.id) && au.paused) return;
    if (L.on && curSec >= 0) { snap = lay.snap(); dir = k > curSec ? 1 : -1; }   // the old page, to turn away
    curSec = k; renderSection(k); showTitle(); setMeta(); force = true;
    if (L.on) lay.paginate();
  }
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
    showFig(raw);
    const blk = cueEls.get(raw)?.parentElement || null;   // paragraphs above the one being read dim (Live view)
    if (blk !== curBlock) { let past = !!blk; for (const el of page.children) { if (el === blk) past = false; el.classList.toggle('old', past); } curBlock = blk; }
  }
  if (!drag) {
    const r = span(), max = String(Math.max(1, Math.round(r.b - r.a)));
    if ($('seek').max !== max) $('seek').max = max;
    $('seek').value = Math.round(t - r.a); showTimes(t, r);
  }
  const w = Math.min(100, t / Math.max(1, chain.total) * 100).toFixed(1) + '%';   // the top bar's line: the whole book
  if ($('chprog').style.width !== w) $('chprog').style.width = w;
  if (L.on) lay.follow(force, snap, dir);
  else if (follow && (newSec || !silent())) glide(force);
  checkSleep(t);
}
function loop() { tick(); if (stopAt && chain.time >= stopAt) stopSay(); raf = au.paused ? 0 : requestAnimationFrame(loop); }
// keep the word being read at ~38% of the screen height
function glide(instant) {
  if (away) return;
  const el = nowEl || cueEls.get(curCue) || page.firstElementChild; if (!el) return;
  const top = body.classList.contains('fp-top') ? figPane.getBoundingClientRect().bottom : 0;
  const bot = body.classList.contains('aa-bot') ? $('aaSheet').offsetHeight : 0;
  const target = scrollY + el.getBoundingClientRect().top - top - (innerHeight - top - bot) * 0.38;
  const dy = target - scrollY;
  if (instant || Math.abs(dy) > innerHeight * 0.8) scrollTo(0, target);
  else if (Math.abs(dy) > 1) scrollTo(0, scrollY + dy * 0.08);
}
function recenter() { requestAnimationFrame(() => glide(true)); }
function relayout() { if (book) lay.setup(); else recenter(); }

/* ---------- progress ---------- */
let lastSave = 0;
function savePos(now) {
  if (!book || chain.i < 0) return;
  if (!now && Date.now() - lastSave < 2000) return;
  lastSave = Date.now(); store.set('pos:' + book.id, chain.time.toFixed(1));
  if (!au.paused) store.set('paused:' + book.id, Date.now());
}
function bookEnded() {
  store.set('done:' + book.id, 1); store.set('pos:' + book.id, 0); setSleep(0); flushStats();
  playUI(false);
  if (away) { const { id, title } = book; closeBook(); store.set('pos:' + id, 0); toast(`Finished: ${title}`); if (route().view === 'mine') showMine(); return; }
  page.innerHTML = `<div class="theend"><b>The End</b><span>${esc(book.title)}</span><span>by ${esc(book.author)}${book.reader ? ', read by ' + esc(book.reader) : ''}</span>
    <a href="#/">Back to My books</a></div>`;
  curSec = -1; W = []; WT = []; cueEls = new Map(); scrollTo(0, 0);
  if (L.on) { lay.paginate(); lay.close(); }   // Pages and Book: the book closes
}

/* ---------- audio events ---------- */
const busy = on => $('playBtn').classList.toggle('busy', on);
function playUI(on) {
  for (const id of ['playBtn', 'aaPlay', 'miniPlay', 'nowPlay']) { $(id).textContent = on ? '❚❚' : '▶'; $(id).setAttribute('aria-label', on ? 'Pause' : 'Play'); }
}
au.addEventListener('play', () => {
  playUI(true);
  if (book && !played) { played = true; addPlace(chain.time, 'Started listening'); counter.count('play/' + book.id, 'Played: ' + book.title, true); }
  if (book) { store.set('last:' + book.id, Date.now()); store.del('done:' + book.id); addToShelf(book.id, true); }
  if (!raf) raf = requestAnimationFrame(loop); wake(!away); poke();
  if (book) lay.open();
});
au.addEventListener('pause', () => {
  if (au.ended && chain.i + 1 < chain.parts.length) return;   // between parts
  playUI(false);
  busy(false); wake(false); body.classList.remove('idle'); savePos(true); tick();
  if (book) { pausedAt = chain.time; store.set('paused:' + book.id, Date.now()); }
  lastTick = 0; flushStats();
});
au.addEventListener('waiting', () => busy(true));
['playing', 'canplay', 'seeked'].forEach(ev => au.addEventListener(ev, () => busy(false)));
let lastPS = 0;
au.addEventListener('seeked', () => { lastPS = 0; tick(true); });
au.addEventListener('timeupdate', () => {
  // the per-frame loop doesn't run while the phone is locked: skip announcements, move to the next file and
  // keep the sleep timer here too
  if (!au.paused && (chain.hop(chain.time) || chain.edge())) return;
  if (book && !au.paused) checkSleep(chain.time);
  savePos(); if (au.paused) tick();
  if (!au.paused) {   // listening time, by the wall clock
    const n = performance.now();
    if (lastTick && n - lastTick < 3000) { pendSecs += (n - lastTick) / 1000; if (pendSecs > 30) flushStats(); }
    lastTick = n;
  }
  if (navigator.mediaSession?.setPositionState && Date.now() - lastPS > 5000 && chain.total) {
    lastPS = Date.now();
    try { const r = book ? span() : { a: 0, b: chain.total }, d = Math.max(1, r.b - r.a);   // the lock screen's slider covers the same stretch
      navigator.mediaSession.setPositionState({ duration: d, playbackRate: chain.rate, position: Math.max(0, Math.min(chain.time - r.a, d)) }); } catch (e) {}
  }
});
au.addEventListener('error', () => { if (book && au.error) { busy(false); toast('The audio didn’t load. Check the connection, then press play.'); } });

/* ---------- jumps: every one offers the way back, and the last places are kept (Chapters › Recent) ---------- */
let hintT = 0, hintGo = null, back = null;   // back: the place the last jump left
function showHint(txt, fn, secs = 12) {
  $('hint').textContent = txt; hintGo = fn; $('hint').hidden = false; body.classList.add('hinted');
  clearTimeout(hintT); hintT = setTimeout(hideHint, secs * 1000);
}
function hideHint() { $('hint').hidden = true; body.classList.remove('hinted'); clearTimeout(hintT); hintGo = back = null; }
$('hint').onclick = () => { const f = hintGo; hideHint(); f?.(); };
function places() { try { return JSON.parse(store.get('places:' + book.id) || '[]'); } catch (e) { return []; } }
function addPlace(t, why) {
  if (!book || t < 10) return;
  store.set('places:' + book.id, JSON.stringify([{ t: +t.toFixed(1), at: Date.now(), why },
    ...places().filter(p => Math.abs(p.t - t) > 20)].slice(0, 12)));
}
function jump(t, play) {
  const from = chain.time, was = !au.paused;
  if (!back && from > 10 && Math.abs(t - from) > 15) { back = { t: from, was }; addPlace(from, 'Before a jump'); }
  chain.seek(t, play);
  if (!back) return;
  if (Math.abs(t - back.t) < 5) { hideHint(); return; }   // found the way back without it
  const b = back;   // a run of quick jumps goes back to where the first one started
  showHint(`↩ Back to ${fmt(b.t)}`, () => { stopSay(); addPlace(chain.time, 'Before going back'); follow = true; $('followBtn').hidden = true;
    chain.seek(b.t, b.was); if (!b.was) chain.pause(); if (silent() && !L.on) recenter(); });
}
const ago = at => { const m = Math.round((Date.now() - at) / 60000); return m < 1 ? 'just now' : m < 60 ? m + ' min ago' : m < 1440 ? Math.round(m / 60) + ' h ago' : new Date(at).toLocaleDateString(); };
function buildPlaces() {
  const ps = places().filter(p => p.t < chain.total);
  $('plList').innerHTML = ps.length ? ps.map(p => { const i = Math.max(0, cueAt(p.t + 0.05));
    return `<button class="item place" data-t="${p.t}"><span class="n"><i>${esc(firstWords(i, 70))}</i><small>${esc(p.why)}, ${ago(p.at)} · ${esc(sections[secOf[i]]?.chTitle || '')}</small></span><span class="tm">${fmt(p.t)}</span></button>`; }).join('')
    : '<p class="note center">Places you jump away from show up here, so you can always get back.</p>';
}
$('plList').onclick = e => { const b = e.target.closest('.place'); if (!b) return;
  closeSheets(); follow = true; $('followBtn').hidden = true; jump(+b.dataset.t); if (silent() && !L.on) recenter(); };

/* ---------- controls ---------- */
$('playBtn').onclick = () => {
  if (book && store.get('done:' + book.id) && chain.time > chain.total - 2) { chain.seek(0, true); return; }   // play it again
  au.paused ? resume() : chain.pause();
};
// after a pause, start a little earlier to pick up the thread: the longer away, the further back
let pausedAt = -1;
function resume() {
  const gone = book ? Date.now() - (+store.get('paused:' + book.id) || Date.now()) : 0;
  const by = gone < 30e3 ? 0 : gone < 300e3 ? 3 : gone < 3600e3 ? 10 : 20;
  if (by && look('rew') === 'on' && Math.abs(chain.time - pausedAt) < 1)   // not if you've moved since
    chain.seek(Math.max(chain.offs[chain.i] || 0, sections[secOf[Math.max(0, cueAt(chain.time))]].chStart, chain.time - by), false);
  return chain.play();
}
$('backBtn').onclick = () => chain.seek(chain.time - 15);
$('fwdBtn').onclick = () => chain.seek(chain.time + 30);
$('seek').oninput = () => { drag ||= span(); showTimes(drag.a + +$('seek').value, drag); };
$('seek').onchange = () => { const r = drag || span(); drag = null; follow = true; $('followBtn').hidden = true;
  jump(Math.max(r.a + 0.01, Math.min(r.b - 0.5, r.a + +$('seek').value))); };
function showScrub() {
  const whole = look('scrub') === 'book';
  body.classList.toggle('scrub-book', whole);
  $('seek').setAttribute('aria-label', whole ? 'Position in the book' : 'Position in the chapter');
  $('tLeft').setAttribute('aria-label', whole ? 'Time left in the book. Tap to show the chapter instead' : 'Time left in the chapter. Tap to show the whole book instead');
}
showScrub();
$('tLeft').onclick = () => { store.set('scrub', look('scrub') === 'book' ? 'ch' : 'book'); showScrub(); tick();
  toast(look('scrub') === 'book' ? 'The slider covers the whole book' : 'The slider covers this chapter'); };
page.addEventListener('click', e => {
  const f = e.target.closest('.fref');
  if (f) { const k = figs.findIndex(x => String(x.fig) === f.dataset.f); if (k >= 0) { figPane.hidden ? openFig(k) : paneFig(k, true); } return; }
  const s = e.target.closest('.s'); if (!s) { poke(); return; }
  if (held || Date.now() - heldAt < 700) return;
  if (silent()) { tapSilent(e, s); return; }
  const w = e.target.closest('.w');
  if (w && body.classList.contains('v-live') && !w.classList.contains('r')) return;   // not written yet
  seekCue(+s.dataset.i);
});
$('findBtn').onclick = () => openSheet('searchSheet');
$('figBtn').onclick = () => openFig(figAt(curCue) >= 0 ? figAt(curCue) : 0);
$('figCard').onclick = () => openFig(figNow);
$('chTitle').onclick = () => openSheet('chSheet');
$('aaBtn').onclick = () => $('aaSheet').classList.contains('show') ? closeSheets() : openSheet('aaSheet');
$('aaDone').onclick = closeSheets;
$('aaPlay').onclick = $('miniPlay').onclick = () => $('playBtn').click();
// the tab on the player's top edge lowers it out of the way, so the page gets that room too
function setPcol(on) {
  body.classList.toggle('pcol', on); store.set('pbar', on ? 'down' : 'up');
  $('pToggle').setAttribute('aria-expanded', String(!on));
  $('pToggle').setAttribute('aria-label', on ? 'Show the controls' : 'Hide the controls');
  relayout();
}
$('pToggle').onclick = () => setPcol(!body.classList.contains('pcol'));
if (store.get('pbar') === 'down') { body.classList.add('pcol'); $('pToggle').setAttribute('aria-expanded', 'false'); $('pToggle').setAttribute('aria-label', 'Show the controls'); }
$('rateBtn').onclick = () => openSheet('rateSheet');
$('followBtn').onclick = () => { follow = true; $('followBtn').hidden = true; glide(true); };
const handScroll = () => { if (!book || away || au.paused || sheetOpen()) return; follow = false; $('followBtn').hidden = false; };
addEventListener('touchmove', handScroll, { passive: true });
addEventListener('wheel', handScroll, { passive: true });

function buildChapters() {
  const t = chain.time, here = sections[curSec]?.chap ?? 0;
  $('chList').innerHTML = sections.map((S, k) => {
    if (!S.chapter) return '';
    const len = S.chEnd - S.start, cur = k === here;
    if (len < 15 && !cur) return '';
    const tm = cur ? `${fmtLong(Math.max(0, S.chEnd - t) / chain.rate)} left` : fmtLong(len);
    return `<button class="item${cur ? ' here' : ''}${k < here ? ' done' : ''}${S.cont ? ' cont' : ''}" data-k="${k}"><span class="n">${esc(S.title)}</span>
     <span class="tm">${fmt(S.start)} · ${tm}</span></button>`;
  }).join('');
}
function showTab(t) {
  for (const [tab, list, k] of [['tabCh', 'chList', 'ch'], ['tabMk', 'mkList', 'mk'], ['tabPl', 'plList', 'pl']]) {
    $(tab).classList.toggle('on', t === k); $(list).hidden = t !== k;
  }
}
$('tabCh').onclick = () => showTab('ch');
$('tabMk').onclick = () => showTab('mk');
$('tabPl').onclick = () => showTab('pl');

/* ---------- bookmarks (per book, this device) ---------- */
let marks = [], markSet = new Set();
function loadMarks() {
  try { marks = JSON.parse(store.get('marks:' + book.id) || '[]'); } catch (e) { marks = []; }
  // a re-synced book may number its sentences differently: find each one again by its text, else by time
  const key = t => t.slice(0, 40);
  marks.forEach(m => {
    if (cues[m.i] && key(cues[m.i][3]) === key(m.text)) return;
    const b = Math.max(0, cueAt(m.t)); let f = -1;
    for (let k = Math.max(0, b - 40); k < Math.min(cues.length, b + 40); k++) if (key(cues[k][3]) === key(m.text)) { f = k; break; }
    m.i = f >= 0 ? f : b;
  });
  markSet = new Set(marks.map(m => m.i));
}
function saveMarks() {
  marks.sort((a, b) => a.t - b.t); store.set('marks:' + book.id, JSON.stringify(marks));
  markSet = new Set(marks.map(m => m.i));
}
function toggleMark(i) {
  const had = markSet.has(i);
  marks = had ? marks.filter(m => m.i !== i) : [...marks, { i, t: cueStart(i), text: cues[i][3].slice(0, 400), at: Date.now() }];
  saveMarks(); cueEls.get(i)?.classList.toggle('marked', !had);
  toast(had ? 'Bookmark removed' : 'Bookmarked');
}
function buildMarks() {
  $('tabMk').textContent = marks.length ? `Bookmarks (${marks.length})` : 'Bookmarks';
  $('mkList').innerHTML = marks.length ? marks.map((m, k) => `<div class="mark"><button class="q" data-k="${k}"><i>${esc(m.text)}</i>
      <small>${esc(sections[secOf[m.i]]?.chTitle || '')} · ${fmt(m.t)}</small></button>
      <button class="x" data-x="${k}" aria-label="Remove bookmark">×</button></div>`).join('')
    : '<p class="note center">No bookmarks yet. Press and hold a sentence, then choose Bookmark.</p>';
}
$('mkList').onclick = e => {
  const x = e.target.closest('[data-x]'), q = e.target.closest('.q');
  if (x) { const m = marks.splice(+x.dataset.x, 1)[0]; saveMarks(); cueEls.get(m.i)?.classList.remove('marked'); buildMarks(); }
  else if (q) { closeSheets(); seekCue(marks[+q.dataset.k].i); }
};
function seekCue(i) {
  follow = true; $('followBtn').hidden = true;
  if (silent()) { stopSay(); jump(cueStart(i) + 0.01, false); if (!L.on) recenter(); }
  else { jump(cueStart(i) + 0.01); if (au.paused) chain.play(); }
  setTimeout(() => { const s = cueEls.get(i); if (s) { s.classList.add('flash'); setTimeout(() => s.classList.remove('flash'), 1500); } }, 300);
}

/* ---------- figures: book.figures = [{c: first cue it goes with, src, fig, cap}] ---------- */
let figs = [], figNow = -1;
const figThumb = f => f.th || f.src;
function initFigs() {
  figs = (book.figures || []).slice().sort((a, b) => a.c - b.c);
  figNow = -2; $('figBtn').hidden = !figs.length; $('figCard').hidden = true; paneAt = 0; paneK = -2;
}
// a figure as a button: the picture and its caption; a tap shows it large
function plate(k) {
  const b = document.createElement('button');
  if (k < 0 || !figs[k]) { b.className = 'plate none'; b.disabled = true; b.textContent = sections[curSec]?.chTitle || book.title; return b; }
  const f = figs[k];
  b.className = 'plate'; b.dataset.fk = k; b.setAttribute('aria-label', `Figure ${f.fig}: show it large`);
  b.innerHTML = `<img src="${esc(f.src)}" alt="" loading="lazy"><span class="cap"><b>Fig. ${f.fig}.</b> ${esc(f.cap || '')}</span>`;
  return b;
}
// the pane beside the text follows the voice; ‹ › or a tapped "Fig. 12" holds a figure there for a while
let paneAt = 0, paneK = -2;
function paneFig(k, held) {
  if (held) paneAt = Date.now();
  if (k === paneK) return;
  paneK = k;
  figPane.innerHTML = `<div class="fbar"><button data-d="-1" aria-label="Previous figure">‹</button>
    <span>${k >= 0 ? `Figure ${figs[k].fig} · ${k + 1} of ${figs.length}` : `${figs.length} figures`}</span>
    <button data-d="1" aria-label="Next figure">›</button></div>`;
  figPane.appendChild(plate(k));
}
figPane.addEventListener('click', e => {
  const d = e.target.closest('[data-d]');
  if (d) { paneFig(Math.max(0, Math.min(figs.length - 1, Math.max(0, paneK) + +d.dataset.d)), true); return; }
  const p = e.target.closest('.plate[data-fk]'); if (p) openFig(+p.dataset.fk);
});
function figAt(cue) {   // index of the last figure that starts at or before this cue
  let lo = 0, hi = figs.length - 1, r = -1;
  while (lo <= hi) { const m = (lo + hi) >> 1; if (figs[m].c <= cue) { r = m; lo = m + 1; } else hi = m - 1; }
  return r;
}
function showFig(cue) {
  if (!figs.length) return;
  const k = figAt(cue);
  if (k === figNow) return;
  figNow = k;
  if (!figPane.hidden) { if (Date.now() - paneAt > 10000) paneFig(k); return; }
  const card = $('figCard');
  if (L.mode === 'book') { card.hidden = true; return; }   // Book shows the figure on the left-hand page
  if (k < 0) { card.hidden = true; return; }
  card.querySelector('img').src = figThumb(figs[k]);
  card.querySelector('span').textContent = `Fig. ${figs[k].fig}${figs[k].cap ? ' · ' + figs[k].cap : ''}`;
  card.hidden = false;
}
function openFig(k) {
  if (k < 0 || k >= figs.length) return;
  const f = figs[k];
  $('figTitle').textContent = `Figure ${f.fig}`;
  $('figView').innerHTML = `<img src="${esc(f.src)}" alt="Figure ${f.fig}${f.cap ? ': ' + esc(f.cap) : ''}">
    <p class="cap">${esc(f.cap || '')}</p>
    <div class="row"><button data-k="${k - 1}" ${k ? '' : 'disabled'}>‹ Previous</button><button data-go="${f.c}">Go to this passage</button>
    <button data-k="${k + 1}" ${k < figs.length - 1 ? '' : 'disabled'}>Next ›</button></div>`;
  $('figGrid').innerHTML = figs.map((g, j) => `<button data-k="${j}" class="${j === k ? 'here' : ''}" aria-label="Figure ${g.fig}">
    <img src="${esc(figThumb(g))}" alt="" loading="lazy">Fig. ${g.fig}</button>`).join('');
  if (!$('figSheet').classList.contains('show')) openSheet('figSheet');
  $('figSheet').scrollTop = 0;
}
$('figSheet').addEventListener('click', e => {
  const b = e.target.closest('button'); if (!b || b.disabled) return;
  if (b.dataset.go != null) { closeSheets(); seekCue(+b.dataset.go); }
  else if (b.dataset.k != null) openFig(+b.dataset.k);
});

/* ---------- search this book ---------- */
let qT = 0;
const fold = t => t.toLowerCase().replace(/[’‘]/g, "'").replace(/[“”]/g, '"');
$('bookQ').oninput = () => { clearTimeout(qT); qT = setTimeout(runSearch, 180); };
function runSearch() {
  const raw = $('bookQ').value.trim(), q = fold(raw), hits = [];
  if (q.length >= 2) for (let i = 0; i < cues.length && hits.length < 100; i++) {
    const k = fold(cues[i][3]).indexOf(q); if (k >= 0) hits.push([i, k]);
  }
  $('hits').innerHTML = q.length < 2 ? '' : hits.length ? hits.map(([i, k]) => {
    const t = cues[i][3], a = Math.max(0, k - 60), e = k + q.length, z = Math.min(t.length, e + 90);
    return `<button class="hit" data-i="${i}"><span>${a ? '…' : ''}${esc(t.slice(a, k))}<mark>${esc(t.slice(k, e))}</mark>${esc(t.slice(e, z))}${z < t.length ? '…' : ''}</span>
      <small>${esc(sections[secOf[i]].chTitle)} · ${fmt(cueStart(i))}</small></button>`;
  }).join('') + (hits.length >= 100 ? '<p class="note center">The first 100 matches. Add a word to narrow it down.</p>' : '')
    : `<p class="note center">Nothing in this book matches “${esc(raw)}”.</p>`;
}
$('hits').onclick = e => { const b = e.target.closest('.hit'); if (!b) return; closeSheets(); seekCue(+b.dataset.i); };

/* ---------- define a word (Wiktionary allows cross-site requests) ---------- */
async function openDefine(w) {
  $('defBody').innerHTML = `<p class="hw">${esc(w)}</p><p class="note">Looking it up…</p>`;
  openSheet('defSheet');
  // definitions arrive as HTML: read them in an inert document, keep only the text
  const text = h => new DOMParser().parseFromString(h, 'text/html').body.textContent.replace(/\s+/g, ' ').trim();
  let senses = [], err = '';
  const bl = book?.lang || 'en';
  for (const q of [...new Set(bl === 'de' ? [w, w.toLowerCase()] : [w.toLowerCase(), w])]) {
    try {
      const r = await fetch('https://en.wiktionary.org/api/rest_v1/page/definition/' + encodeURIComponent(q));
      if (!r.ok) continue;
      const j = await r.json();
      senses = (j[bl] || []).filter(e => !/^(Symbol|Letter|Romanization|Number)$/i.test(e.partOfSpeech)).map(e => ({ pos: e.partOfSpeech, defs: (e.definitions || []).map(d => text(d.definition)).filter(Boolean).slice(0, 4) }))
        .filter(e => e.defs.length).slice(0, 4);
      if (senses.length) break;
    } catch (e) { err = 'Couldn’t reach Wiktionary. Check the connection.'; }
  }
  if ($('defBody').querySelector('.hw')?.textContent !== w) return;   // another lookup started meanwhile
  $('defBody').innerHTML = `<p class="hw">${esc(w)}</p>` + (senses.length
    ? senses.map(x => `<p class="pos">${esc(x.pos)}</p><ol>${x.defs.map(t => `<li>${esc(t)}</li>`).join('')}</ol>`).join('')
      + `<p class="note">From <a href="https://en.wiktionary.org/wiki/${encodeURIComponent(bl === 'de' ? w : w.toLowerCase())}#${WIKT[bl] || 'English'}" target="_blank" rel="noopener">Wiktionary</a></p>`
    : `<p class="note">${esc(err || 'No dictionary entry. Names, dialect spellings and old forms often have none.')}</p>`);
}

/* ---------- "I'll read": no voice; a finger marks the word or sentence under it, a tap says it ---------- */
const silent = () => look('voice') === 'off';
// play just t0..t1 of the recording, then stop
function sayRange(t0, t1) {
  clearTimeout(sayT); stopAt = t1;
  chain.seek(t0 + 0.01, true); chain.play();
  sayT = setTimeout(stopSay, Math.min(60000, (t1 - t0) * 1000 / chain.rate + 5000));   // in case the audio never starts
}
function stopSay() { if (!stopAt) return; stopAt = 0; clearTimeout(sayT); chain.pause(); }
function sayWord(w) {
  const x = W.indexOf(w); if (x < 0) return;
  const t0 = WT[x]; let t1 = x + 1 < WT.length ? WT[x + 1] : t0 + 0.8;
  sayRange(t0, Math.max(t0 + 0.35, Math.min(t1, t0 + 2)));
}
function saySentence(i) {
  const t0 = cueStart(i), n = cues[i][3].split(' ').length;
  const t1 = i + 1 < cues.length ? cueStart(i + 1) : t0 + 10;
  sayRange(t0, Math.min(t1, t0 + 2 + n * 0.8));
}
function clearTrace() { trace.el?.classList.remove('fing'); trace.el = null; }
function traceAt(x, y) {
  const w = document.elementFromPoint(x, y)?.closest?.('#page .w'); if (!w) return null;
  const t = look('trace') === 'sentence' ? w.closest('.s') : w;
  if (t !== trace.el) { clearTrace(); t.classList.add('fing'); trace.el = t; }
  return w;
}
function tapSilent(e, s) {
  if (trace.moved) return;
  const w = e.target.closest('.w'); if (w) traceAt(e.clientX, e.clientY);
  const how = look('tap');
  if (how === 'sentence') saySentence(+s.dataset.i);
  else if (how === 'word' && w) sayWord(w);
}
page.addEventListener('pointerdown', e => {
  if (!silent()) return;
  trace.down = true; trace.moved = false; trace.x = e.clientX;
});
page.addEventListener('pointermove', e => {
  if (!silent() || (!trace.down && e.pointerType !== 'mouse')) return;
  const w = traceAt(e.clientX, e.clientY);
  if (trace.down && w && Math.abs(e.clientX - trace.x) > 12) trace.moved = true;   // a trace, not a tap or a swipe
});
addEventListener('pointerup', () => { trace.down = false; setTimeout(() => { trace.moved = false; }, 0); }, true);
addEventListener('pointercancel', () => { trace.down = false; trace.moved = false; }, true);
// scrolling yourself: remember the place, so the book opens there next time
let silentScrollT = 0;
addEventListener('scroll', () => {
  if (!book || away || !silent() || L.on) return;
  clearTimeout(silentScrollT);
  silentScrollT = setTimeout(() => {
    if (!au.paused || stopAt) return;
    const y = innerHeight * 0.38;
    let best = -1;
    for (const [i, el] of cueEls) { if (el.getBoundingClientRect().top <= y) best = i; else break; }
    if (best >= 0 && best !== curCue) { chain.seek(cueStart(best) + 0.01, false); savePos(true); }
  }, 700);
}, { passive: true });

/* ---------- press and hold a sentence: Bookmark / Define / Copy / Play ---------- */
let holdT = 0, holdXY = null, held = null, heldAt = 0;
const pop = $('pop');
function showPop(s, w) {
  hidePop(); held = s; heldAt = Date.now(); s.classList.add('held');
  const i = +s.dataset.i, shown = w && (w.classList.contains('r') || !body.classList.contains('v-live'));
  const word = shown ? w.textContent.replace(/^[^\p{L}]+|[^\p{L}]+$/gu, '').replace(/[’']s$/, '') : '';
  pop.innerHTML = `<button data-a="mark">${markSet.has(i) ? 'Unmark' : 'Bookmark'}</button>`
    + (word.length > 1 ? `<button data-a="def">Define “${esc(word)}”</button>` : '')
    + '<button data-a="copy">Copy</button><button data-a="play">Play</button>';
  pop.dataset.i = i; pop.dataset.w = word;
  pop.classList.add('show');
  const r = (shown ? w : s).getBoundingClientRect(), pw = pop.offsetWidth, ph = pop.offsetHeight;
  let y = r.top - ph - 12; if (y < 64) y = r.bottom + 12;
  pop.style.left = Math.min(innerWidth - pw - 8, Math.max(8, r.left + r.width / 2 - pw / 2)) + 'px';
  pop.style.top = y + 'px';
  try { navigator.vibrate?.(8); } catch (e) {}
}
function hidePop() { pop.classList.remove('show'); held?.classList.remove('held'); held = null; }
page.addEventListener('pointerdown', e => {
  const s = e.target.closest('.s'); if (!s) return;
  holdXY = [e.clientX, e.clientY]; clearTimeout(holdT);
  const w = e.target.closest('.w');
  holdT = setTimeout(() => showPop(s, w), 480);
});
page.addEventListener('pointermove', e => { if (holdXY && Math.hypot(e.clientX - holdXY[0], e.clientY - holdXY[1]) > 10) clearTimeout(holdT); });
['pointerup', 'pointercancel'].forEach(ev => page.addEventListener(ev, () => clearTimeout(holdT)));
page.addEventListener('contextmenu', e => { const s = e.target.closest('.s'); if (!s) return;
  e.preventDefault(); clearTimeout(holdT); if (!held) showPop(s, e.target.closest('.w')); });
document.addEventListener('pointerdown', e => { if (held && !pop.contains(e.target) && Date.now() - heldAt > 300) hidePop(); }, true);
addEventListener('scroll', () => { if (held && Date.now() - heldAt > 300) hidePop(); }, { passive: true });
pop.onclick = e => {
  const b = e.target.closest('button'); if (!b) return;
  const i = +pop.dataset.i, w = pop.dataset.w; hidePop();
  if (b.dataset.a === 'mark') toggleMark(i);
  else if (b.dataset.a === 'def') openDefine(w);
  else if (b.dataset.a === 'copy') copyText(`${cues[i][3]}\n— ${book.title}, ${book.author}`).then(() => toast('Copied'), () => toast('Copying isn’t allowed here'));
  else if (b.dataset.a === 'play') silent() ? saySentence(i) : seekCue(i);
};
$('chList').onclick = e => { const b = e.target.closest('.item'); if (!b) return;
  closeSheets(); follow = true; jump(sections[+b.dataset.k].start + 0.01); if (au.paused && !silent()) chain.play(); };

const RATES = [0.75, 0.9, 1, 1.1, 1.2, 1.3, 1.5, 1.75, 2, 2.5];
function buildRates() {
  $('rateChips').innerHTML = RATES.map(r => `<button data-r="${r}" class="${r === chain.rate ? 'on' : ''}">${r}×</button>`).join('');
  const left = chain.total - chain.time;
  $('rateNote').textContent = left > 0 ? `${fmtLong(left / chain.rate)} left in the book at this speed.` : '';
}
$('rateChips').onclick = e => { const b = e.target.closest('button'); if (!b) return;
  chain.setRate(+b.dataset.r); store.set('rate', chain.rate); $('rateBtn').textContent = chain.rate + '×'; buildRates(); tick(); };

/* ---------- sleep timer ---------- */
let sleep = null;
function setSleep(m) {
  try { au.volume = 1; } catch (e) {}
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
  b.textContent = txt; $('sleepNote').textContent = note; $('sleepMore').hidden = !sleep?.until;
  $('sleepChips').querySelectorAll('button').forEach(c => c.classList.toggle('on',
    sleep ? (sleep.at != null ? c.dataset.m === 'ch' : +c.dataset.m === sleep.m) : c.dataset.m === '0'));
}
function checkSleep(t) {
  if (!sleep || au.paused) return;
  if (sleep.until && Date.now() >= sleep.until || sleep.at != null && t >= sleep.at) {
    chain.pause(); addPlace(chain.time, 'Sleep timer stopped here'); setSleep(0); back = null;
    showHint('☾ 5 more minutes', () => { resume(); setSleep(5); }, 90);
  } else if (sleep.until && sleep.until - Date.now() < 10000) { try { au.volume = Math.max(0.05, (sleep.until - Date.now()) / 10000); } catch (e) {} }
}
// the last timer is remembered: one tap on ☾ starts it again, another opens the choices
$('sleepBtn').onclick = () => {
  const m = store.get('sleepM');
  if (sleep || !m) { openSheet('sleepSheet'); return; }
  startSleep(m); toast(`Stopping ${m === 'ch' ? 'at the end of this chapter' : `in ${m} minutes`}. Tap ☾ to change it.`);
};
function startSleep(m) { if (book) addPlace(chain.time, 'Sleep timer started'); setSleep(m); }
$('sleepChips').onclick = e => { const b = e.target.closest('button'); if (!b) return;
  const m = b.dataset.m;
  if (m === '+5') { sleep.until = Math.max(Date.now(), sleep.until) + 300e3; sleep.m = 0; try { au.volume = 1; } catch (err) {} syncSleep(); }
  else if (m === '0') { store.del('sleepM'); setSleep(0); }
  else { store.set('sleepM', m); startSleep(m); }
  setTimeout(closeSheets, 200); };
setInterval(() => { if (sleep?.until) { syncSleep(); checkSleep(chain.time); } }, 15000);

function stepSentence(d) {   // ↑ restarts the sentence unless you're at its start, then goes back one
  if (!cues.length) return;
  let i = Math.max(0, curCue);
  if (d < 0) i = chain.time - cueStart(i) < 1.5 ? Math.max(0, i - 1) : i; else i = Math.min(cues.length - 1, i + 1);
  follow = true; chain.seek(cueStart(i) + 0.01);
}

/* ---------- chrome hides while listening; screen stays on ---------- */
let idleT = 0;
function poke() { body.classList.remove('idle'); clearTimeout(idleT);
  idleT = setTimeout(() => { if (book && !away && (!au.paused || body.classList.contains('full')) && !sheetOpen()) body.classList.add('idle'); },
    body.classList.contains('full') ? 2500 : 4000); }
// full screen: the browser's own where it has one (not on an iPhone), and the bars hide even while paused
function setFull(on) {
  if (body.classList.contains('full') === on) return;
  body.classList.toggle('full', on); $('fullBtn').setAttribute('aria-label', on ? 'Leave full screen' : 'Full screen');
  const d = document;
  try { if (on && !d.fullscreenElement) d.documentElement.requestFullscreen?.()?.catch(() => {});
        if (!on && d.fullscreenElement) d.exitFullscreen?.()?.catch(() => {}); } catch (e) {}
  if (!on) body.classList.remove('idle');
  relayout(); poke();
}
$('fullBtn').onclick = () => setFull(!body.classList.contains('full'));
document.addEventListener('fullscreenchange', () => { if (!document.fullscreenElement) setFull(false); });
['touchstart', 'mousemove', 'keydown'].forEach(ev => addEventListener(ev, poke, { passive: true }));
let lock = null;
async function wake(on) {
  try { if (on && 'wakeLock' in navigator) lock = await navigator.wakeLock.request('screen');
        else if (!on && lock) { await lock.release(); lock = null; } } catch (e) {}
}
document.addEventListener('visibilitychange', () => {
  if (document.hidden) { savePos(true); flushStats(); }
  else if (book && !away && !au.paused) { wake(true); L.on ? tick(true) : glide(true); }
});
addEventListener('pagehide', () => savePos(true));

document.addEventListener('keydown', e => {
  if (!book || away || e.metaKey || e.ctrlKey || e.altKey) return;
  if (e.target.tagName === 'INPUT') { if (e.key === 'Escape') closeSheets(); return; }
  if (e.key === ' ') { e.preventDefault(); if (!silent()) $('playBtn').click(); }
  else if (L.turns && ['ArrowLeft', 'ArrowRight', 'PageUp', 'PageDown'].includes(e.key) && !sheetOpen()) { e.preventDefault(); lay.turn(/Right|Down/.test(e.key) ? 1 : -1); }
  else if (e.key === 'ArrowLeft') { e.preventDefault(); $('backBtn').click(); }
  else if (e.key === 'ArrowRight') { e.preventDefault(); $('fwdBtn').click(); }
  else if (e.key === 'ArrowUp') { e.preventDefault(); stepSentence(-1); }
  else if (e.key === 'ArrowDown') { e.preventDefault(); stepSentence(1); }
  else if (e.key === 'f') setFull(!body.classList.contains('full'));
  else if (e.key === 'c') sheetOpen() ? closeSheets() : openSheet('chSheet');
  else if (e.key === 'm') sheetOpen() ? closeSheets() : openSheet('chSheet', 'mk');
  else if (e.key === 'b' && curCue >= 0) toggleMark(curCue);
  else if (e.key === '/') { e.preventDefault(); openSheet('searchSheet'); }
  else if (e.key === 'Escape') { closeSheets(); hidePop(); }
});
if ('mediaSession' in navigator) {
  const h = (a, f) => { try { navigator.mediaSession.setActionHandler(a, f); } catch (e) {} };
  h('play', () => resume()); h('pause', () => chain.pause());
  h('seekbackward', () => chain.seek(chain.time - 15)); h('seekforward', () => chain.seek(chain.time + 30));
  h('seekto', d => book ? jump(span().a + d.seekTime) : chain.seek(d.seekTime));
  h('previoustrack', () => chapterStep(-1));
  h('nexttrack', () => chapterStep(1));
}


/* ================= layouts: Scroll, Pages, Book, Lines, Word =================
   Scroll is #page as a long column in the window. The others put #page on a fixed stage between the top bar and the
   player. Pages and Book flow the chapter into columns one page wide (CSS multi-column) and move them under a window
   (.clip); a turn animates a snapshot (a copy) of the old page over the new one, so the live text never moves twice.
   A book with figures shows them in a pane beside the text, or on the left-hand page in Book. */
const reduced = matchMedia('(prefers-reduced-motion: reduce)');
const L = { on: false, turns: false, mode: 'scroll', P: null, shown: -1, cover: false, closed: false, fx: [], fxNext: false, foot: '', fk: -2, swipe: null };
const pageHome = document.createComment('page');
page.before(pageHome);
const lay = {
  mode() {
    const m = look('lay');
    if (m === 'book' && (innerWidth < 700 || innerWidth < innerHeight * 0.95)) return 'pages';   // a phone held upright
    if (silent() && m === 'lines') return 'scroll';   // these move with the voice; reading yourself, they lay out still
    if (silent() && m === 'word') return 'pages';
    return m;
  },
  // where everything goes; called on opening a book, on a layout or text-size change and on resize
  setup() {
    if (!book || away) return;
    this.finish();
    const m = this.mode(), wasLines = L.mode === 'lines';
    L.mode = m; L.on = m !== 'scroll'; L.turns = m === 'pages' || m === 'book';
    if ((m === 'lines') !== wasLines && curSec >= 0) { const k = curSec; curSec = -1; renderSection(k); curSec = k; ptr = 0; }
    const rv = $('readView'), full = body.classList.contains('full'), player = rv.querySelector('.player');
    const fp = figs.length > 0 && m !== 'book', side = fp && innerWidth >= 760;
    const fpw = side ? Math.min(460, Math.round(innerWidth * 0.38)) : 0;
    // Aa open: the options sit to the right of the book when there's room for both, otherwise under it
    const dock = body.classList.contains('aa-dock'), aaw = Math.min(380, Math.max(320, Math.round(innerWidth * 0.3)));
    const aaSide = dock && innerWidth - fpw - aaw >= 440, aaBot = dock && !aaSide;
    body.classList.toggle('aa-side', aaSide); body.classList.toggle('aa-bot', aaBot);
    const aah = Math.round(Math.min(420, Math.max(220, innerHeight * 0.46)));
    const top = full ? 0 : rv.querySelector('.topbar').offsetHeight;
    const bot = aaBot ? aah : full ? 0 : body.classList.contains('pcol')
      ? $('pTab').offsetHeight + rv.querySelector('.sab').offsetHeight : player.offsetHeight + $('pTab').offsetHeight;   // the tab never covers text
    const root = document.documentElement.style;
    root.setProperty('--top', top + 'px'); root.setProperty('--bot', bot + 'px');
    root.setProperty('--right', aaSide ? aaw + 'px' : '0px'); root.setProperty('--aaw', aaw + 'px'); root.setProperty('--aah', aah + 'px');
    root.setProperty('--fpw', fpw + 'px');
    root.setProperty('--fph', fp && !side ? Math.round((innerHeight - top - bot) * 0.36) + 'px' : '0px');
    body.classList.toggle('fp', fp); body.classList.toggle('fp-side', side); body.classList.toggle('fp-top', fp && !side);
    figPane.hidden = !fp; if (fp) { paneK = -2; paneFig(figAt(Math.max(curCue, 0))); }
    body.classList.toggle('paged', L.on);
    stage.hidden = !L.on; stage.className = m; stage.replaceChildren();
    page.className = ''; page.removeAttribute('style');
    L.P = null; L.shown = -1; L.foot = ''; L.fk = -2; L.ln = null; follow = true; $('followBtn').hidden = true;
    if (!L.on) { L.cover = false; pageHome.after(page); recenter(); return; }
    scrollTo(0, 0);
    const sw = stage.clientWidth, sh = stage.clientHeight, narrow = sw < 520;
    if (m === 'pages') {
      const pfs = fs, margin = narrow ? 20 : 40;
      const w = Math.min(sw - (narrow ? 12 : 32), Math.round(+look('width') * pfs * 0.92) + 2 * margin), h = sh - (narrow ? 12 : 24);
      const pv = document.createElement('div'); pv.className = 'pv'; pv.style.cssText = `width:${w}px;height:${h}px`;
      pv.innerHTML = `<div class="pgsheet"><div class="hd"><span></span></div><div class="clip"></div><div class="ft"><span class="pg"></span><button class="tl" aria-label="Switch between time left and percent of the book"></button></div></div>`;
      stage.appendChild(pv);
      const clip = pv.querySelector('.clip'), tw = w - 2 * margin, th = h - 36 - 40;
      clip.style.cssText = `width:${tw}px;height:${th}px`;
      clip.appendChild(page); page.className = 'paged';
      L.geo = { kind: 'pages', tw, th, gap: 2 * margin, pv, sheet: pv.firstChild };
      page.style.cssText = `width:${tw}px;height:${th}px;column-width:${tw}px;column-gap:${2 * margin}px`;
    } else if (m === 'book') {
      const fb = figs.length > 0;
      const PH = sh - (sh < 500 ? 12 : 24), PW = Math.floor(Math.min((sw - 24) / 2, PH * 0.82)), mg = Math.max(22, Math.round(PW * 0.08));
      const tw = PW - 2 * mg, th = PH - 34 - mg, pfs = Math.round(Math.min(fs, Math.max(15, tw / 22)));
      const bk = document.createElement('div'); bk.className = 'bk'; bk.style.cssText = `width:${2 * PW}px;height:${PH}px`;
      bk.innerHTML = `<div class="bkbody"></div><div class="bkin"><div class="paperL"></div><div class="paperR"></div>
        ${fb ? '<div class="figL"></div>' : '<span class="pno l"></span>'}<span class="pno r"></span><div class="clip"></div></div>`;
      stage.appendChild(bk);
      const clip = bk.querySelector('.clip');
      // a plain book reads left page then right; a book with figures has the figure on the left and the text on the right
      const cw = fb ? tw : 2 * tw + 2 * mg;
      clip.style.cssText = `left:${fb ? PW + mg : mg}px;top:${Math.round(mg * 0.8)}px;width:${cw}px;height:${th}px`;
      clip.appendChild(page); page.className = 'paged'; page.style.setProperty('--pfs', pfs + 'px');
      page.style.cssText += `;width:${cw}px;height:${th}px;column-width:${tw}px;column-gap:${2 * mg}px`;
      L.geo = { kind: 'book', fb, tw, th, gap: 2 * mg, PW, PH, bk };
    } else if (m === 'lines') {
      stage.appendChild(page); page.className = 'lines';
    } else {
      stage.appendChild(page); page.className = 'hidepage';
      const wv = document.createElement('div'); wv.id = 'wordView';
      wv.innerHTML = '<div class="tick"></div><div class="wd"><span></span><b></b><span></span></div><div class="ctx"></div>';
      stage.appendChild(wv); L.word = { el: wv, last: -2 };
    }
    if (curSec >= 0) this.paginate();
    if (L.turns && L.cover) this.showCover(); else L.cover = false;
    if (curSec >= 0) tick(true);
  },
  teardown() {
    this.finish(); L.on = L.turns = false; L.mode = 'scroll'; L.cover = false;
    document.documentElement.style.setProperty('--right', '0px');
    body.classList.remove('paged', 'fp', 'fp-side', 'fp-top'); figPane.hidden = true; stage.hidden = true;
    page.className = ''; page.removeAttribute('style'); pageHome.after(page); stage.replaceChildren();
  },
  // which column (page) each word fell in: the columns go left to right, so a binary search finds each page's first word
  paginate() {
    if (!L.turns) return;
    const g = L.geo, step = g.tw + g.gap;
    page.style.transform = 'none';
    const x0 = page.getBoundingClientRect().left;
    const colOf = k => Math.floor((W[k].getBoundingClientRect().left - x0 + 2) / step);
    const n = W.length ? Math.max(1, colOf(W.length - 1) + 1, Math.round((page.scrollWidth + g.gap) / step)) : 1;
    const start = [0];
    for (let p = 1; p < n; p++) {
      let lo = start[p - 1], hi = W.length;
      while (lo < hi) { const mid = (lo + hi) >> 1; if (colOf(mid) >= p) hi = mid; else lo = mid + 1; }
      start.push(lo);
    }
    L.P = { n, start, step };
    L.shown = -1;
  },
  colOf(k) { const s = L.P.start; let lo = 0, hi = s.length - 1, r = 0; while (lo <= hi) { const m = (lo + hi) >> 1; if (s[m] <= k) { r = m; lo = m + 1; } else hi = m - 1; } return r; },
  // a spread is what the window shows: one page, or two in Book (the first spread is the endpaper and page 1)
  spreadOf(col) { return L.geo.kind === 'book' && !L.geo.fb ? Math.floor((col + 1) / 2) : col; },
  spreads() { return L.geo.kind === 'book' && !L.geo.fb ? Math.floor(L.P.n / 2) + 1 : L.P.n; },
  firstCol(s) { return L.geo.kind === 'book' && !L.geo.fb ? Math.max(0, 2 * s - 1) : s; },
  place(s) {
    const g = L.geo, st = L.P.step;
    const x = g.kind === 'book' && !g.fb ? (s === 0 ? st : -(2 * s - 1) * st) : -s * st;
    page.style.transform = `translateX(${x}px)`;
    L.shown = s;
    const S = sections[curSec];
    if (g.kind === 'pages') g.sheet.querySelector('.hd span').textContent = S ? S.chTitle : book.title;
    if (g.kind === 'book') {
      const c = this.firstCol(s);
      g.bk.querySelector('.paperL').classList.toggle('endp', !g.fb && s === 0);
      if (g.fb) { g.bk.querySelector('.pno.r').textContent = c + 1; L.fk = -2; this.figLeft(); }
      else { g.bk.querySelector('.pno.l').textContent = s ? c + 1 : ''; g.bk.querySelector('.pno.r').textContent = s === 0 ? 1 : c + 1 < L.P.n ? c + 2 : ''; }
    }
  },
  // Book with figures: the left page shows the first figure on the facing page, then each later one as it's reached
  figLeft() {
    const g = L.geo, s = L.shown, st = L.P.start, a = W[st[s]], b = W[(st[s + 1] ?? W.length) - 1];
    const c0 = +(a?.closest('.s')?.dataset.i ?? curCue), c1 = +(b?.closest('.s')?.dataset.i ?? c0);
    let k = figs.findIndex(f => f.c >= c0 && f.c <= c1);
    const now = figAt(Math.max(curCue, 0));
    if (k < 0 || now > k && figs[now].c >= c0) k = Math.max(k, now);
    if (k < 0) k = figAt(c0);
    if (k === L.fk) return;
    L.fk = k; g.bk.querySelector('.figL').replaceChildren(plate(k));
  },
  follow(force, snap, dir) {
    if (L.mode === 'lines') {
      const ln = (nowEl || W[0])?.closest('.ln') || page.querySelector('.ln');
      if (!ln || ln === L.ln) return;
      L.ln?.classList.remove('on'); ln.classList.add('on'); L.ln = ln;
      page.style.transform = `translateY(${-(ln.offsetTop + ln.offsetHeight / 2)}px)`;
      return;
    }
    if (L.mode === 'word') {
      const k = Math.max(0, ptr - 1); if (k === L.word.last && !force) return;
      L.word.last = k;
      const w = (W[k]?.textContent || ''), n = w.replace(/[^\p{L}\p{N}]/gu, '').length, lead = (w.match(/^[^\p{L}\p{N}]*/u) || [''])[0].length;
      const piv = Math.min(w.length - 1, lead + (n < 2 ? 0 : n < 6 ? 1 : n < 10 ? 2 : 3));
      const [a, b, c] = L.word.el.querySelectorAll('.wd > *');
      a.textContent = w.slice(0, piv); b.textContent = w.slice(piv, piv + 1); c.textContent = w.slice(piv + 1);
      L.word.el.querySelector('.ctx').textContent = curCue >= 0 ? cues[curCue][3] : '';
      return;
    }
    if (!L.P) return;
    const s = this.spreadOf(this.colOf(Math.max(0, ptr - 1)));
    if (snap) { this.place(s); this.fx(snap, dir); }
    else if (s !== L.shown) {
      const animate = L.shown >= 0 && (L.fxNext || !force) && Math.abs(s - L.shown) === 1;
      const old = animate ? this.snap() : null, d = s > L.shown ? 1 : -1;
      this.place(s); if (old) this.fx(old, d);
    } else if (L.geo.kind === 'book' && L.geo.fb) this.figLeft();
    L.fxNext = false;
    if (L.geo.kind === 'pages') this.footer();
  },
  footer() {
    const S = sections[curSec], t = chain.time, pct = store.get('foot') === 'pct';
    const left = S ? Math.max(0, S.chEnd - t) / chain.rate : 0;
    const txt = `${L.shown + 1} of ${L.P.n}|` + (pct ? `${Math.floor(t / Math.max(1, chain.total) * 100)}% of the book`
      : left < 60 ? 'Less than a minute left in chapter' : `${fmtLong(left)} left in chapter`);
    if (txt === L.foot) return;
    L.foot = txt; const [a, b] = txt.split('|');
    L.geo.sheet.querySelector('.pg').textContent = 'Page ' + a; L.geo.sheet.querySelector('.tl').textContent = b;
  },
  // a still copy of what the window shows now
  snap() {
    if (!L.turns || L.shown < 0) return null;
    const src = L.geo.kind === 'pages' ? L.geo.sheet : L.geo.bk.querySelector('.bkin');
    const c = src.cloneNode(true);
    // the copy keeps id="page" for a moment so the text keeps its look; the app holds the live #page by reference
    c.classList.add('snap'); c.style.inset = '0'; c.setAttribute('aria-hidden', 'true');
    return c;
  },
  half(el, side, into) {   // one page of a Book copy
    const h = into || document.createElement('div');
    if (!into) { h.className = 'half'; h.style.left = side === 'R' ? '50%' : '0'; }
    else h.style.cssText = 'position:absolute;inset:0;overflow:hidden';
    el.style.width = 2 * L.geo.PW + 'px'; el.style.left = side === 'R' ? -L.geo.PW + 'px' : '0'; el.style.right = 'auto';
    h.appendChild(el); return h;
  },
  leaf(front, back) {
    const lf = document.createElement('div'); lf.className = 'leaf';
    const f = document.createElement('div'); f.className = 'face front'; f.appendChild(front);
    const b = document.createElement('div'); b.className = 'face back'; b.appendChild(back);
    lf.append(f, b); L.geo.bk.appendChild(lf); return lf;
  },
  anim(el, frames, ms, done) {
    const a = el.animate(frames, { duration: reduced.matches ? 1 : ms, easing: 'cubic-bezier(.4,.1,.25,1)', fill: 'forwards' });
    L.fx.push(a); a.finished.then(done, done).finally(() => { L.fx = L.fx.filter(x => x !== a); });
    return a;
  },
  finish() { L.fx.slice().forEach(a => { try { a.finish(); } catch (e) {} }); L.fx = []; },
  // turn from the copy of the old page (or spread) to the live one
  fx(old, dir) {
    this.finish();
    const style = reduced.matches ? 'none' : look('turn'), g = L.geo;
    if (style === 'none' || !old) return;
    const live = g.kind === 'pages' ? g.sheet : g.bk.querySelector('.bkin');
    if (style === 'eink') { this.anim(live, [{ filter: 'invert(1)' }, { filter: 'invert(1)', offset: .45 }, { filter: 'invert(0)', offset: .5 }, { filter: 'invert(0)' }], 260, () => {}); return; }
    if (style === 'fade') { live.after(old); this.anim(old, [{ opacity: 1 }, { opacity: 0 }], 320, () => old.remove()); return; }
    if (style === 'slide') {
      live.after(old);
      const w = g.kind === 'pages' ? '106%' : '60%';
      this.anim(old, [{ transform: 'none', opacity: 1 }, { transform: `translateX(${dir > 0 ? '-' : ''}${w})`, opacity: g.kind === 'book' ? 0 : 1 }], 420, () => old.remove());
      this.anim(live, [{ transform: `translateX(${dir > 0 ? '' : '-'}${w})`, opacity: g.kind === 'book' ? 0 : 1 }, { transform: 'none', opacity: 1 }], 420, () => { live.style.transform = ''; });
      return;
    }
    // flip
    if (g.kind === 'pages') {
      if (dir > 0) {   // the old page swings away to the left, its shadow deepening
        live.after(old); const sh = document.createElement('div'); sh.className = 'shade'; old.appendChild(sh);
        this.anim(sh, [{ opacity: 0 }, { opacity: 1 }], 700, () => {});
        this.anim(live, [{ filter: 'brightness(.65)' }, { filter: 'brightness(1)' }], 700, () => { live.style.filter = ''; });
        this.anim(old, [{ transform: 'rotateY(0)' }, { transform: 'rotateY(-180deg)' }], 700, () => old.remove());
      } else {         // the page before swings back in over the old one
        const nu = this.snap(); live.after(old); old.after(nu);
        this.anim(old, [{ filter: 'brightness(1)' }, { filter: 'brightness(.65)' }], 700, () => old.remove());
        this.anim(nu, [{ transform: 'rotateY(-180deg)' }, { transform: 'rotateY(0)' }], 700, () => nu.remove());
      }
      return;
    }
    const nu = this.snap();
    if (dir > 0) {   // the right-hand page turns over on the spine; the old left page stays until it lands
      const under = this.half(old.cloneNode(true), 'L'); g.bk.appendChild(under);
      const lf = this.leaf(this.half(old, 'R', document.createElement('div')), this.half(nu, 'L', document.createElement('div')));
      this.anim(lf, [{ transform: 'rotateY(0)' }, { transform: 'rotateY(-180deg)' }], 900, () => { lf.remove(); under.remove(); });
    } else {
      const under = this.half(old.cloneNode(true), 'R'); g.bk.appendChild(under);
      const lf = this.leaf(this.half(nu, 'R', document.createElement('div')), this.half(old, 'L', document.createElement('div')));
      this.anim(lf, [{ transform: 'rotateY(-180deg)' }, { transform: 'rotateY(0)' }], 900, () => { lf.remove(); under.remove(); });
    }
  },
  /* ---------- the cover: closed when the book opens and at the end; it swings open as the reading starts ---------- */
  coverEl() {
    const c = document.createElement('div'); c.className = 'bcover'; c.setAttribute('role', 'button'); c.tabIndex = 0;
    c.setAttribute('aria-label', `Open ${book.title}`);
    c.innerHTML = `${book.cover ? `<img src="${esc(coverFor(book))}" alt="">` : ''}<b>${esc(book.title)}</b><div class="orn">· · ·</div>
      <i>${esc(book.author)}</i><small>${L.closed ? 'The End' : book.reader ? 'Read by ' + esc(book.reader) : 'LibriVox'}</small>
      ${L.closed ? '' : '<span class="tap">Press play, or tap to open</span>'}`;
    c.onclick = e => { e.stopPropagation(); if (L.closed) { L.closed = false; $('playBtn').click(); } else lay.open(); };
    return c;
  },
  showCover() {
    L.cover = true; const g = L.geo;
    if (g.kind === 'pages') { g.pv.appendChild(this.coverEl()); return; }
    g.bk.classList.add('closed'); g.bk.style.transform = `translateX(${-g.PW / 2}px)`;
    const lf = this.leaf(this.coverEl(), document.createElement('div')); lf.classList.add('shut'); lf.style.pointerEvents = 'auto';
  },
  open() {
    if (!L.cover || !L.turns) { L.cover = false; return; }
    L.cover = false; L.closed = false; const g = L.geo;
    if (g.kind === 'pages') {
      const c = g.pv.querySelector('.bcover'); if (!c) return;
      this.anim(c, [{ transform: 'rotateY(0)' }, { transform: 'rotateY(-180deg)' }], 1100, () => c.remove());
      return;
    }
    const lf = g.bk.querySelector('.leaf.shut'); if (!lf) return;
    lf.classList.remove('shut'); lf.style.pointerEvents = 'none';
    g.bk.classList.remove('closed'); const under = document.createElement('div');   // the left half shows only once the cover lands
    under.className = 'half'; under.style.cssText = 'left:0;background:var(--bg);z-index:4'; g.bk.appendChild(under);
    const back = lf.querySelector('.face.back'); const nu = this.snap(); if (nu) this.half(nu, 'L', back);
    this.anim(g.bk, [{ transform: `translateX(${-g.PW / 2}px)` }, { transform: 'none' }], 1200, () => { g.bk.style.transform = ''; });
    this.anim(lf, [{ transform: 'rotateY(0)' }, { transform: 'rotateY(-180deg)' }], 1200, () => { lf.remove(); under.remove(); });
  },
  close() {
    if (!L.turns || L.cover) return;
    L.cover = true; L.closed = true; const g = L.geo;
    if (g.kind === 'pages') { const c = this.coverEl(); g.pv.appendChild(c); this.anim(c, [{ transform: 'rotateY(-180deg)' }, { transform: 'rotateY(0)' }], 1100, () => {}); return; }
    const old = this.snap(), lf = this.leaf(this.coverEl(), old ? this.half(old, 'L', document.createElement('div')) : document.createElement('div'));
    lf.classList.add('shut');
    g.bk.classList.add('closed');
    this.anim(lf, [{ transform: 'rotateY(-180deg)' }, { transform: 'rotateY(0)' }], 1300, () => {
      lf.style.pointerEvents = 'auto';
      this.anim(g.bk, [{ transform: 'none' }, { transform: `translateX(${-g.PW / 2}px)` }], 900, () => {});
    });
  },
  // tap or swipe at the edges: the voice moves to the first word of that page
  turn(d) {
    if (!L.turns || !L.P) return;
    if (L.cover) { if (!L.closed) this.open(); return; }
    const s = L.shown + d;
    if (s < 0) { const S = sections[curSec]; if (S && S.first > 0) { L.fxNext = true; chain.seek(cueStart(S.first - 1) + 0.01); } return; }
    if (s >= this.spreads()) { const n = sections[curSec + 1]; if (n) { L.fxNext = true; chain.seek(n.start + 0.01); } return; }
    const k = L.P.start[this.firstCol(s)];
    if (k == null || k >= WT.length) return;
    L.fxNext = true; chain.seek(WT[k] + 0.01);
  },
};
// tap the outer fifth of a page, or swipe, to turn it; the footer switches between time left and percent
stage.addEventListener('click', e => {
  if (e.target.closest('.tl')) { store.set('foot', store.get('foot') === 'pct' ? 'time' : 'pct'); L.foot = ''; lay.footer(); return; }
  if (e.target.closest('.plate[data-fk]')) { openFig(+e.target.closest('.plate').dataset.fk); return; }
  if (L.mode === 'word') { $('playBtn').click(); return; }
  if (!L.turns || e.target.closest('.fref')) return;
  if (silent() && (e.target.closest('#page .w') || trace.moved)) return;   // reading yourself: a tap on a word says it
  const r = stage.getBoundingClientRect(), x = (e.clientX - r.left) / r.width;
  if (x < 0.2 || x > 0.8) { e.stopPropagation(); lay.turn(x < 0.2 ? -1 : 1); }
}, true);
stage.addEventListener('pointerdown', e => { L.swipe = [e.clientX, e.clientY, Date.now()]; });
stage.addEventListener('pointerup', e => {
  const s = L.swipe; L.swipe = null; if (!s || !L.turns || trace.moved) return;
  const dx = e.clientX - s[0], dy = e.clientY - s[1];
  if (Math.abs(dx) > 50 && Math.abs(dy) < 60 && Date.now() - s[2] < 700) { lay.turn(dx < 0 ? 1 : -1); heldAt = Date.now(); }
});
let resizeT = 0, lastSize = '';
addEventListener('resize', () => {
  const sz = innerWidth + 'x' + innerHeight; if (sz === lastSize) return; lastSize = sz;
  clearTimeout(resizeT); resizeT = setTimeout(() => { if (book) lay.setup(); }, 200);
});
document.fonts?.ready.then(() => { if (book && L.turns) lay.setup(); });

/* ================= routing ================= */
function route() {
  const h = location.hash.replace(/^#\/?/, '');
  if (h.startsWith('read/')) return { view: 'read', id: decodeURIComponent(h.slice(5)) };
  if (h === 'kids' || h.startsWith('kids/')) return { view: 'kids', id: decodeURIComponent(h.slice(5)) };
  if (h.startsWith('find')) return { view: 'find' };
  if (h.startsWith('catalog')) return { view: 'catalog', genre: decodeURIComponent(h.slice(8)) };
  if (h.startsWith('import/')) return { view: 'import', ids: h.slice(7).split(',').map(decodeURIComponent).filter(x => /^[\w.-]{1,120}$/.test(x)) };
  return { view: 'mine' };
}
function go() {
  const r = route();
  // kids mode stays on (even after a reload) until a grown-up holds the exit button
  if (store.get('kids') === '1' && r.view !== 'kids') { location.replace('#/kids'); return; }
  if (r.view === 'kids') { closeBook(); closeSheets(); $('libView').hidden = true; kids.show(r.id); return; }
  kids.hide();
  if (r.view === 'read') { openBook(r.id); return; }
  if (r.view === 'import') {
    const before = shelfIds().length; setShelf([...shelfIds(), ...r.ids]);
    const n = shelfIds().length - before;
    location.replace('#/'); toast(n ? `Added ${n} book${n > 1 ? 's' : ''} to My books.` : 'Those books are already on your shelf.'); return;
  }
  leaveBook(); closeSheets();
  $('libView').hidden = false;
  for (const v of ['mine', 'catalog', 'find']) {
    $(v).hidden = r.view !== v; $('tab' + v[0].toUpperCase() + v.slice(1)).classList.toggle('on', r.view === v);
  }
  counter.count({ mine: '/', catalog: '/catalog', find: '/find' }[r.view], { mine: 'My books', catalog: 'Catalog', find: 'Find' }[r.view]);
  if (r.view === 'mine') showMine();
  else if (r.view === 'catalog') showCatalog();
  else { if (lastResults.length) renderResults(); if (matchMedia('(hover: hover)').matches) setTimeout(() => $('findQ').focus(), 50); }
  scrollTo(0, 0);
}
addEventListener('hashchange', go);
go();

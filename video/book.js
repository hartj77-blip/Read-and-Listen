'use strict';
/* The "book" look for the videos (make.js --look book): an open picture book on a dark table. The picture is on the left
   page and the words on the right, printed faintly at first; each word inks in as it is read, with a yellow marker
   sweeping under the word being read. Between pages the right-hand page swings over on its spine, with the next picture
   on its back.

   Everything on screen is worked out from the audio time alone (window.__step), so every frame is the same on every run
   and stays in step with the voice, like the kids reader on make.js's virtual clock.                                  */

const W = 1920, H = 1080;   // the book fills the frame but for a thin edge of table
const MAX_WORDS = 48;      // a page holds at most this many words; a longer run is split at a sentence end, else a comma
const TURN = 1.2;          // seconds a page takes to turn when the reader leaves time for it
const MIN_TURN = 0.7;
const CLOSE = 1.4;          // seconds the book takes to close at the end

/* ---------- pages: a new one at every picture and every chapter, and when a page is full ---------- */
function bookPages(B) {
  const { book } = B, cues = book.cues;
  // pictures left out (video/credits.json "skip"): a photo of a printed book's cover is no page of the story
  const images = (book.images || []).filter(m => !(B.skip || []).includes(m.src));
  const imgAt = new Map(images.map(m => [m.c, m.src]));
  const chStart = new Set((book.chapters || []).map(c => c.c));
  const tOf = (i, j) => (cues[i][0] + cues[i][4][j]) / 100;
  // the end of word j of cue i: the next word's start, or for a cue's last word a little after it starts
  const endOf = (i, j) => j + 1 < cues[i][4].length ? tOf(i, j + 1)
    : Math.min(i + 1 < cues.length ? cues[i + 1][0] / 100 : Infinity, tOf(i, j) + 0.6);
  // pieces of cues: a cue longer than a page is cut at a comma, semicolon or dash
  const units = [];
  cues.forEach((c, i) => {
    const ws = c[3].split(' ');
    let a = 0;
    while (a < ws.length) {
      let b = Math.min(ws.length, a + MAX_WORDS);
      if (b < ws.length) {
        for (let k = b; k > a + MAX_WORDS * 0.45; k--) if (/[,;:—–]$/.test(ws[k - 1])) { b = k; break; }
        if (ws.length - b < 5) b = ws.length;
      }
      units.push({ i, a, b }); a = b;
    }
  });
  const pages = []; let cur = null, pic = B.cover || null;
  for (const u of units) {
    const first = u.a === 0, n = u.b - u.a;
    if (first && imgAt.has(u.i)) pic = imgAt.get(u.i);
    const fresh = !cur || first && (imgAt.has(u.i) || chStart.has(u.i)) || cur.n + n > MAX_WORDS
      || cues[u.i][2] === 1 && cur.n > 0 && !cur.units.every(x => cues[x.i][2] === 1);   // a heading starts a page
    if (fresh) { cur = { units: [], n: 0, pic }; pages.push(cur); }
    cur.units.push(u); cur.n += n;
  }
  // pictures a book places after the text they show (video/credits.json "move": {"img/04.jpg": -1}) go that many pages
  // back; a page whose picture moved away keeps the one before it
  const moves = B.moves || {};
  if (Object.keys(moves).length) {
    const at = new Map(); pages.forEach((p, k) => { const i = p.units[0].i; if (p.units[0].a === 0 && !at.has(i)) at.set(i, k); });
    const set = new Map();
    for (const m of images) {
      const k = at.get(m.c); if (k == null) continue;
      const t = Math.max(0, Math.min(pages.length - 1, k + (moves[m.src] || 0)));
      if (!set.has(t) || moves[m.src]) set.set(t, m.src);
    }
    let last = B.cover || null;
    pages.forEach((p, k) => { if (set.has(k)) last = set.get(k); p.pic = last; });
  }
  // the words of each page with their times, grouped in paragraphs (headings on their own)
  return pages.map(p => {
    const paras = []; let last = null;
    for (const u of p.units) {
      const c = cues[u.i], ws = c[3].split(' '), head = c[2] === 1;
      const key = head ? 'h' + u.i : 'p' + c[1];
      if (!last || last.key !== key) { last = { key, head, words: [] }; paras.push(last); }
      for (let j = u.a; j < u.b; j++) last.words.push({ w: ws[j], t: tOf(u.i, j), e: endOf(u.i, j), br: !!(B.breaks && B.breaks.has(u.i + ':' + j)) });
    }
    const all = paras.flatMap(x => x.words);
    return { pic: p.pic, paras, title: paras.every(x => x.head), start: all[0].t, end: all[all.length - 1].e };
  });
}

// when each page turns: in the pause between its last word and the next page's first, as long as the pause allows
function turns(pages) {
  return pages.slice(0, -1).map((p, k) => {
    const next = pages[k + 1].start, gap = next - p.end;
    const d = Math.max(MIN_TURN, Math.min(TURN, gap - 0.1));
    return { s: Math.max(p.end, next - d - 0.05), d };
  });
}

/* ---------- in the page ---------- */
// Builds the book and defines window.__step(audioTime, videoTime) and window.__card(...) as make.js expects.
function bookShim(data) {
  const { pages, turns, base, css } = data;
  const st = document.createElement('style'); st.textContent = css; document.head.appendChild(st);
  const $ = (tag, cls, parent) => { const e = document.createElement(tag); if (cls) e.className = cls; if (parent) parent.appendChild(e); return e; };
  const book = $('div', 'bk', document.body);
  const left = $('div', 'pg left', book), right = $('div', 'pg right', book);
  const leftImg = $('img', '', left);
  const text = $('div', 'tx', right), num = $('div', 'num', right);
  const lift = $('div', 'lift', right);            // the shadow the turning page casts on the page under it
  const leaf = $('div', 'leaf', book);
  const front = $('div', 'face front', leaf), back = $('div', 'face back', leaf);
  const ftext = $('div', 'tx', front), fnum = $('div', 'num', front), shade = $('div', 'shade', front);
  const backImg = $('img', '', back);
  // the closing at the end: the left-hand side swings over onto the right, showing the cloth cover
  const closer = $('div', 'leaf closer', book);
  const inside = $('div', 'face cin', closer), outside = $('div', 'face cout', closer);
  outside.style.cssText = data.cloth;
  const insideImg = $('img', '', inside);
  outside.innerHTML = `<div class="crule"></div><div class="crule2"></div><div class="ribbon"></div><div class="ctitle">${data.titleHtml || ''}</div>`;
  window.__closeAt = Infinity; window.__openAt = -Infinity;
  const src = p => p ? base + p : '';
  // the words of page k into a text box; returns the word elements. The type shrinks until the page holds them.
  function fill(box, k) {
    box.textContent = ''; box.style.fontSize = ''; box.classList.toggle('title', !!pages[k].title);
    const verse = pages[k].paras.some(x => x.words.some(w => w.br));
    box.classList.toggle('verse', verse);
    const els = [];
    for (const para of pages[k].paras) {
      const p = $('p', para.head ? 'hd' : '', box);
      let ln = verse ? $('span', 'ln', p) : p;          // a poem's lines are their own boxes, so a long one wraps indented
      para.words.forEach((w, j) => { const s = $('span', 'w', ln); s.textContent = w.w; els.push(s);
        if (w.br && verse) { if (j < para.words.length - 1) ln = $('span', 'ln', p); } else ln.appendChild(document.createTextNode(' ')); });
    }
    let size = pages[k].title ? 82 : verse ? 50 : 58;
    box.style.fontSize = size + 'px';
    while (box.scrollHeight > box.clientHeight + 1 && size > 30) { size -= 2; box.style.fontSize = size + 'px'; }
    return els;
  }
  const flat = k => pages[k].paras.flatMap(x => x.words);
  let shown = -1, words = [], leafFor = -1, leafWords = [];
  // ink and marker for page k's words at audio time a
  function paint(els, ws, a, done) {
    let cur = -1;
    for (let i = 0; i < ws.length; i++) if (ws[i].t <= a) cur = i;
    if (cur === ws.length - 1 && a > ws[cur].e + 0.5) cur = -1;       // the marker leaves the last word once it is said
    ws.forEach((w, i) => {
      const ink = done ? 1 : w.t <= a ? Math.min(1, (a - w.t) / 0.25) : 0;
      const e = els[i];
      e.style.color = `rgba(43,33,24,${(0.2 + 0.8 * ink).toFixed(3)})`;
      let size = 0, alpha = 1;
      if (!done && i === cur) size = Math.min(1, (a - w.t) / 0.3);
      else if (!done && i === cur - 1 && a - ws[cur].t < 0.15) { size = 1; alpha = 1 - (a - ws[cur].t) / 0.15; }
      e.style.backgroundSize = `${(size * 100).toFixed(1)}% 100%`;
      e.style.setProperty('--hl', alpha.toFixed(3));
    });
  }
  const ease = p => p < 0.5 ? 4 * p * p * p : 1 - (-2 * p + 2) ** 3 / 2;
  window.__step = async (a, now) => {
    // the page showing, and the turn under way if any
    let k = 0, turn = -1, p = 0;
    for (let j = 0; j < turns.length; j++) {
      if (a >= turns[j].s + turns[j].d) k = j + 1;
      else if (a >= turns[j].s) { turn = j; k = j; p = (a - turns[j].s) / turns[j].d; break; }
      else break;
    }
    const under = turn >= 0 ? k + 1 : k;            // the right-hand page under the leaf is already the next one
    if (shown !== under) {
      shown = under; words = fill(text, under); num.textContent = `${under + 1}`;
    }
    const want = src(pages[k].pic);
    if (leftImg.getAttribute('src') !== want) { if (want) leftImg.setAttribute('src', want); else leftImg.removeAttribute('src'); }
    leftImg.style.visibility = want ? 'visible' : 'hidden';
    paint(words, flat(under), a, false);
    if (turn >= 0) {
      if (leafFor !== turn) {
        leafFor = turn; leafWords = fill(ftext, turn); fnum.textContent = `${turn + 1}`;
        const b = src(pages[turn + 1].pic);
        if (b) backImg.setAttribute('src', b); else backImg.removeAttribute('src');
        backImg.style.visibility = b ? 'visible' : 'hidden';
        paint(leafWords, flat(turn), a, true);
      }
      const q = ease(Math.min(1, p));
      leaf.style.display = 'block';
      leaf.style.transform = `rotateY(${(-180 * q).toFixed(2)}deg)`;
      shade.style.opacity = (0.22 * Math.sin(Math.PI * q)).toFixed(3);
      lift.style.opacity = (0.35 * Math.sin(Math.PI * q)).toFixed(3);
    } else { leaf.style.display = 'none'; lift.style.opacity = 0; }
    // the cover: at the start the closed book opens, the cover swinging over to the left onto the first picture; at the end
    // it closes again, the left side swinging back over the spine. open = 0 is shut (the cover on the right), 1 is open.
    const t = now ?? 0, cp = t - window.__closeAt, op = t - window.__openAt;
    let open = null;
    if (cp >= 0) open = 1 - ease(Math.min(1, cp / data.close));
    else if (op < data.close) open = op <= 0 ? 0 : ease(op / data.close);
    if (open !== null) {
      if (insideImg.getAttribute('src') !== leftImg.getAttribute('src') && leftImg.getAttribute('src')) insideImg.setAttribute('src', leftImg.getAttribute('src'));
      closer.style.display = 'block';
      closer.style.transform = `rotateY(${(-180 * open).toFixed(2)}deg)`;
      inside.style.visibility = open >= 0.5 ? 'visible' : 'hidden'; outside.style.visibility = open >= 0.5 ? 'hidden' : 'visible';
      if (cp >= 0) paint(words, flat(under), Infinity, true);
      left.style.visibility = 'hidden'; leftImg.style.visibility = 'hidden';
      lift.style.opacity = (0.35 * Math.sin(Math.PI * open)).toFixed(3);
      book.classList.toggle('closing', open < 0.5);     // the left half of the board shows only while pages lie on it
    } else { closer.style.display = 'none'; left.style.visibility = 'visible'; book.classList.remove('closing'); }
    await Promise.all([...document.images].map(i => !i.getAttribute('src') || i.complete ? 0 : i.decode().catch(() => {})));
    // a picture fills its page, but grows to at most 1.8 times its own size so a small one stays sharp
    for (const i of [leftImg, backImg, insideImg]) if (i.naturalWidth && i.dataset.sized !== i.src) {
      const k = Math.min(700 / i.naturalWidth, 820 / i.naturalHeight, 1.8);
      i.style.width = Math.round(i.naturalWidth * k) + 'px'; i.dataset.sized = i.src;
    }
  };
  window.__card = (html, cls, opacity, zoom) => {
    let c = document.getElementById('vcard');
    if (!c) { c = document.createElement('div'); c.id = 'vcard'; c.className = 'kids'; document.body.appendChild(c); }
    if (html != null && c.dataset.key !== cls + html.length) { c.innerHTML = html; c.dataset.key = cls + html.length; }
    c.className = 'kids ' + (cls || ''); c.hidden = opacity <= 0; c.style.opacity = opacity;
    const img = c.querySelector('.vpic img'); if (img) img.style.transform = `scale(${zoom || 1})`;
  };
}

const BOOK_CSS = `
html,body{margin:0;width:${W}px;height:${H}px;overflow:hidden}
body{background:radial-gradient(ellipse at 50% 38%,#4c3626 0%,#1c130c 75%)}
.bk{position:absolute;left:60px;top:36px;width:1800px;height:1008px;perspective:4800px;transform-style:preserve-3d}
.bk::before{content:"";position:absolute;left:-8px;top:-5px;right:-8px;bottom:-9px;background:#2a1c12;border-radius:10px;
  box-shadow:0 50px 100px rgba(0,0,0,.55);transform:translateZ(-1px)}
.pg,.face{position:absolute;top:0;width:900px;height:1008px;box-sizing:border-box;background:#f8f1e1;overflow:hidden}
.left{left:0;box-shadow:inset -52px 0 60px -40px rgba(60,40,20,.45);display:flex;align-items:center;justify-content:center}
.right,.front{left:900px;box-shadow:inset 52px 0 60px -40px rgba(60,40,20,.45)}
.left img,.back img{max-width:700px;max-height:820px;height:auto;object-fit:contain;mix-blend-mode:multiply}
.tx.verse{left:64px;right:52px;display:flex;flex-direction:column;justify-content:center;padding-bottom:40px}
.tx.verse p{word-spacing:.18em;margin-bottom:.7em;line-height:1.35}
.tx.verse .ln{display:block;padding-left:1.4em;text-indent:-1.4em}
.tx{position:absolute;left:104px;right:92px;top:100px;bottom:130px;font-family:'EB Garamond',Georgia,serif;line-height:1.5;color:#2b2118}
.tx p{margin:0 0 .45em;word-spacing:.3em}
.tx.title{display:flex;flex-direction:column;justify-content:center;padding-bottom:60px}
.tx p.hd{text-align:center;font-variant:small-caps;letter-spacing:.06em;font-weight:500;margin:.8em 0 1em}
.w{padding:0 .04em;border-radius:3px;background-repeat:no-repeat;background-position:0 0;
  background-image:linear-gradient(transparent 58%,rgba(255,226,122,var(--hl,1)) 58%,rgba(255,226,122,var(--hl,1)) 92%,transparent 92%)}
.num{position:absolute;bottom:36px;left:0;right:0;text-align:center;font:30px 'EB Garamond',Georgia,serif;color:#8a7a66}
.lift{position:absolute;inset:0;opacity:0;background:linear-gradient(90deg,rgba(40,25,10,.55),rgba(40,25,10,0) 60%)}
.leaf{position:absolute;left:900px;top:0;width:900px;height:1008px;transform-origin:0 50%;transform-style:preserve-3d;display:none}
.face{left:0;backface-visibility:hidden;-webkit-backface-visibility:hidden}
.front{left:0}
.back{transform:rotateY(180deg);box-shadow:inset -52px 0 60px -40px rgba(60,40,20,.45);display:flex;align-items:center;justify-content:center}
.shade{position:absolute;inset:0;background:#000;opacity:0}
.closer{z-index:5}
.bk.closing::before{left:892px}
.cin{transform:rotateY(180deg);box-shadow:inset -52px 0 60px -40px rgba(60,40,20,.45);display:flex;align-items:center;justify-content:center}
.cin img{max-width:700px;max-height:820px;height:auto;object-fit:contain;mix-blend-mode:multiply}
.cout{border-radius:0 10px 10px 0;box-shadow:inset 18px 0 22px -10px rgba(0,0,0,.45)}
.cout .crule{position:absolute;inset:30px;border:3px solid rgba(230,198,126,.75);border-radius:6px}
.cout .crule2{position:absolute;inset:44px;border:1.5px solid rgba(230,198,126,.45);border-radius:4px}
.bk .cout .ribbon{left:auto;right:90px;top:-6px}
.cout .ctitle{position:absolute;inset:0;display:flex;align-items:center;justify-content:center;text-align:center;
  font:500 96px/1.02 'EB Garamond',Georgia,serif;color:#e6c67e;text-shadow:0 2px 0 rgba(0,0,0,.45)}
#vcard{--kbg:#f8f1e1}`;

/* ---------- the title card, styled like a cloth-bound book: green cloth, gold foil, a red ribbon bookmark ---------- */
const esc = t => String(t ?? '').replace(/[&<>"]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
function endCoverHtml(d) {
  return `${d.pic ? `<div class="vpic"><img src="${esc(d.pic)}" alt=""></div>` : ''}
    <div class="crule"></div><div class="crule2"></div>
    <div class="ribbon"></div>
    <div class="ctx endtx"><h1>${esc(d.heading)}</h1>
      <div class="corn">❦</div>
      ${d.same ? `<p class="cby">Words and pictures by ${esc(d.author)}</p>` : `<p class="cby">by ${esc(d.author)}</p>`}
      ${d.pictures && !d.same ? `<p class="csm">Pictures by ${esc(d.pictures)}</p>` : ''}
      <p class="csm">Read by ${esc(d.reader)}</p>
      <p class="cnote">Recorded for LibriVox, librivox.org. Thank you, volunteers!</p>
      ${d.extra ? `<p class="cnote">${esc(d.extra)}</p>` : ''}
      <p class="cnote">${esc(d.pd)}</p>
      <p class="cnote">Read along at hartj77-blip.github.io/Read-and-Listen</p></div>`;
}
function coverHtml(d) {
  const title = esc(d.title).replace(/^(The Tale of|The Story of|The) (.+)$/i, (m, a, b) => `${a}<br>${b}`);
  return `${d.pic ? `<div class="vpic"><img src="${esc(d.pic)}" alt=""></div>` : ''}
    <div class="crule"></div><div class="crule2"></div>
    <div class="ribbon"></div>
    <div class="ctx">${d.chapter ? `<p class="cch">Chapter ${d.n}</p>` : ''}
      <h1>${d.chapter ? esc(d.chapter) : title}</h1>
      ${d.chapter ? `<p class="cfrom">from ${esc(d.title)}</p>` : ''}
      <div class="corn">❦</div>
      <p class="cby">${esc(d.author)}</p>
      ${d.illustrator && !d.same ? `<p class="csm">Pictures by ${esc(d.illustrator)}</p>` : ''}
      ${d.reader ? `<p class="csm">Read by ${esc(d.reader)}</p>` : ''}</div>`;
}
const CLOTH = 'background-color:#2f5a45;background-image:repeating-linear-gradient(0deg,rgba(255,255,255,.035) 0 1px,transparent 1px 3px),' +
  'repeating-linear-gradient(90deg,rgba(0,0,0,.07) 0 1px,transparent 1px 3px)';
const COVER_CSS = `
#vcard.cover{display:block;padding:0;${CLOTH};color:#e6c67e;font-family:'EB Garamond',Georgia,serif;text-align:center}
#vcard.cover::after{content:"";position:absolute;inset:0;pointer-events:none;background:radial-gradient(ellipse at 40% 45%,rgba(255,255,255,.06),rgba(0,0,0,.3) 100%)}
#vcard.cover .vpic{position:absolute;left:110px;top:180px;width:800px;height:720px;max-width:none;max-height:none;overflow:hidden;display:block;-webkit-mask-image:linear-gradient(90deg,transparent,#000 9%,#000 91%,transparent),linear-gradient(transparent,#000 9%,#000 91%,transparent);-webkit-mask-composite:source-in;mask-image:linear-gradient(90deg,transparent,#000 9%,#000 91%,transparent),linear-gradient(transparent,#000 9%,#000 91%,transparent);mask-composite:intersect}
#vcard.cover .vpic img{width:100%;height:100%;max-width:none;object-fit:contain;border-radius:0;box-shadow:none;transform-origin:50% 50%}
#vcard.cover .crule{position:absolute;inset:44px;border:3px solid rgba(230,198,126,.75);border-radius:6px;z-index:1}
#vcard.cover .crule2{position:absolute;inset:60px;border:1.5px solid rgba(230,198,126,.45);border-radius:4px;z-index:1}
#vcard.cover .ctx{position:absolute;left:900px;top:0;bottom:0;width:900px;display:flex;flex-direction:column;justify-content:center;z-index:2}
#vcard.cover h1{font:500 150px/1.0 'EB Garamond',Georgia,serif;margin:0;color:#e6c67e}
#vcard.cover h1,#vcard.cover p,#vcard.cover .corn{text-shadow:0 2px 0 rgba(0,0,0,.45),0 -1px 0 rgba(255,240,200,.25)}
#vcard.cover .corn{font:42px Georgia,serif;margin:38px 0 30px;letter-spacing:.8em;padding-left:.8em}
#vcard.cover p{margin:0;color:#e6c67e}
#vcard.cover .cby{font:italic 68px 'EB Garamond',Georgia,serif}
#vcard.cover .csm{font:38px 'EB Garamond',Georgia,serif;letter-spacing:.2em;text-transform:uppercase;margin-top:16px;opacity:.88}
#vcard.cover .cch{font:34px 'EB Garamond',Georgia,serif;letter-spacing:.3em;text-transform:uppercase;margin-bottom:18px}
#vcard.cover .cfrom{font:italic 40px 'EB Garamond',Georgia,serif;margin-top:20px}
/* a red cloth ribbon hanging from the top edge, with a forked end */
#vcard.cover .ribbon,.cout .ribbon{position:absolute;left:1772px;top:-10px;width:58px;height:330px;z-index:3;
  background-color:#a8202b;background-image:repeating-linear-gradient(90deg,rgba(0,0,0,.12) 0 1px,transparent 1px 3px),
  linear-gradient(90deg,rgba(0,0,0,.25),rgba(255,255,255,.1) 35%,rgba(0,0,0,.05) 60%,rgba(0,0,0,.3));
  clip-path:polygon(0 0,100% 0,100% 100%,50% 88%,0 100%);filter:drop-shadow(4px 6px 6px rgba(0,0,0,.45))}
#vcard.cover .endtx .cby{font-size:48px}
#vcard.cover .cnote{font:26px 'EB Garamond',Georgia,serif;color:#cdb57a;margin-top:10px;text-shadow:none}
#vcard.cover .cnote:first-of-type{margin-top:0}
#vcard.cover.end{display:flex}
#vcard.cover.end h1{font-size:120px}
#vcard.cover.end dt{color:#cdb57a}#vcard.cover.end dd{color:#e6c67e}
#vcard.cover.end .vdim{color:#cdb57a}`;

async function openBook(browser, base, B, o, cardCss) {
  const page = await browser.newPage({ viewport: { width: W, height: H }, deviceScaleFactor: 1 });
  page.on('pageerror', e => console.log('[video] page error:', e.message));
  await page.goto(base + '__blank');
  await page.setContent(`<!DOCTYPE html><html lang="${B.book.lang || 'en'}"><head><meta charset="utf-8"><base href="${base}">
    <link rel="stylesheet" href="https://fonts.googleapis.com/css2?family=EB+Garamond:wght@400;500;700&family=Andika:wght@400;700&display=swap">
    </head><body></body></html>`, { waitUntil: 'networkidle' });
  const pages = bookPages(B);
  const dir = `books/${encodeURIComponent(B.book.id)}/`;
  const titleHtml = esc(B.book.title).replace(/^(The Tale of|The Story of|The) (.+)$/i, (m, a, b) => `${a}<br>${b}`);
  await page.evaluate(bookShim, { pages, turns: turns(pages), base: dir, css: BOOK_CSS + cardCss + COVER_CSS, titleHtml, cloth: CLOTH, close: CLOSE });
  // every picture and typeface ready before the first frame, so nothing pops in late
  await page.evaluate(async srcs => {
    await Promise.all(['400 40px "EB Garamond"', '500 40px "EB Garamond"', '400 40px Andika', '700 40px Andika'].map(f => document.fonts.load(f).catch(() => {})));
    await Promise.all(srcs.map(s => { const i = new Image(); i.src = s; return i.decode().catch(() => {}); }));
    await document.fonts.ready;
  }, [...new Set([B.cover, ...pages.map(p => p.pic)].filter(Boolean))].map(s => dir + s));
  return page;
}

module.exports = { bookPages, turns, openBook, coverHtml, endCoverHtml, CLOSE };

'use strict';
/* Lists the word effects the kids' books get, to check a change to the word lists or the context rules.
     node tests/effects-audit.js              every effect, one line each: effect, book, the words around it
     node tests/effects-audit.js <git-ref>    only what changed since that commit (e.g. main): "-" lost, "+" new
   Read the list, and add the sentences you checked to tests/effects.txt. */
const fs = require('fs'), path = require('path'), os = require('os'), { execFileSync } = require('child_process');
const { loadKids } = require('./load-kids.js');
const SITE = path.join(__dirname, '..', 'site');

function hits(kids) {
  const out = new Map();
  for (const { id, age } of JSON.parse(fs.readFileSync(path.join(SITE, 'books', 'kids.json'), 'utf8'))) {
    let book; try { book = JSON.parse(fs.readFileSync(path.join(SITE, 'books', id, 'book.json'), 'utf8')); } catch (e) { continue; }
    book.cues.forEach((c, ci) => {
      if (c[2] === 1) return;                                   // headings never move
      const ws = c[3].split(' ');
      ws.forEach((w, j) => {
        const m = kids.effectAt(ws, j);
        if (!m || /^(size|plain):/.test(m) && age === '8-12') return;
        out.set(`${id}:${ci}:${j}`, `${m}\t${id}\t${ws.slice(Math.max(0, j - 7), j).join(' ')} [[${w}]] ${ws.slice(j + 1, j + 7).join(' ')}`);
      });
    });
  }
  return out;
}

const now = hits(loadKids()), ref = process.argv[2];
if (!ref) { for (const l of now.values()) console.log(l); console.error(`${now.size} effects`); }
else {
  const tmp = path.join(fs.mkdtempSync(path.join(os.tmpdir(), 'effects-')), 'kids.js');
  fs.writeFileSync(tmp, execFileSync('git', ['show', `${ref}:site/kids.js`], { cwd: SITE, maxBuffer: 1 << 26 }));
  const then = hits(loadKids(tmp)); let lost = 0, added = 0;
  for (const [k, l] of then) if (!now.has(k)) { console.log('- ' + l); lost++; } else if (now.get(k).split('\t')[0] !== l.split('\t')[0]) console.log(`~ ${l.split('\t')[0]} -> ${now.get(k)}`);
  for (const [k, l] of now) if (!then.has(k)) { console.log('+ ' + l); added++; }
  console.error(`${then.size} effects at ${ref}, ${now.size} now: ${lost} lost, ${added} new`);
}

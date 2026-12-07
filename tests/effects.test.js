'use strict';
/* Checks the kids-mode word effects against sentences labelled by hand (tests/effects.txt).
   Run: node --test */
const test = require('node:test'), assert = require('node:assert'), fs = require('fs'), path = require('path');
const { loadKids } = require('./load-kids.js');

const cases = fs.readFileSync(path.join(__dirname, 'effects.txt'), 'utf8').split('\n')
  .map((l, n) => ({ l, n: n + 1 })).filter(c => c.l.trim() && !c.l.startsWith('#'))
  .map(({ l, n }) => {
    const [want, text] = l.split('\t'), ws = text.split(' '), j = ws.findIndex(w => w.startsWith('[['));
    ws[j] = ws[j].slice(2, -2);
    return { n, want: want === '-' ? null : want, ws, j, text };
  });

test('word effects follow the words around them', () => {
  const kids = loadKids(), wrong = [];
  for (const c of cases) {
    const got = kids.effectAt(c.ws, c.j);
    if (got !== c.want) wrong.push(`effects.txt:${c.n}  want ${c.want || '-'}, got ${got || '-'}:  ${c.text}`);
  }
  assert.ok(cases.length > 300, 'the labelled sentences are missing');
  assert.strictEqual(wrong.length, 0, `${wrong.length} of ${cases.length} wrong\n` + wrong.join('\n'));
});

test('single words keep their effect', () => {
  const kids = loadKids();
  for (const [w, m] of [['jumped', 'bounce'], ['BANG', 'loud'], ['whispered', 'quiet'], ['tiny', 'shrink'], ['hopped', 'bounce'], ['hoped', null], ['scr-r-ritch', 'scratch']])
    assert.strictEqual(kids.moveOf(w), m, w);
});

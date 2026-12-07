'use strict';
/* Writes site/kids-glyphs.js: the outlines of a-z and A-Z from Titan One (SIL Open Font License), which kids mode
   bends to fill an animal's silhouette. Run after changing the typeface:  cd tools && npm install && npm run glyphs */
const fs = require('fs'), path = require('path'), opentype = require('opentype.js');
const file = require.resolve('@fontsource/titan-one/files/titan-one-latin-400-normal.woff');
const buf = fs.readFileSync(file), font = opentype.parse(buf.buffer.slice(buf.byteOffset, buf.byteOffset + buf.byteLength));
const r = n => Math.round(n), out = {};
for (const ch of 'abcdefghijklmnopqrstuvwxyzABCDEFGHIJKLMNOPQRSTUVWXYZ') {
  const g = font.charToGlyph(ch), p = g.getPath(0, 0, font.unitsPerEm), b = p.getBoundingBox();
  // y grows downwards here, as on the screen
  const d = p.commands.map(c => c.type === 'Z' ? 'Z' : c.type + [c.x1, c.y1, c.x2, c.y2, c.x, c.y].filter(v => v !== undefined).map(r).join(' ')).join('');
  out[ch] = [r(g.advanceWidth), r(b.x1), r(b.y1), r(b.x2), r(b.y2), d];
}
const js = `/* Letter outlines for the kids-mode animal shapes: Titan One by Rodrigo Fuenzalida, SIL Open Font License 1.1.
   Made by tools/glyphs.js; each letter is [advance, left, top, right, bottom, outline]. */
const KGLYPHS = ${JSON.stringify(out)};\n`;
fs.writeFileSync(path.join(__dirname, '..', 'site', 'kids-glyphs.js'), js);
console.log(`${Object.keys(out).length} letters, ${js.length} bytes`);

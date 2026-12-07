'use strict';
/* Holiday scenes for the videos: falling snow, Hanukkah candles that light one by one, and Christmas fir boughs with ornaments and lights, drawn in code (nothing to
   license), and a real fire in a real fireplace, from public-domain film (FOOTAGE below). The page and its words sit on a calm paper panel in front, so reading stays easy.

   drawScene(ctx, w, h, t, o) paints one frame at video time t (seconds). It is a pure function of t, so every
   frame is the same on every run and the scene follows the video clock like everything else.
   o: { scene: 'snow' | 'candles' | 'boughs', lit: 0..9 candles lit (candles only), ground: true/false }
   It is passed into the page as source text, so it must not use anything from outside its own body. */

function drawScene(ctx, w, h, t, o) {
  // a small fixed random sequence: the same flakes, sparks and stars every frame and every run
  const rnd = seed => () => { seed = (seed * 1664525 + 1013904223) >>> 0; return seed / 4294967296; };
  const wave = (x, k) => Math.sin(x * 1.7 + k) * 0.5 + Math.sin(x * 2.9 + k * 1.3) * 0.3 + Math.sin(x * 5.3 + k * 0.7) * 0.2;
  const s = h / 1080;     // everything is laid out for 1080 lines and scaled
  ctx.save();
  ctx.clearRect(0, 0, w, h);

  if (o.scene === 'snow') {
    const sky = ctx.createLinearGradient(0, 0, 0, h);
    sky.addColorStop(0, '#0f1d38'); sky.addColorStop(0.65, '#2a4569'); sky.addColorStop(1, '#4d6a8c');
    ctx.fillStyle = sky; ctx.fillRect(0, 0, w, h);
    // snow lying on the ground
    if (o.ground !== false) {
      ctx.fillStyle = '#e9f0f7';
      ctx.beginPath(); ctx.moveTo(0, h);
      for (let x = 0; x <= w; x += 20) ctx.lineTo(x, h - 70 * s - 26 * s * Math.sin(x / w * 5.1 + 0.6) - 14 * s * Math.sin(x / w * 13.7));
      ctx.lineTo(w, h); ctx.fill();
    }
    // three layers of flakes: far ones small and slow, near ones big and quicker, each drifting side to side
    const r = rnd(7);
    for (const [n, size, speed, alpha] of [[220, 2.2, 38, 0.55], [140, 3.6, 62, 0.75], [60, 5.6, 95, 0.95]]) {
      ctx.fillStyle = `rgba(255,255,255,${alpha})`;
      for (let i = 0; i < n; i++) {
        const x0 = r() * w, y0 = r() * (h + 40), ph = r() * 6.28, sw = (10 + r() * 30) * s, sz = size * (0.7 + r() * 0.6) * s;
        const y = (y0 + speed * s * t) % (h + 40) - 20, x = x0 + sw * Math.sin(t * 0.6 + ph) + 12 * s * t % w;
        ctx.beginPath(); ctx.arc(((x % w) + w) % w, y, sz, 0, 6.2832); ctx.fill();
      }
    }
  }

  else if (o.scene === 'candles') {
    // a night sky with faint stars, and a menorah along the bottom: the helper candle (shamash) in the middle,
    // raised, and eight candles that light one after another, left to right, as the story goes on
    const sky = ctx.createLinearGradient(0, 0, 0, h);
    sky.addColorStop(0, '#0d1633'); sky.addColorStop(1, '#23305a');
    ctx.fillStyle = sky; ctx.fillRect(0, 0, w, h);
    const r = rnd(5);
    for (let i = 0; i < 140; i++) {
      const x = r() * w, y = r() * h * 0.8, tw = 0.45 + 0.35 * Math.sin(t * (0.6 + r()) + i);
      ctx.fillStyle = `rgba(255,255,255,${tw * 0.6})`; ctx.fillRect(x, y, 2 * s, 2 * s);
    }
    // the menorah, about 280 lines tall so it fits under the panel: a foot, a stem, four pairs of curved arms
    // meeting a straight bar that holds the eight candles, and the shamash raised above the middle
    const cx = w / 2, base = h - 26 * s, top = base - 130 * s, gold = '#d9b25a', step = 78 * s;
    ctx.strokeStyle = gold; ctx.fillStyle = gold; ctx.lineWidth = 9 * s; ctx.lineCap = 'round';
    ctx.beginPath(); ctx.moveTo(cx, base); ctx.lineTo(cx, top - 40 * s); ctx.stroke();
    ctx.beginPath(); ctx.roundRect(cx - 80 * s, base - 8 * s, 160 * s, 16 * s, 8 * s); ctx.fill();
    for (let k = 1; k <= 4; k++) { ctx.beginPath(); ctx.ellipse(cx, top, k * step, 112 * s * k / 4, 0, 0, Math.PI); ctx.stroke(); }
    ctx.beginPath(); ctx.moveTo(cx - 4 * step, top); ctx.lineTo(cx + 4 * step, top); ctx.stroke();
    const spots = [-4, -3, -2, -1, 1, 2, 3, 4].map(k => ({ x: cx + k * step, y: top, shamash: false }));
    spots.splice(4, 0, { x: cx, y: top - 40 * s, shamash: true });
    let n = 0;
    for (const p of spots) {
      const lit = p.shamash ? o.lit >= 1 : (++n) + 1 <= o.lit;
      ctx.fillStyle = gold; ctx.fillRect(p.x - 18 * s, p.y - 10 * s, 36 * s, 12 * s);                         // cup
      ctx.fillStyle = '#e8eef8'; ctx.fillRect(p.x - 8 * s, p.y - 74 * s, 16 * s, 64 * s);                     // candle
      ctx.fillStyle = 'rgba(80,110,170,.45)'; ctx.fillRect(p.x + 2 * s, p.y - 74 * s, 6 * s, 64 * s);
      ctx.strokeStyle = '#333'; ctx.lineWidth = 2 * s; ctx.beginPath(); ctx.moveTo(p.x, p.y - 74 * s); ctx.lineTo(p.x, p.y - 82 * s); ctx.stroke();
      if (!lit) continue;
      const f = 1 + 0.12 * wave(t * 3.7 + p.x, p.x), lean = 3 * s * wave(t * 2.3, p.x * 0.01), fy = p.y - 98 * s;
      const halo = ctx.createRadialGradient(p.x, fy, 2 * s, p.x, fy, 60 * s * f);
      halo.addColorStop(0, 'rgba(255,200,110,.45)'); halo.addColorStop(1, 'rgba(255,200,110,0)');
      ctx.fillStyle = halo; ctx.beginPath(); ctx.arc(p.x, fy, 60 * s * f, 0, 6.2832); ctx.fill();
      const fl = ctx.createLinearGradient(0, p.y - 80 * s, 0, p.y - 118 * s * f);
      fl.addColorStop(0, '#fff6c8'); fl.addColorStop(0.5, '#ffc14d'); fl.addColorStop(1, 'rgba(255,120,30,.2)');
      ctx.fillStyle = fl; ctx.beginPath(); ctx.moveTo(p.x - 8 * s, p.y - 88 * s);
      ctx.quadraticCurveTo(p.x - 8 * s, p.y - 102 * s, p.x + lean, p.y - 118 * s * f);
      ctx.quadraticCurveTo(p.x + 8 * s, p.y - 102 * s, p.x + 8 * s, p.y - 88 * s);
      ctx.arc(p.x, p.y - 88 * s, 8 * s, 0, Math.PI); ctx.fill();
    }
  }

  else if (o.scene === 'boughs') {
    // Christmas: fir boughs along the top and down both sides, hung with glass ornaments and a few lights. The
    // boughs and ornaments are painted once (they don't move) and kept with the canvas; only the lights twinkle.
    let C = ctx.canvas.__boughs;
    if (!C || C.w !== w || C.h !== h) {
      const cv = new OffscreenCanvas(w, h), g = cv.getContext('2d'), r = rnd(23);
      const bg = g.createLinearGradient(0, 0, 0, h); bg.addColorStop(0, '#2a211d'); bg.addColorStop(1, '#3b2f28');
      g.fillStyle = bg; g.fillRect(0, 0, w, h);
      g.lineCap = 'round';
      // one bough: a tapering stem that droops a little, side twigs that get shorter towards the tip, and short
      // needles angled forward along every stem and twig, darker at the back, lighter and fresher at the tips
      const needles = (x, y, a, len, shade, n0) => {
        const pal = [['#123620', '#174128', '#1b4a2c'], ['#1e5230', '#245e37', '#2c6b3f'], ['#2f7343', '#3a8250', '#4f9a5c']][shade];
        let px = x, py = y, ang = a;
        for (let k = 0, i = n0; k < len; k += 3.2 * s, i++) {
          const u = k / len, nl = (15 - 5 * u) * s * (0.85 + r() * 0.3);
          px += Math.cos(ang) * 3.2 * s; py += Math.sin(ang) * 3.2 * s; ang += 0.004 * Math.cos(a);   // a little droop
          for (const side of [-1, 1]) {
            const na = ang + side * (0.62 + r() * 0.25);
            g.strokeStyle = u > 0.82 && r() < 0.6 ? '#6aa15a' : pal[(r() * 3) | 0]; g.lineWidth = (1.5 + r() * 0.8) * s;
            g.beginPath(); g.moveTo(px, py); g.lineTo(px + Math.cos(na) * nl, py + Math.sin(na) * nl); g.stroke();
          }
        }
        return [px, py, ang];
      };
      const bough = (x, y, a, len, shade) => {
        g.strokeStyle = '#4b3424'; g.lineWidth = 4 * s; g.beginPath(); g.moveTo(x, y);
        g.lineTo(x + Math.cos(a) * len, y + Math.sin(a) * len); g.stroke();
        for (let k = 22 * s, side = 1; k < len * 0.92; k += (18 + r() * 10) * s, side = -side) {
          const u = k / len, tl = Math.min(95 * s, len * (0.42 * (1 - u) + 0.12)) * (0.8 + r() * 0.4);
          needles(x + Math.cos(a) * k, y + Math.sin(a) * k, a + side * (0.7 + r() * 0.3), tl, shade, 0);
        }
        needles(x, y, a, len, shade, 0);
      };
      const top = [], sides = [];
      for (let x = -60 * s; x < w + 60 * s; x += 92 * s) top.push(x);
      for (let y = 40 * s; y < h + 60 * s; y += 98 * s) sides.push(y);
      const layer = (shade, k) => {
        for (const x of top) bough(x + (r() - 0.5) * 30 * s, -24 * s + k * 14 * s,
          Math.PI / 2 + (r() < 0.5 ? -1 : 1) * (0.95 + r() * 0.35), (230 - k * 40 + r() * 70) * s, shade);
        for (const y of sides) for (const [x0, base] of [[-24 * s + k * 14 * s, 0.22], [w + 24 * s - k * 14 * s, Math.PI - 0.22]])
          bough(x0, y + (r() - 0.5) * 30 * s, base + (base < 1 ? 1 : -1) * (r() - 0.45) * 0.9, (230 - k * 40 + r() * 70) * s, shade);
      };
      layer(0, 0);
      // the light string, wound through the boughs: across the top and down each side
      const wire = [];
      for (let x = 0; x <= w; x += 6 * s) wire.push([x, 62 * s + 16 * s * Math.sin(x / (130 * s))]);
      const left = [], right = [];
      for (let y = 70 * s; y <= h; y += 6 * s) { const d = 70 * s + 14 * s * Math.sin(y / (120 * s)); left.push([d, y]); right.push([w - d, y]); }
      const bulbs = [];
      for (const line of [wire, left, right]) {
        g.strokeStyle = '#16261a'; g.lineWidth = 2 * s; g.beginPath(); line.forEach(([x, y], k) => k ? g.lineTo(x, y) : g.moveTo(x, y)); g.stroke();
        let acc = 0;
        for (let k = 1; k < line.length; k++) { acc += Math.hypot(line[k][0] - line[k - 1][0], line[k][1] - line[k - 1][1]);
          if (acc > 118 * s) { acc = 0; bulbs.push(line[k]); } }
      }
      layer(1, 1); layer(2, 2);
      // glass ornaments hanging from the boughs: a cord, a gold cap, a shiny ball
      const orn = [];
      for (let x = 210 * s; x < w - 150 * s; x += 300 * s) orn.push([x + (r() - 0.5) * 60 * s, (104 + r() * 26) * s]);
      for (let y = 300 * s; y < h - 120 * s; y += 250 * s) { orn.push([(96 + r() * 20) * s, y + (r() - 0.5) * 50 * s]); orn.push([w - (96 + r() * 20) * s, y + (r() - 0.5) * 50 * s]); }
      const COL = [['#e2524f', '#a3161d', '#5e0a0e'], ['#f3d27a', '#c69a2e', '#7a5a12'], ['#7fb0e8', '#2b5ea8', '#13305e'], ['#f1f3f5', '#b9c0c7', '#6c747c']];
      orn.forEach(([x, y], i) => {
        const rad = (22 + r() * 8) * s, [hi, mid, lo] = COL[i % COL.length];
        g.strokeStyle = '#c9a54a'; g.lineWidth = 1.4 * s; g.beginPath(); g.moveTo(x, y - rad - 34 * s); g.lineTo(x, y - rad); g.stroke();
        g.fillStyle = '#c9a54a'; g.fillRect(x - 6 * s, y - rad - 5 * s, 12 * s, 8 * s);
        const gr = g.createRadialGradient(x - rad * 0.35, y - rad * 0.4, rad * 0.1, x, y, rad);
        gr.addColorStop(0, hi); gr.addColorStop(0.55, mid); gr.addColorStop(1, lo);
        g.fillStyle = gr; g.beginPath(); g.arc(x, y, rad, 0, 6.2832); g.fill();
        g.fillStyle = 'rgba(255,255,255,.75)'; g.beginPath(); g.ellipse(x - rad * 0.38, y - rad * 0.42, rad * 0.18, rad * 0.1, -0.7, 0, 6.2832); g.fill();
      });
      C = ctx.canvas.__boughs = { w, h, cv, bulbs };
    }
    ctx.drawImage(C.cv, 0, 0);
    const COLORS = ['#ffd27a', '#ff6b5a', '#ffd27a', '#7ad08a', '#ffd27a', '#8cc4ff'];
    C.bulbs.forEach(([x, y], i) => {
      const col = COLORS[i % COLORS.length], tw = 0.65 + 0.35 * Math.sin(t * (0.7 + (i * 0.37) % 0.8) + i * 2.1);
      const gl = ctx.createRadialGradient(x, y, 1, x, y, 48 * s);
      gl.addColorStop(0, col + 'aa'); gl.addColorStop(1, col + '00');
      ctx.globalAlpha = tw; ctx.fillStyle = gl; ctx.beginPath(); ctx.arc(x, y, 48 * s, 0, 6.2832); ctx.fill();
      ctx.globalAlpha = 0.6 + 0.4 * tw; ctx.fillStyle = col; ctx.beginPath(); ctx.ellipse(x, y + 7 * s, 7 * s, 11 * s, 0, 0, 6.2832); ctx.fill();
      ctx.globalAlpha = 1; ctx.fillStyle = '#2a2a2a'; ctx.fillRect(x - 4 * s, y - 6 * s, 8 * s, 6 * s);
    });
  }
  ctx.restore();
}

// how the reader's panel sits in front of each scene (top, right, bottom, left): room at the bottom for the
// menorah, and on the right for the fire
const SCENE_INSET = { snow: [56, 80, 120, 80], fireplace: [48, 740, 48, 56], candles: [48, 120, 310, 120],
                      menorah: [48, 56, 48, 820], boughs: [150, 170, 44, 170] };

// Scenes that are film or photographs rather than drawing. The clip is cut from the source once (video/cache/footage), made into
// a seamless loop (its last second fades into its first), moved right by `shift` pixels so the fire shows beside
// the panel, and laid under the reader frames by ffmpeg.
const FOOTAGE = {
  fireplace: {
    url: 'https://archive.org/download/nps-video-vafo-valley-forge-yule-log/fef1b01c-3943-466e-b2c9-65708a91eb171080p.mp4',
    page: 'https://archive.org/details/nps-video-vafo-valley-forge-yule-log',
    start: 540, length: 180, shift: 440,
    credit: 'The fire is from "Valley Forge Yule Log", a soldier hut\'s hearth filmed by the National Park Service ' +
            '(Valley Forge National Historical Park), a public-domain work of the US government.',
    card: 'Fire filmed by the National Park Service at Valley Forge',
  },
  // a photograph (image: true) stays still behind the page; x is where its left edge goes once scaled to 1080 lines
  menorah: {
    image: true,
    url: 'https://upload.wikimedia.org/wikipedia/commons/thumb/7/71/Eighth_%28and_Final%29_Night_of_Chanukah_%286584852045%29.jpg/' +
         '1920px-Eighth_%28and_Final%29_Night_of_Chanukah_%286584852045%29.jpg',
    page: 'https://commons.wikimedia.org/wiki/File:Eighth_(and_Final)_Night_of_Chanukah_(6584852045).jpg',
    x: -330, length: 10,
    credit: 'Menorah photo: "Eighth (and Final) Night of Chanukah" by slgckgc, licensed CC BY 2.0 ' +
            '(https://creativecommons.org/licenses/by/2.0/), via Wikimedia Commons.',
    card: 'Menorah photo by slgckgc (CC BY 2.0)',
  },
};

module.exports = { drawScene, SCENE_INSET, FOOTAGE, SCENES: Object.keys(SCENE_INSET) };

'use strict';
/* Holiday scenes for the videos: falling snow, Hanukkah candles that light one by one, and Christmas fir boughs with lights, drawn in code (nothing to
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
    // Christmas: fir sprays gathered at the top corners, along the top and down both sides, strung with small
    // warm-white lights. The sprays are painted once (they don't move) and kept with the canvas; only the lights
    // shimmer. A spray is a twig that curves a little, with side twigs, and smaller ones off those, all covered in
    // short needles pointing every way, so it looks full rather than flat; a soft shadow sets it off the wall.
    let C = ctx.canvas.__boughs;
    if (!C || C.w !== w || C.h !== h) {
      const r = rnd(29), cv = new OffscreenCanvas(w, h), g = cv.getContext('2d');
      const tree = new OffscreenCanvas(w, h), b = tree.getContext('2d');
      b.lineCap = 'round';
      const DARK = ['#0d2e1c', '#113823', '#16422a'], MID = ['#1c4f31', '#235c39', '#2a6841'], LIGHT = ['#3b7d4c', '#4c8f58', '#6aa56a'];
      const spots = [];
      const spray = (x, y, a, len, depth) => {
        let px = x, py = y, ang = a;
        const curl = (r() - 0.5) * 0.004 / s, droop = Math.cos(a) * 0.0016 / s;
        const kids = [];
        for (let k = 0; k < len; k += 4.2 * s) {
          const u = k / len, nx = px + Math.cos(ang) * 4.2 * s, ny = py + Math.sin(ang) * 4.2 * s;
          b.strokeStyle = '#3b2a1c'; b.lineWidth = Math.max(1, (depth ? 2 : 3.6) * (1 - u * 0.7)) * s;
          b.beginPath(); b.moveTo(px, py); b.lineTo(nx, ny); b.stroke();
          px = nx; py = ny; ang += curl + droop * Math.abs(Math.cos(ang));
          if (depth < 2 && k > 16 * s && r() < 0.24 && u < 0.85) kids.push([px, py, ang + (r() < 0.5 ? -1 : 1) * (0.55 + r() * 0.35), len * (0.5 - u * 0.35) * (0.7 + r() * 0.5), depth + 1]);
          if (depth < 2 && r() < 0.05) spots.push([px, py]);
          // needles: a ring of short ones round the twig, longer at the sides, shorter (foreshortened) in front
          const nl = (depth ? 21 : 25) * s * (1 - u * 0.4);
          for (let q = 0; q < 5; q++) {
            const side = q % 2 ? 1 : -1, spread = q < 2 ? 0.8 + r() * 0.3 : q < 4 ? 0.4 + r() * 0.25 : (r() - 0.5) * 0.6;
            const L = nl * (q < 2 ? 1 : q < 4 ? 0.75 : 0.4) * (0.75 + r() * 0.5), na = ang + side * spread;
            const pal = q < 2 ? DARK : q < 4 ? MID : LIGHT;
            b.strokeStyle = pal[(r() * 3) | 0]; b.lineWidth = (1.7 + r() * 0.8) * s;
            const ex = px + Math.cos(na) * L, ey = py + Math.sin(na) * L;
            b.beginPath(); b.moveTo(px, py); b.lineTo(ex, ey); b.stroke();
            if (r() < 0.5) { b.strokeStyle = 'rgba(170,215,160,.55)'; b.lineWidth = 1 * s;
              b.beginPath(); b.moveTo(px + (ex - px) * 0.5, py + (ey - py) * 0.5); b.lineTo(ex, ey); b.stroke(); }
          }
        }
        for (const c of kids) spray(...c);
      };
      const J = v => (r() - 0.5) * v;
      // top-left corner
      for (let k = 0; k < 6; k++) spray(-40 * s + J(40 * s), -40 * s + J(40 * s), 0.25 + k * 0.2 + J(0.15), (360 + r() * 140) * s, 0);
      // along the top, hanging sprays with gaps between
      for (let x = 520 * s; x < w - 520 * s; x += 230 * s) spray(x + J(60 * s), -50 * s, Math.PI / 2 + (r() < 0.5 ? -1 : 1) * (1.05 + r() * 0.25), (250 + r() * 90) * s, 0);
      // top-right corner
      for (let k = 0; k < 7; k++) spray(w + 40 * s + J(40 * s), -40 * s + J(40 * s), Math.PI - 0.2 - k * 0.2 + J(0.15), (380 + r() * 150) * s, 0);
      // down both sides
      for (let y = 330 * s; y < h + 80 * s; y += 175 * s) {
        spray(w + 40 * s, y + J(50 * s), Math.PI + 0.12 + J(0.35), (300 + r() * 110) * s, 0);
        spray(-40 * s, y + 60 * s + J(50 * s), 0.12 + J(0.35), (270 + r() * 100) * s, 0);
      }
      const bg = g.createLinearGradient(0, 0, 0, h); bg.addColorStop(0, '#efe7da'); bg.addColorStop(1, '#e4d9c6');
      g.fillStyle = bg; g.fillRect(0, 0, w, h);
      g.save(); g.filter = `blur(${7 * s}px) brightness(0)`; g.globalAlpha = 0.28; g.drawImage(tree, 3 * s, 7 * s); g.restore();
      g.drawImage(tree, 0, 0);
      // the lights: on the sprays, not too close together
      const bulbs = [];
      for (const p of spots) if (bulbs.every(q => Math.hypot(q[0] - p[0], q[1] - p[1]) > 95 * s)) bulbs.push(p);
      C = ctx.canvas.__boughs = { w, h, cv, bulbs };
    }
    ctx.drawImage(C.cv, 0, 0);
    C.bulbs.forEach(([x, y], i) => {
      const tw = 0.78 + 0.22 * Math.sin(t * (0.9 + (i * 0.37) % 0.9) + i * 2.3);
      const gl = ctx.createRadialGradient(x, y, 0, x, y, 44 * s);
      gl.addColorStop(0, 'rgba(255,220,130,1)'); gl.addColorStop(0.2, 'rgba(255,190,70,.6)'); gl.addColorStop(1, 'rgba(255,170,50,0)');
      ctx.globalAlpha = tw; ctx.fillStyle = gl; ctx.beginPath(); ctx.arc(x, y, 44 * s, 0, 6.2832); ctx.fill();
      ctx.globalAlpha = 1; ctx.fillStyle = '#fff8dc'; ctx.beginPath(); ctx.arc(x, y, 5.5 * s, 0, 6.2832); ctx.fill();
    });
    ctx.globalAlpha = 1;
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

'use strict';
/* Holiday scenes for the videos: falling snow, Hanukkah candles that light one by one, and Christmas fir branches with lights, drawn in code (nothing to
   license), and a real fire in a real fireplace, from public-domain film (FOOTAGE below). The page and its words sit on a calm paper panel in front, so reading stays easy.

   drawScene(ctx, w, h, t, o) paints one frame at video time t (seconds). It is a pure function of t, so every
   frame is the same on every run and the scene follows the video clock like everything else.
   o: { scene: 'snow' | 'candles' | 'garland' | 'swag' | 'corners', lit: 0..9 candles lit (candles only), ground: true/false }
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

  else if (o.scene === 'garland' || o.scene === 'swag' || o.scene === 'corners') {
    // Christmas: fir branches and a string of lights around the page. Each branch is a stem with pairs of needles,
    // shorter towards the tip; the bulbs glow and twinkle gently, each at its own pace.
    const r = rnd(11), greens = ['#1d4a2a', '#26603a', '#2f7444', '#3a8a50', '#22553a'];
    const bg = { garland: ['#16241c', '#22372a'], swag: ['#f4ead8', '#e9dcc4'], corners: ['#4a1518', '#6b2024'] }[o.scene];
    const sky = ctx.createLinearGradient(0, 0, 0, h); sky.addColorStop(0, bg[0]); sky.addColorStop(1, bg[1]);
    ctx.fillStyle = sky; ctx.fillRect(0, 0, w, h);
    const branch = (x, y, ang, len) => {
      const c = Math.cos(ang), sn = Math.sin(ang), bend = (r() - 0.5) * 0.25;
      ctx.lineCap = 'round';
      ctx.strokeStyle = '#4a3523'; ctx.lineWidth = 3 * s;
      ctx.beginPath(); ctx.moveTo(x, y); ctx.lineTo(x + c * len, y + sn * len); ctx.stroke();
      for (let k = 0; k < len; k += 5 * s) {
        const f = 1 - k / len, nl = (14 + 16 * f) * s * (0.8 + r() * 0.4), px = x + c * k, py = y + sn * k;
        for (const side of [-1, 1]) {
          const a = ang + side * (0.9 + bend) + (r() - 0.5) * 0.2;
          ctx.strokeStyle = greens[(r() * greens.length) | 0]; ctx.lineWidth = (2.2 + r()) * s;
          ctx.beginPath(); ctx.moveTo(px, py); ctx.lineTo(px + Math.cos(a) * nl, py + Math.sin(a) * nl); ctx.stroke();
        }
      }
    };
    const COLORS = ['#ff4a3d', '#ffc83d', '#3dd46a', '#4aa8ff', '#fff3d6'];
    const bulb = (x, y, i, ang) => {
      const col = COLORS[i % COLORS.length], tw = 0.6 + 0.4 * (0.5 + 0.5 * Math.sin(t * (0.8 + (i * 0.37) % 0.9) + i * 2.1));
      const g = ctx.createRadialGradient(x, y, 1, x, y, 30 * s);
      g.addColorStop(0, col + 'cc'); g.addColorStop(1, col + '00');
      ctx.globalAlpha = tw; ctx.fillStyle = g; ctx.beginPath(); ctx.arc(x, y, 30 * s, 0, 6.2832); ctx.fill();
      ctx.globalAlpha = 0.55 + 0.45 * tw; ctx.fillStyle = col;
      ctx.beginPath(); ctx.ellipse(x, y, 6 * s, 10 * s, ang, 0, 6.2832); ctx.fill();
      ctx.globalAlpha = 1; ctx.fillStyle = '#2b2b2b';
      ctx.fillRect(x - 3.5 * s - Math.sin(ang) * 0, y - 14 * s, 7 * s, 5 * s);
    };
    // a string of lights along points [x, y], the wire dipping a little between bulbs
    const lights = (pts, every) => {
      ctx.strokeStyle = '#1c2a1e'; ctx.lineWidth = 2.2 * s; ctx.beginPath();
      pts.forEach(([x, y], k) => k ? ctx.lineTo(x, y) : ctx.moveTo(x, y)); ctx.stroke();
      let acc = 0, n = 0;
      for (let k = 1; k < pts.length; k++) {
        const [x0, y0] = pts[k - 1], [x1, y1] = pts[k], d = Math.hypot(x1 - x0, y1 - y0); acc += d;
        if (acc >= every) { acc = 0; bulb(x1, y1 + 8 * s, n++, 0); }
      }
    };
    // points along a draped curve from (x0, y0) to (x1, y1), sagging by `sag`
    const drape = (x0, y0, x1, y1, sag, n = 40) => Array.from({ length: n + 1 }, (_, k) => { const u = k / n;
      return [x0 + (x1 - x0) * u, y0 + (y1 - y0) * u + sag * 4 * u * (1 - u)]; });
    const along = (pts, step, len, spread) => {
      for (let k = 1; k < pts.length; k++) {
        const [x0, y0] = pts[k - 1], [x1, y1] = pts[k], d = Math.hypot(x1 - x0, y1 - y0), a = Math.atan2(y1 - y0, x1 - x0);
        for (let q = 0; q < d; q += step) {
          const x = x0 + (x1 - x0) * q / d, y = y0 + (y1 - y0) * q / d;
          branch(x + (r() - 0.5) * spread, y + (r() - 0.5) * spread, a + (r() - 0.5) * 0.9 + (r() < 0.5 ? 0 : Math.PI), len * (0.7 + r() * 0.5));
        }
      }
    };
    if (o.scene === 'garland') {
      // a garland all the way round, with the lights wound through it
      const m = 34 * s, frame = [[m, m], [w - m, m], [w - m, h - m], [m, h - m], [m, m]];
      along(frame, 26 * s, 70 * s, 30 * s);
      const wave = [];
      for (let k = 1; k < frame.length; k++) {
        const [x0, y0] = frame[k - 1], [x1, y1] = frame[k], d = Math.hypot(x1 - x0, y1 - y0);
        for (let q = 0; q < d; q += 8 * s) { const u = q / d, ph = q / (60 * s);
          const nx = -(y1 - y0) / d, ny = (x1 - x0) / d, off = 12 * s * Math.sin(ph * Math.PI);
          wave.push([x0 + (x1 - x0) * u + nx * off, y0 + (y1 - y0) * u + ny * off]); }
      }
      lights(wave, 64 * s);
    } else if (o.scene === 'swag') {
      // swags of greenery draped along the top, a light in each, and a sprig in each bottom corner
      const top = 26 * s, n = 4, sw = w / n;
      for (let k = 0; k < n; k++) along(drape(k * sw, top, (k + 1) * sw, top, 90 * s, 16), 18 * s, 60 * s, 26 * s);
      for (let k = 0; k < n; k++) lights(drape(k * sw, top + 6 * s, (k + 1) * sw, top + 6 * s, 104 * s, 60), 52 * s);
      for (const [x, y, a0] of [[0, h, -1.0], [w, h, -2.1]]) for (let k = 0; k < 7; k++) branch(x, y, a0 + (k - 3) * 0.16, (150 + r() * 60) * s);
    } else {
      // branches gathered in each corner, and lights draped across the top between them
      for (const [x, y, a0] of [[0, 0, 0.78], [w, 0, 2.36], [0, h, -0.78], [w, h, -2.36]])
        for (let k = 0; k < 11; k++) branch(x, y, a0 + (k - 5) * 0.14, (200 + r() * 110) * s);
      lights(drape(150 * s, 30 * s, w / 2, 30 * s, 50 * s, 50), 56 * s);
      lights(drape(w / 2, 30 * s, w - 150 * s, 30 * s, 50 * s, 50), 56 * s);
    }
  }
  ctx.restore();
}

// how the reader's panel sits in front of each scene (top, right, bottom, left): room at the bottom for the
// menorah, and on the right for the fire
const SCENE_INSET = { snow: [56, 80, 120, 80], fireplace: [48, 740, 48, 56], candles: [48, 120, 310, 120],
                      menorah: [48, 56, 48, 820], garland: [76, 84, 76, 84], swag: [150, 70, 60, 70], corners: [120, 100, 70, 100] };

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

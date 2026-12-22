// Murmuration: starlings gather over a flooded marsh at dusk. Nobody leads. Each bird only watches the
// few beside it, and out of that comes one great shape that folds, thins and pours across the sky.
// A heron stands in the shallows and lets it all go by. When the light fails they spiral down into the
// reeds and the stars come out, twice: once above, once in the water. At dawn they leave in rings.
const TAU = Math.PI * 2, BLACK = 0xff000000;
const clamp = (v, a = 0, b = 1) => (v < a ? a : v > b ? b : v);
const smooth = (a, b, x) => { const t = clamp((x - a) / (b - a)); return t * t * (3 - 2 * t); };
const hex = (s) => [parseInt(s.slice(1, 3), 16), parseInt(s.slice(3, 5), 16), parseInt(s.slice(5, 7), 16)];
// the moments that can be picked: where each sits in the evening, and the light it is seen in
const MOMENTS = { "birds arriving": [0, 0.08], "dance at sunset": [0.17, 0.17], "dance at dusk": [0.56, 0.62], "falcon attack": [0.4, 0.46], "going to roost": [0.69, 0.715], "starry night": [0.8, 0.86], "dawn": [0.932, 0.97] };
const DITHER = new Float32Array(4096); { let a = 9871; for (let k = 0; k < 4096; k++) { a = (Math.imul(a ^ (a >>> 15), 2246822519) + 1640531527) | 0; DITHER[k] = ((a ^ (a >>> 13)) >>> 0) / 4294967296; } }
const SIN = new Float32Array(4096); for (let k = 0; k < 4096; k++) SIN[k] = Math.sin((k / 4096) * TAU);
const sn = (x) => SIN[((x * 651.8986) | 0) & 4095];
const QUAD = [32, 0x2598, 0x259d, 0x2580, 0x2596, 0x258c, 0x259e, 0x259b, 0x2597, 0x259a, 0x2590, 0x259c, 0x2584, 0x2599, 0x259f, 0x2588];

// the light: colours from the horizon up, the glow where the sun went, clouds lit from below
const LIGHT = {
  gold: { sky: ["#a8683f", "#8a4f45", "#4a3a55", "#232a48", "#0f142c"], glow: "#f59a48", gk: 0.72, cloud: "#b56a50", land: "#1a131c", star: 0.05 },
  dusk: { sky: ["#8a4436", "#623642", "#2f2947", "#161b38", "#0a0e20"], glow: "#ec6a34", gk: 0.56, cloud: "#8c4048", land: "#100d16", star: 0.4 },
  night: { sky: ["#202a47", "#17203c", "#0e152e", "#080d20", "#050714"], glow: "#36446e", gk: 0.3, cloud: "#151c38", land: "#06080e", star: 1 },
  dawn: { sky: ["#a87a70", "#7a6878", "#434d6e", "#202d50", "#0f1832"], glow: "#f7b48c", gk: 0.55, cloud: "#b88684", land: "#151420", star: 0.15 },
};
for (const l of Object.values(LIGHT)) { l.sky = l.sky.map(hex); l.glow = hex(l.glow); l.cloud = hex(l.cloud); l.land = hex(l.land); }
const STOPS = [0, 0.09, 0.3, 0.62, 1];
// one evening, 0..1: gather, dance, the light going, down into the reeds, night, dawn
const HOURS = [[0, "gold"], [0.22, "gold"], [0.56, "dusk"], [0.7, "dusk"], [0.8, "night"], [0.9, "night"], [0.955, "dawn"], [0.985, "dawn"], [1, "gold"]];
const lerp3 = (a, b, t) => [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t, a[2] + (b[2] - a[2]) * t];
function lightAt(q) {
  let k = 1; while (k < HOURS.length - 1 && HOURS[k][0] < q) k++;
  const a = LIGHT[HOURS[k - 1][1]], b = LIGHT[HOURS[k][1]], t = smooth(HOURS[k - 1][0], HOURS[k][0], q);
  return { sky: a.sky.map((c, i) => lerp3(c, b.sky[i], t)), glow: lerp3(a.glow, b.glow, t), gk: a.gk + (b.gk - a.gk) * t, cloud: lerp3(a.cloud, b.cloud, t), land: lerp3(a.land, b.land, t), star: a.star + (b.star - a.star) * t };
}

function build(g, old) {
  const C = g.cols, R = g.rows, n = C * R, cw = g.cw, ch = g.ch, P = g.params, M = g.anchor || g.main;
  const mx = M.c0 * cw, my = M.r0 * ch, mw = (M.c1 - M.c0 + 1) * cw, mh = (M.r1 - M.r0 + 1) * ch, S = mh / 364;
  const A = { C, R, n, cw, ch, W: C * cw, H: R * ch, S, mx, my, mw, mh, yH: my + 0.7 * mh, gx: mx + 0.6 * mw, top: 690 * S };
  A.rH = Math.round(A.yH / ch); A.yH = A.rH * ch; A.roost = [mx + 0.83 * mw, 4 * S];
  A.sky = [0, 1, 2].map(() => new Uint32Array(n).fill(BLACK)); // whole skies: shown, coming, being painted
  for (const f of ['q', 'mom', 'want', 'wt', 'rc', 'L', 'mist', 'beat', 'go', 'rest']) A[f] = old ? old[f] : undefined; if (!old) { A.q = 0.17; A.want = 'in'; A.wt = 99; A.rc = 0; A.beat = 99; A.rest = 0; }
  // clouds: long thin sheets, denser low down
  const cl = (A.cl = new Uint8Array(n));
  const cloud = (x, h) => { const w = 26 * g.noise(x * 0.006 + 90, h * 0.012, 5); return 0.55 * g.noise(x * 0.0035 + 93, (h + w) * 0.02, 1) + 0.3 * g.noise(x * 0.01 + 90, (h + w) * 0.055, 2) + 0.15 * g.noise(x * 0.03 + 90, (h + w) * 0.12, 3); };
  const wrap = Math.round(C * 0.16), WX = (C * cw) / S; // the sheet joins up with itself, so it can drift for ever
  for (let r = 0; r < A.rH; r++) { const h = (A.yH - r * ch) / S, lo = 0.05 * Math.exp(-(((h - 120) / 90) ** 2)), top = smooth(0, 40, h) * (1 - 0.5 * smooth(250, 700, h)); for (let c = 0; c < C; c++) { const x = (c * cw) / S; let v = cloud(x, h); if (c > C - wrap) { const k = smooth(C - wrap, C, c); v += (cloud(x - WX, h) - v) * k; v += 0.12 * k * (1 - k); } cl[r * C + c] = 255 * smooth(0.52, 0.8, v + lo) * top; } }
  A.milk = new Uint8Array(n); // the Milky Way, only there when it is dark enough
  const fbm = (x, y, z) => { let v = 0, a = 0.5; for (let o = 0; o < 5; o++) { v += a * g.noise(x + 50, y + 50, z + o * 7); const X = x * 1.62 - y * 1.18; y = x * 1.18 + y * 1.62; x = X; a *= 0.5; } return v; };
  for (let r = 0; r < A.rH; r++) for (let c = 0; c < C; c++) {
    const x = (c * cw - A.gx) / S, h = (A.yH - r * ch) / S - 330, u = h * 0.92 - x * 0.39, l = x * 0.92 + h * 0.39; if (u > 210 || u < -210) continue; // u across the band, l along it
    const w = 60 * (fbm(l * 0.009, u * 0.011, 61) - 0.5), b = Math.exp(-(((u + w) / 74) ** 2)) + 0.35 * Math.exp(-(((u + w) / 150) ** 2)), v = fbm(l * 0.013 + w * 0.03, u * 0.021, 62), rift = Math.exp(-(((u + w * 1.7 + 6) / 17) ** 2)) * smooth(0.3, 0.55, fbm(l * 0.01, u * 0.02, 63)) * 0.75 + smooth(0.52, 0.68, fbm(l * 0.018 + 7, u * 0.034, 64)) * 0.5;
    A.milk[r * C + c] = 230 * clamp(b * (0.2 + 1.15 * v * v * 1.9)) * (1 - Math.min(0.85, rift)) * smooth(-300, -170, h);
  }
  A.e1 = new Float32Array(C); A.e2 = new Float32Array(C); A.e3 = new Float32Array(C); A.e4 = new Float32Array(C); A.sk = [0, 1, 2].map(() => new Float32Array(n));
  for (let c = 0; c < C; c++) { const dx = (c * cw - A.gx) / (mw * 0.62), dw = (c * cw - A.gx) / (mw * 0.3); A.e1[c] = Math.exp(-dx * dx * 2.2); A.e2[c] = Math.exp(-dx * dx * 0.7); A.e3[c] = 0.3 + 0.85 * Math.exp(-dx * dx * 0.8); A.e4[c] = Math.exp(-dw * dw); }
  // land along the horizon: far hills, then a dark line of trees with a village and its church
  A.hill = new Float32Array(C); A.hil2 = new Float32Array(C); A.tree = new Float32Array(C); A.win = [];
  const vx = mx + 0.21 * mw;
  for (let c = 0; c < C; c++) { const x = (c * cw) / S, X = c * cw;
    A.hil2[c] = (10 + 34 * smooth(0.25, 0.9, g.noise(x * 0.0042 + 2, 21, 0)) + 5 * g.noise(x * 0.02, 17, 0)) * S; A.hill[c] = (5 + 17 * g.noise(x * 0.007, 2, 0) + 5 * g.noise(x * 0.03, 7, 0)) * S;
    let t = 2.2 + 11 * smooth(0.38, 0.8, g.noise(x * 0.012, 11, 0)) * (0.35 + 0.8 * g.noise(x * 0.11, 3, 0)) + 3.2 * g.noise(x * 0.3, 5, 0) ** 2;
    const d = (X - vx) / S; // houses and a steeple
    for (const [hx, w, h] of [[-34, 8, 7], [-21, 6, 6], [-9, 9, 7.5], [14, 7, 6.5], [27, 9, 7]]) if (Math.abs(d - hx) < w / 2) t = Math.max(t * 0.6, h - Math.abs(d - hx) * 0.55);
    if (Math.abs(d - 4) < 2.6) t = 13; if (Math.abs(d - 4) < 2.2) t = Math.max(t, 25 - Math.abs(d - 4) * 5.4);
    A.tree[c] = t * S; }
  for (const [hx, h, k] of [[-35, 3, 0.62], [-32, 3, 0.66], [-20, 2.6, 0.7], [-10, 3.2, 0.6], [-7, 3.2, 0.68], [13, 2.8, 0.64], [26, 3, 0.72], [4, 8, 0.6]]) A.win.push([vx + hx * S, A.yH - h * S, k]);
  // stars
  const rnd = g.rand(404), TINT = [[190, 208, 255], [225, 230, 255], [255, 244, 226], [255, 214, 170]]; A.star = [];
  for (let k = 0; k < 5200; k++) { const x = rnd() * A.W, h = 22 + 880 * rnd() ** 0.85, band = Math.exp(-(((h - 330 - (x - A.gx) / S * 0.42) / 130) ** 2)); const m = rnd(); if (g.hash(k, 61) > 0.3 + 0.7 * band || h * S < A.hil2[Math.min(C - 1, (x / cw) | 0)] + 2 * S) continue; A.star.push([x, A.yH - h * S, 0.2 + 0.5 * m * m + 0.5 * m ** 14, rnd() * TAU, 0.3 + rnd(), TINT[(rnd() * 4) | 0]]); }
  A.star.push([A.gx - 0.33 * mw, A.yH - 205 * S, 2.2, 0, 0.2, [255, 244, 220]]); // the evening star
  // reeds in front: thick on both sides, low across the middle so the water shows
  A.reed = []; const NR = Math.round(620 * P.reeds);
  for (let k = 0; k < NR; k++) {
    const x = mx - 0.66 * mw + rnd() * 1.95 * mw, u = (x - mx) / mw, edge = Math.max(smooth(0.13, -0.22, u), smooth(0.86, 1.03, u)), clump = g.noise((x / S) * 0.014, 40, 0), d = rnd();
    if (rnd() > 0.06 + 0.62 * edge + 0.75 * smooth(0.55, 0.78, clump)) continue;
    const h = (22 + 34 * rnd() + (50 + 85 * rnd() * rnd()) * edge + 34 * smooth(0.55, 0.8, clump) * rnd()) * S;
    A.reed.push({ x, y: my + mh * (1.0 + 0.12 * (1 - d)), h: h * (1.15 - 0.4 * d), l: (rnd() - 0.42) * 0.3, st: 0.6 + rnd() * 0.7, wd: (1.9 - 1.0 * d) * S, cat: rnd() < 0.2, d, ph: rnd() * TAU, leaf: [0, 1].filter(() => rnd() < 0.62).map((q) => [(q ? 1 : -1) * (0.55 + 0.5 * rnd()), 0.16 + 0.4 * rnd(), 0.3 + 0.3 * rnd()]) });
  }
  A.reed.sort((a, b) => b.d - a.d);
  // the islet of reeds where they sleep
  A.isl = new Float32Array(C); for (let c = 0; c < C; c++) { const d = (c * cw - A.roost[0]) / (120 * S); A.isl[c] = d > -1 && d < 1 ? (Math.sqrt(1 - d * d) * (9 + 8 * g.noise(c * 0.9, 1, 0) + 7 * g.noise(c * 0.22, 9, 0))) * S : 0; }
  A.hx = mx + 0.335 * mw; A.hy = A.yH + 36 * S; A.hh = 84 * S; A.hv = null;
  // the birds: x along the desk, y up from the horizon, z away
  const N = Math.round(11000 * P.birds), keep = old && old.N === N && old.S === S;
  A.N = N; for (const f of ["x", "y", "z", "u", "v", "w", "bk", "gr", "ph"]) A[f] = keep ? old[f] : new Float32Array(N);
  A.stt = keep ? old.stt : new Uint8Array(N); // 0 flying, 1 asleep in the reeds, 2 gone for the day
  if (!keep) for (let k = 0; k < N; k++) { const a = rnd() * TAU, q = Math.cbrt(rnd()), b = Math.acos(2 * rnd() - 1); A.x[k] = mx + mw * 0.5 + 240 * S * q * Math.sin(b) * Math.cos(a); A.y[k] = (250 + 95 * q * Math.sin(b) * Math.sin(a)) * S; A.z[k] = 90 * S * q * Math.cos(b); A.u[k] = 80 * S; A.v[k] = 10 * S; A.gr[k] = rnd(); A.ph[k] = rnd() * TAU; }
  A.GS = 18 * S; A.gx0 = -400 * S; A.gn = [Math.ceil((A.W + 800 * S) / A.GS), Math.ceil((1000 * S) / A.GS), Math.ceil((420 * S) / A.GS)]; A.head = new Int32Array(A.gn[0] * A.gn[1] * A.gn[2]); A.nx = new Int32Array(N);
  A.den = new Float32Array(n); A.touch = new Int32Array(N * 12); A.nt = 0; A.chr = new Uint16Array(n);
  if (old && old.win) A.win.forEach((w, k) => (w[3] = old.win[k][3]));
  A.fr = 0; A.hawk = old ? old.hawk : { t: 40, on: false, x: 0, y: 0, z: 0, u: 0, v: 0, w: 0 }; A.dip = -1; A.rings = [];
  g._a = A;
}

// one step of the flock
function flock(g, A, dt, T, down) {
  const { N, x, y, z, u, v, w, bk, gr, stt, S, head, nx, GS, gx0, gn, mx, mw } = A, [gX, gY, gZ] = gn, V0 = 104 * S, half = A.fr & 1, H = A.hawk;
  head.fill(-1);
  for (let k = 0; k < N; k++) { if (stt[k]) continue; let a = ((x[k] - gx0) / GS) | 0, b = ((y[k] + 60 * S) / GS) | 0, c = ((z[k] + 210 * S) / GS) | 0; a = a < 0 ? 0 : a >= gX ? gX - 1 : a; b = b < 0 ? 0 : b >= gY ? gY - 1 : b; c = c < 0 ? 0 : c >= gZ ? gZ - 1 : c; const h = (c * gY + b) * gX + a; nx[k] = head[h]; head[h] = k; }
  // three slow wandering points pull three overlapping crowds, so the shape stretches, necks and closes again
  const spread = 0.5 + 0.5 * Math.sin(T * 0.047), cx = mx + mw * (0.52 + 0.2 * Math.sin(T * 0.071) + 0.09 * Math.sin(T * 0.173 + 1)), cy = (262 + 105 * Math.sin(T * 0.093 + 0.7) + 35 * Math.sin(T * 0.21)) * S;
  const tx = [0, 0, 0], ty = [0, 0, 0], tz = [0, 0, 0];
  for (let k = 0; k < 3; k++) { const a = T * 0.11 + k * 2.1; tx[k] = cx + (90 + 190 * spread) * S * Math.cos(a) * (k ? 1 : 0.3); ty[k] = cy + (26 + 60 * spread) * S * Math.sin(a * 1.3 + k); tz[k] = 60 * S * Math.sin(a * 0.9); }
  const dawn = A.want === 'dawn' || A.want === 'leave', [rx, ry] = A.roost;
  const sep = 9 * S, sep2 = sep * sep;
  for (let k = 0; k < N; k++) {
    if (stt[k]) continue;
    const X = x[k], Y = y[k], Z = z[k]; let ax = 0, ay = 0, az = 0;
    if ((k & 1) === half) { // look at the nearest few, every other step
      const fa = (X - gx0) / GS, fb = (Y + 60 * S) / GS, fc = (Z + 210 * S) / GS, a0 = fa | 0, b0 = fb | 0, c0 = fc | 0, da = fa - a0 > 0.5 ? 1 : -1, db = fb - b0 > 0.5 ? 1 : -1, dc = fc - c0 > 0.5 ? 1 : -1;
      let m = 0, sx = 0, sy = 0, sz = 0, su = 0, sv = 0, sw = 0, px = 0, py = 0, pz = 0;
      for (let e = 0; e < 8 && m < 12; e++) {
        const a = a0 + (e & 1 ? da : 0), b = b0 + (e & 2 ? db : 0), c = c0 + (e & 4 ? dc : 0); if (a < 0 || b < 0 || c < 0 || a >= gX || b >= gY || c >= gZ) continue;
        for (let j = head[(c * gY + b) * gX + a], lim = 0; j >= 0 && lim < 7; j = nx[j], lim++) { if (j === k) continue;
          const dx = x[j] - X, dy = y[j] - Y, dz = z[j] - Z, d2 = dx * dx + dy * dy + dz * dz; if (d2 > GS * GS) continue;
          m++; sx += dx; sy += dy; sz += dz; su += u[j]; sv += v[j]; sw += w[j]; if (d2 < sep2) { const f = (1 - d2 / sep2) / Math.sqrt(d2 + 0.01); px -= dx * f; py -= dy * f; pz -= dz * f; } }
      }
      if (m) { const i = 1 / m; ax = (su * i - u[k]) * 5.2 + sx * i * 2.0 + px * 130 * S; ay = (sv * i - v[k]) * 5.2 + sy * i * 2.0 + py * 130 * S; az = (sw * i - w[k]) * 5.2 + sz * i * 2.0 + pz * 110 * S; }
      ax *= 1.6; ay *= 1.6; az *= 1.6;
    }
    // the crowd's pull, felt more the further out a bird strays
    if (!dawn) {
      const g3 = gr[k] < 0.42 ? 0 : gr[k] < 0.72 ? 1 : 2; let dx = tx[g3] - X, dy = ty[g3] - Y, dz = tz[g3] - Z, pull = 66;
      if (down > gr[k] * 0.72 && down > 0) { // turning down into the reeds, round and round
        dx = rx - X; dy = ry - 6 * S - Y; dz = -Z; const h = Math.max(20 * S, Math.min(220 * S, Y * 0.62)), d = Math.hypot(dx, dz) + 1, f = (d - h) / d; const tgx = -dz / d, tgz = dx / d; dx = dx * f * 1.6 + tgx * 150 * S; dz = dz * f * 1.6 + tgz * 150 * S; dy = -150 * S * (d < 330 * S ? 1 : 0.1); pull = 190;
        if (Y < 9 * S && Math.abs(rx - X) < 125 * S) { stt[k] = 1; A.rustle = T; continue; }
      }
      const d = Math.sqrt(dx * dx + dy * dy + dz * dz) + 1, f = (pull * S * Math.min(1.7, d / (210 * S))) / d; ax += dx * f; ay += dy * f * 1.15; az += dz * f;
    } else { ax += u[k] * 0.9; ay += (A.want === 'leave' ? (300 * S - Y) * 0.25 : 24 * S); }
    // slow air: bends the sheet so it rolls and folds
    ax += 40 * S * sn(Y * 0.021 / S + T * 0.41 + Z * 0.02 / S); ay += 44 * S * sn(X * 0.0135 / S - T * 0.33) + 20 * S * sn(X * 0.034 / S + T * 0.6); az += 34 * S * sn(X * 0.011 / S + Y * 0.013 / S + T * 0.23);
    if (H.on) { const dx = X - H.x, dy = Y - H.y, dz = Z - H.z, d2 = dx * dx + dy * dy + dz * dz, r = 92 * S; if (d2 < r * r) { const d = Math.sqrt(d2) + 1, f = (1 - d / r) * 1150 * S / d; ax += dx * f; ay += dy * f; az += dz * f; } }
    if (Y < 46 * S && !(down > 0) && !dawn) ay += (46 * S - Y) * 9; if (Y > 590 * S && !dawn) ay -= (Y - 590 * S) * 4;
    if (Z > 120 * S) az -= (Z - 120 * S) * 5; else if (Z < -120 * S) az -= (Z + 120 * S) * 5;
    const al = Math.sqrt(ax * ax + ay * ay + az * az), mxa = 430 * S; if (al > mxa) { const f = mxa / al; ax *= f; ay *= f; az *= f; }
    let nu = u[k] + ax * dt, nv = v[k] + ay * dt, nw = w[k] + az * dt; const sp = Math.sqrt(nu * nu + nv * nv + nw * nw) + 0.01, want = V0 * (A.want === 'leave' ? 1.35 : 1) * (0.86 + 0.28 * gr[k] + (H.on ? 0.2 : 0)), f = 1 + (want / sp - 1) * Math.min(1, dt * 3.5);
    nu *= f; nv *= f; nw *= f; // how hard it turns shows as dark or thin: waves run through the flock
    const turn = Math.min(1, Math.abs(u[k] * nv - v[k] * nu) / (sp * sp * dt * 2.6 + 1e-3)); bk[k] += (turn - bk[k]) * Math.min(1, dt * 5);
    u[k] = nu; v[k] = nv; w[k] = nw; x[k] = X + nu * dt; y[k] = Y + nv * dt; z[k] = Z + nw * dt;
    if (dawn && (x[k] < -80 * S || x[k] > A.W + 80 * S || y[k] > 1000 * S)) stt[k] = 2;
  }
}

// out of the reeds in a ring that opens like a ripple: one bird in five
function ring(g, A, e) {
  const { N, S, x, y, z, u, v, w, gr, stt } = A, rx = A.roost[0];
  for (let k = e; k < N; k += 5) if (stt[k]) { const a = g.hash(k, e) * Math.PI * 1.16 - 0.25, sp = 105 * S * (0.92 + 0.16 * gr[k]); stt[k] = 0; x[k] = rx + (g.hash(k, 9) - 0.5) * 40 * S; y[k] = 6 * S; z[k] = (g.hash(k, 4) - 0.5) * 60 * S; u[k] = Math.cos(a) * sp * 1.15; v[k] = Math.abs(Math.sin(a)) * sp + 8 * S; w[k] = (g.hash(k, 5) - 0.5) * 30 * S; }
}
const wish = (A, w) => { if (A.want !== w) { A.want = w; A.wt = 0; A.rc = 0; } };
// birds that are in the way of a new moment thin out over a second or two: n fifths of them, then asleep (1) or away (2)
const thin = (A, n, to) => { if (!A.thin) A.thin = { n, to, k: 1 }; };

// what the birds do now. The evening runs by itself, or one picked moment happens at once (and again, if it is to stay)
function story(g, A, P, dt, q, was) {
  const { N, S, x, y, z, u, v, w, stt } = A, pick = MOMENTS[P.moment], start = A.mom === undefined, H = A.hawk;
  let fly = 0, zz = 0; const count = () => { fly = zz = 0; for (let k = 0; k < N; k++) { if (!stt[k]) fly++; else if (stt[k] === 1) zz++; } };
  A.wt += dt; A.beat += dt; const fresh = A.mom !== P.moment;
  if (fresh) { A.mom = P.moment; A.beat = 0; A.rest = 0; if (pick) A.q = was = q = pick[0]; A.go = pick ? P.moment : null; if (start && pick) stt.fill(P.moment === "birds arriving" ? 2 : P.moment === "starry night" || P.moment === "dawn" || P.moment === "going to roost" ? 1 : 0); }
  const F = A.thin; if (F) { F.k -= dt / 1.5; if (F.k <= 0) { for (let k = 0; k < N; k++) if (!stt[k] && k % 5 < F.n) stt[k] = F.to; A.thin = null; } }
  count(); if (!P.stay && q < was) A.go = null; // the evening has moved on
  const stay = pick && P.stay, on = stay || (A.go && A.beat < 40), m = on ? P.moment : null; let span = P.evening * 60 * 0.085;
  if (on) {
    span = 10;
    if (m === "birds arriving") {
      if (fresh || (stay && A.want === "in" && A.wt > 80)) { if (fly) thin(A, 5, 2); for (let k = 0; k < N; k++) if (stt[k]) stt[k] = 2; A.want = ""; wish(A, "in"); }
    } else if (m === "dawn") {
      if (fresh || (stay && A.want === "dawn" && A.wt > 38 && !fly)) { if (fly > N * 0.3) thin(A, 2, 1); A.want = ""; wish(A, "dawn"); A.rc = fly > N * 0.3 ? -1.6 : 0; }
    } else if (m === "going to roost") {
      if (fresh) { A.want = ""; wish(A, fly > N * 0.4 ? "down" : "in"); }
      if (A.want === "in" && A.wt > 17) wish(A, "down"); // everyone up, one turn round the sky, and down again
      else if (stay && A.want === "down" && !fly) { A.rest += dt; if (A.rest > 9) { A.rest = 0; wish(A, "in"); } }
    } else if (m === "starry night") wish(A, "down");
    else wish(A, "in");
    if (fresh && m !== "birds arriving") for (let k = 0; k < N; k++) if (stt[k] === 2) stt[k] = 1; // the ones far away are nearer than they were
  } else {
    A.go = null; if (q < was) { if (fly) thin(A, 5, 2); for (let k = 0; k < N; k++) if (stt[k]) stt[k] = 2; A.want = ""; }
    wish(A, q >= 0.93 ? "dawn" : q > 0.68 ? "down" : "in");
  }
  if (A.want === "dawn") { const gap = on || P.evening > 6 ? 5.5 : 1.5, e0 = Math.floor(A.rc / gap); A.rc += dt; const e1 = Math.floor(A.rc / gap); if (A.rc >= 0 && A.rc < dt * 1.01) ring(g, A, 0); else if (e1 > e0 && e1 > 0 && e1 < 5) ring(g, A, e1); }
  if (A.want === "in" && !(A.thin && A.thin.n === 5)) {
    if (zz) { const e0 = Math.floor((A.wt - dt) / 1.8), e1 = Math.floor(A.wt / 1.8); if (e1 > e0 || A.wt <= dt) ring(g, A, Math.max(0, e1) % 5); } // woken: up they go
    if (N - fly - zz) { const upto = A.wt / span; for (let k = 0; k < N; k++) if (stt[k] === 2) { const p = (k / 90) | 0, at = g.hash(p, 77); if (at < upto) { const side = g.hash(p, 3), near = on ? 8 : 40; stt[k] = 0; // in from all sides, in parties
      x[k] = side < 0.45 ? -near * S - g.hash(k, 1) * 70 * S : side < 0.85 ? A.W + near * S + g.hash(k, 1) * 70 * S : A.mx + A.mw * g.hash(p, 8) + (g.hash(k, 1) - 0.5) * 90 * S; y[k] = side < 0.85 ? (130 + 300 * g.hash(p, 5) + 30 * g.hash(k, 2)) * S : (690 + 50 * g.hash(k, 2)) * S; z[k] = (g.hash(k, 6) - 0.5) * 80 * S; u[k] = (side < 0.45 ? 95 : side < 0.85 ? -95 : 10) * S; v[k] = side < 0.85 ? 0 : -80 * S; w[k] = 0; } } }
  }
  if (A.want === "down" && fly && A.wt > (on ? 20 : 45) && (on || q > 0.8)) thin(A, 5, 1); // the last few
  // the falcon: now and then, or again and again when it was asked for
  const asked = m === "falcon attack"; H.t -= dt; if (asked && fresh) { H.on = false; H.t = 1.2; } if (asked && stay && H.t > 10) H.t = 10;
  if ((P.falcon || asked) && !H.on && H.t < 0 && A.want === "in" && fly > N * 0.55 && (asked || A.wt > 12)) { let sx = 0, sy = 0, m = 0; for (let k = 0; k < N; k += 40) if (!stt[k]) { sx += x[k]; sy += y[k]; m++; } sx /= m; sy /= m; const d = g.hash((A.beat * 10) | 0, 5) < 0.5 ? -1 : 1; H.on = true; H.x = sx - d * 430 * S; H.y = sy + 250 * S; H.z = 0; const l = Math.hypot(sx - H.x, sy - H.y); H.u = ((sx - H.x) / l) * 235 * S; H.v = ((sy - H.y) / l) * 235 * S; H.life = 5.2; }
  if (H.on) { H.x += H.u * dt; H.y += H.v * dt; H.v += 34 * S * dt; H.life -= dt; if (H.life < 0) { H.on = false; H.t = 45 + 60 * g.hash((A.beat * 10) | 0, 9); } }
  return A.want === "down" ? (on ? 0.25 + 0.75 * smooth(0, 4, A.wt) : smooth(0, P.evening * 60 * 0.07, A.wt)) : 0;
}

let PX = 0, PY = 0;
function cap(ax, ay, bx, by, r0, r1) { const vx = bx - ax, vy = by - ay, wx = PX - ax, wy = PY - ay, l = vx * vx + vy * vy; let t = l ? (wx * vx + wy * vy) / l : 0; t = t < 0 ? 0 : t > 1 ? 1 : t; const dx = wx - vx * t, dy = wy - vy * t, r = r0 + (r1 - r0) * t; return dx * dx + dy * dy < r * r; }
// a grey heron, 1 high, feet at 0, facing right. k: 0 resting with its neck drawn in, 1 standing tall
function inHeron(x, y, k) {
  PX = x; PY = y; if (y < -0.02 || y > 1.08 || x < -0.36 || x > 0.5) return false;
  if (cap(-0.015, 0, -0.03, 0.24, 0.008, 0.009) || cap(-0.03, 0.24, 0.0, 0.42, 0.009, 0.014)) return true; // legs
  if (cap(0.045, 0, 0.03, 0.24, 0.008, 0.009) || cap(0.03, 0.24, 0.02, 0.42, 0.009, 0.014)) return true;
  if (cap(-0.13, 0.43, 0.06, 0.53, 0.05, 0.082) || cap(-0.27, 0.35, -0.08, 0.47, 0.012, 0.062)) return true; // body, folded wing, tail
  const sx = 0.09, sy = 0.56, ax = 0.15 - 0.05 * k, ay = 0.62 + 0.06 * k, bx = 0.045 + 0.02 * k, by = 0.68 + 0.13 * k, hx = 0.1 + 0.01 * k, hy = 0.76 + 0.19 * k; // the S of its neck
  if (cap(sx, sy, ax, ay, 0.052, 0.03) || cap(ax, ay, bx, by, 0.03, 0.02) || cap(bx, by, hx, hy, 0.02, 0.021)) return true;
  if (cap(hx, hy, hx + 0.05, hy + 0.002, 0.026, 0.019) || cap(hx + 0.05, hy, hx + 0.21, hy - 0.022, 0.014, 0.003)) return true; // head and bill
  return cap(hx - 0.01, hy + 0.012, hx - 0.115, hy - 0.022, 0.009, 0.002) || cap(0.1, 0.52, 0.13, 0.4, 0.016, 0.004); // crest, breast plumes
}

export default {
  name: "Murmuration",
  description: "Starlings gather over a flooded marsh at dusk: thousands of birds, no leader, one shape. A heron watches. Then the reeds, the stars, and dawn.",
  fps: 20,
  cell: { h: 2.7, aspect: 0.55 },
  maxCells: 640000,
  background: "#0d1228",
  params: {
    moment: { label: "Moment", type: "select", options: ["whole evening", ...Object.keys(MOMENTS)], default: "whole evening" },
    stay: { label: "Stay in that moment", type: "toggle", default: true },
    speed: { label: "Speed", type: "range", min: 0.3, max: 2, step: 0.05, default: 1 },
    birds: { label: "Birds", type: "range", min: 0.2, max: 2, step: 0.05, default: 1 },
    evening: { label: "Evening lasts (min)", type: "range", min: 3, max: 60, step: 1, default: 12 },
    falcon: { label: "Falcon", type: "toggle", default: true },
    heron: { label: "Heron", type: "toggle", default: true },
    reeds: { label: "Reeds", type: "range", min: 0, max: 2, step: 0.05, default: 1 },
  },
  setup(g) { g._k = [g.params.birds, g.params.reeds].join(); build(g, null); },
  paramsChanged(g) { const k = [g.params.birds, g.params.reeds].join(); if (k === g._k) return; g._k = k; build(g, g._a); },
  draw(g, t, dt) {
    const A = g._a, P = g.params, { C, R, n, cw, ch, S, yH, rH, cl, mx, mw, W } = A, bg = g.bg, fg = g.fg, chars = g.chars, mask = g.mask;
    g.bgUsed = true; const fr = A.fr++, stp = Math.min(0.1, dt) * P.speed, T = g.phase("t", P.speed) + 31, was = A.q, pick = MOMENTS[P.moment];
    if (!(pick && P.stay)) A.q = (A.q + stp / (P.evening * 60)) % 1;
    const down = story(g, A, P, stp, A.q, was), q = pick && P.stay ? pick[1] : A.q; flock(g, A, stp, T, down);
    const H = A.hawk, to = lightAt(q); // the light never jumps: it follows, in a few seconds
    if (!A.L) A.L = to; else { const k = Math.min(1, stp * 0.7), L = A.L, m = (a, b) => { for (let e = 0; e < 3; e++) a[e] += (b[e] - a[e]) * k; }; L.sky.forEach((c, e) => m(c, to.sky[e])); m(L.glow, to.glow); m(L.cloud, to.cloud); m(L.land, to.land); L.gk += (to.gk - L.gk) * k; L.star += (to.star - L.star) * k; }
    const L = A.L, gk = L.gk;

    // sky, land and still water: painted off screen as whole pictures, each melting into the next, so nothing rolls down the screen
    const CYC = 20, first = fr === 0, fS = fr % CYC, pics = A.sky; if (fS === 0 && !first) pics.push(pics.shift());
    if (fS === 0) A.P = { sky: L.sky.map((c) => c.slice()), glow: L.glow.slice(), cloud: L.cloud.slice(), land: L.land.slice(), gk, star: L.star, off: ((T + 2 * CYC * stp) * 0.9 * S) / cw };
    const paint = (base, r0, every, L) => { const gk = L.gk, o0 = Math.floor(L.off), of = L.off - o0; for (let r = r0; r < R; r += every) {
      const wet = r >= rH, d = (r + 0.5) * ch - yH, h = wet ? d / 0.42 : -d, e = clamp(h / (680 * S)); let k = 1; while (k < 4 && STOPS[k] < e) k++; const f = smooth(STOPS[k - 1], STOPS[k], e) * 0.5 + clamp((e - STOPS[k - 1]) / (STOPS[k] - STOPS[k - 1])) * 0.5, a = L.sky[k - 1], b = L.sky[k];
      const s0 = a[0] + (b[0] - a[0]) * f, s1 = a[1] + (b[1] - a[1]) * f, s2 = a[2] + (b[2] - a[2]) * f, gv = Math.exp(-((h / (96 * S)) ** 1.25)) * gk, gw = Math.exp(-((h / (330 * S)) ** 2)) * gk * 0.34, cr = wet ? Math.max(0, Math.round((yH - h) / ch)) : r, dim = wet ? 0.8 - 0.2 * smooth(0, 120 * S, d) : 1;
      for (let c = 0, i = r * C; c < C; c++, i++) {
        if (!mask[i]) continue; const gl = gv * A.e1[c] + gw * A.e2[c];
        let x = s0 + (L.glow[0] - s0) * gl, y = s1 + (L.glow[1] - s1) * gl, z = s2 + (L.glow[2] - s2) * gl;
        const cc = (c + o0) % C, c2 = cc + 1 < C ? cc + 1 : 0, cq = cr * C, cv = ((cl[cq + cc] * (1 - of) + cl[cq + c2] * of) / 255) * (wet ? 0.3 : 0.55) * A.e3[c] * (1 - 0.45 * e); if (cv > 0.01) { x += (L.cloud[0] - x) * cv; y += (L.cloud[1] - y) * cv; z += (L.cloud[2] - z) * cv; }
        if (L.star > 0.35) { const mk = A.milk[cq + c] * (L.star - 0.35) * (wet ? 0.13 : 0.26); x += mk * 0.86; y += mk * 0.92; z += mk * 1.12; }
        // land, hazy where it is far; mirrored just below the waterline
        const lh = wet ? d / 0.8 : h, ih = 1 / ch; let ld = 0, q1 = (A.hil2[c] - lh) * ih + 0.5; if (q1 > 0) ld = 0.3 * (q1 > 1 ? 1 : q1); q1 = (A.hill[c] - lh) * ih + 0.5; if (q1 > 0) ld += (0.55 - ld) * (q1 > 1 ? 1 : q1); q1 = (A.tree[c] - lh) * ih + 0.5; if (q1 > 0) ld += (0.88 - ld) * (q1 > 1 ? 1 : q1); q1 = (A.isl[c] - lh) * ih + 0.5; if (q1 > 0) ld += (1 - ld) * (q1 > 1 ? 1 : q1);
        if (ld) { ld *= wet ? 0.72 : 1; x += (L.land[0] - x) * ld; y += (L.land[1] - y) * ld; z += (L.land[2] - z) * ld; }
        const di = DITHER[((r & 63) << 6) | (c & 63)]; base[i] = (BLACK | ((x * dim + di) << 16) | ((y * dim + di) << 8) | (z * dim + di)) >>> 0;
      }
    } };
    if (first) { paint(pics[0], 0, 1, A.P); pics[1].set(pics[0]); }
    paint(pics[2], (fS * 7) % CYC, CYC, A.P);
    { const [a, b] = pics, m = Math.round((fS / CYC) * 128), m0 = 128 - m; for (let i = 0; i < n; i++) { if (!mask[i]) continue; const p = a[i], q = b[i]; bg[i] = p === q ? p : (BLACK | ((((p & 0xff00ff) * m0 + (q & 0xff00ff) * m) >> 7) & 0xff00ff) | ((((p & 0xff00) * m0 + (q & 0xff00) * m) >> 7) & 0xff00)) >>> 0; } }
    chars.fill(32);

    // stars, and the same stars in the water
    const night = L.star;
    if (night > 0.04) for (const s of A.star) {
      const big = s[2] > 0.95, v = clamp(night * 1.5 - (1 - Math.min(1, s[2])) * 0.75) * Math.min(1, s[2] + 0.12) * (0.76 + 0.24 * sn(T * s[4] * 1.7 + s[3] + 40)); if (v < 0.05) continue; const tn = s[5];
      for (let m = 0; m < 2; m++) {
        if (m && s[2] < 0.42) break; const dy = (yH - s[1]) * 0.42, y = m ? yH + dy : s[1], X = m ? s[0] + 2.4 * S * sn(T * 1.3 + s[3] * 5 + 40) : s[0], c = (X / cw) | 0, r = (y / ch) | 0; if (c < 3 || c >= C - 3 || r < 1 || r >= R - 1) continue; const i = r * C + c; if (!mask[i]) continue;
        const k = m ? v * 0.55 * (0.6 + 0.4 * sn(T * 2.1 + s[3] * 9 + 50)) : v, o = bg[i], a0 = (o >> 16) & 255, a1 = (o >> 8) & 255, a2 = o & 255; chars[i] = m ? 0x2d : big ? 0x2726 : k > 0.42 ? 0x2022 : 0xb7; const kk = Math.min(1, 0.25 + k);
        fg[i] = ((a0 + (tn[0] - a0) * kk) << 16) | ((a1 + (tn[1] - a1) * kk) << 8) | (a2 + (tn[2] - a2) * kk);
        const gl = k * (big ? 0.3 : 0.16); bg[i] = (BLACK | ((a0 + tn[0] * gl) << 16) | ((a1 + tn[1] * gl) << 8) | Math.min(255, a2 + tn[2] * gl)) >>> 0;
        if (big) for (const [q, w] of m ? [[-1, 0.12], [1, 0.12], [-2, 0.05], [2, 0.05]] : [[-1, 0.13], [1, 0.13], [-C, 0.09], [C, 0.09], [-2, 0.05], [2, 0.05]]) { const u = bg[i + q], z = w * k; bg[i + q] = (BLACK | (Math.min(255, ((u >> 16) & 255) + tn[0] * z) << 16) | (Math.min(255, ((u >> 8) & 255) + tn[1] * z) << 8) | Math.min(255, (u & 255) + tn[2] * z)) >>> 0; }
      }
    }
    // now and then one falls
    const mt = A.fall || (A.fall = { t: 9, l: 0 }); if (night > 0.8) { mt.t -= stp; if (mt.t < 0) { const h = g.hash(T | 0, 31); mt.x = mx + mw * (0.15 + 0.7 * h); mt.y = (230 + 260 * g.hash(T | 0, 32)) * S; mt.d = h < 0.5 ? 1 : -1; mt.l = 1; mt.t = 14 + 26 * h; } }
    if (mt.l > 0) { mt.l -= stp * 1.1; const h = 1 - mt.l, k0 = Math.sin(Math.min(1, h * 1.1) * Math.PI);
      for (let k = 0; k < 46; k++) { const p = h - k * 0.0075; if (p < 0) break; const X = mt.x + mt.d * p * 190 * S, Y = mt.y - p * 78 * S, a = k0 * (1 - k / 46) ** 2; for (let m = 0; m < 2; m++) { const c = (X / cw) | 0, r = ((m ? yH + Y * 0.42 : yH - Y) / ch) | 0; if (c < 0 || c >= C || r < 0 || r >= R) continue; const i = r * C + c, u = bg[i], z = a * (m ? 50 : 170); bg[i] = (BLACK | (Math.min(255, ((u >> 16) & 255) + z) << 16) | (Math.min(255, ((u >> 8) & 255) + z) << 8) | Math.min(255, (u & 255) + z * 1.05)) >>> 0; } } }
    // windows come on in the village
    for (const w of A.win) { const lit = q > w[2] && q < 0.93 ? 1 : 0; w[3] = (w[3] || 0) + (lit - (w[3] || 0)) * Math.min(1, stp * 0.8); const on = w[3]; if (on < 0.02) continue;
      for (let m = 0; m < 2; m++) { const y = m ? yH + (yH - w[1]) * 1.6 + 2 * S : w[1], c = ((w[0] + (m ? 1.4 * S * Math.sin(T * 1.9 + w[0]) : 0)) / cw) | 0, r = (y / ch) | 0; if (c < 1 || r < 0 || c >= C - 1 || r >= R) continue; const i = r * C + c; if (m) { chars[i] = 0x2d; const u = bg[i]; bg[i] = (BLACK | (Math.min(255, ((u >> 16) & 255) + 60 * on) << 16) | (Math.min(255, ((u >> 8) & 255) + 34 * on) << 8) | Math.min(255, (u & 255) + 8 * on)) >>> 0; fg[i] = ((220 * on) << 16) | ((140 * on) << 8) | (60 * on); } else { chars[i] = 0x25aa; fg[i] = ((255 * on) << 16) | ((190 * on) << 8) | (96 * on); for (const j of [i, i - 1, i + 1]) { const u = bg[j], k = (j === i ? 60 : 24) * on; bg[j] = (BLACK | (Math.min(255, ((u >> 16) & 255) + k) << 16) | (Math.min(255, ((u >> 8) & 255) + k * 0.65) << 8) | Math.min(255, (u & 255) + k * 0.25)) >>> 0; } } } }

    // the birds: each darkens where it is; many together make a shape
    const den = A.den, tch = A.touch, chr = A.chr; let nt = 0;
    for (let k = 0; k < A.N; k++) {
      if (A.stt[k]) continue; const z = A.z[k] / S, ps = 1 - z * 0.0011, X = A.gx + (A.x[k] - A.gx) * ps, Y = A.y[k] * ps, c = (X / cw) | 0, r = ((yH - Y) / ch) | 0; if (c < 1 || c >= C - 1) continue;
      const wt = (0.62 + 0.62 * A.bk[k]) * (1 - z * 0.0026) * (A.thin && k % 5 < A.thin.n ? A.thin.k : 1);
      if (r >= 1 && r < rH) { const i = r * C + c; if (den[i] === 0) tch[nt++] = i; den[i] += wt; const fl = sn(T * 13 + A.ph[k] * 3), sl = A.v[k] / (Math.abs(A.u[k]) + 1); chr[i] = fl > 0.55 ? 0x76 : fl < -0.55 ? 0x5e : sl > 0.7 || sl < -0.7 ? 0x27 : 0x7e;
        for (let e = 0; e < 4; e++) { const j = e === 0 ? i - 1 : e === 1 ? i + 1 : e === 2 ? i - C : i + C; if (den[j] === 0) tch[nt++] = j, chr[j] = 32; den[j] += 0.2 * wt; } }
      const wy = Y * 0.42, wr = ((yH + wy) / ch) | 0, wc = ((X + (1 + wy * 0.03) * S * sn(wy * 0.35 / S + T * 1.6)) / cw) | 0; // and again in the water
      if (wr >= rH && wr < R && wc >= 0 && wc < C) { const i = wr * C + wc; if (den[i] === 0) tch[nt++] = i, chr[i] = 0x2d; den[i] += 0.5 * wt; }
      if (nt > tch.length - 8) break;
    }
    for (let e = 0; e < nt; e++) {
      const i = tch[e], v = den[i]; den[i] = 0; if (!mask[i]) continue; const o = bg[i], m = v > 0.75 ? v - 0.75 : 0, k = 1 / (1 + v * 0.1 + m * 0.5 + m * m * 0.14), r = (o >> 16) & 255, gg = (o >> 8) & 255, b = o & 255;
      bg[i] = (BLACK | ((r * k) << 16) | ((gg * k) << 8) | (b * k + 1.5)) >>> 0;
      if (v > 0.42) { const c = v > 3.4 ? 0x23 : v > 2.3 ? 0x25 : v > 1.55 ? 0x78 : chr[i]; if (c !== 32) { chars[i] = c; const u = v > 1.5 ? k * 0.35 : 0.2; fg[i] = ((r * u) << 16) | ((gg * u) << 8) | (b * u + 3); } }
    }
    if (H.on) { const c = (H.x / cw) | 0, r = ((yH - H.y) / ch) | 0, f = sn(T * 9) > 0 ? "\\v/" : "-v-"; for (let e = -1; e <= 1; e++) if (r > 0 && r < rH && c + e >= 0 && c + e < C) { const i = r * C + c + e; chars[i] = f.charCodeAt(e + 1); fg[i] = 0x050508; } }

    // the water's skin: thin light and dark lines that slide, brightest under the glow
    const wl0 = rH + 1, G = L.glow, fW = fr & 3; if (fW === 0 && !first) A.sk.push(A.sk.shift());
    const ripple = (skin, r0, dr, T) => { for (let r = r0; r < R; r += dr) { const d = (r + 0.5) * ch - yH, p = 1 / (0.22 + d / (70 * S)), ds = d / S, f1 = 0.05 * p, q1 = T * 0.7 + 40, f2 = 0.004, q2 = ds * 0.55 + T * 0.23 + 40, q3 = ds * 0.9 * (0.5 + p * 0.4) - T * 0.9 + 4000, f4 = 0.013 * p, q4 = 400 - T * 0.31, sx = cw / S;
      for (let c = 0, i = r * C, x = 0; c < C; c++, i++, x += sx) if (mask[i]) skin[i] = sn(x * f1 + q1 + 2.4 * sn(q2 + x * f2)) * sn(q3 + 1.7 * sn(x * f4 + q4)); } };
    if (first) { ripple(A.sk[0], wl0, 1, T); A.sk[1].set(A.sk[0]); }
    ripple(A.sk[2], wl0 + fW, 4, T + (8 - fW) * stp);
    const wa = A.sk[0], wb = A.sk[1], wm = fW / 4;
    for (let r = wl0; r < R; r++) {
      for (let c = 0, i = r * C; c < C; c++, i++) { if (!mask[i]) continue; const v = wa[i] + (wb[i] - wa[i]) * wm; if (v < 0.5 && v > -0.62) continue;
        const o = bg[i], R_ = (o >> 16) & 255, G_ = (o >> 8) & 255, B_ = o & 255;
        if (v > 0) { const k = (v - 0.5) * (0.12 + 0.5 * gk * A.e4[c]); bg[i] = (BLACK | ((R_ + (G[0] - R_) * k) << 16) | ((G_ + (G[1] - G_) * k) << 8) | (B_ + (G[2] - B_) * k)) >>> 0; if (v > 0.86 && chars[i] === 32) { chars[i] = 0x7e; const m = Math.min(1, k * 2.4 + 0.08); fg[i] = ((R_ + (G[0] - R_) * m) << 16) | ((G_ + (G[1] - G_) * m) << 8) | (B_ + (G[2] - B_) * m); } }
        else { const m = 1 + (v + 0.62) * 0.55; bg[i] = (BLACK | ((R_ * m) << 16) | ((G_ * m) << 8) | (B_ * m)) >>> 0; } } }

    // mist lies on the water as it cools
    const mt2 = 0.1 + 0.34 * smooth(0.62, 0.86, q) * (1 - smooth(0.985, 1, q)) + 0.1 * smooth(0.06, 0, q), mist = (A.mist = A.mist === undefined ? mt2 : A.mist + (mt2 - A.mist) * Math.min(1, stp * 0.5));
    for (let r = Math.max(0, rH - Math.round((16 * S) / ch)); r < Math.min(R, rH + Math.round((26 * S) / ch)); r++) { const d = ((r + 0.5) * ch - yH) / S, e = Math.exp(-((d - 3) * (d - 3)) / (d < 3 ? 50 : 190)) * mist, sk = L.sky[0];
      for (let c = 0, i = r * C; c < C; c++, i++) { if (!mask[i]) continue; const x = (c * cw) / S, k = e * (0.55 + 0.3 * sn(x * 0.016 + T * 0.05) + 0.25 * sn(x * 0.043 - T * 0.07 + d * 0.08)), o = bg[i]; if (k < 0.01) continue; const R_ = (o >> 16) & 255, G_ = (o >> 8) & 255, B_ = o & 255; bg[i] = (BLACK | ((R_ + (sk[0] * 0.95 - R_) * k) << 16) | ((G_ + (sk[1] - G_) * k) << 8) | (B_ + (sk[2] * 1.08 - B_) * k)) >>> 0; } }

    if (P.heron) this.heron(g, A, T, L);
    this.reeds(g, A, T, L);
  },

  heron(g, A, T, L) {
    const { C, R, cw, ch, S, hx, hy, hh } = A, bg = g.bg, fg = g.fg, chars = g.chars, tall = smooth(-0.25, 0.35, Math.sin(T * 0.055) + 0.35 * Math.sin(T * 0.021)), kq = Math.round(tall * 24);
    if (!A.hv || A.hk !== kq) { // worked out only when it moves
      A.hk = kq; const l = [], k = kq / 24, c0 = Math.floor((hx - 0.36 * hh) / cw), c1 = Math.ceil((hx + 0.5 * hh) / cw), r0 = Math.floor((hy - 1.08 * hh) / ch), r1 = Math.ceil((hy + 0.75 * hh) / ch);
      for (let r = Math.max(0, r0); r <= Math.min(R - 1, r1); r++) for (let c = Math.max(0, c0); c <= Math.min(C - 1, c1); c++) {
        let m = 0, wet = 0; for (let s = 0; s < 4; s++) { const x = ((c + 0.25 + 0.5 * (s & 1)) * cw - hx) / hh, y = (hy - (r + 0.25 + 0.5 * (s >> 1)) * ch) / hh; if (y >= 0 ? inHeron(x, y, k) : inHeron(x, -y * 1.5, k)) { m |= 1 << s; if (y < 0) wet = 1; } }
        if (m) l.push(r * C + c, m, wet, r);
      } A.hv = l;
    }
    const l = A.hv, ink = [L.land[0] * 0.55 + 4, L.land[1] * 0.55 + 4, L.land[2] * 0.6 + 6];
    for (let q = 0; q < l.length; q += 4) {
      let i = l[q]; const m = l[q + 1]; if (l[q + 2]) { i += Math.round(1.3 * Math.sin(l[q + 3] * 0.9 + T * 1.5)); const o = bg[i], f = m === 15 ? 0.62 : 0.34; bg[i] = (BLACK | ((((o >> 16) & 255) * (1 - f) + ink[0] * f) << 16) | ((((o >> 8) & 255) * (1 - f) + ink[1] * f) << 8) | ((o & 255) * (1 - f) + ink[2] * f)) >>> 0; if (chars[i] !== 32 && f > 0.5) chars[i] = 32; continue; }
      if (!g.mask[i]) continue; const o = bg[i]; let a = ink; if ((m & 10) !== 10 && (m & 5)) a = ink; const rim = m !== 15 && (m & 2 || m & 8) && !(m & 1) ? 0.3 : 0; // the glow catches its edge
      const col = ((a[0] + (L.glow[0] * 0.7 - a[0]) * rim) << 16) | ((a[1] + (L.glow[1] * 0.7 - a[1]) * rim) << 8) | (a[2] + (L.glow[2] * 0.7 - a[2]) * rim);
      if (m === 15) { bg[i] = (BLACK | col) >>> 0; chars[i] = 32; } else { chars[i] = QUAD[m]; fg[i] = col; }
    }
    // rings round its legs, now and then
    const p = (T * 0.09) % 1, rad = 7 + 46 * p, a = (1 - p) * 0.4 * Math.min(1, p * 6); let li = -1; if (a > 0.02) for (let k = 0; k < 90; k++) { const an = (k / 90) * TAU, c = Math.round((hx + Math.cos(an) * rad * S) / cw), r = Math.round((hy + Math.sin(an) * rad * 0.26 * S) / ch), i = r * C + c; if (c < 0 || c >= C || r < A.rH || r >= R || chars[i] > 0x2500 || i === li) continue; li = i; const o = bg[i]; bg[i] = (BLACK | ((((o >> 16) & 255) + (L.glow[0] - ((o >> 16) & 255)) * a * 0.5) << 16) | ((((o >> 8) & 255) + (L.glow[1] - ((o >> 8) & 255)) * a * 0.5) << 8) | ((o & 255) + (L.glow[2] - (o & 255)) * a * 0.5)) >>> 0; }
  },

  reeds(g, A, T, L) {
    const { C, R, cw, ch, S } = A, chars = g.chars, bg = g.bg, mask = g.mask, l = L.land, G = L.glow, icw = 1 / cw;
    let cr = 0, cg = 0, cb = 0;
    const span = (x, w, r) => { // a stroke w mm wide across row r, soft at its edges
      const a = (x - w / 2) * icw, b = (x + w / 2) * icw; for (let c = Math.floor(a); c <= b; c++) { if (c < 0 || c >= C) continue; let k = Math.min(b, c + 1) - Math.max(a, c); if (k <= 0.03) continue; k = k > 0.94 ? 0.94 : k; const i = r * C + c; if (!mask[i]) continue; const o = bg[i];
        const x0 = (o >> 16) & 255, y0 = (o >> 8) & 255, z0 = o & 255; bg[i] = (BLACK | ((x0 + (cr - x0) * k) << 16) | ((y0 + (cg - y0) * k) << 8) | (z0 + (cb - z0) * k)) >>> 0; if (k > 0.35) chars[i] = 32; }
    };
    for (const p of A.reed) {
      const wind = 0.5 + 0.5 * sn(p.x * 0.006 / S - T * 0.55) + 0.22 * sn(T * 1.5 + p.ph), lean = (p.l + (0.07 + 0.2 * wind) * p.st) * 0.62, n = Math.ceil(p.h / ch), hz = 0.34 * p.d, ink0 = l[0] * 0.55 + L.sky[1][0] * 0.16 * p.d, ink1 = l[1] * 0.55 + L.sky[1][1] * 0.16 * p.d, ink2 = l[2] * 0.6 + L.sky[1][2] * 0.2 * p.d;
      const lit = 0.2 * (1 - Math.min(1, Math.abs(p.x - A.gx) / (A.mw * 0.95)));
      const at = (f) => p.x + p.h * lean * f * f;
      for (let k = 0; k <= n; k++) { const f = k / n, r = ((p.y - k * ch) / ch) | 0; if (r < 0 || r >= R) continue; const e = lit * f * f; cr = ink0 + G[0] * e; cg = ink1 + G[1] * e; cb = ink2 + G[2] * e * 0.7; span(at(f), p.wd * (1 - 0.72 * f), r); }
      if (p.cat) { const w = 1 - 0.75 * L.star; cr = ink0 * 0.8 + 14 * w; cg = ink1 * 0.7 + 7 * w; cb = ink2 * 0.6 + 4 * w; const m = Math.max(2, Math.round((13 * S) / ch)); for (let k = 0; k < m; k++) { const f = 0.9 - (k * ch) / p.h, r = ((p.y - f * p.h) / ch) | 0; if (r < 0 || r >= R) continue; span(at(f), (k === 0 || k === m - 1 ? 2.2 : 3.3) * S * (1.1 - 0.3 * p.d), r); } }
      for (const [dir, f0, len] of p.leaf) { // blades that rise beside the stem, then bow over
        cr = ink0; cg = ink1; cb = ink2; const L2 = p.h * len, m = Math.ceil((L2 * 0.8) / ch), x0 = at(f0), y0 = p.y - f0 * p.h; let last = 1e9;
        for (let k = 0; k <= m * 2; k++) { const u = k / (m * 2), x = x0 + dir * L2 * 0.62 * u * u + p.h * lean * u * 0.35, y = y0 - L2 * (1.25 * u - 0.75 * u * u * u), r = (y / ch) | 0; if (r === last || r < 0 || r >= R) continue; last = r; span(x, p.wd * (1.05 - 0.8 * u) + 0.9 * cw * u, r); } }
    }
  },
};

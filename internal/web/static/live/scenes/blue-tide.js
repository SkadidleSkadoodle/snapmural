// Blue Tide: a beach on a moonless night when the plankton glow. The light is only there because something moved.
const TAU = Math.PI * 2, BLACK = 0xff000000;
const clamp = (v, a = 0, b = 1) => (v < a ? a : v > b ? b : v);
const smooth = (a, b, x) => { const t = clamp((x - a) / (b - a)); return t * t * (3 - 2 * t); };
const lerp = (a, b, t) => a + (b - a) * t;
const hex = (s) => [parseInt(s.slice(1, 3), 16), parseInt(s.slice(3, 5), 16), parseInt(s.slice(5, 7), 16)];
const lerp3 = (a, b, t) => [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t, a[2] + (b[2] - a[2]) * t];
const DITHER = new Float32Array(4096); { let a = 9871; for (let k = 0; k < 4096; k++) { a = (Math.imul(a ^ (a >>> 15), 2246822519) + 1640531527) | 0; DITHER[k] = ((a ^ (a >>> 13)) >>> 0) / 4294967296; } }
const SIN = new Float32Array(4096); for (let k = 0; k < 4096; k++) SIN[k] = Math.sin((k / 4096) * TAU);
const sn = (x) => SIN[((x * 651.8986) | 0) & 4095];
const SECH = new Float32Array(260); for (let k = 0; k < 260; k++) { const c = Math.cosh(k / 64); SECH[k] = k > 250 ? 0 : 1 / (c * c); }
const QUAD = [32, 0x2598, 0x259d, 0x2580, 0x2596, 0x258c, 0x259e, 0x259b, 0x2597, 0x259a, 0x2590, 0x259c, 0x2584, 0x2599, 0x259f, 0x2588];

// the colour of the living light, from a stir to a blaze
const GN = 1024, GR = new Float32Array(GN), GG = new Float32Array(GN), GB = new Float32Array(GN);
{ const st = [[0, 0, 0, 0], [0.12, 0, 7, 26], [0.3, 1, 26, 86], [0.55, 5, 72, 172], [0.85, 22, 146, 226], [1.25, 104, 214, 246], [1.8, 196, 240, 246], [2.5, 226, 246, 246]];
  for (let k = 0; k < GN; k++) { const e = (k / GN) * 2.5; let q = 1; while (q < st.length - 1 && st[q][0] < e) q++; const a = st[q - 1], b = st[q], t = clamp((e - a[0]) / (b[0] - a[0])); GR[k] = lerp(a[1], b[1], t); GG[k] = lerp(a[2], b[2], t); GB[k] = lerp(a[3], b[3], t); } }
const GK = GN / 2.5;

// the night: sky from the horizon up, the last or first light at its foot, how much shows
const LIGHT = {
  dusk: { sky: ["#5f5560", "#3c4664", "#233156", "#121d40", "#0a112a"], glow: "#c87448", gk: 0.62, milk: 0.14, star: 0.36, sand: 1.18, tide: 0.75, cloud: 0.44, rain: 0 },
  night: { sky: ["#1c3049", "#15263f", "#0f1c37", "#0a132c", "#070b20"], glow: "#2f5468", gk: 0.32, milk: 1, star: 1, sand: 1, tide: 1, cloud: 0, rain: 0 },
  rain: { sky: ["#22344a", "#1a2a3e", "#152234", "#101a2b", "#0c1524"], glow: "#33505f", gk: 0.24, milk: 0.9, star: 0.95, sand: 1, tide: 1, cloud: 0.8, rain: 1 },
  dawn: { sky: ["#7d6a72", "#525a7a", "#303e66", "#1a274c", "#0f1734"], glow: "#d8957a", gk: 0.56, milk: 0.06, star: 0.2, sand: 1.12, tide: 0.42, cloud: 0.5, rain: 0 },
};
for (const l of Object.values(LIGHT)) { l.sky = l.sky.map(hex); l.glow = hex(l.glow); }
const STOPS = [0, 0.1, 0.3, 0.6, 1];
const HOURS = [[0, "dusk"], [0.03, "dusk"], [0.12, "night"], [0.53, "night"], [0.57, "rain"], [0.64, "rain"], [0.68, "night"], [0.88, "night"], [0.95, "dawn"], [0.98, "dawn"], [1, "dusk"]];
function lightAt(q) {
  let k = 1; while (k < HOURS.length - 1 && HOURS[k][0] < q) k++;
  const a = LIGHT[HOURS[k - 1][1]], b = LIGHT[HOURS[k][1]], t = smooth(HOURS[k - 1][0], HOURS[k][0], q), o = { sky: a.sky.map((c, i) => lerp3(c, b.sky[i], t)), glow: lerp3(a.glow, b.glow, t) };
  for (const f of ["gk", "milk", "star", "sand", "tide", "cloud", "rain"]) o[f] = lerp(a[f], b[f], t); return o;
}
function follow(L, to, k) { for (let s = 0; s < 5; s++) for (let e = 0; e < 3; e++) L.sky[s][e] += (to.sky[s][e] - L.sky[s][e]) * k; for (let e = 0; e < 3; e++) L.glow[e] += (to.glow[e] - L.glow[e]) * k; for (const f of ["gk", "milk", "star", "sand", "tide", "cloud", "rain"]) L[f] += (to[f] - L[f]) * k; }

// The beach is a bay: the waterline is an arc round a point out at sea, seen by someone standing on a low dune.
// Everything on the ground is in metres: X right, Z ahead; or along the shore (th) and out from it (d).
const F = 700, HC = 4.3, BX = -106, BZ = 125, RB = 150; // eye: focal length in units, height; the bay's centre and radius
const SN = 400, DN = 264, DZ0 = 0.16, DG = 0.016, J1 = 112, D0 = -12; // the grid the waves live on: along the shore, out to sea
const jOf = (d) => (d < 6 ? (d - D0) / DZ0 : J1 + 0.5 + Math.log(1 + ((d - 6) * DG) / DZ0) / DG);
const DJ = new Float32Array(DN); for (let j = 0; j < DN; j++) DJ[j] = j <= J1 ? D0 + j * DZ0 : 6 + ((Math.exp((j - J1 - 0.5) * DG) - 1) * DZ0) / DG;
const DMAX = DJ[DN - 1];
const SHORE = [[-70, 104], [-60, 116], [-52.6, 132.5], [-48.8, 143.4], [-46.5, 147.8], [-44.7, 149.4], [-39.3, 150.2], [-30.4, 152], [-20, 156], [0, 154], [30, 150], [70, 150], [120, 150]];
function shoreR(deg) { let k = 1; while (k < SHORE.length - 2 && SHORE[k + 1][0] < deg) k++; k = Math.max(1, Math.min(SHORE.length - 3, SHORE[k][0] > deg ? k - 1 : k)); const [x0, y0] = SHORE[k - 1], [x1, y1] = SHORE[k], [x2, y2] = SHORE[k + 1], [x3, y3] = SHORE[k + 2], h = x2 - x1, t = (deg - x1) / h, m1 = ((y2 - y0) / (x2 - x0)) * h, m2 = ((y3 - y1) / (x3 - x1)) * h, t2 = t * t, t3 = t2 * t; return (2 * t3 - 3 * t2 + 1) * y1 + (t3 - 2 * t2 + t) * m1 + (-2 * t3 + 3 * t2) * y2 + (t3 - t2) * m2; }
const TH0 = -66, TH1 = 100, TN = 2048, SR = new Float32Array(TN + 1), SL = new Float32Array(TN + 1), TI = new Float32Array(TN + 1), IT = new Float32Array(SN + 1);
{ for (let k = 0; k <= TN; k++) SR[k] = shoreR(TH0 + ((TH1 - TH0) * k) / TN); const dth = (((TH1 - TH0) / TN) * Math.PI) / 180; for (let k = 0; k <= TN; k++) SL[k] = (SR[Math.min(TN, k + 1)] - SR[Math.max(0, k - 1)]) / (2 * dth * SR[k]);
  let a = 0; for (let k = 0; k <= TN; k++) { const th = ((TH0 + ((TH1 - TH0) * k) / TN) * Math.PI) / 180, r = SR[k] - 3, X = BX + r * Math.cos(th), Z = BZ + r * Math.sin(th), q = Math.hypot(X, Z) + 4; TI[k] = a; a += (r * dth * Math.sqrt(1 + SL[k] ** 2)) / q; } for (let k = 0; k <= TN; k++) TI[k] *= (SN - 1.01) / a;
  let k = 0; for (let i = 0; i <= SN; i++) { while (k < TN - 1 && TI[k + 1] < i) k++; IT[i] = k + clamp((i - TI[k]) / (TI[k + 1] - TI[k] + 1e-9)); } }
const ARC = new Float32Array(SN + 1); // metres along the shore at each grid line, 0 in front of us
{ let a = 0; for (let i = 1; i <= SN; i++) { a += (IT[i] - IT[i - 1]) * (((TH1 - TH0) / TN) * Math.PI / 180) * 150 * Math.sqrt(1 + SL[Math.min(TN, IT[i] | 0)] ** 2); ARC[i] = a; } const k0 = ((-44.7 - TH0) / (TH1 - TH0)) * TN; let i0 = 0; while (IT[i0] < k0) i0++; const b = ARC[i0]; for (let i = 0; i <= SN; i++) ARC[i] -= b; }
const out = { k: 0, d: 0 };
function toShore(X, Z) { const x = X - BX, z = Z - BZ, r = Math.sqrt(x * x + z * z), th = (Math.atan2(z, x) * 180) / Math.PI, k = ((th - TH0) / (TH1 - TH0)) * TN; out.k = k; const q = clamp(k, 0, TN) | 0, d0 = SR[q] - r, m = d0 > 0 ? Math.exp(-d0 / 34) : 1; out.d = (150 + (SR[q] - 150) * m - r) / Math.sqrt(1 + (SL[q] * m) ** 2); return out; }
// from a place on the shore (metres along it, metres out) to the ground
function fromShore(s, d) { let i = 0, hi = SN; while (hi - i > 1) { const m = (i + hi) >> 1; if (ARC[m] <= s) i = m; else hi = m; } const f = clamp((s - ARC[i]) / (ARC[i + 1] - ARC[i] + 1e-9)), k = IT[i] + (IT[i + 1] - IT[i]) * f, q = Math.min(TN - 1, k | 0), fr = k - q, r = SR[q] + (SR[q + 1] - SR[q]) * fr, sl = SL[q] + (SL[q + 1] - SL[q]) * fr, th = ((TH0 + ((TH1 - TH0) * k) / TN) * Math.PI) / 180, c = Math.cos(th), n = Math.sin(th), l = Math.sqrt(1 + sl * sl); /* out to sea: across the shore's own direction */ const tx = (-n + sl * c) / l, tz = (c + sl * n) / l; return { X: BX + r * c - tz * d, Z: BZ + r * n + tx * d, tx, tz, i: i + f }; }

// how a swell travels: slower as the bottom comes up
const depth = (d) => 0.16 + 0.062 * Math.max(0, d);
const AGE = new Float32Array(1601); let ARRIVE = 0; { let d = 105, a = 0; AGE[0] = d; for (let k = 1; k <= 1600; k++) { for (let e = 0; e < 5; e++) if (d > 0) { d -= 0.9 * Math.sqrt(9.8 * depth(d)) * 0.005; a += 0.005; } AGE[k] = Math.max(0, d); if (d > 0) ARRIVE = k * 0.025; } }
const ageAt = (d) => { let k = 0; while (k < 1600 && AGE[k] > d) k++; return k * 0.025; };

function ranges(g, A) { // redone when he moves the picture about, since the screens then look at other cells
  const { C, R, rH } = A, mask = g.mask, c0 = (A.c0 = new Int16Array(R).fill(C)), c1 = (A.c1 = new Int16Array(R)); for (let r = 0; r < R; r++) for (let c = 0, o = r * C; c < C; c++) if (mask[o + c]) { if (c < c0[r]) c0[r] = c; c1[r] = c + 1; }
  const a = c0.slice(), b = c1.slice(); for (let r = rH; r < R; r++) for (let q = Math.max(rH, r - 16); q < r; q++) { if (a[q] < c0[r]) c0[r] = a[q]; if (b[q] > c1[r]) c1[r] = b[q]; } // the ground starts a little below the edge of the glass
  let g0 = C, g1 = 0; for (let r = rH; r < R; r++) { g0 = Math.min(g0, c0[r]); g1 = Math.max(g1, c1[r]); } A.g0 = g0; A.g1 = g1; A.lx = g0 * A.uw - A.cx; A.rx = g1 * A.uw - A.cx; A.sig = sigOf(g, A);
}
const sigOf = (g, A) => { let v = 0; const m = g.mask; for (let i = 0; i < m.length; i += 101) v = (v * 3 + m[i] + 1) % 1000003; return v; };
function build(g, old) {
  const C = g.cols, R = g.rows, n = C * R, cw = g.cw, ch = g.ch, P = g.params, M = g.anchor || g.main;
  const mx = M.c0 * cw, my = M.r0 * ch, mw = (M.c1 - M.c0 + 1) * cw, mh = (M.r1 - M.r0 + 1) * ch, S = mh / 300, uw = cw / S, uh = ch / S;
  const A = { C, R, n, cw, ch, S, uw, uh, mx, my, mw, mh, cx: (mx + 0.553 * mw) / S }; g._a = A;
  const rH = (A.rH = Math.round((my + 0.275 * mh) / ch)), GR_ = (A.GRn = R - rH), rnd = g.rand(1707), mask = g.mask;
  for (const f of ["q", "mom", "L", "waves", "fields", "wd", "beat", "bm", "plan", "W", "prints", "draw", "rings", "pt", "pk", "pod", "whale", "podAt", "whAt", "ghost", "shoe", "shoeW", "quiet", "pw", "win", "warm"]) A[f] = old ? old[f] : undefined;
  if (!old) { A.q = 0.12; A.W = { on: false, al: 0, want: 0, X: 0, Z: 15, hx: 1, hz: 0, v: 0, ph: 0, wk: 0, fl: 0, fs: 0, wet: 0, lit: 0.3, st: { ...POSE.stand }, pose: { ...POSE.stand } }; A.plan = []; A.prints = []; A.draw = { n: 0, on: false, keep: 40, p: new Float32Array(420 * 5) }; A.rings = []; A.pt = new Float32Array(PN * 8); A.pk = 0; A.shoe = [0, 0]; A.shoeW = [0, 0]; A.win = 1; }
  A.gl = new Float32Array(n); A.gt = new Int32Array(140000); A.gm = 0; A.rnd = rnd;
  A.pics = [0, 1, 2].map(() => new Uint32Array(n).fill(BLACK)); A.now = new Uint32Array(n).fill(BLACK);
  // which columns and rows are on a screen at all
ranges(g, A);

  // the ground, step by step from the feet to the horizon: which piece of shore each column sees there
  const rows = []; for (let r = R; r > rH + 0.01;) { const y = (r - rH) * uh, st = y > 40 ? 1 : y > 14 ? 0.5 : 0.25; rows.push([r - st, r - st / 2]); r -= st; }
  A.old = []; for (let k = 0; k < 34; k++) { const s = 11 - k * 0.62, p = fromShore(s, -7.4 - 0.9 * Math.sin(k * 0.16)), q = fromShore(s - 0.5, -7.4 - 0.9 * Math.sin(k * 0.16 + 0.13)), l = Math.hypot(q.X - p.X, q.Z - p.Z), hx = (q.X - p.X) / l, hz = (q.Z - p.Z) / l, sd = k % 2 ? 0.13 : -0.13; A.old.push([p.X + hz * sd, p.Z - hx * sd, hx, hz]); }
  const K = (A.K = rows.length), C2 = (A.C2 = C >> 1); A.y0 = new Float32Array(K); A.hs = new Float32Array(K); A.zk = new Float32Array(K); A.gi = new Int32Array(K * C2); A.gf = new Float32Array(K * C2); A.gj = new Float32Array(K * C2); A.ge = new Int32Array(K * C2); A.hz = new Float32Array(K); A.sandN = new Float32Array(K * C2); A.sandD = new Float32Array(K * C2); A.tv = new Int32Array(K);
  for (let k = 0; k < K; k++) {
    const y = (rows[k][1] - rH) * uh, Z = (F * HC) / y; A.y0[k] = k === K - 1 ? rH - 0.001 : rows[k][0]; A.zk[k] = Z; A.hs[k] = (1.45 * F) / Z / uh; A.hz[k] = 0.85 * (1 - Math.exp(-Math.max(0, Z - 25) / 330)); A.tv[k] = (rows[k][1] - rH) * 4.6 - 260 / (1 + y * 0.03);
    for (let c = 0, o = k * C2; c < C2; c++, o++) {
      const X = (((c * 2 + 1) * uw - A.cx) * Z) / F, p = toShore(X, Z), d = p.d; let gi;
      if (p.k < 0 || p.k > TN - 1 || d > DMAX - 6) gi = -1; else if (d < D0 + 0.4) gi = -2; else { const q = p.k | 0, i = TI[q] + (TI[q + 1] - TI[q]) * (p.k - q), jf = Math.min(DN - 3, Math.max(0, jOf(d))), j = jf | 0; gi = j * SN + Math.min(SN - 2, i | 0); A.gf[o] = i - (i | 0); A.gj[o] = jf - j; A.ge[o] = jf - j > 0.12 + 0.76 * g.hash(c, k * 3 + 1) ? gi + SN : gi; }
      A.gi[o] = gi;
      if (d < 8) { const dry = smooth(-4.5, -9, d), n1 = g.noise(X * 0.55, Z * 0.7, 3), rp = Math.sin(d * 12.5 + 6 * n1 + 1.1 * Math.sin(X * 1.7 + 3 * n1) + X * 0.8), big = g.noise(X * 0.35, Z * 0.7, 1), h = g.hash(c, k), am = (0.2 + 0.8 * dry) * smooth(24, 11, Z) * (0.1 + 0.62 * smooth(0.3, 0.75, g.noise(X * 0.3 + 9, Z * 0.55, 5))); let v = 0.8 + 0.3 * big + 0.17 * (h - 0.5) + am * (rp > 0 ? 0.62 * rp * rp : -0.16 + 0.12 * rp);
        if (Z < 21 && d < -5) for (const p of A.old) { const a = X - p[0], b = Z - p[1], u = (a * p[2] + b * p[3]) / 0.21, w = (a * p[3] - b * p[2]) / 0.085, q = u * u + w * w; if (q < 2.2) { v *= q < 1 ? 0.8 : 1.1; break; } } // somebody was here before
        A.sandN[o] = v; A.sandD[o] = 0.55 * Math.exp(Math.min(0, d + 1.5) / 4.2) * (v > 0.95 ? 0.4 + 2.6 * (v - 0.95) : 0.4 * v); }
    }
  }
  // foam lace: the edges between bubbles. And a skin of ripples
  const TX = 512, lace = (A.lace = new Uint8Array(TX * TX)), nc = 22, pts = []; for (let k = 0; k < nc * nc; k++) pts.push(rnd(), rnd());
  for (let y = 0; y < TX; y++) for (let x = 0; x < TX; x++) { const wx = (x / TX) * nc + 0.35 * sn((y / TX) * TAU * 6 + 9) + 0.2 * sn((x / TX) * TAU * 9 + (y / TX) * TAU * 4 + 9), wy = (y / TX) * nc + 0.35 * sn((x / TX) * TAU * 7 + 9), ix = Math.floor(wx), iy = Math.floor(wy); let a = 9, b = 9; for (let q = -1; q <= 1; q++) for (let p = -1; p <= 1; p++) { const X = ix + p, Y = iy + q, o = ((((Y % nc) + nc) % nc) * nc + (((X % nc) + nc) % nc)) * 2, dx = X + pts[o] - wx, dy = Y + pts[o + 1] - wy, e = dx * dx + dy * dy; if (e < a) { b = a; a = e; } else if (e < b) b = e; } const e = Math.sqrt(b) - Math.sqrt(a); lace[y * TX + x] = 255 * clamp((1 - e * 1.55) * 0.82 + 0.18 * g.hash(x, y)); }
  const rip = (A.rip = new Uint8Array(TX * TX)); { const w = []; for (let k = 0; k < 14; k++) w.push([Math.round((rnd() - 0.5) * 8), Math.round(5 + rnd() * 26), rnd() * TAU, 0.6 + rnd()]); for (let y = 0; y < TX; y++) for (let x = 0; x < TX; x++) { let v = 0; for (const p of w) v += p[3] * sn(((x * p[0] + y * p[1]) / TX) * TAU + p[2] + 1.6 * sn((x / TX) * TAU * (2 + (p[1] % 5)) + p[2]) + 80); rip[y * TX + x] = 255 * clamp(0.5 + v * 0.085); } }
  if (!A.fields) A.fields = { H: new Float32Array(SN * DN), E: new Float32Array(SN * DN), F: new Float32Array(SN * DN), W: new Float32Array(SN * DN), Q: new Float32Array(SN * DN), V: new Float32Array(SN * DN), xe: new Float32Array(SN), u: new Float32Array(SN), off: new Float32Array(SN) };
  for (const f of ['Q', 'W']) A.fields[f].fill(1, 100 * SN); A.gB = new Uint32Array(n - rH * C).fill(0xff101c2c); A.gC = new Uint32Array(n - rH * C).fill(32); A.gF = new Uint32Array(n - rH * C); A.bu = new Float32Array(C2 * (R - rH)); A.gs = new Uint16Array(K * C2); for (let o = 0; o < K * C2; o++) A.gs[o] = A.gi[o] >= 0 ? A.gi[o] % SN : 0;
  A.upx = new Float32Array(C); A.upy = new Float32Array(C); A.upz = new Float32Array(C); A.top = new Float32Array(C); A.rc = new Int32Array(C); A.fr = new Float32Array(C); A.ar = new Float32Array(C); A.ag = new Float32Array(C); A.ab = new Float32Array(C); A.ae = new Float32Array(C); A.af = new Float32Array(C);
  // bloom: a coarse picture of all light, blurred, one frame old
  A.bw = (C >> 3) + 2; A.bh = (R >> 2) + 2; A.bl = new Float32Array(A.bw * A.bh); A.bs = new Float32Array(A.bw * A.bh); A.bt = new Float32Array(A.bw * A.bh); A.fl = new Float32Array(A.bw); A.fq = new Float32Array(A.bw);
  galaxy(g, A); stars(g, A, rnd);
  // land round the far side of the bay
  A.hill = new Float32Array(C); A.hil2 = new Float32Array(C); for (let c = 0; c < C; c++) { const x = c * uw - A.cx, u = smooth(70, 470, x); A.hil2[c] = x < 40 ? 0 : smooth(40, 90, x) * (5 + 40 * smooth(150, 520, x) * (0.7 + 0.6 * g.noise(x * 0.009, 4, 0)) + 5 * g.noise(x * 0.04, 9, 0)); A.hill[c] = x < 60 ? 0 : smooth(56, 74, x) * (7 + 14 * u + 9 * g.noise(x * 0.021, 14, 0) + 3 * g.noise(x * 0.11, 3, 0)) + 26 * smooth(330, 620, x); }
  A.hzAt = (Z) => 0.85 * (1 - Math.exp(-Math.max(0, Z - 25) / 330)); props(g, A); A.fn = 0;
}

// the Milky Way, laid out flat: l along it, b across
const GW = 1240, GH = 300, GP = 1.4, CW = 640, CH = 200;
function galaxy(g, A) {
  const T = (A.gal = [0, 1, 2].map(() => new Uint8Array(GW * GH)));
  const fbm = (x, y, z, o) => { let v = 0, a = 0.5, s = 0; for (let k = 0; k < o; k++) { v += a * g.noise(x + 50, y + 50, z + k * 7); s += a; const X = x * 1.62 - y * 1.18; y = x * 1.18 + y * 1.62; x = X; a *= 0.56; } return v / s; };
  for (let y = 0; y < GH; y++) for (let x = 0; x < GW; x++) {
    const l = (x - GW / 2) * GP, b = (y - GH / 2) * GP, bulge = Math.exp(-((l / 118) ** 2)), core = Math.exp(-((l / 265) ** 2)), o = y * GW + x, ab = Math.abs(b), wd = 42 + 30 * bulge + 14 * core; if (ab > wd * 3.1) continue;
    const u = b + (fbm(l * 0.006, 7, 61, 2) - 0.5) * 46, d1 = (u / wd) ** 2; let br = (Math.exp(-d1) + 0.24 * Math.exp(-d1 * 0.24)) * smooth(200, 90, ab) * smooth(860, 380, l) * smooth(-868, -520, l);
    const c1 = fbm(l * 0.013 + 4, u * 0.021, 62, 4), c2 = fbm(l * 0.05, b * 0.06, 71, 2); br *= (0.4 + 0.62 * core + 0.3 * bulge + 0.14 * Math.exp(-(((l - 470) / 150) ** 2))) * (0.34 + 1.2 * smooth(0.25, 0.78, c1)) * (0.6 + 0.8 * c2);
    // the dark river of dust that splits it, frayed at its banks, with side streams
    const f1 = fbm(l * 0.02 + 9, b * 0.03, 81, 4), f2 = fbm(l * 0.045, b * 0.075 + l * 0.02, 84, 3), rv = u + 5 + 60 * (f1 - 0.5) + 12 * Math.sin(l * 0.011), w1 = 8 + 12 * g.noise(l * 0.016, 8, 83) + 5 * core, f3 = fbm(l * 0.11, b * 0.15 + l * 0.05, 87, 2), rf = 0.86 * Math.exp(-(Math.abs(rv / w1) ** 1.35) * (0.3 + 1.1 * f2 + 0.9 * f3)) * smooth(-800, -480, l) * smooth(700, 300, l);
    const rd = 1 - Math.abs(fbm(l * 0.024 + 2, b * 0.036 + l * 0.01, 90, 4) * 2 - 1), sd = smooth(0.78, 0.99, rd) * smooth(100, 5, Math.abs(u)) * 0.5, pt = smooth(0.5, 0.78, f2 * 0.6 + f3 * 0.4) * smooth(80, 0, Math.abs(u)) * 0.5, dust = 1 - (1 - rf) * (1 - sd) * (1 - pt);
    br *= 1 - dust; const warm = clamp(core * 0.8 + 0.3 * bulge - 0.1) * smooth(0.12, 0.75, br) * smooth(95, 30, Math.abs(u)), red = clamp(dust * 1.2 * (1 - dust));
    let R = lerp(136, 234, warm) + 14 * red, G = lerp(166, 212, warm) - 16 * red, B = lerp(232, 188, warm) - 34 * red;
    let pr = 0; for (const [nl, nb, nr] of [[-34, 16, 5.5], [-14, -22, 4], [46, 17, 4.5], [112, -9, 5], [238, 10, 6.5], [-140, 14, 4], [388, -18, 8]]) pr += Math.exp(-(((l - nl) ** 2 + (b - nb) ** 2) / (nr * nr)));
    br = 0.6 * (1 - Math.exp(-br * 1.2)); const h = g.hash(x, y), tn = g.hash(x + 7, y + 3); br *= h > 0.95 ? 1.55 : h > 0.85 ? 1.18 : 0.93; if (h > 0.95) { R *= 0.86 + 0.28 * tn; B *= 1.14 - 0.28 * tn; } pr *= 0.6;
    T[0][o] = clamp(R * br + 60 * pr, 0, 255); T[1][o] = clamp(G * br + 16 * pr, 0, 255); T[2][o] = clamp(B * br + 34 * pr, 0, 255);
  }
  const cl = (A.cl = new Uint8Array(CW * CH)), cf = (x, y) => { const w = 0.5 * g.noise(x * 0.012, y * 0.03, 5); return fbm(x * 0.0115, y * 0.036 + w, 40, 5); }; for (let y = 0; y < CH; y++) for (let x = 0; x < CW; x++) { let v = cf(x, y); if (x > CW - 120) { const k = smooth(CW - 120, CW, x); v += (cf(x - CW, y) - v) * k; } cl[y * CW + x] = 255 * clamp((v - 0.22) / 0.56); } // cloud, joined up with itself
  // the same, out of focus, for the water
  A.gaw = T.map((t) => { const t1 = new Float32Array(GW * GH), t2 = new Uint8Array(GW * GH); const box = (src, dst, len, cnt, st, ln, w) => { for (let k = 0; k < cnt; k++) { let a = 0; const o = k * ln; for (let e = -w; e < len; e++) { if (e + w < len) a += src[o + (e + w) * st]; if (e - w - 1 >= 0) a -= src[o + (e - w - 1) * st]; if (e >= 0) dst[o + e * st] = a / (2 * w + 1); } } }; box(t, t1, GW, GH, 1, GW, 14); const t3 = new Float32Array(GW * GH); box(t1, t3, GH, GW, GW, 1, 12); t2.set(t3); return t2; });
  { const [r, q, b] = A.gaw; for (let k = 0; k < r.length; k++) { const l = 0.3 * r[k] + 0.45 * q[k] + 0.25 * b[k]; r[k] = l * 0.78 + r[k] * 0.1; q[k] = l * 0.92 + q[k] * 0.08; b[k] = Math.min(255, l * 1.2); } }
  A.pole = [A.cx - 560, 760]; A.core = [A.cx - 75, 222]; A.tilt = 0.8; // where the core stands, and which way the band leans, in the middle of the night
}
function cover(A, x, h, amt, off) { // how much cloud stands at a point of the sky
  const u = (x + off) / 3.4, v = 150 * Math.sqrt(Math.max(0, h) / 640) * 1.15, a = u | 0, fu = u - a, b = v > CH - 2 ? CH - 2 : v | 0, fv = v > CH - 2 ? 0 : v - b, i = a % CW, j = (a + 1) % CW, o = b * CW, c = A.cl, n = ((c[o + i] * (1 - fu) + c[o + j] * fu) * (1 - fv) + (c[o + CW + i] * (1 - fu) + c[o + CW + j] * fu) * fv) / 255, t = (n - 1 + amt * 0.86) * 3.2; return t < 0 ? 0 : t > 1 ? 1 : t * t * (3 - 2 * t); }
const galPt = [0, 0];
function toGal(A, x, h, cs, si) { // sky point (units, up from the horizon) to the band's own coordinates, with the sky turned
  const dx = x - A.pole[0], dy = h - A.pole[1], X = A.pole[0] + dx * cs - dy * si - A.core[0], Y = A.pole[1] + dx * si + dy * cs - A.core[1], ct = Math.cos(A.tilt), st = Math.sin(A.tilt); galPt[0] = X * ct + Y * st; galPt[1] = -X * st + Y * ct; return galPt; }
function stars(g, A, rnd) {
  const TINT = [[176, 200, 255], [214, 224, 255], [255, 248, 232], [255, 216, 168], [255, 190, 140]], N = 21000, W = A.C * A.uw; const l = []; const sky = A.rH * A.uh;
  for (let k = 0; k < N; k++) { const x = -260 + rnd() * (W + 520), h = -260 + rnd() * (sky + 520), p = toGal(A, x, h, 1, 0), band = Math.exp(-((p[1] / 72) ** 2)), m = rnd(), z = rnd(); if (rnd() > 0.26 + 0.74 * band) continue; const b = k < 90 ? 1.1 + 0.9 * m * m : 0.14 + 0.36 * m * m + 0.5 * m ** 12; l.push(x - A.pole[0], h - A.pole[1], b, rnd() * TAU, 0.4 + rnd(), z < 0.3 ? 0 : z < 0.62 ? 1 : z < 0.84 ? 2 : z < 0.95 ? 3 : 4); }
  A.st = new Float32Array(l); A.tint = TINT;
}

// a wave: born far out, uneven along its length, so it breaks here first and then there
function launch(g, A, amp, age = 0, run = 0) {
  const w = { amp, t: age, a0: age, grow: age > 0 ? 0 : 1, seed: A.wd.n++, dl: new Float32Array(SN), am: new Float32Array(SN), tb: new Float32Array(SN), hb: new Float32Array(SN), run: new Float32Array(SN) }, z = w.seed * 3.7 + 1, sk = (g.hash(w.seed, 5) - 0.5) * 0.045;
  for (let i = 0; i < SN; i++) { const s = ARC[i]; w.dl[i] = 2.4 * (g.noise(s * 0.021 + 40, z, 1) - 0.5) + 0.8 * (g.noise(s * 0.09 + 40, z, 2) - 0.5) + clamp(s * sk, -2.5, 2.5); const am = (w.am[i] = amp * (0.5 + 0.8 * smooth(0.2, 0.8, g.noise(s * 0.034 + 40, z, 3)) + 0.2 * (g.noise(s * 0.16 + 40, z, 4) - 0.5)));
    let d = 60; while (d > 1.2 && am * (1 + 0.95 * Math.exp(-d / 26)) < 0.72 * depth(d)) d -= 0.25; w.tb[i] = ageAt(d); w.hb[i] = am * (1 + 0.95 * Math.exp(-d / 26));
    const lb = (wd, k) => { const p = s / wd + 1.1 * g.noise(s * 0.06 + 40, z, k) + w.seed * 0.37 + k, n = Math.floor(p), f = 2 * (p - n) - 1; return Math.sqrt(1 - f * f) * (0.45 + 0.55 * g.hash(n + 500, w.seed * 7 + k)); }, l1 = lb(6.8, 8), l2 = 0.8 * lb(4.1, 9), lob = Math.max(l1, l2) + 0.12 * Math.min(l1, l2), edge = 0.36 + 0.64 * smooth(-13.5, -8.5, s);
    w.run[i] = (run ? run * (0.86 + 0.2 * lob) : (1.1 + 5.2 * amp ** 1.15) * (0.62 + 0.52 * lob) * (1 - 0.16 * Math.exp(-(((s - 2) / 6) ** 2)))) * edge; }
  for (let p = 0; p < 6; p++) for (let i = 1, a = w.tb[0]; i < SN - 1; i++) { const b = w.tb[i]; w.tb[i] = 0.25 * a + 0.5 * b + 0.25 * w.tb[i + 1]; a = b; }
  w.mt = 1e9; for (let i = 0; i < SN; i++) w.mt = Math.min(w.mt, w.tb[i]); w.lp = new Float32Array(SN); { let i = 0, k = 0; while (i < SN) { const n = Math.round(5 + 19 * g.hash(k, w.seed * 5 + 1) ** 1.7), a = 0.2 + g.hash(k, w.seed * 5 + 2), sk = 0.7 * (g.hash(k, w.seed * 5 + 3) - 0.5); k++; for (let e = 0; e < n && i < SN; e++, i++) { const f = (2 * (e + 0.5)) / n - 1; w.lp[i] = a * (0.3 + 0.7 * Math.sqrt(1 - f * f)) * (1 + sk * f) * (0.72 + 0.56 * g.noise(i * 0.55, w.seed * 3.1, 77)); } } for (let p = 0; p < 2; p++) for (let i = 1, a = w.lp[0]; i < SN - 1; i++) { const b = w.lp[i]; w.lp[i] = 0.25 * a + 0.5 * b + 0.25 * w.lp[i + 1]; a = b; } } // the lip falls in curtains, no two as wide or as long
  for (const f of [w.tb, w.hb, w.dl, w.run]) for (let p = 0; p < 3; p++) for (let i = 1, a = f[0]; i < SN - 1; i++) { const b = f[i]; f[i] = 0.25 * a + 0.5 * b + 0.25 * f[i + 1]; a = b; }
  A.waves.push(w);
}
const cD = new Float32Array(SN), cH = new Float32Array(SN), cF = new Float32Array(SN), cB = new Float32Array(SN), cR = new Float32Array(SN), cP = new Float32Array(SN), cL = new Float32Array(SN), cT = new Float32Array(SN);
function sea(g, A, dt, T) {
  const { H, E, F: Fo, W, Q, V, xe, u, off } = A.fields, rip = A.rip;
  H.fill(0); const kE = Math.exp(-dt / 1.5), kE2 = Math.exp(-dt / 2.6), kF = Math.exp(-dt / 5.5), kF2 = Math.exp(-dt / 9), JB = 208;
  // what is on the sand slides up with the water and back down with it
  const JS = 124; for (let i = 0; i < SN; i++) off[i] += u[i] * dt;
  for (let j = 0; j < JB * SN; j++) { const sw = j < J1 * SN, e = E[j], f = Fo[j]; if (e > 0) E[j] = e < 0.004 ? 0 : e * (sw ? kE2 : kE); if (f > 0) Fo[j] = f < 0.01 ? 0 : f * (sw ? kF2 : kF); }
  for (let j = 0; j < J1 * SN; j++) W[j] = W[j] > dt * 0.03 ? W[j] - dt * 0.03 : 0;
  adv(E, u, dt, JS); adv(Fo, u, dt, JS);
  xe.fill(-9); u.fill(0);
  for (let q = A.waves.length - 1; q >= 0; q--) {
    const w = A.waves[q]; w.t += dt; { const to = A.pod && A.pod.t < 34 ? 0.45 : A.whale && A.whale.t < 34 ? 0.45 : 1; if (w.t < w.mt || w.t < 4) w.grow += clamp(to - w.grow, -dt / 5, dt / 4); } if (w.t > ARRIVE + 22) { A.waves.splice(q, 1); continue; }
    let j0 = DN, j1 = 0; const tx = (w.seed * 137) & 511;
    for (let i = 0; i < SN; i++) {
      const a = w.t - w.dl[i]; cR[i] = 0; cH[i] = 0; cL[i] = 0; if (a <= 0) continue;
      const kk = a * 40, k0 = kk | 0; if (k0 < 1599 && a < ARRIVE + 1.2) {
        const D = AGE[k0] + (AGE[k0 + 1] - AGE[k0]) * (kk - k0) - Math.max(0, a - ARRIVE) * 1.5, b = a - w.tb[i], dp = depth(D); let h = w.am[i] * (1 + 0.95 * Math.exp(-D / 26)) * w.grow * smooth(0, 5, a - w.a0 * 0); const st = clamp(h / (0.72 * dp));
        if (b > 0) h = Math.min(h, lerp(w.hb[i], 0.5 * dp + 0.1, smooth(0, 2.6, b))) * smooth(ARRIVE + 1.2, ARRIVE - 1, a);
        cD[i] = D; cH[i] = h; const s2 = st * st; const Lf = Math.max(1.9 * (DZ0 + DG * Math.max(0, D - 6)), lerp(6.5, 0.75 * h + 0.35, s2)), Lb = lerp(7.5, 3.4 * h + 0.6, st); cF[i] = 1 / Lf; cB[i] = 1 / Lb;
        cL[i] = 0.3 * smooth(0.82, 1, st) * w.grow;
        cP[i] = b > 0 ? 0.1 + ((b * b * 1.3 + b * 0.5) / (0.45 + h)) * (0.12 + 1.35 * w.lp[i]) : 0; if (b > 0) cT[i] = smooth(0.2, 1, b), cH[i] = h *= 0.86 + 0.2 * w.lp[i] + 0.05 * sn(i * 0.9 + T * 3 + tx), cR[i] = (0.5 + 0.95 * Math.exp(-b / 1.1)) * (b < 2 ? lerp(0.55 + 0.6 * w.lp[i], 1, b / 2) : 1) * smooth(0, 0.25, b) * Math.exp(-b / 15) * (0.5 + 0.55 * Math.min(1.1, w.hb[i])) * w.grow;
        const a0 = jOf(Math.max(D0, D - 3.9 * Lf)) | 0, a1 = Math.min(DN - 1, jOf(D + 3.9 * Lb) | 0); if (a0 < j0) j0 = a0; if (a1 > j1) j1 = a1;
      }
      const ta = a - ARRIVE; if (ta > -0.2) { // the thin sheet: thrown up the sand, slowed by the slope, then drawn back
        const X = w.run[i] * w.grow, ac = 0.62, v0 = Math.sqrt(2 * ac * X), tu = v0 / ac; let x, v, fl; if (ta < tu) { x = v0 * Math.max(0, ta) - 0.5 * ac * ta * ta; v = v0 - ac * ta; fl = 0.35 + 0.75 * (v / 2.6); } else { const z = (ta - tu) / (tu * 1.25); x = X * (1 - z * z); v = (-2 * z * X) / (tu * 1.25); fl = 0.3 * (1 - z * 2.5); if (z > 1.05) { x = -9; } }
        if (x > xe[i]) { xe[i] = x; u[i] = x > -1 ? v : 0; }
        if (fl > 0 && x > 0 && x > xe[i] - 0.3) { const j = (-x - D0) / DZ0, e0 = Math.max(0, Math.round(j - 0.6)), e1 = Math.min(J1, Math.round(j + 1.2 + 2.2 * Math.max(0, v) / 2)); const nz = 0.55 + 0.75 * (rip[((i * 9) & 511) + ((((w.seed * 71) & 511) + ((T * 14) | 0)) & 511) * 512] / 255); for (let e = e0; e <= e1; e++) { const o = e * SN + i, z = fl * nz * (e === e0 ? 1 : 0.8 / (1 + (e - e0) * 0.5)) * w.grow; if (z > E[o]) E[o] = z; if (z * 1.3 > Fo[o]) Fo[o] = Math.min(0.9, z * 1.3); } }
      }
    }
    if (w.t < ARRIVE) for (let q = 0; q < 26; q++) { const i = (A.rnd() * SN) | 0, b = w.t - w.dl[i] - w.tb[i]; if (b < 0.05 || b > 1.5 || cR[i] < 0.25 || cH[i] < 0.25 || w.lp[i] < 0.4) continue; const p = fromShore(ARC[i], cD[i]), z = F / p.Z; if (p.Z < 4 || p.Z > 90) continue; const v = (0.35 + 0.9 * A.rnd()) * z * Math.min(1.3, cH[i] + 0.3); spark(A, z * p.X, z * (HC - cH[i] * 1.02), (A.rnd() - 0.35) * z * 0.9, -v, z * HC, 0.6 + 0.6 * A.rnd(), 0.4 + 0.45 * A.rnd()); } // spray, thrown up along it
    for (let j = j0; j <= j1; j++) { const dj = DJ[j], o0 = j * SN, ny = ((j * 7 + ((T * 9) | 0)) & 511) * 512; for (let i = 0; i < SN; i++) { const h = cH[i]; if (h === 0) continue; const x = dj - cD[i], q = x < 0 ? -x * cF[i] : x * cB[i]; if (q >= 3.9) continue; const s = SECH[(q * 64) | 0], o = o0 + i; H[o] += h * s;
      const ro = cR[i]; if (ro > 0.02) { const z = x > 0 ? (q < 0.5 ? 1 - q * 2 : 0) : q < 0.42 ? 1 : cT[i] * (q < 1 ? 0.12 + 0.35 * (q - 0.42) : q < 2 ? 0.3 + 0.9 * (q - 1) : q < 2.5 ? 1.2 - 2.4 * (q - 2) : 0) + (q < 0.8 ? (0.8 - q) * 1.6 : 0), pr = x < 0 ? (cP[i] - q) * 5 : 1; if (z > 0 && pr > 0) { const nz = 0.45 + 1.0 * (rip[((i * 4 + tx) & 511) + ny] / 255), v = ro * z * nz * (pr < 1 ? pr : 1); if (v > E[o]) E[o] += (v - E[o]) * 0.6; if (v > Fo[o]) Fo[o] = Math.min(0.86, v); } } else if (cL[i] > 0.02 && q < 0.7) { const v = cL[i] * (1 - q / 0.7) * rip[((i * 11 + tx) & 511) + ny] / 160; if (v > E[o]) E[o] += (v - E[o]) * 0.3; } } }
  }
  for (let i = 1, ty = ((T * 2.2) | 0) & 511; i < SN - 1; i++) { const x = Math.max(xe[i], 0), j = ((-x - D0) / DZ0) | 0; for (let e = 0; e < 4; e++) { const o = (j + e) * SN + i, v = (0.34 - 0.07 * e) * (rip[((i * 7) & 511) + (((ty + e * 31) & 511) << 9)] / 255 - 0.2); if (v > E[o]) E[o] = v; if (v * 1.5 > Fo[o]) Fo[o] = v * 1.5; } }
  // the water's edge, and how the surface leans
  for (let j = 0; j < DN; j++) { const o0 = j * SN, d = DJ[j], ja = j > 0 ? -SN : 0, jb = j < DN - 1 ? SN : 0, ih = 1 / (DJ[Math.min(DN - 1, j + 1)] - DJ[Math.max(0, j - 1)]); if (d < 5) for (let i = 0; i < SN; i++) { const o = o0 + i, e = (Math.max(xe[i], 0) + d) / 0.3; Q[o] = e < 0 ? 0 : e > 1 ? 1 : e; if (e > 0) W[o] = 1; V[o] = (H[o + jb] - H[o + ja]) * ih; } else for (let i = 0; i < SN; i++) { const o = o0 + i; V[o] = (H[o + jb] - H[o + ja]) * ih; } }
}
const row = new Float32Array(SN), row2 = new Float32Array(SN);
function adv(f, u, dt, JS) { // moves the field towards the land by u * dt, one grid line of shore at a time
  const k = dt / DZ0; row.set(f.subarray(0, SN)); // j falls towards the land: new[j] = old[j + u k]
  for (let j = 0; j < JS; j++) { const o = j * SN; const nx = o + SN; row2.set(f.subarray(o, o + SN)); const fade = j > J1 - 10 ? (JS - j) / (JS - J1 + 10) : 1; for (let i = 0; i < SN; i++) { const s = u[i] * k * fade; if (s === 0) continue; const c = row2[i]; f[o + i] = s > 0 ? c + (f[nx + i] - c) * (s > 1 ? 1 : s) : c + (row[i] - c) * (s < -1 ? 1 : -s); } row.set(row2); }
}

// ---------------------------------------------------------------- things with a body
// light gathered from everything small that moves, then turned to colour once
function add(A, i, e) { const G = A.gl; if (G[i] === 0) A.gt[A.gm++] = i; G[i] += e; }
function splat(A, x, y, rx, ry, e) { // x, y in units: across from the middle of the main screen, down from the horizon
  const { C, R, uw, uh, cx, rH } = A, fx = (x + cx) / uw - 0.5, fy = rH + y / uh - 0.5, ax = Math.max(0.6, rx / uw), ay = Math.max(0.55, ry / uh), c0 = Math.max(0, Math.ceil(fx - 2 * ax)), c1 = Math.min(C - 1, Math.floor(fx + 2 * ax)), r0 = Math.max(0, Math.ceil(fy - 2 * ay)), r1 = Math.min(R - 1, Math.floor(fy + 2 * ay)); if (A.gm > A.gt.length - 4000) return;
  for (let r = r0; r <= r1; r++) { const dy = (r - fy) / ay, y2 = dy * dy; for (let c = c0; c <= c1; c++) { const dx = (c - fx) / ax, q = dx * dx + y2; if (q < 4) { const w = 1 - q * 0.25; add(A, r * C + c, e * w * w); } } } }
function deep(A, x, y, rx, ry, e) {
  const { C, R, uw, uh, cx, rH, rip } = A, T = A.T, fx = (x + cx) / uw - 0.5, fy = rH + y / uh - 0.5, ax = Math.max(0.6, rx / uw), ay = Math.max(0.55, ry / uh), c0 = Math.max(0, Math.ceil(fx - 2 * ax)), c1 = Math.min(C - 1, Math.floor(fx + 2 * ax)), r0 = Math.max(rH + 1, Math.ceil(fy - 2 * ay)), r1 = Math.min(R - 1, Math.floor(fy + 2 * ay)), t1 = (T * 11) | 0, t2 = (T * 7) | 0; if (A.gm > A.gt.length - 4000) return;
  for (let r = r0; r <= r1; r++) { const dy = (r - fy) / ay, y2 = dy * dy, q1 = ((r * 29 + t1) & 511) << 9, q2 = ((r * 17 - t2) & 511) << 9; for (let c = c0; c <= c1; c++) { const dx = (c - fx) / ax, q = dx * dx + y2; if (q < 4) { const w = 1 - q * 0.25, z = (rip[q1 + ((c + t2) & 511)] + rip[q2 + ((c * 2) & 511)]) * 0.00392 - 0.55; if (z > 0) add(A, r * C + c, e * w * w * z * 2); } } } }
function resolve(g, A) { const { gl, gt, C, bw, bs } = A, bg = g.bg, fg = g.fg, chars = g.chars, gain = A.glo * (0.35 + 0.65 * A.L.tide); for (let k = 0; k < A.gm; k++) { const i = gt[k], e = gl[i] * gain; gl[i] = 0; if (e < 0.015) continue; const q = e > 2.49 ? GN - 1 : (e * GK) | 0, o = bg[i], r = (i / C) | 0, c = i - r * C, x = Math.min(255, ((o >> 16) & 255) + GR[q]), y = Math.min(255, ((o >> 8) & 255) + GG[q]), z = Math.min(255, (o & 255) + GB[q]); bg[i] = (BLACK | (x << 16) | (y << 8) | z) >>> 0; bs[(r >> 2) * bw + (c >> 3)] += e * 0.8; if (e > 0.45 && chars[i] === 32 && ((i * 7919) & 7) < 3) { chars[i] = e > 1 ? 0x2a : 0xb7; fg[i] = (Math.min(255, x * 1.2 + 40) << 16) | (Math.min(255, y * 1.15 + 40) << 8) | Math.min(255, z + 40); } } A.gm = 0; }
// sparks thrown up by water: they rise, fall, go out
const PN = 900;
function spark(A, x, y, u, v, floor, life, e) { const p = A.pt, k = (A.pk = (A.pk + 1) % PN) * 8; p[k] = x; p[k + 1] = y; p[k + 2] = u; p[k + 3] = v; p[k + 4] = floor; p[k + 5] = life; p[k + 6] = e; p[k + 7] = life; }
function burst(g, A, x, y, n, sp, floor, e) { for (let k = 0; k < n; k++) { const a = A.rnd() * Math.PI, q = sp * (0.35 + 0.75 * A.rnd()); spark(A, x + (A.rnd() - 0.5) * sp * 0.12, y, Math.cos(a) * q * 0.55, -Math.sin(a) * q, floor + (A.rnd() - 0.5) * 3, 0.7 + 0.9 * A.rnd(), e * (0.5 + 0.7 * A.rnd())); } }
function sparks(A, dt) { const p = A.pt, { C, R, uw, uh, cx, rH, chars, fgA } = A; for (let k = 0; k < PN * 8; k += 8) { if (p[k + 5] <= 0) continue; p[k + 5] -= dt; p[k + 3] += 95 * dt; p[k] += p[k + 2] * dt; p[k + 1] += p[k + 3] * dt; if (p[k + 1] > p[k + 4]) { p[k + 5] = 0; splat(A, p[k], p[k + 4], 3, 1.4, p[k + 6] * 0.7); continue; } const e = p[k + 6] * Math.min(1, p[k + 5] / p[k + 7] * 1.6), c = ((p[k] + cx) / uw) | 0, r = (rH + p[k + 1] / uh) | 0; if (c < 1 || c >= C - 1 || r < 1 || r >= R) continue; add(A, r * C + c, e); } }

// two-bone reach: where the knee or elbow goes. bend: which side it bends to
const J = [0, 0, 0];
function reach(ax, ay, az, bx, by, bz, l1, l2, fx, fy, fz) { let dx = bx - ax, dy = by - ay, dz = bz - az, d = Math.sqrt(dx * dx + dy * dy + dz * dz) + 1e-6; const D = Math.min(d, (l1 + l2) * 0.999), a = (l1 * l1 - l2 * l2 + D * D) / (2 * D), h = Math.sqrt(Math.max(0, l1 * l1 - a * a)); dx /= d; dy /= d; dz /= d; const q = fx * dx + fy * dy + fz * dz; let ux = fx - q * dx, uy = fy - q * dy, uz = fz - q * dz; const n = Math.sqrt(ux * ux + uy * uy + uz * uz) + 1e-6; J[0] = ax + dx * a + (ux / n) * h; J[1] = ay + dy * a + (uy / n) * h; J[2] = az + dz * a + (uz / n) * h; }
// a body: hip height, lean, where the feet and hands are (forward, up, right), how the head is held
const HS = 1.42; // they are drawn larger than life, as people are in memory
const PK = ["hip", "lean", "rx", "ry", "lx", "ly", "ax", "ay", "az", "bx", "by", "bz", "nod", "side", "yaw"];
const POSE = {
  stand: { hip: 0.925, lean: 0.02, rx: 0.02, ry: 0, lx: -0.05, ly: 0, ax: 0.04, ay: 0.785, az: 0.22, bx: 0.02, by: 0.785, bz: -0.22, nod: 0, side: 0 },
  look: { hip: 0.925, lean: -0.03, rx: 0.06, ry: 0, lx: -0.06, ly: 0, ax: 0.1, ay: 0.98, az: 0.17, bx: -0.02, by: 0.84, bz: -0.25, nod: -0.16, side: 0 },
  crouch: { hip: 0.31, lean: 0.92, rx: 0.2, ry: 0, lx: -0.12, ly: 0.05, ax: 0.62, ay: 0.03, az: 0.1, bx: 0.32, by: 0.42, bz: -0.17, nod: -0.25, side: 0 },
  arms: { hip: 0.925, lean: -0.1, rx: 0.03, ry: 0, lx: -0.05, ly: 0, ax: 0.12, ay: 1.24, az: 0.71, bx: 0.12, by: 1.24, bz: -0.71, nod: -0.55, side: 0 },
  sit: { hip: 0.13, lean: 0.12, rx: 0.52, ry: 0, lx: 0.47, ly: 0, ax: 0.42, ay: 0.36, az: 0.1, bx: 0.4, by: 0.36, bz: -0.1, nod: 0.02, side: 0 },
  hand: { hip: 0.925, lean: 0.02, rx: 0.02, ry: 0, lx: -0.05, ly: 0, ax: 0.06, ay: 0.86, az: 0.43, bx: 0.03, by: 0.82, bz: -0.25, nod: 0.03, side: 0 },
};
POSE.beside = { ...POSE.stand, ax: 0.1, ay: 0.84, az: 0.47, bx: 0.02, nod: 0.12, yaw: 0.95 }; POSE.besideL = { ...POSE.beside, ax: 0.02, ay: 0.785, az: 0.22, bx: 0.1, by: 0.84, bz: -0.47, yaw: -0.95 }; for (const p of Object.values(POSE)) p.yaw ??= 0;
function gait(o, ph, L, k) { // ph 0..1 one full stride; a foot is down for 0.6 of it and never slides
  const leg = (p, a, b) => { p -= Math.floor(p); if (p < 0.6) { o[a] = L * (0.3 - p); o[b] = p > 0.45 ? (p - 0.45) * 0.55 : 0; } else { const t = (p - 0.6) / 0.4, e = t * t * (3 - 2 * t); o[a] = L * (-0.3 + 0.6 * e); o[b] = 0.0825 * (1 - t) + 0.085 * Math.sin(Math.PI * t); } };
  leg(ph, "rx", "ry"); leg(ph + 0.5, "lx", "ly"); const sw = Math.cos(ph * TAU); // arms swing against the legs
  o.hip = 0.915 + 0.016 * Math.cos(ph * 2 * TAU + 2.5); o.lean = 0.07; o.ax = 0.06 - 0.19 * sw; o.ay = 0.785 + 0.045 * Math.abs(sw); o.az = 0.23; o.bx = 0.06 + 0.19 * sw; o.by = 0.785 + 0.045 * Math.abs(sw); o.bz = -0.23; o.nod = 0.06; o.side = 0.02 * Math.sin(ph * TAU); o.yaw = 0.3 * k; if (k > 0) { o.ax = 0.06; o.ay = 0.84; o.az = 0.44; } if (k < 0) { o.bx = 0.06; o.by = 0.84; o.bz = -0.44; } return o; }
const CAP = new Float32Array(26 * 9); let NC = 0;
const CLOTH = [[132, 100, 92], [158, 168, 188], [30, 35, 54], [22, 21, 32], [74, 66, 68], [150, 78, 68], [44, 37, 42]]; // skin, shirt, trousers, hair

function body(g, A, W, T, k0) { // bones to capsules, seen from where we stand
  const p = W.pose, X0 = W.X, Z0 = W.Z, k = (F / Z0) * 1.06 * HS, hx = W.hx, hz = W.hz, bx = A.cx + (F * X0) / Z0, by = (F * HC) / Z0; NC = 0; W.k = k; W.bx = bx; W.by = by;
  const cap = (x0, y0, z0, x1, y1, z1, r0, r1, cl) => { const o = NC++ * 9; CAP[o] = bx + k * (x0 * hx + z0 * hz); CAP[o + 1] = by - k * y0 + k * 0.22 * (x0 * hz - z0 * hx) * -1; CAP[o + 2] = bx + k * (x1 * hx + z1 * hz); CAP[o + 3] = by - k * y1 + k * 0.22 * (x1 * hz - z1 * hx) * -1; CAP[o + 4] = r0 * k; CAP[o + 5] = r1 * k; CAP[o + 6] = cl; CAP[o + 7] = ((x0 + x1) * hz - (z0 + z1) * hx) * 0.5; };
  const sl = Math.sin(p.lean), cl = Math.cos(p.lean), hy = p.hip, wind = 0.5 + 0.5 * sn(T * 0.9 + 3) + 0.3 * sn(T * 2.3), sx = 0.5 * sl, sy = hy + 0.5 * cl;
  for (const [fx, fy, sg] of [[p.rx, p.ry, 1], [p.lx, p.ly, -1]]) { const z = 0.085 * sg, ay = fy + 0.07; reach(0, hy, z, fx, ay, z, 0.44, 0.43, 1, 0.1, sg * 0.12); const a = J[0], b = J[1], c = J[2], q = 0.52, mx = a + (fx - a) * q, my = b + (ay - b) * q, mz = c + (z - c) * q; cap(0, hy, z, a, b, c, 0.095, 0.064, 2); cap(a, b, c, mx, my, mz, 0.066, 0.06, 2); cap(mx, my, mz, fx, ay, z, 0.042, 0.032, 0); cap(fx - 0.03, fy + 0.03, z, fx + 0.15, fy + 0.02, z * 1.15, 0.036, 0.026, 0); }
  cap(0, hy + 0.0, 0, sx * 0.55, hy + 0.28 * cl, 0, 0.142, 0.138, 1); cap(sx * 0.55, hy + 0.28 * cl, 0, sx * 0.94, sy - 0.05, 0, 0.138, 0.15, 1); cap(sx * 0.9, sy - 0.04, 0.12, sx * 0.9, sy - 0.04, -0.12, 0.075, 0.075, 1);
  if (hy > 0.6) { const f = 0.02 * sn(T * 4.3 + 1); cap(-0.02, hy + 0.02, 0, -0.05 - 0.07 * wind, hy - 0.1, 0.02, 0.14, 0.115 + 0.02 * wind, 1); cap(-0.06 - 0.05 * wind, hy - 0.02, 0.02, -0.12 - 0.13 * wind, hy - 0.12 + f + 0.05 * wind, 0.03, 0.09, 0.045, 1); } // loose shirt
  for (const [x, y, z, sg] of [[p.ax, p.ay, p.az, 1], [p.bx, p.by, p.bz, -1]]) { const X = sx * 0.94, Y = sy - 0.05, Z = 0.175 * sg; reach(X, Y, Z, x, y, z, 0.29, 0.28, -0.8, -0.35, sg * 0.5); const a = J[0], b = J[1], c = J[2]; cap(X, Y, Z, a, b, c, 0.058, 0.048, 1); cap(a, b, c, a + (x - a) * 0.45, b + (y - b) * 0.45, c + (z - c) * 0.45, 0.05, 0.05, 1); cap(a + (x - a) * 0.45, b + (y - b) * 0.45, c + (z - c) * 0.45, x, y, z, 0.034, 0.036, 0); if (sg < 0 && W.carry) { cap(x + 0.02, y - 0.06, z, x + 0.1, y - 0.17, z, 0.045, 0.035, 4); if (W.carry === 3) cap(x - 0.05, y - 0.06, z, x - 0.02, y - 0.17, z, 0.04, 0.032, 5); } if (sg > 0) { W.handX = bx - A.cx + k * (x * hx + z * hz); W.handY = by - k * y - k * 0.22 * (x * hz - z * hx); } }
  const nl = p.lean * 0.6 + p.nod * 0.5, nx = sx + 0.07 * Math.sin(nl), ny = sy + 0.07 * Math.cos(nl), hl = p.lean * 0.4 + p.nod, cx = nx + 0.13 * Math.sin(hl) + 0.02, cy = ny + 0.13 * Math.cos(hl); const yc = Math.cos(p.yaw * 1.15), ys = Math.sin(p.yaw * 1.15); cap(sx, sy - 0.02, 0, nx, ny, 0, 0.05, 0.046, 6); cap(cx + 0.02 * yc - 0.008, cy - 0.03, 0.03 * ys, cx + 0.013 * yc - 0.008, cy + 0.02, 0.02 * ys, 0.078, 0.092, 6); // neck, face
  const bk = Math.cos(hl), bs = Math.sin(hl); cap(cx - 0.04 * bk * yc, cy + 0.045, -0.04 * ys, cx - 0.056 * bk * yc, cy - 0.02, -0.056 * ys, 0.102, 0.092, 3); const wv = 0.05 + 0.13 * wind, fl = 0.025 * sn(T * 5.1); cap(cx - 0.066 * bk * yc, cy - 0.02, -0.066 * ys, cx - 0.08 * bk * yc - wv, cy - 0.18 + fl, wv * 0.6 - 0.05 * ys, 0.08, 0.05, 3); cap(cx - 0.08 * bk * yc - wv, cy - 0.18 + fl, wv * 0.6 - 0.05 * ys, cx - 0.1 * bk - wv * 1.9, cy - 0.27 + 2.2 * fl, wv, 0.05, 0.018, 3); cap(cx - 0.05 * bk * yc, cy - 0.06, 0.03, cx - 0.05 * bk - wv * 1.7, cy - 0.12 - fl, 0.03 + wv, 0.05, 0.016, 3);
}
const ord = new Int32Array(26);
const ACT = new Int32Array(80); function figure(g, A, W, T) {
  if (W.al < 0.02) return; const { C, R, uw, uh, rH } = A, bg = g.bg, fg = g.fg, chars = g.chars, mask = g.mask, L = A.L; body(g, A, W, T);
  for (let k = 0; k < NC; k++) { let j = k; const d = CAP[k * 9 + 7]; while (j > 0 && CAP[ord[j - 1] * 9 + 7] > d) { ord[j] = ord[j - 1]; j--; } ord[j] = k; } // nearest first
  let x0 = 1e9, x1 = -1e9, y0 = 1e9, y1 = -1e9; for (let k = 0; k < NC; k++) { const o = k * 9, r = Math.max(CAP[o + 4], CAP[o + 5]); x0 = Math.min(x0, CAP[o] - r, CAP[o + 2] - r); x1 = Math.max(x1, CAP[o] + r, CAP[o + 2] + r); y0 = Math.min(y0, CAP[o + 1] - r, CAP[o + 3] - r); y1 = Math.max(y1, CAP[o + 1] + r, CAP[o + 3] + r); }
  const c0 = Math.max(1, Math.floor(x0 / uw)), c1 = Math.min(C - 2, Math.ceil(x1 / uw)), r0 = Math.max(1, Math.floor(rH + y0 / uh)), foot = rH + W.by / uh, r1 = Math.min(R - 1, Math.ceil(rH + (W.dep > 0.03 ? Math.min(y1, W.by - W.dep * W.k) : y1) / uh)), hz = 0.8 * (1 - Math.exp(-Math.max(0, W.Z - 25) / 330)) + 0.012 * Math.max(0, W.Z - 22) / 3, H0 = A.hzc, am = 0.42 + 0.42 * L.sand, lt = W.lit * 1.1 * L.tide * A.glo, up = L.tide * A.glo, wet = W.wet;
  const RW = A.refl || (A.refl = new Float32Array(40)); if (wet > 0.05) for (let k = 0; k < 40; k++) { const y = W.by + k * 4 * uh, z = (F * HC) / y, q = at(A, (W.bx - A.cx) / F * z, z); RW[k] = q.film > 0 ? 1 : smooth(0.08, 0.5, q.wet); }
  for (let r = r0; r <= r1; r++) { const yl = (r - rH) * uh, yh = yl + uh; let na = 0, xa = 1e9, xb = -1e9; for (let q = 0; q < NC; q++) { const o = ord[q] * 9, rr = Math.max(CAP[o + 4], CAP[o + 5]); if (Math.min(CAP[o + 1], CAP[o + 3]) - rr < yh && Math.max(CAP[o + 1], CAP[o + 3]) + rr > yl) { ACT[na++] = o; xa = Math.min(xa, CAP[o] - rr, CAP[o + 2] - rr); xb = Math.max(xb, CAP[o] + rr, CAP[o + 2] + rr); } } if (na) for (let c = Math.max(c0, Math.floor(xa / uw)), ce = Math.min(c1, Math.ceil(xb / uw)); c <= ce; c++) {
    let m = 0, m2 = 0, a = -1, b = -1, R0 = 0, G0 = 0, B0 = 0, n0 = 0, R1 = 0, G1 = 0, B1 = 0, n1 = 0;
    for (let s = 0; s < 4; s++) { const px = (c + 0.25 + 0.5 * (s & 1)) * uw, py = (r - rH + 0.25 + 0.5 * (s >> 1)) * uh; let hit = -1, e = 0, ty = 0;
      for (let q = 0; q < na; q++) { const o = ACT[q], ax = CAP[o], ay = CAP[o + 1], vx = CAP[o + 2] - ax, vy = CAP[o + 3] - ay, wx = px - ax, wy = py - ay, l = vx * vx + vy * vy; let t = l > 0 ? (wx * vx + wy * vy) / l : 0; t = t < 0 ? 0 : t > 1 ? 1 : t; const dx = wx - vx * t, dy = wy - vy * t, rr = CAP[o + 4] + (CAP[o + 5] - CAP[o + 4]) * t, d2 = dx * dx + dy * dy; if (d2 < rr * rr) { hit = CAP[o + 6]; e = Math.sqrt(d2) / rr; ty = dy / rr; break; } }
      if (hit < 0) continue; const cl = CLOTH[hit], sh = am * (0.8 - 0.28 * ty) * (1 - 0.15 * e), rim = lt * (0.14 + 0.7 * e * e * e) * (0.6 + 0.5 * ty), hm = Math.max(0, (foot - r) * uh / W.k), low = (0.8 * W.fl + 0.75 * W.fs) * Math.exp(-hm / 0.42) * (0.55 + 0.45 * ty) * up + 0.32 * lt * Math.exp(-hm / 0.9) * (0.7 + 0.5 * ty), z = rim + low, X = Math.min(235, cl[0] * sh + 14 * z), Y = Math.min(240, cl[1] * sh + 74 * z), Z = Math.min(250, cl[2] * sh + 128 * z);
      if (a < 0 || a === hit) { a = hit; m |= 1 << s; R0 += X; G0 += Y; B0 += Z; n0++; } else { b = hit; m2 |= 1 << s; R1 += X; G1 += Y; B1 += Z; n1++; } }
    if (a < 0) continue; const i = r * C + c, al = W.al, mixh = (v, h) => v + (h - v) * hz; R0 = mixh(R0 / n0, H0[0]); G0 = mixh(G0 / n0, H0[1]); B0 = mixh(B0 / n0, H0[2]); let o = bg[i];
    if (n1) { R1 = mixh(R1 / n1, H0[0]); G1 = mixh(G1 / n1, H0[1]); B1 = mixh(B1 / n1, H0[2]); if (n0 + n1 < 4) { const f = n1 / (4 - n0); R1 = R1 * f + ((o >> 16) & 255) * (1 - f); G1 = G1 * f + ((o >> 8) & 255) * (1 - f); B1 = B1 * f + (o & 255) * (1 - f); } }
    const u0 = (o >> 16) & 255, u1 = (o >> 8) & 255, u2 = o & 255; if (n1) { bg[i] = o = (BLACK | ((u0 + (R1 - u0) * al) << 16) | ((u1 + (G1 - u1) * al) << 8) | (u2 + (B1 - u2) * al)) >>> 0; }
    const col = ((u0 + (R0 - u0) * al) << 16) | ((u1 + (G0 - u1) * al) << 8) | (u2 + (B0 - u2) * al);
    if (m === 15) { bg[i] = (BLACK | col) >>> 0; chars[i] = 32; } else { chars[i] = QUAD[m]; fg[i] = col; }
    // and upside down in the wet sand
    if (wet > 0.05) { const rr = Math.round(2 * foot - r - 1 + (foot - r) * -0.12), j0 = rr * C + c + Math.round(0.8 * sn(rr * 1.1 + T * 2.1 + 20)); if (rr > foot && rr < R && rr * C + C > j0) { const w = bg[j0], f = 0.42 * RW[Math.min(39, (rr - foot) >> 2)] * al * (1 - 0.5 * (rr - foot) / Math.max(1, foot - r0)) * (n0 + n1) / 4, X = n1 ? (R0 + R1) / 2 : R0, Y = n1 ? (G0 + G1) / 2 : G0, Z = n1 ? (B0 + B1) / 2 : B0, q0 = (w >> 16) & 255, q1 = (w >> 8) & 255, q2 = w & 255; bg[j0] = (BLACK | ((q0 + (X * 0.7 - q0) * f) << 16) | ((q1 + (Y * 0.7 - q1) * f) << 8) | (q2 + (Z * 0.75 - q2) * f)) >>> 0; } }
  } }
}

// what the water and the sand are like at a place: how far the sheet of water reaches there, and the light in it
function at(A, X, Z) { const p = toShore(X, Z), q = clamp(p.k, 0, TN - 1) | 0, i = Math.max(0, Math.min(SN - 1, Math.round(TI[q]))), j = Math.max(0, Math.min(DN - 1, Math.round(jOf(p.d)))), o = j * SN + i, f = A.fields; return { d: p.d, i, film: f.xe[i] + p.d, E: f.E[o], wet: f.W[o], H: f.H[o] }; }
// a mark pressed into wet sand. It lights as the foot lands and fades by itself; the sea takes it sooner
function print(A, X, Z, hx, hz, k, keep, sz, sd, t) { const P = A.prints; if (P.length > 170) P.shift(); P.push({ X, Z, hx, hz, k, t: t || 0, gone: 1, keep, sz, sd, w: at(A, X, Z).film > 0.05 ? 1 : 0, f: 0, in: t ? 0 : 1 }); }
const SOLE = [[-0.4, 0, 0.056, 0.85], [-0.14, 0.02, 0.04, 0.42], [0.2, 0.02, 0.07, 0.95], [0.46, -0.035, 0.04, 0.8], [0.44, 0.05, 0.03, 0.5]]; // heel, arch, ball, toes
function marks(g, A, dt) {
  const P = A.prints;
  for (let q = P.length - 1; q >= 0; q--) { const p = P[q]; p.t += dt; p.in = Math.min(1, p.in + dt / 1.6); if ((q + A.fn) % 4 === 0) { const w = at(A, p.X, p.Z), c = w.film > 0.15 ? 1 : 0; if (c && !p.w) p.f = 1; p.w = c; } if (p.w) p.gone *= Math.exp(-dt / 0.8); p.f *= Math.exp(-dt / 0.3); // the water stirs it once more as it takes it
    const e = p.k * p.in * p.gone * (p.w ? 0.7 : 1) * (Math.min(1, p.t / 0.1) * (0.75 * Math.exp(-p.t / 1.1) + 0.95 * Math.exp(-p.t / p.keep)) + 0.7 * p.f); if (e < 0.018 && p.t > 1) { P.splice(q, 1); continue; }
    const k = F / p.Z, x = k * p.X, y = k * HC, sq = HC / p.Z, l = 0.3 * p.sz; for (const [u, v, r, w] of SOLE) { const a = u * l, b = v * l * 3 * p.sd, X = x + k * (a * p.hx + b * p.hz), Y = y - k * sq * (a * p.hz - b * p.hx); splat(A, X, Y, r * p.sz * k * 1.05, r * p.sz * k * 0.4, e * w * 1.15); } if (e > 0.07) splat(A, x, y, 0.3 * k * p.sz, 0.13 * k * p.sz, e * 0.2); }
  // the drawing: a thread of light from a dragged foot
  const D = A.draw; if (D.n) { let live = 0; for (let q = 0; q < D.n; q++) { const o = q * 5; D.p[o + 2] += dt; if ((q + A.fn) % 6 === 0) { const w = at(A, D.p[o], D.p[o + 1]); D.p[o + 4] = w.film > 0.1 ? 1 : 0; } if (D.p[o + 4]) D.p[o + 3] *= Math.exp(-dt / 0.55); const t = D.p[o + 2], e = D.p[o + 3] * (0.75 * Math.exp(-t / 2.2) + 0.66 * Math.exp(-t / D.keep)) * (0.9 + 0.1 * sn(t * 2.1 + q * 0.7)); if (e < 0.015) continue; live++; const Z = D.p[o + 1], k = F / Z, x = k * D.p[o], y = k * HC; splat(A, x, y, 0.05 * k, 0.018 * k, e * 0.62); if (q % 3 === 0) splat(A, x, y, 0.3 * k, 0.09 * k, e * 0.12); } if (!live) D.n = 0; }
}

// ---------------------------------------------------------------- the ones who pass
function ringAt(A, X, Z, r0, r1, life, e) { const q = A.rings; if (q.length > 60) q.shift(); q.push({ X, Z, r0, r1, life, e, t: 0 }); }
function rings(A, dt) { for (let q = A.rings.length - 1; q >= 0; q--) { const p = A.rings[q]; p.t += dt; const f = p.t / p.life; if (f >= 1) { A.rings.splice(q, 1); continue; } const k = F / p.Z, r = lerp(p.r0, p.r1, 1 - (1 - f) * (1 - f)) * k, x = k * p.X, y = k * HC, sq = Math.max(0.12, (HC / p.Z) * 1.25), e = p.e * (1 - f) * (1 - f), m = Math.max(10, Math.min(60, (r * 5) | 0)), dn = Math.min(1, r / 9); for (let a = 0; a < m; a++) { const an = (a / m) * TAU; splat(A, x + Math.cos(an) * r, y + Math.sin(an) * r * sq, 0.9 + 0.05 * k, 0.8, dn * e * (0.55 + 0.45 * sn(an * 5 + p.X * 7 + 40))); } if (f < 0.4) splat(A, x, y, r * 0.8, r * sq * 0.8, p.e * 0.5 * (0.4 - f)); } }

// the pod plays out in the calm water, beyond where the waves break: each on its own long figure of eight, so their
// threads of light cross. Everything here is in screen units. The small one does what its mother did, half a second late
function pod(g, A, b) { const R = A.rnd, w = 0.5, dir = b ? 1 : 0, d = (tc, n, cx, cy, ax, size, ay, q) => ({ w: w * (0.96 + 0.08 * R()), p: 0, tc, n: n + dir, cx, cy, ax, ay, q, size, lh: 44 + 12 * R(), air: 1.02, dp: 8, id: (R() * 999) | 0, up: false });
  const ds = [d(2.5, 0, -150, 82, 236, 1, 17, 0.5), d(4.6, 1, -118, 72, 250, 0.94, 19, 2.3), d(7, 0, -196, 92, 214, 1.06, 13, 3.9), d(8.9, 1, -165, 62, 262, 0.92, 12, 5.4)]; for (const o of ds) o.p = o.n * Math.PI - o.w * o.tc;
  ds.push({ ...ds[0], m: ds[0], size: 0.6, id: 7 }); A.pod = { t: 0, in: 0, ds }; }
const dq = { x: 0, y: 0, h: 0 };
function dolphinAt(g, o, t) { // where on the water, and how far above it (or under)
  if (o.m) { dolphinAt(g, o.m, t - 0.5); dq.y += 7 + 1.5 * Math.sin(t * 4.3); dq.x += 5 * Math.sin(t * 1.7); dq.h *= dq.h > 0 ? 0.62 + 0.1 * Math.sin(t * 1.1) : 0.8; return dq; }
  const f = o.w * t + o.p, n = Math.round(f / Math.PI), first = n === o.n; dq.x = o.cx + o.ax * Math.sin(f); dq.y = o.cy + o.ay * Math.sin(2 * f + o.q); if (n < o.n || (!first && g.hash(o.id, n + 40) > 0.55)) { dq.h = -o.dp; return dq; }
  const tc = (n * Math.PI + (first ? 0 : 0.7 * (g.hash(o.id, n) - 0.5)) - o.p) / o.w, q = Math.abs(t - tc) / (o.air / 2) - 1, lh = o.lh * (first ? 1.1 : 0.72 + 0.45 * g.hash(o.id, n + 9)); dq.h = q < 0 ? lh * (1 - (q + 1) * (q + 1)) : (-2 * lh * q) / (1 + (2 * lh * q) / o.dp); return dq; }
const DN2 = 17, BX_ = new Float32Array(DN2), BY_ = new Float32Array(DN2), BS_ = new Float32Array(DN2), BU = [0, 0, 0];
function near(x, y, a, b) { let best = 1e9; for (let k = a; k < b; k++) { const ax = BX_[k], ay = BY_[k], vx = BX_[k + 1] - ax, vy = BY_[k + 1] - ay, l = vx * vx + vy * vy + 1e-6; let f = ((x - ax) * vx + (y - ay) * vy) / l; f = f < 0 ? (k === 0 ? f : 0) : f > 1 ? (k === DN2 - 2 ? f : 1) : f; const dx = x - ax - vx * f, dy = y - ay - vy * f, d = dx * dx + dy * dy; if (d < best) { best = d; const L = Math.sqrt(l), s = ((x - ax) * vy - (y - ay) * vx) / L; BU[0] = -1.1 + ((k + f) / (DN2 - 1)) * 2.14; BU[1] = vx < 0 ? -s : s; BU[2] = k; } } return best; }
// the body lies along the path it is flying, so it bends as the leap bends. What is out of the water is dark with starlight on it; what is under shows only as water sliding off it
function dolphinBody(g, A, o, P, half, front) { const { C, R, uw, uh, cx, rH, rip } = A, T = A.T, t = P.t; let a = dolphinAt(g, o, t - 0.03), x = a.x, y = a.y - a.h; a = dolphinAt(g, o, t + 0.03); const sp = Math.max(62, Math.hypot(a.x - x, a.y - a.h - y) / 0.06), fl = 0.045 * half * Math.sin(t * 9 + o.id);
  let x0 = 1e9, x1 = -1e9, y0 = 1e9, y1 = -1e9; for (let k = 0; k < DN2; k++) { const u = -1.1 + (k / (DN2 - 1)) * 2.14, p = dolphinAt(g, o, t + (u * half) / sp), tl = u < -0.3 ? fl * (u + 0.3) * (u + 0.3) * 1.6 : 0; BX_[k] = p.x; BS_[k] = p.y; BY_[k] = p.y - (p.h > 0 ? p.h : p.h * 0.45) + tl; x0 = Math.min(x0, p.x); x1 = Math.max(x1, p.x); y0 = Math.min(y0, BY_[k]); y1 = Math.max(y1, BY_[k]); }
  const m = 0.36 * half, c0 = Math.max(1, Math.floor((x0 - m + cx) / uw)), c1 = Math.min(C - 2, Math.ceil((x1 + m + cx) / uw)), r0 = Math.max(1, Math.floor(rH + (y0 - m) / uh)), r1 = Math.min(R - 1, Math.ceil(rH + (y1 + m) / uh)), bg = g.bg, H0 = A.hzc, hz = 0.12, gl = A.glo * A.L.tide, star = 0.6 + 0.4 * A.L.milk, al = P.in;
  for (let r = r0; r <= r1; r++) { const wob = front ? 0 : 1.6 * sn(r * 0.9 + T * 3 + 40), rw = ((r * 23 + ((T * 12) | 0)) & 511) << 9; for (let c = c0; c <= c1; c++) { const px = (c + 0.5) * uw - cx + wob, py = (r + 0.5 - rH) * uh; if (near(px, py, 0, DN2 - 1) > m * m) continue; const k = BU[2], u = BU[0], v = BU[1] / half / 1.28, sf = BS_[k];
      if (!front) { if (py < sf - 1 || BY_[k] < sf - 0.12 * half || !inDolphin(u, v, 0)) continue; const rim = !inDolphin(u + 0.05, v + 0.05, 0) || !inDolphin(u + 0.03, v - 0.06, 0), st = rip[rw + ((c * 2 + ((T * 50) | 0)) & 511)] / 255; add(A, r * C + c, al * o.size * (rim ? (0.1 + 0.34 * smooth(-0.9, 0.9, u)) * (0.2 + 1.1 * st) : 0.07 + 0.3 * st * st * smooth(-1, 0.4, u))); continue; }
      let n = 0, d = 0; const ka = Math.max(0, k - 1), kb = Math.min(DN2 - 1, k + 2); for (let q = 0; q < 9; q++) { const sx = (c + 0.17 + 0.33 * (q % 3)) * uw - cx, sy = (r - rH + 0.17 + 0.33 * ((q / 3) | 0)) * uh; near(sx, sy, ka, kb); if (sy > BS_[BU[2]] + 0.5) continue; if (inDolphin(BU[0], BU[1] / half / 1.28, 0)) { n++; d += BU[1] / half / 1.28; } } if (!n) continue; d /= n;
      const i = r * C + c, w = (n / 9) * al, b = bg[i], X = (b >> 16) & 255, Y = (b >> 8) & 255, Z = b & 255, top = smooth(0.06, 0.15, d + 0.05 * u * u), bel = smooth(-0.04, -0.13, d), wt = rip[rw + ((c * 3) & 511)] / 255, lo = gl * (bel * (0.5 + 0.5 * wt) + 0.5 * Math.exp((py - sf) / 9)); let e0 = 13 + 74 * top * star + 20 * bel, e1 = 20 + 92 * top * star + 30 * bel + 52 * lo, e2 = 33 + 112 * top * star + 44 * bel + 104 * lo; e0 += (H0[0] - e0) * hz; e1 += (H0[1] - e1) * hz; e2 += (H0[2] - e2) * hz; bg[i] = (BLACK | (Math.min(255, X + (e0 - X) * w) << 16) | (Math.min(255, Y + (e1 - Y) * w) << 8) | Math.min(255, Z + (e2 - Z) * w)) >>> 0; g.chars[i] = 32; } } }
// a dolphin from the side: nose at 1, tail at -1, back up
function inDolphin(u, v, bend) {
  v += bend * (u * u - 0.25); if (u > 1.02 || u < -1.1) return false; const a = u < 0 ? -u : u;
  if (u > 0.8) return v < 0.028 - 0.12 * (u - 0.86) && v > -0.05 + 0.06 * (u - 0.8) || (u < 0.86 && v < 0.07 && v > -0.08); // beak
  const top = u > 0.1 ? 0.15 * Math.sqrt(Math.max(0, 1 - ((u - 0.1) / 0.76) ** 2.6)) + 0.012 : 0.162 * Math.max(0, 1 - ((0.1 - u) / 1.02) ** 1.55) + 0.02, bot = u > 0.15 ? 0.155 * Math.sqrt(Math.max(0, 1 - ((u - 0.15) / 0.72) ** 2.4)) + 0.02 : 0.17 * Math.max(0, 1 - ((0.15 - u) / 1.0) ** 1.35) + 0.018;
  if (v < top && v > -bot && u > -0.95) return true;
  if (v > 0.08 && v < 0.33) { const w = (v - 0.1) / 0.23, le = 0.1 - 0.34 * Math.sqrt(Math.max(0, w)) * (0.6 + 0.4 * w), tr = -0.17 - 0.07 * w * w; if (u < le && u > tr) return true; } // fin on its back
  if (u > 0.1 && u < 0.5) { const w = (0.5 - u) / 0.4; if (v < 0 && v > -0.1 - 0.24 * w && v < -0.05 - 0.13 * w) return true; } // flipper
  if (u < -0.82) { const w = (-0.82 - u) / 0.28; return Math.abs(v + 0.01) < 0.025 + 0.14 * Math.sqrt(w) * w && !(w > 0.7 && Math.abs(v + 0.01) < (w - 0.7) * 0.22); } // flukes
  return false; }
function shape(g, A, x, y, ux, uy, half, thick, hzk, fn, base, edge, eA, clipY) { // stamps a dark body with light round its rim. (ux,uy) its axis on the screen
  const { C, R, uw, uh, cx, rH } = A, bg = g.bg, fg = g.fg, chars = g.chars, r = half * 1.15 + 2, H0 = A.hzc, gain = A.glo * A.L.tide; const c0 = Math.max(1, Math.floor((x + cx - r) / uw)), c1 = Math.min(C - 2, Math.ceil((x + cx + r) / uw)), r0 = Math.max(1, Math.floor(rH + (y - r) / uh)), r1 = Math.min(R - 1, Math.ceil(rH + (y + r) / uh)); const fl = ux < 0 ? -1 : 1;
  for (let q = r0; q <= r1; q++) for (let c = c0; c <= c1; c++) { let m = 0, vv = 0, uu = 0, n = 0; for (let s = 0; s < 4; s++) { const dx = (c + 0.25 + 0.5 * (s & 1)) * uw - cx - x, dy = (q - rH + 0.25 + 0.5 * (s >> 1)) * uh - y; if (dy + y > clipY) continue; const u = (dx * ux + dy * uy) / half, v = ((dx * uy - dy * ux) * fl) / thick; if (fn(u, v)) { m |= 1 << s; uu += u; vv += v; n++; } }
    if (!m) continue; uu /= n; vv /= n; const e = (m !== 15 ? 0.8 : 0.06) * eA * (0.5 + 0.5 * clamp(-uu * 0.8 + 0.4)) * edge, i = q * C + c, k = Math.min(GN - 1, (e * gain * GK) | 0), sh = vv < 0 ? 1.7 : 1; let X = base[0] * sh, Y = base[1] * sh, Z = base[2] * sh; X += (H0[0] - X) * hzk + GR[k]; Y += (H0[1] - Y) * hzk + GG[k]; Z += (H0[2] - Z) * hzk + GB[k]; const col = (Math.min(255, X) << 16) | (Math.min(255, Y) << 8) | Math.min(255, Z); if (m === 15) { bg[i] = (BLACK | col) >>> 0; chars[i] = 32; } else { chars[i] = QUAD[m]; fg[i] = col; } } }
const dSize = (o, y) => 34 * o.size * (0.62 + 0.0048 * y);
function dolphins(g, A, dt, T, front) {
  const P = A.pod; if (!P) return; if (!front) { P.t += dt; P.in = P.t > 36 ? Math.max(0, P.in - dt / 1.6) : Math.min(1, P.in + dt / 0.9); if (P.t > 38) { A.pod = null; return; } }
  for (const o of P.ds) { let p = dolphinAt(g, o, P.t); const x = p.x, y = p.y, h = p.h, half = dSize(o, y), up = h > 0;
    if (!front) { let lx = x; for (let b = 1; b < 46; b++) { const t = P.t - 0.16 - b * 0.08; if (t < -1.2) break; p = dolphinAt(g, o, t); const dx = Math.abs(p.x - lx); lx = p.x; if (p.h > 0.5) continue; const f = 1 - b / 46, e = P.in * o.size * f * f * (0.8 + 0.2 * sn(b * 0.7 + P.t * 5 + 40)), w = (1.1 + 2.4 * Math.min(1, b / 6) * f) * (0.6 + 0.005 * p.y), sw = 0.9 * sn(t * 7.3 + o.id) * (1 - f); // the way it came: a long bending thread that thins and goes out
        splat(A, p.x, p.y + sw + 3, 2.2 + 0.62 * dx, w * 0.62, 0.3 * e); if (b & 1) deep(A, p.x, p.y + sw * 2 + 3, 4 + 1.3 * dx, w * 1.7, 0.42 * e); }
      dolphinBody(g, A, o, P, half, false);
      if (up !== o.up) { o.up = up; const Z = (F * HC) / y, X = (x * Z) / F, k = F / Z; if (up) { ringAt(A, X, Z, 0.2, (30 * o.size) / k, 1.5, 0.7); burst(g, A, x, y, 12, 34 * o.size, y, 0.6); } else { ringAt(A, X, Z, 0.5, (58 * o.size) / k, 2.8, 0.85); ringAt(A, X, Z, 0.1, (32 * o.size) / k, 2.1, 0.42); for (let q = 0; q < 26 * o.size; q++) { const a = A.rnd() * Math.PI, v = (26 + 40 * A.rnd()) * o.size; spark(A, x + (A.rnd() - 0.5) * 16, y, Math.cos(a) * v * 0.7, -Math.sin(a) * v, y + (A.rnd() - 0.5) * 7, 0.8 + 0.9 * A.rnd(), 0.35 + 0.5 * A.rnd()); } } }
      if (up) for (let q = 0; q < 3; q++) if (A.rnd() < 0.8 * o.size) { p = dolphinAt(g, o, P.t - (0.1 + 0.3 * A.rnd()) * o.size); if (p.h > 2) spark(A, p.x, p.y - p.h + 2 + 4 * A.rnd(), (x - p.x) * 0.5 + (A.rnd() - 0.5) * 10, 6 * A.rnd(), y, 1.3, 0.55 + 0.6 * A.rnd()); } }
    else if (h > -6) dolphinBody(g, A, o, P, half, true); }
}
// far out, once in a long while, something very large
// a large body: soft at the edges, shaded by whatever sh writes into MC. fn gives how far inside a point is, or less than zero
const MC = [0, 0, 0]; function mass(g, A, x, y, half, hv, hz, clipY, fn, sh) { const { C, uw, uh, cx, rH } = A, bg = g.bg, H0 = A.hzc, c0 = Math.max(1, Math.floor((x + cx - half * 1.1) / uw)), c1 = Math.min(C - 2, Math.ceil((x + cx + half * 1.1) / uw)), r0 = Math.max(1, Math.floor(rH + (y - hv * 1.05) / uh)), r1 = Math.min(A.R - 1, Math.floor(rH + clipY / uh));
  for (let r = r0; r <= r1; r++) for (let c = c0; c <= c1; c++) { let n = 0, d = 0; for (let s = 0; s < 9; s++) { const px = (c + 0.17 + 0.33 * (s % 3)) * uw - cx, py = (r - rH + 0.17 + 0.33 * ((s / 3) | 0)) * uh; if (py > clipY) continue; const q = fn((px - x) / half, (y - py) / half); if (q > 0) { n++; d += q; } } if (!n) continue;
    sh((((c + 0.5) * uw - cx) - x) / half, (y - (r + 0.5 - rH) * uh) / half, d / n, c, r); const w = n / 9, i = r * C + c, o = bg[i], X = (o >> 16) & 255, Y = (o >> 8) & 255, Z = o & 255, a = MC[0] + (H0[0] - MC[0]) * hz, b = MC[1] + (H0[1] - MC[1]) * hz, e = MC[2] + (H0[2] - MC[2]) * hz; bg[i] = (BLACK | (Math.min(255, X + (a - X) * w) << 16) | (Math.min(255, Y + (b - Y) * w) << 8) | Math.min(255, Z + (e - Z) * w)) >>> 0; g.chars[i] = 32; } }
// the tail, seen from behind as it goes up: broad swept blades, a notch between them, the stock below
const fluL = (a) => -0.13 + 0.62 * a ** 0.66, fluT = (a) => 0.15 + 0.33 * (1 - Math.exp(-a * 8.5)) - 0.045 * Math.sin(Math.PI * Math.min(1, a * 1.05)) + 0.012 * Math.sin(a * 23) * (1 - a); // leading edge, trailing edge
function inFluke(u, v) { const a = Math.abs(u); if (a > 1) return -1; let e = -1; if (v < 0.16 && v > -1.2) e = 0.055 + 0.19 * Math.max(0, (0.05 - v) / 0.95) ** 1.35 + 0.1 * smooth(-0.1, 0.14, v) - a; return Math.max(e, Math.min(fluT(a) - v, (v - fluL(a)) * 0.8)); }
function puff(g, A, x, y, rx, ry, a) { const { C, uw, uh, cx, rH } = A, bg = g.bg, fx = (x + cx) / uw - 0.5, fy = rH + y / uh - 0.5, ax = rx / uw, ay = ry / uh; for (let r = Math.max(0, Math.ceil(fy - 1.8 * ay)); r <= fy + 1.8 * ay; r++) for (let c = Math.max(0, Math.ceil(fx - 1.8 * ax)); c <= Math.min(C - 1, fx + 1.8 * ax); c++) { const q = ((c - fx) / ax) ** 2 + ((r - fy) / ay) ** 2; if (q > 3.2) continue; const w = a * (1 - q / 3.2) ** 2, i = r * C + c, o = bg[i], X = (o >> 16) & 255, Y = (o >> 8) & 255, Z = o & 255; bg[i] = (BLACK | ((X + (158 - X) * w) << 16) | ((Y + (186 - Y) * w) << 8) | (Z + (212 - Z) * w)) >>> 0; } }
const L_ = (A) => A.L.tide, HL = 7.6; // half its length, metres
function whale(g, A, dt, T, front) {
  const W = A.whale; if (!W) return; if (!front) W.t += dt; const t = W.t; if (t > 47) { A.whale = null; return; }
  const X0 = -14.5 + 0.46 * t, Z0 = 32 + 0.26 * t, k = F / Z0, x = k * X0, y = k * HC, { C, R, uw, uh, cx, rH, rip } = A;
  const roll = t > 5 && t < 11.5 ? (t - 5) / 6.5 : t > 14 && t < 20.5 ? (t - 14) / 6.5 : -1, rise = roll < 0 ? 0 : Math.sin(Math.PI * roll) ** 0.8, fu = smooth(23.6, 27.4, t), fd = smooth(29.6, 33.4, t), deepen = smooth(21.2, 25, t);
  if (!front) { // first only this: a paleness in the water, as long as a house, with arms
    const vis = smooth(0, 2.6, t) * (1 - deepen) * (1 - 0.62 * rise);
    if (vis > 0.01) { const kv = k * 0.4, yc = y + 9, r0 = Math.max(rH + 2, Math.floor(rH + (yc - 6 * kv) / uh)), r1 = Math.min(R - 1, Math.ceil(rH + (yc + 6 * kv) / uh)), ph = t * 0.62, arm = 0.35 * Math.sin(ph), tail = 0.2 * Math.sin(t * 0.9), c0 = Math.max(1, Math.floor((x - 15 * k + cx) / uw)), c1 = Math.min(C - 2, Math.ceil((x + 8.8 * k + cx) / uw)), gA = 0.35 + 0.8 * Math.max(0, -Math.cos(ph)) ** 1.5, gT = 0.25 + 0.9 * Math.abs(Math.cos(t * 0.9)) ** 1.5, gB = 0.62 + 0.38 * Math.max(0, -Math.cos(ph - 0.7)), bg = g.bg; // light only where the water is pushed: the front edges, and the threads that slide back from them, with each slow stroke
      for (let r = r0; r <= r1; r++) { const wob = 0.42 * sn(r * 0.8 + T * 1.6 + 40) + 0.24 * sn(r * 2.1 - T * 2.3 + 90), q1 = ((r * 13 + ((T * 7) | 0)) & 511) << 9, dZ = (yc - (r + 0.5 - rH) * uh) / kv; if (A.gm > A.gt.length - 3000) break;
        for (let c = c0; c <= c1; c++) { const dX = ((c + 0.5) * uw - cx - x) / k + wob, u = (dX * 0.97 + dZ * 0.24) / HL, w = -dX * 0.24 + dZ * 0.97; if (u > 1.2 || u < -1.95) continue;
          const wm = w - (u < 0 ? tail * Math.min(1.4, u * u) * 5 : 0), ab = Math.abs(wm), a = Math.abs(w), nose = u > 0.45, wb = nose ? 1.8 : 1.8 * (1 - 0.86 * smooth(0.45, -0.9, u)), er = nose ? Math.sqrt(((u - 0.45) / 0.58) ** 2 + (ab / 1.8) ** 2) : ab / wb; let e = 0, dark = u > -0.95 ? smooth(1.15, 0.6, er) : 0;
          if (er < 1.7 && u > -0.9) { const z = (er - 1) / 0.15; e = Math.exp(-z * z) * smooth(-0.75, 0.95, u) * gB; } // the head
          const th = rip[((((wm * 17) | 0) & 511) << 9) + (((u * 62 + T * 9) | 0) & 511)] / 255, th2 = smooth(0.6, 0.95, th); if (u < 0.62) e += th2 * 0.72 * Math.exp(-((ab - wb * 0.95) ** 2) / (0.12 + 0.5 * (0.62 - u))) * smooth(0.62, 0.3, u) * smooth(-1.95, -0.6, u) * gB; // threads along the flanks and on behind
          if (u > -0.62 && u < 0.52 && a > 0.9 && a < 5) { const f = clamp((a - 1.1) / 3.7), d = (u - 0.36 + (0.3 + arm * 0.3) * f + 0.14 * f * f) * HL, tf = 0.72 * (1 - 0.62 * f), z = (d - tf) / 0.2, tip = smooth(5, 4.4, a) * (w > 0 ? 1 - rise : 1); if (Math.abs(d) < tf) dark = Math.max(dark, 0.8 * tip); if (d > -4.6) e += tip * gA * (Math.exp(-z * z) * (0.85 + 0.45 * f) + (d < tf ? th2 * 0.75 * Math.exp((d - tf) / (0.9 + 1.4 * f)) : 0)); } // the long arms
          if (u < -0.76 && ab < 2.9) { const d = (u + 0.97 + 0.05 * ab - 0.012 * ab * ab) * HL, tf = 0.6 - 0.17 * ab, z = (d - tf) / 0.2; if (Math.abs(d) < tf) dark = Math.max(dark, 0.7); if (d > -5.5) e += gT * smooth(2.9, 2.4, ab) * (Math.exp(-z * z) * 0.9 + (d < tf ? th2 * 0.6 * Math.exp((d - tf) / 1.5) : 0)); } // the tail
          const i = r * C + c; if (dark > 0.02) { const q = 1 - 0.34 * dark * vis, o = bg[i]; bg[i] = (BLACK | ((((o >> 16) & 255) * q) << 16) | ((((o >> 8) & 255) * q) << 8) | ((o & 255) * q)) >>> 0; }
          if (e < 0.02) continue; const rp = rip[q1 + ((c + ((T * 5) | 0)) & 511)] / 255; add(A, i, vis * 0.95 * e * (0.12 + 1.15 * smooth(0.22, 0.75, rp))); } } }
    for (const c of [5.7, 14.7]) if (t >= c && t - dt < c) { W.b = t; W.bx = x + 4.4 * k; W.by = y; W.bk = k; }
    if (rise > 0.03) { for (let j = 0; j < 4; j++) { const q = j ? (t * 0.3 + j / 3) % 1 : 0, L = 6.2 + 2.6 * q, a = (j ? 0.34 * (1 - q) * Math.min(1, q * 5) : 0.6) * rise; for (let b = -14; b <= 14; b++) { const u = b / 14; splat(A, x + (u * L - 0.5) * k + 2 * sn(b * 2 + T * 1.3 + 20), y + 1.2 + (2 + 17 * q) * (1 - u * u) + sn(b * 1.7 + T * 1.3 + 40), 7, 1 + 0.5 * q, a * (1 - 0.8 * u * u) * (0.45 + 0.55 * sn(b * 2.3 + j * 5 + T * 2 + 30))); } } }
    if (fu > 0.02 && fd < 0.98) { const f = fu * (1 - fd); splat(A, x, y + 1.5, 2.4 * k, 2.2, 0.5 * f); splat(A, x, y + 2, 0.8 * k, 2.6, 0.7 * f); const hf = 3.7 * k, top = y + 1 - hf * (0.86 * fu - 1.55 * fd), pour = smooth(33, 27, t); // water runs off the blades in threads, heavy at first, then drops
      for (let q = 0; q < 40; q++) { const h0 = g.hash(q, 71), h1 = g.hash(q, 72), h2 = g.hash(q, 73), u = 0.88 * (2 * ((q + h0) / 40) - 1), a = Math.abs(u); if (a < 0.08) continue; const y0 = top - hf * (fluL(a) - (0.15 + 0.4 * (1 - fu)) * a * a + 0.03), c = Math.round((x + hf * u + cx) / uw), len = Math.max(0, y - y0) * smooth(23.9 + h1, 25.5 + 1.6 * h1, t), br = (0.25 + 0.75 * h2 * h2) * (0.35 + 0.65 * pour) * f * (1 - 0.65 * a * a); if (c < 2 || c > C - 3) continue;
        for (let yy = y0; yy < y0 + len; yy += uh) { const p = (yy - y0) / (y - y0 + 1), r = (rH + yy / uh) | 0, fall = Math.sqrt(p + 0.03), z = sn(fall * (13 + 9 * h1) - T * (6 + 2 * h0) + h2 * 60 + 90), th = lerp(-0.7, 0.75, clamp(p * 1.3 + 0.5 * (1 - pour))); if (r > 1 && z > th) add(A, r * C + c + (p > 0.6 && h1 > 0.5 ? 1 : 0), br * (0.3 + 0.7 * (z - th)) * (1 - 0.5 * p)); } if (len > 0.9 * (y - y0) && A.rnd() < 0.3 * br) spark(A, x + hf * u, y - 1, (A.rnd() - 0.5) * 12, -10 - 16 * A.rnd(), y + 1, 0.5, 0.8); } }
    if (t > 30.5) { const q = (t - 30.5) / 15, f = smooth(0, 0.12, q) * (1 - q); if (f > 0.01) { const r = 3.3 * (1 - 0.72 * q * q); for (let a = 0; a < 64; a++) { const an = (a / 64) * TAU, j = 0.92 + 0.1 * sn(an * 5 + T * 0.8 + 20); splat(A, k * (X0 + Math.cos(an) * r * j), y + Math.sin(an) * r * j * k * 0.3, 3.4, 1.1, 0.5 * f * (0.55 + 0.45 * sn(an * 9 + T * 1.3 + 50))); } splat(A, x, y, r * k * 0.7, r * k * 0.18, 0.16 * f); } } // the smooth place it leaves, closing
  } else { const hz = A.hzAt(Z0) * 0.8;
    if (W.b !== undefined) { const q = t - W.b; if (q < 8) for (let b = 0; b < 15; b++) { const f = (b + 0.5) / 15, h = 5.2 * W.bk * (1 - Math.exp(-q * 2.2)) * (0.15 + 0.85 * f), sx = 3 * sn(b * 2.4 + 9), a = 0.3 * smooth(0, 0.25, q) * Math.exp(-q / 3) * (1.15 - 0.55 * f); puff(g, A, W.bx + sx * (0.3 + f) * 2 + (2.5 * q + 5 * f) * f, W.by - h + 1.1 * q * q * (1 - f) * 0.3, 3 + 7 * f + 2.4 * q * (0.4 + f), 5 + 5 * f + 1.6 * q, a); } } // its breath, hanging in the starlight
    const rp = A.rip, gl = A.glo * L_(A), star = 0.6 + 0.4 * A.L.milk;
    if (rise > 0.03) { const xc = lerp(0.26, -0.12, roll), xf = lerp(-0.6, 0.12, roll), hf = 7.6 * k; mass(g, A, x, y, hf, 0.32 * hf, hz, y + 1, (u, v) => { const e = u - xc, q = e > 0 ? 1 - (e / 0.66) ** 2 : 0.5 + 0.5 * Math.cos(Math.PI * Math.max(-1, e / 1.0)); if (q <= 0.002) return -1; const h = 0.142 * rise * q ** (e > 0 ? 0.75 : 1.1), z = u - xf; let f = 0; if (z > -0.06 && z < 0.13) f = 0.046 * (z < 0 ? Math.max(0, 1 + z / 0.06 * (1.2 - 6 * Math.max(0, v - h))) ** 0.7 : (1 - z / 0.13) ** 1.5); else if (z < 0 && z > -0.42) f = 0.007 * Math.max(0, Math.sin(z * 62)); return h + f * Math.min(1, rise * 1.3) - v; }, (u, v, d, c, r) => { // starlight on wet skin, blue from below
        const n = rp[(((r * 9) & 511) << 9) + ((c * 3 - ((T * 9) | 0)) & 511)] / 255, sk = 0.95 * Math.exp(-d / 0.016) + 0.55 * Math.exp(-(((d - 0.045) / 0.02) ** 2)) * n * n * smooth(0.75, 0.1, Math.abs(u - xc + 0.1)), w = Math.exp(-Math.max(0, v) / 0.045) * gl * (0.35 + 0.8 * n), run = n > 0.72 ? 0.35 * gl * smooth(0.25, 0, v) : 0; MC[0] = 11 + 96 * sk * star + 4 * w; MC[1] = 17 + 124 * sk * star + 42 * w + 26 * run; MC[2] = 30 + 152 * sk * star + 96 * w + 60 * run; }); }
    if (fu > 0.01 && fd < 0.99) { const hf = 3.7 * k, cl = 1 - 0.28 * (1 - fu) - 0.2 * fd; mass(g, A, x, y + 1 - hf * (0.86 * fu - 1.55 * fd), hf, hf, hz, y + 1, (u, v) => inFluke(u, v / (v > 0 ? cl : 1) + (0.15 + 0.4 * (1 - fu)) * u * u), (u, v, d, c, r) => { // the pale underside: no two whales have the same
        const a = Math.abs(u), n = g.noise(u * 5 + 3, v * 7, 91), m = g.noise(a * 16, v * 9, 92), m2 = g.noise(a * 42, v * 26, 93), pale = v > 0 ? smooth(0.36, 0.7, 0.62 * n + 0.3 * m + 0.22 * m2 - 0.08) * smooth(0.005, 0.07, d) * smooth(0.02, 0.2, a) * (0.62 + 0.5 * m2) : 0, edge = Math.exp(-d / 0.022), w = v < 0 ? Math.exp(-Math.max(0, v + 0.86 * fu) / 0.2) * gl : 0, bl = gl * ((v > 0 ? 0.85 : 0.3) * edge + 0.14 * m); MC[0] = 12 + 42 * pale * star + 34 * edge * star + 4 * w; MC[1] = 18 + 57 * pale * star + 46 * edge * star + 44 * w + 34 * bl; MC[2] = 31 + 72 * pale * star + 60 * edge * star + 100 * w + 84 * bl; }); }
  }
}
// rain: every drop lights a small ring
const RN = 2600;
function rain(g, A, dt, T, wet) {
  const rr = A.rr, { C, uw, uh, rH, cx, R } = A, chars = g.chars, fg = g.fg, bg = g.bg; const want = wet * RN;
  for (let k = 0; k < RN; k++) { const o = k * 4; if (rr[o + 3] <= 0) { if (k > want || A.rnd() > 0.35) continue; const y = 5 + 262 * A.rnd() ** 1.25, x = A.lx + A.rnd() * (A.rx - A.lx), Z = (F * HC) / y, p = at(A, (x * Z) / F, Z); if (p.d < -12 && A.rnd() < 0.8) continue; rr[o] = x; rr[o + 1] = y; rr[o + 2] = p.film > 0 || p.d > 0 ? 1 : 0.28 * p.wet + 0.05; rr[o + 3] = 1; continue; }
    rr[o + 3] -= dt * 1.75; const f = 1 - rr[o + 3], y = rr[o + 1], kk = y / HC, e = rr[o + 2] * (1 - f) * (1 - f); if (f >= 1 || e < 0.02) continue; const r = (0.03 + 0.2 * f) * kk;
    const c = Math.round((rr[o] + cx) / uw), q = Math.round(rH + y / uh - 0.5), i = q * C + c; if (c < 9 || c > C - 9 || q <= rH || q >= R - 1 || !g.mask[i]) continue; const n = Math.round(r / uw), far = 0.4 + 0.6 * ((k * 37) % 11) / 11;
    if (f < 0.22) { add(A, i, e * 1.4 * far); add(A, i - 1, e * 0.6 * far); add(A, i + 1, e * 0.6 * far); chars[i] = kk > 25 ? 0x2a : 0xb7; fg[i] = 0xc8f4ff; continue; }
    const cl = Math.min(GN - 1, (e * 1.5 * GK) | 0), ink = (j, ch) => { const u = bg[j]; chars[j] = ch; fg[j] = (Math.min(255, ((u >> 16) & 255) + GR[cl] + 8) << 16) | (Math.min(255, ((u >> 8) & 255) + GG[cl] + 14) << 8) | Math.min(255, (u & 255) + GB[cl] + 20); add(A, j, e * 0.36); };
    if (n < 1) { ink(i, f < 0.5 ? 0x6f : 0xb0); continue; } ink(i - n, 0x28); ink(i + n, 0x29); if (n > 2) for (let a = 1 - n; a < n; a++) { const ed = Math.abs(a) === n - 1; ink(i + a - C, ed ? 0x2e : 0x2d); ink(i + a + C, ed ? 0x27 : 0x2d); } }
  if (wet > 0.03) for (let k = 0; k < 520 * wet; k++) { const u = A.fall[k * 3], sp = 330 + 170 * A.fall[k * 3 + 2], H = R * uh, y = (A.fall[k * 3 + 1] * H + T * sp) % H, c = ((u * (A.W1) + y * -0.05 + A.W1) % A.W1 / uw) | 0, r = (y / uh) | 0, i = r * C + c; if (c < 1 || r < 2 || r >= R || !g.mask[i] || chars[i] > 0x2500) continue; const o = bg[i], a = 0.1 + 0.16 * A.fall[k * 3 + 2]; for (let b = 0; b < 3; b++) { const j = i - b * C; if (j < 0 || chars[j] > 0x2500) break; const q = bg[j], w = a * (1 - b * 0.3); chars[j] = 0x2502; fg[j] = ((((q >> 16) & 255) * (1 - w) + 150 * w) << 16) | ((((q >> 8) & 255) * (1 - w) + 178 * w) << 8) | ((q & 255) * (1 - w) + 205 * w); } }
}

// ---------------------------------------------------------------- the near end of the beach, and the few lamps
const inCap = (x, y, x0, y0, x1, y1, r0, r1) => { const vx = x1 - x0, vy = y1 - y0, wx = x - x0, wy = y - y0, l = vx * vx + vy * vy; let t = l ? (wx * vx + wy * vy) / l : 0; t = t < 0 ? 0 : t > 1 ? 1 : t; const dx = wx - vx * t, dy = wy - vy * t, r = r0 + (r1 - r0) * t, d = Math.sqrt(dx * dx + dy * dy); return d < r ? 1 - dy / r : -1; };
const ROCKS = [[-652, 47, 21, 60, 3], [-617, 45, 9, 21, 9], [-948, 152, 118, 196, 1], [-838, 160, 50, 88, 5], [-778, 166, 25, 30, 7], [-925, 216, 92, 66, 11], [-838, 238, 34, 22, 13], [-664, 236, 24, 12, 15], [-704, 241, 38, 11, 17]];
const LOG = [[-610, 213, -500, 204, 6.4, 4.4], [-613, 206, -604, 214, 5, 7], [-566, 209, -582, 189, 3, 1.1], [-531, 206, -519, 193, 2.6, 1]], SHOES = [[-556, 225, 20, [66, 60, 62]], [-524, 223, 15.4, [142, 74, 66]]], POOL = [-752, 222, 74, 16];
function inShoe(u, v) { if (u < -0.02 || u > 1.02 || v < 0) return 0; if (v < 0.1) return 2; const t = u < 0.36 ? 0.6 - 0.1 * (u / 0.36) : u < 0.62 ? 0.5 - (u - 0.36) * 1.0 : 0.25 * Math.sqrt(Math.max(0, 1 - ((u - 0.62) / 0.4) ** 2.2)); if (v < t) return u < 0.34 && v > t - 0.1 ? 3 : 1; return 0; }
// broken stone: flat faces, each turned its own way, with a dark crack between them
const FC = [0, 0, 0];
function facet(g, x, y, w, sd) { x += 0.32 * y; x /= w; y /= w * 1.9; const X = Math.floor(x), Y = Math.floor(y); let a = 9, b = 9, id = 0, ox = 0, oy = 0; for (let j = Y - 1; j <= Y + 1; j++) for (let i = X - 1; i <= X + 1; i++) { const h = g.hash(i * 7 + sd * 131, j * 13 + sd), dx = i + 0.1 + 0.8 * h - x, dy = j + 0.1 + 0.8 * g.hash(i * 11 + 5, j * 17 + sd) - y, q = Math.abs(dx) * 0.55 + Math.sqrt(dx * dx + dy * dy) * 0.6; if (q < a) { b = a; a = q; id = g.hash(i * 23 + sd, j * 29 + 3); ox = dx; oy = dy; } else if (q < b) b = q; } FC[0] = id; FC[1] = b - a; FC[2] = -ox * (id - 0.3) + oy * 0.5; }
function props(g, A) {
  const { C, R, uw, uh, cx, rH, S } = A, L = []; const sweep = (x0, x1, y0, y1, fn, kind, id) => { for (let r = Math.max(0, Math.floor(rH + y0 / uh)); r <= Math.min(R - 1, Math.ceil(rH + y1 / uh)); r++) for (let c = Math.max(0, Math.floor((x0 + cx) / uw)); c <= Math.min(C - 1, Math.ceil((x1 + cx) / uw)); c++) { let m = 0, a = 0, n = 0; for (let s = 0; s < 4; s++) { const v = fn((c + 0.25 + 0.5 * (s & 1)) * uw - cx, (r - rH + 0.25 + 0.5 * (s >> 1)) * uh); if (v > 0) { m |= 1 << s; a += v; n++; } } if (m) L.push(r * C + c, m, a / n, ((r - rH + 0.5) * uh), kind, id); } };
  ROCKS.forEach(([x0, yb, w, h, sd], id) => { const top = (x) => { const u = (x - x0) / w; if (u < -1 || u > 1) return -9; if (sd === 3) return h * Math.pow(1 - Math.abs(u) ** 5, 0.5) * (0.8 - 0.2 * u + 0.12 * g.noise(x * 0.3, 1, 1) - 0.16 * smooth(0.25, 0.4, u)); return h * Math.pow(1 - Math.abs(u) ** 2.3, 0.62) * (0.66 + 0.42 * g.noise(x * 2.4 / Math.sqrt(w) * 0.16 + sd * 9, sd, 1) + 0.2 * g.noise(x * 0.11, sd, 2)) ; };
    sweep(x0 - w, x0 + w, yb - h * 1.3, yb + 5, (x, y) => { const t = top(x), up = yb + 4 * Math.sqrt(Math.max(0, 1 - ((x - x0) / w) ** 2)) - y; if (up < 0 || up > t) return -1; const n = g.noise(x * 0.07 + sd, y * 0.045 + x * 0.03, 5), n2 = g.noise(x * 0.24 + sd, y * 0.2, 6), ed = Math.exp(-(t - up) / 5); if (id < 2) return 0.32 + 0.75 * n * n + 0.28 * (n2 - 0.4) + 0.6 * ed + 0.16 * (up / h); const u = (x - x0) / w; facet(g, x + 5 * (n2 - 0.5), y + 6 * (n - 0.5), Math.max(9, Math.sqrt(w) * 1.75), sd); const big = FC[0], cr = FC[1], sl = FC[2]; facet(g, x, y, Math.max(4.5, Math.sqrt(w) * 0.7), sd + 40); return Math.max(0.12, (0.3 + 0.62 * big * big + 0.32 * sl + 0.2 * (FC[0] - 0.5) + 0.12 * (n2 - 0.5)) * (0.45 + 0.55 * smooth(0, 0.13, cr)) * (0.78 + 0.22 * smooth(0, 0.12, FC[1])) * (1 + 0.28 * u) + 0.42 * ed + 0.14 * (up / h)); }, 0, id); });
  A.logI = L.length; for (const q of LOG) sweep(Math.min(q[0], q[2]) - 8, Math.max(q[0], q[2]) + 8, Math.min(q[1], q[3]) - 8, Math.max(q[1], q[3]) + 8, (x, y) => { const v = inCap(x, y, ...q); return v < 0 ? -1 : 0.25 + 0.6 * v + 0.3 * (g.noise(x * 0.06, y * 0.9 + x * 0.05, 3) - 0.5); }, 1, 0);
  SHOES.forEach(([x0, y0, l], id) => { for (const [dx, dy, k] of [[l * 0.3, -l * 0.17, 0.8], [0, 0, 1]]) sweep(x0 + dx - 2, x0 + dx + l + 2, y0 + dy - l, y0 + dy + 1, (x, y) => { const q = inShoe((x - x0 - dx) / l, (y0 + dy - y) / l); return q === 0 ? -1 : q === 2 ? 1.5 * k : q === 3 ? 0.3 : 0.85 * k; }, 2, id); });
  const blob = (x, y, rx, ry, f, id) => sweep(x - rx - 2, x + rx + 2, y - ry - 2, y + ry + 2, (a, b) => f((a - x) / rx, (b - y) / ry), 3, id);
  for (const [x, y, z, f] of [[-268, 262, 1, 1], [-92, 288, 1.15, -1], [36, 266, 0.8, 1], [176, 292, 1.2, -1], [298, 252, 0.8, 1], [-372, 281, 0.9, 1]]) blob(x, y, 8.5 * z, 7 * z, (u, v) => { const w = v < 0.15 ? Math.sqrt(Math.max(0, 1 - ((v - 0.15) / 1.08) ** 2)) : 0.16 + 0.84 * (1 - (v - 0.15) / 0.8) ** 0.75; if (v > 0.95 || v < -0.93 || Math.abs(u) > w) return -1; const a = Math.atan2(u, 1.02 - v); return 0.5 + 0.34 * Math.cos(a * 15 + 0.4 * f) * smooth(0.85, 0.2, v) - 0.3 * v - 0.14 * u * f; }, 0); // fans
  for (const [x, y, f] of [[-184, 294, 1], [104, 281, -1]]) blob(x, y, 10, 6, (u, v) => { u *= f; if (u > 1 || u < -1) return -1; const w = u < 0.05 ? 0.92 * Math.sqrt(Math.max(0, 1 - ((u + 0.42) / 0.58) ** 2)) : 0.62 * (1 - u) ** 0.8; return Math.abs(v) > w ? -1 : 0.75 - 0.5 * v + 0.35 * Math.sin(u * 17 + v * 2); }, 1); // whelks
  blob(238, 279, 9.5, 5, (u, v) => { const a = Math.atan2(v, u), r = Math.hypot(u, v), q = 0.36 + 0.62 * Math.max(0, Math.cos(2.5 * (a - 0.3) - Math.round((2.5 * (a - 0.3)) / Math.PI) * Math.PI)) ** 5; return r > q ? -1 : 0.75 - 0.35 * v + 0.25 * (g.hash(u * 20, v * 9) - 0.5); }, 2); // a star of the other kind
  for (const [x0, y0, len, am, ph, th] of [[-330, 268, 92, 5, 0, 2], [-322, 273, 70, 7, 2, 1.7], [66, 258, 84, 4.5, 1, 1.8], [84, 262, 58, 6, 4, 1.6]]) { const kf = (u) => y0 + am * Math.sin(u * 7 + ph) + 3 * Math.sin(u * 17 + ph) + 7 * u; sweep(x0 - 4, x0 + len + 6, y0 - 20, y0 + 24, (x, y) => { const u = (x - x0) / len; if (u < 0 || u > 1) return -1; const e = (kf(u + 0.02) - kf(u - 0.02)) / (0.04 * len), d = (y - kf(u)) / Math.sqrt(1 + e * e), w = th * (0.6 + 0.6 * Math.sin(Math.PI * u)); let v = Math.abs(d) < w ? 0.7 - 0.55 * (d / w) : -1; const q = u * len / 15, n = Math.floor(q), f = q - n; if (v < 0) { const sd = n % 2 ? 1 : -1, b = d * sd - f * 9, m = 1.7 * Math.sin(Math.PI * clamp(f * 1.3)); if (d * sd > 0 && Math.abs(b) < m && f < 0.77) v = 0.55 - 0.3 * (b / m) * sd; } return v; }, 3, 3); } // weed the last tide left
  A.prop = new Float32Array(L); A.propN = L.length / 6;
  // the pool among the rocks
  const Q = []; const [px, py, pw, ph] = POOL; for (let r = Math.floor(rH + (py - ph * 1.4) / uh); r <= Math.min(R - 1, rH + (py + ph * 1.4) / uh); r++) for (let c = Math.max(0, Math.floor((px - pw * 1.3 + cx) / uw)); c < (px + pw * 1.3 + cx) / uw; c++) { const x = (c + 0.5) * uw - cx, y = (r - rH + 0.5) * uh, a = Math.atan2((y - py) / ph, (x - px) / pw), q = Math.hypot((x - px) / pw, (y - py) / ph) / (0.8 + 0.42 * g.noise(Math.cos(a) * 1.6 + 5, Math.sin(a) * 1.6 + 5, 2)); if (q < 1.35) Q.push(r * C + c, q, g.noise(x * 0.12, y * 0.3, 9)); } A.pool = new Float32Array(Q);
  const rnd = A.rnd; A.life = []; for (let k = 0; k < 34; k++) { const a = rnd() * TAU, q = Math.sqrt(rnd()) * 0.72; A.life.push([Math.cos(a) * q, Math.sin(a) * q, rnd() * TAU, 0.3 + rnd() * 0.7, rnd()]); }
  A.blade = []; const tuft = (n, x, w, y, h0, h1, lean, th) => { for (let k = 0; k < n; k++) { const u = rnd() + rnd() - 1, e = 1 - 0.55 * Math.abs(u) ** 1.5; A.blade.push([x + u * w, y + 6 * rnd(), lerp(h0, h1, rnd() ** 1.4) * e, lean + u * 0.55 + (rnd() - 0.5) * 0.4, 0.6 + 0.7 * rnd(), th * (0.6 + 0.6 * rnd()), rnd() * TAU, 0.35 + 0.8 * rnd(), rnd() < 0.16 ? 1 : 0]); } }; // where, how tall, its lean, how it sways, how it bends over, whether it carries seed
  tuft(40, 444, 50, 334, 66, 194, -0.42, 3.1); tuft(15, 388, 32, 332, 38, 106, -0.3, 2.4); tuft(20, -448, 32, 334, 48, 134, 0.4, 2.7); tuft(9, 326, 12, 268, 14, 30, -0.1, 1.5); tuft(7, -128, 10, 316, 16, 34, 0.15, 1.8); A.blade.sort((a, b) => a[1] - b[1]);
  A.rr = new Float32Array(RN * 4); A.fall = new Float32Array(1600).map(() => rnd()); A.lx = A.g0 * uw - cx; A.rx = A.g1 * uw - cx; A.W1 = C * uw;
}
const FIND = [[104, 100, 110], [92, 84, 92], [104, 70, 78], [40, 47, 50]]; // fans, whelks, a starfish, weed
function drawProps(g, A, T) {
  const { prop: p, C, rH, uh } = A, bg = g.bg, fg = g.fg, chars = g.chars, L = A.L, H0 = A.hzc, am = 0.4 + 0.45 * L.sand, tg = A.glo * L.tide, near = A.rockE || (A.rockE = ROCKS.map(() => 0));
  ROCKS.forEach(([x, y, w], k) => { let e = 0; for (let b = -1; b <= 1; b++) { const Z = (F * HC) / (y + 3), q = at(A, ((x + b * w * 0.7) * Z) / F, Z); e = Math.max(e, q.E * (q.film > 0 ? 1 : 0)); } const o = near[k]; near[k] += (e - o) * (e > o ? 0.3 : 0.05); if (e > 0.75 && k > 1 && A.rnd() < 0.3) { const x1 = x + (A.rnd() - 0.4) * w * 1.6; burst(g, A, x1, y + 2, 9, 20 + 26 * Math.min(1.4, e), y + 5, 0.9); } });
  for (let o = 0; o < A.propN * 6; o += 6) { const i = p[o], m = p[o + 1], v = p[o + 2], y = p[o + 3], kd = p[o + 4], id = p[o + 5]; if (!g.mask[i]) continue; let X, Y, Z, al = 1;
    if (kd === 0) { const h = ROCKS[id][1] - y, e = near[id] * tg * Math.exp(-Math.max(0, h) / 17) * (0.4 + 0.6 * v) + near[id] * tg * 0.16 * Math.exp(-Math.max(0, h) / 70) * v, hz = id < 2 ? 0.5 : 0; X = 33 * v * am + 12 * e; Y = 38 * v * am + 84 * e; Z = 52 * v * am + 150 * e; if (hz) { X += (H0[0] - X) * hz; Y += (H0[1] - Y) * hz; Z += (H0[2] - Z) * hz; } }
    else if (kd === 3) { const c = FIND[id], e = id === 3 ? 0.5 * A.fl[(i % C) >> 3] * tg * Math.max(0, v - 0.6) : 0.25 * A.fl[(i % C) >> 3] * tg * v; X = c[0] * v * am + 8 * e; Y = c[1] * v * am + 60 * e; Z = c[2] * v * am + 120 * e; } else if (kd === 1) { X = 84 * v * am; Y = 82 * v * am; Z = 90 * v * am; } else { al = A.shoe[id]; if (al < 0.02) continue; const c = SHOES[id][3]; X = c[0] * v * am; Y = c[1] * v * am; Z = c[2] * v * am; }
    const q = bg[i], q0 = (q >> 16) & 255, q1 = (q >> 8) & 255, q2 = q & 255; const col = (Math.min(255, q0 + (X - q0) * al) << 16) | (Math.min(255, q1 + (Y - q1) * al) << 8) | Math.min(255, q2 + (Z - q2) * al); if (m === 15) { bg[i] = (BLACK | col) >>> 0; chars[i] = 32; } else { chars[i] = QUAD[m]; fg[i] = col; } }
}
function drawPool(g, A, dt, T) { // still water with its own small night in it
  const { pool: p, C, rH, now, uh, uw, cx } = A, bg = g.bg, L = A.L, [px, py, pw, ph] = POOL, sc = A.sc; for (let o = 0; o < p.length; o += 3) { const i = p[o], q = p[o + 1]; if (!g.mask[i]) continue; const u = bg[i], a = (u >> 16) & 255, b = (u >> 8) & 255, d = u & 255; if (q < 1) { const m = now[i], k = 0.95 * smooth(1, 0.93, q), v = 0.8 + 0.5 * smooth(0.7, 1, q) * 0 - 0.35 * p[o + 2] * smooth(0.5, 1, q), X = ((m >> 16) & 255) * v, Y = ((m >> 8) & 255) * v + 5, Z = (m & 255) * v + 8; bg[i] = (BLACK | ((a + (X - a) * k) << 16) | ((b + (Y - b) * k) << 8) | (d + (Z - d) * k)) >>> 0; } else { const k = 1 - 0.62 * smooth(1.35, 1.05, q) * (0.5 + p[o + 2] * 0.8); bg[i] = (BLACK | ((a * k) << 16) | ((b * k) << 8) | (d * k)) >>> 0; } }
  for (const l of A.life) { const x = px + pw * (l[0] + 0.05 * sn(T * 0.21 * l[3] + l[2])), y = py + ph * (l[1] + 0.12 * sn(T * 0.16 * l[3] + l[2] * 2)), e = 0.5 * Math.max(0, sn(T * 0.55 * l[3] + l[2] * 3 + 9) - 0.25) * (0.5 + l[4]); if (e > 0.02) splat(A, x, y, 1.3, 1.1, e * 1.3); }
  for (const [u, v, w, z] of [[-0.42, 0.2, 7, 0], [0.36, -0.3, 5, 2], [0.12, 0.42, 4.4, 4]]) { const b = 0.75 + 0.25 * sn(T * 0.5 + z); for (let a = 0; a < 9; a++) { const an = (a / 9) * TAU + 0.2 * sn(T * 0.7 + a + z), r = w * b * (0.75 + 0.25 * sn(a * 3 + z + 20)); splat(A, px + pw * u + Math.cos(an) * r, py + ph * v + Math.sin(an) * r * 0.36, 0.9, 0.8, 0.3 * b); } splat(A, px + pw * u, py + ph * v, w * 0.7, w * 0.3, 0.16); } // three small anemones
  const f = A.fish || (A.fish = { t: 6, x: -0.5, y: 0.1, a: 0, u: 0 }); f.t -= dt; if (f.t < 0) { f.t = 5 + 9 * A.rnd(); f.u = 1; f.a = Math.atan2(-f.y * 0.9 + (A.rnd() - 0.5) * 1.1, -f.x + (A.rnd() - 0.5) * 1.4); } if (f.u > 0.02) { f.x += Math.cos(f.a) * f.u * dt * 1.1; f.y += Math.sin(f.a) * f.u * dt * 1.1; f.u *= Math.exp(-dt * 1.7); const q = Math.hypot(f.x, f.y); if (q > 0.74) { f.x *= 0.74 / q; f.y *= 0.74 / q; } const e = Math.min(1, f.u * 2.2); for (let k = 0; k < 7; k++) splat(A, px + pw * (f.x - Math.cos(f.a) * k * 0.035), py + ph * (f.y - Math.sin(f.a) * k * 0.035), 1.5, 0.9, e * 0.7 * (1 - k / 7)); } } // something small darts, and its path shines
function grass(g, A, T) {
  const { C, R, uw, uh, cx, rH } = A, bg = g.bg, chars = g.chars, L = A.L, z = L.sand, up = L.tide * A.glo;
  for (const b of A.blade) { const gust = sn(b[0] * 0.012 - T * 0.62 + 60), w0 = 0.42 + 0.42 * gust + 0.16 * sn(T * 1.9 + b[6]) + 0.05 * sn(T * 4.7 + b[6] * 3), h = b[2], ln = b[3] * 0.7, bd = (b[3] * 0.55 + (b[3] < 0 ? -0.34 : 0.3) * b[7]) + 0.36 * w0 * b[4], n = Math.ceil(h / uh), ye = b[0] < -400 || b[0] > 380 ? 326 : 312, blue = 30 * A.fl[clamp(((b[0] + cx) / uw) >> 3, 0, A.bw - 1)] * up;
    for (let k = Math.max(0, Math.ceil((b[1] - ye) / uh)); k <= n; k++) { const f = k / n, drop = 0.24 * Math.abs(bd) * f * f * f, r = Math.floor(rH + (b[1] - (f - drop) * h) / uh), x = b[0] + h * (ln * f + bd * f * f), w = b[5] * (f < 0.25 ? 0.7 + 1.2 * f : (1 - f) * 1.33) * (b[8] && f > 0.8 ? 1 + 6 * Math.sin((f - 0.8) * 5 * Math.PI) : 1) + 0.35 + Math.abs(bd) * f * 0.8; if (r < rH || r >= R) continue; const a = (x + cx - w / 2) / uw, e = (x + cx + w / 2) / uw;
      for (let c = Math.floor(a); c <= e; c++) { if (c < 1 || c >= C - 1) continue; const i = r * C + c; const q = Math.min(0.95, Math.min(e, c + 1) - Math.max(a, c)); if (q < 0.04) continue; const o = bg[i], s = (0.6 + 0.75 * f) * z, rim = c + 1 > e - 0.6 ? 1.7 : 1, bl = blue * (0.25 + 0.75 * f) * (rim > 1 ? 1 : 0.3); bg[i] = (BLACK | ((((o >> 16) & 255) * (1 - q) + 13 * s * rim * q) << 16) | ((((o >> 8) & 255) * (1 - q) + (17 * s * rim + bl * 0.5) * q) << 8) | ((o & 255) * (1 - q) + (24 * s * rim + bl) * q)) >>> 0; if (q > 0.3) chars[i] = 32; } } }
}
// a crab about its business
function inCrab(u, v, ph) { if ((u / 0.5) ** 2 + ((v - 0.05) / 0.27) ** 2 < 1) return true; const a = Math.abs(u); if (a > 0.12 && a < 0.2 && v > 0.2 && v < 0.46) return true; for (let k = 0; k < 3; k++) { const f = ((u > 0 ? 0 : 0.5) + ph + k * 0.33) * TAU, kx = 0.62 + 0.1 * k + 0.05 * Math.sin(f), ky = 0.2 - 0.08 * k + 0.07 * Math.max(0, Math.cos(f)); if (inCap(a, v, 0.4, 0, kx, ky, 0.055, 0.045) > 0 || inCap(a, v, kx, ky, kx + 0.14 + 0.06 * Math.sin(f), -0.36, 0.045, 0.02) > 0) return true; } const cy = 0.34 + 0.1 * Math.sin(ph * 0.7 + (u > 0 ? 1 : 0)); return inCap(a, v, 0.36, 0.12, 0.62, cy, 0.06, 0.07) > 0 || ((a - 0.6) / 0.15) ** 2 + ((v - cy - 0.1) / 0.13) ** 2 < 1; }
function crab(g, A, dt, T) { const K = A.crab || (A.crab = { x: 140, y: 270, to: 190, ty: 262, w: 2, ph: 0, v: 0 }); if (K.w > 0) { K.w -= dt; K.v *= Math.exp(-dt * 8); } else { const dx = K.to - K.x, d = Math.abs(dx); K.v += (30 - K.v) * Math.min(1, dt * 5); if (d < 2) { K.w = 2 + 7 * A.rnd(); K.to = clamp(K.x + (A.rnd() < 0.5 ? -1 : 1) * (25 + 80 * A.rnd()), 70, 330); K.ty = 256 + 26 * A.rnd() - smooth(150, 330, K.to) * 14; } else { const m = Math.min(d, K.v * dt); K.x += Math.sign(dx) * m; K.y += (K.ty - K.y) * Math.min(1, m / d); } }
  const o = K.ph; K.ph += K.v * dt * 0.16; if (Math.floor(K.ph * 2) !== Math.floor(o * 2)) (A.dots ||= []).push([K.x + (A.rnd() - 0.5) * 13, K.y + 3.6 + A.rnd(), 0]); if (A.dots) for (let q = A.dots.length - 1; q >= 0; q--) { const p = A.dots[q]; p[2] += dt; if (p[2] > 5) { A.dots.splice(q, 1); continue; } splat(A, p[0], p[1], 0.8, 0.6, 0.5 * Math.exp(-p[2] / 1.6)); } }
function crabUp(g, A) { const K = A.crab, m = 34 * A.L.sand, b = 20 * A.fl[clamp(((K.x + A.cx) / A.uw) >> 3, 0, A.bw - 1)]; shape(g, A, K.x, K.y, 1, 0, 11.5, 11.5, 0, (u, v) => inCrab(u, v, K.ph), [m * 1.25, m * 1.05 + b * 0.4, m * 1.2 + b], 0, 0, 1e9); }
// between the waves: sparks left in the wet sand, and now and then something small shoots through the shallows
function lull(g, A, dt, T) {
  const G = A.gx || (A.gx = new Float32Array(110 * 5)); for (let k = 0; k < 90; k++) { const o = k * 5; if (G[o + 2] <= 0) { if (A.rnd() > 0.05) continue; const s = -13 + 30 * A.rnd(), q = fromShore(s, -5.5 * A.rnd() - 0.1), w = at(A, q.X, q.Z); if (w.film > 0 || w.wet < 0.2 || q.Z < 3) continue; G[o] = q.X; G[o + 1] = q.Z; G[o + 2] = G[o + 3] = 0.8 + 1.8 * A.rnd(); G[o + 4] = (0.35 + 0.75 * A.rnd()) * Math.min(1, w.wet * 1.4); } G[o + 2] -= dt; const f = Math.max(0, G[o + 2] / G[o + 3]), z = F / G[o + 1]; splat(A, z * G[o], z * HC, 0.75, 0.6, G[o + 4] * Math.sin(Math.PI * f)); }
  const D = A.dart || (A.dart = { w: 4, n: 0, p: [] }); if (D.n <= 0) { D.w -= dt; if (D.w < 0) { D.w = 5 + 8 * A.rnd(); const q = fromShore(-9 + 17 * A.rnd(), 1.6 + 4 * A.rnd()); D.X = q.X; D.Z = q.Z; D.a = A.rnd() * TAU; D.v = 4.4; D.n = 2.4; D.c = (A.rnd() - 0.5) * 3; D.p.length = 0; } } else { D.n -= dt; D.v *= Math.exp(-dt * 1.7); D.a += D.c * dt; D.X += Math.cos(D.a) * D.v * dt; D.Z = Math.max(9, D.Z + Math.sin(D.a) * D.v * dt); D.p.push(D.X, D.Z); const m = D.p.length / 2; for (let k = 0; k < m; k++) { const z = F / D.p[k * 2 + 1], f = (k + 1) / m; splat(A, z * D.p[k * 2], z * HC, 1.4 + 0.05 * z, 0.8, 0.75 * f * f * Math.min(1, D.n)); } }
}
function warm(g, A, x, y, k, rx, ry) { const { C, R, uw, uh, cx, rH } = A, bg = g.bg, fx = (x + cx) / uw - 0.5, fy = rH + y / uh - 0.5, ax = rx / uw, ay = ry / uh; for (let r = Math.max(0, Math.ceil(fy - 2.4 * ay)); r <= Math.min(R - 1, fy + 2.4 * ay); r++) for (let c = Math.max(0, Math.ceil(fx - 2.4 * ax)); c <= Math.min(C - 1, fx + 2.4 * ax); c++) { const q = ((c - fx) / ax) ** 2 + ((r - fy) / ay) ** 2, w = k * Math.exp(-q); if (w < 0.004) continue; const i = r * C + c, o = bg[i]; bg[i] = (BLACK | (Math.min(255, ((o >> 16) & 255) + 255 * w) << 16) | (Math.min(255, ((o >> 8) & 255) + 172 * w) << 8) | Math.min(255, (o & 255) + 84 * w)) >>> 0; } }
// a stone from far away, lit for a second by moving
function meteor(g, A, dt) {
  const m = A.met || (A.met = { t: 9, on: 0 }); if (!m.on) { m.t -= dt; if (m.t < 0) { if (A.L.star < 0.5 || A.L.cloud > 0.4) { m.t = 5; return; } m.on = 1; m.t = 0; m.big = A.rnd() < 0.22 ? 1 : 0; m.len = m.big ? 1.5 : 0.75 + 0.35 * A.rnd(); m.x = lerp(-330, 420, A.rnd()); m.h = lerp(230, 520, A.rnd()); const a = (m.x > 40 ? Math.PI : 0) + (m.x > 40 ? 1 : -1) * lerp(0.3, 0.75, A.rnd()), v = m.big ? 170 : 210; m.u = Math.cos(a) * v; m.v = -Math.abs(Math.sin(a)) * v; } else return; }
  m.t += dt; if (m.t > m.len + 1.6) { m.on = 0; m.t = lerp(28, 75, A.rnd()); return; }
  const { C, uw, uh, cx, rH } = A, bg = g.bg, fg = g.fg, chars = g.chars, h1 = Math.min(m.t, m.len), n = 150, tail = m.big ? 0.75 : 0.42, wake = Math.exp(-Math.max(0, m.t - m.len) / 0.45);
  for (let k = 0; k < n; k++) { const f = k / n, s = h1 - f * tail; if (s < 0) break; const e = (1 - f) * (1 - f) * wake * smooth(0, 0.18, s) * (m.big ? 1 : 0.8) * A.L.star, fc = (m.x + m.u * s + cx) / uw, fr = rH - (m.h + m.v * s) / uh, c = fc | 0, r = fr | 0; if (c < 2 || c >= C - 2 || r < 1 || r >= rH - 8 || e < 0.03) continue; const i = r * C + c, w = k === 0 ? 0.9 : 0.34; for (const j of [i, k < 5 ? i + 1 : i, k < 5 ? i - 1 : i]) { const o = bg[j], q = e * w * (j === i ? 1 : 0.5), q0 = (o >> 16) & 255, q1 = (o >> 8) & 255, q2 = o & 255; bg[j] = (BLACK | ((q0 + (200 - q0) * q) << 16) | ((q1 + (226 - q1) * q) << 8) | (q2 + (250 - q2) * q)) >>> 0; if (j === i) { chars[i] = f < 0.1 ? 0x2022 : 0xb7; fg[i] = ((q0 + (240 - q0) * e) << 16) | ((q1 + (248 - q1) * e) << 8) | (q2 + (255 - q2) * e); } } }
  if (m.big && m.t < m.len + 0.4) for (let k = 0; k < 9; k++) { const y = 26 + k * 13; splat(A, m.x + m.u * h1 + 5 * sn(k * 2.3 + A.T * 6), y, 5 + k, 1, 0.075 * wake * A.L.star * (1 - k / 10)); } // and the sea sees it too
}
const LH = 92; // the lighthouse stands at the end of the headland
function lamps(g, A, T) {
  const { C, R, uw, uh, cx, rH } = A, bg = g.bg, fg = g.fg, chars = g.chars, H0 = A.hzc, L = A.L, dark = 1 - 0.55 * smooth(1.05, 1.5, L.sand); const c0 = Math.round((LH + cx) / uw), base = A.hill[c0], top = base + 27;
  for (let r = Math.floor(rH - top / uh); r < rH - (base - 3) / uh; r++) { const h = (rH - r - 0.5) * uh, f = clamp((h - base) / 27), w = (2.5 - 0.9 * f) / uw; for (let c = Math.floor(c0 - w); c <= c0 + w; c++) { const i = r * C + c, room = f > 0.8, v = room ? 0.35 : 0.9 - 0.35 * ((c - c0) / w + 1) / 2; bg[i] = (BLACK | ((H0[0] * 0.55 + 46 * v * L.sand) << 16) | ((H0[1] * 0.5 + 48 * v * L.sand) << 8) | (H0[2] * 0.5 + 54 * v * L.sand)) >>> 0; chars[i] = 32; } }
  const a = T * 0.55, f = Math.cos(a), sd = Math.sin(a), y = -(base + 24.5), fl = Math.max(0, f) ** 10; warm(g, A, LH, y, 0.75 + 0.5 * fl, 1.5, 1.4); warm(g, A, LH, y, (0.1 + 0.34 * fl) * dark, 13 + 12 * fl, 9 + 6 * fl); const i0 = Math.floor(rH + y / uh) * C + c0; chars[i0] = 0x25cf; fg[i0] = 0xfff0cc;
  const len = 330 * Math.abs(sd), dir = sd > 0 ? 1 : -1; for (let c = 1; c < len / uw; c++) { const u = (c * uw) / len, k = 0.15 * dark * (1 - u) ** 1.4 * Math.min(1, c * 0.2) * (0.45 + 0.55 * Math.abs(sd)), hw = 0.7 + u * 7, cc = c0 + dir * c; if (cc < 1 || cc >= C - 1) break; const yy = rH + (y - u * 5 * f) / uh; for (let r = Math.max(0, Math.floor(yy - hw / uh)); r <= yy + hw / uh; r++) { const i = r * C + cc, w = k * Math.max(0, 1 - Math.abs(r + 0.5 - yy) * uh / (hw + 1.2)), o = bg[i]; if (h2(A, cc, r)) continue; bg[i] = (BLACK | (Math.min(255, ((o >> 16) & 255) + 235 * w) << 16) | (Math.min(255, ((o >> 8) & 255) + 190 * w) << 8) | Math.min(255, (o & 255) + 128 * w)) >>> 0; } }
  for (let k = 0; k < 7; k++) warm(g, A, LH + 2 * sn(T * 1.1 + k * 2), 3 + k * 3.4, (0.03 + 0.12 * fl) * (1 - k / 8) * dark, 3 + k * 0.5, 0.9); // in the water of the bay
  // a boat out fishing, one lamp
  const bx = -262 + 46 * Math.sin(T * 0.004), by = 1.6 + 0.5 * sn(T * 0.8); const cb = Math.round((bx + cx) / uw), rb = rH - 1; for (let e = -5; e <= 5; e++) { const i = rb * C + cb + e; chars[i] = e === -5 ? 0x25e5 : e === 5 ? 0x25e4 : 0x2588; fg[i] = bg[i - C * 2] = bg[i - C * 2], fg[i] = 0x0a1018; } const im = (rb - 2) * C + cb; warm(g, A, bx, -5.6, 0.9, 1.4, 1.3); warm(g, A, bx, -5.6, 0.16 * dark, 13, 9); chars[im] = 0x2022; fg[im] = 0xffe2ae; chars[im + C] = 0x2502; fg[im + C] = 0x0a1018;
  for (let k = 0; k < 13; k++) warm(g, A, bx + (0.6 + k * 0.28) * sn(T * 1.4 + k * 1.9), by + 2 + k * 2.7, 0.2 * (1 - k / 13) * (0.65 + 0.35 * sn(T * 2.3 + k * 2.4)), 1.8 + k * 0.4, 0.75);
  const w = A.win; warm(g, A, 388, -10, 0.55 * w, 1.3, 1.1); warm(g, A, 388, -10, 0.09 * w, 8, 5); // somebody has left a light on
}
const h2 = (A, c, r) => { const h = (A.rH - r - 0.5) * A.uh; return h < A.hill[c] || h < A.hil2[c]; };

// ---------------------------------------------------------------- the night, as it goes
const BEATS = [ // name, from, light when it is held, the swell: heights in turn, seconds between
  ["last light", 0, 0.02, [0.4, 0.6, 0.45, 0.75, 0.35, 0.5], 8.4], ["the walk", 0.1, 0.17, [0.55, 0.85, 0.6, 0.4, 0.35, 0.7], 8.2], ["the spiral", 0.25, 0.3, [0.26, 0.34, 0.22, 0.3], 8.6], ["dolphins", 0.41, 0.46, [0.2, 0.26, 0.16, 0.22], 9.5],
  ["the shower", 0.53, 0.6, [0.18, 0.3, 0.16], 11], ["company", 0.66, 0.74, [0.27, 0.38, 0.3, 0.24], 9], ["the whale", 0.81, 0.85, [0.17, 0.22, 0.16], 9.5], ["first light", 0.9, 0.965, [0.35, 0.55, 0.4, 0.3], 8.8]];
const MOMENTS = {}; BEATS.forEach((b, k) => { if (k) MOMENTS[b[0]] = k; });
const swell = (g, A, amp, eta, run) => launch(g, A, amp * g.params.surf, Math.max(0, ARRIVE - eta), run);
const SP = [-4.3, -4.7]; // where the spiral is drawn

const spot = (s, d) => { const p = fromShore(s, d); return [p.X, p.Z]; };
function strand(s0, s1, d) { const o = [], n = Math.max(1, Math.round(Math.abs(s1 - s0) / 1.4)); for (let k = 1; k <= n; k++) { const s = s0 + ((s1 - s0) * k) / n; o.push(spot(s, d + 0.35 * Math.sin(s * 0.55))); } return o; }
const sOf = (X, Z) => { const p = toShore(X, Z), d = p.d, k = clamp(p.k, 0, TN - 1) | 0; let s = ARC[Math.min(SN, Math.round(TI[k]))]; for (let n = 0; n < 5; n++) { const q = fromShore(s, d); s += 0.85 * ((X - q.X) * q.tx + (Z - q.Z) * q.tz); } return clamp(s, ARC[0], ARC[SN]); };
const go = (pts, v = 1.12, x) => ({ go: pts, v, ...x }), hold = (pose, t, face = "sea") => ({ pose, t, face }), call = (f) => ({ call: f });
function plan(g, A, b) { // what the one on the beach does in this part of the night
  const W = A.W, here = W.on ? sOf(W.X, W.Z) : 0, to = (s, d = -2) => go(strand(sOf(W.X, W.Z), s, d)), lazy = (s, d) => ({ lazy: () => to(s, d) });
  const appear = (s, d, l) => { if (W.on && Math.abs(here - s) < 26) return; if (W.on && W.al > 0.05) { W.jump = [s, d, l]; return; } const p = spot(s, d); W.X = p[0]; W.Z = p[1]; W.on = true; W.al = 0; W.want = 1; const q = fromShore(s, d); W.hx = l ? -q.tx : q.tx; W.hz = l ? -q.tz : q.tz; };
  A.ghost = null; const shoeAt = [-11.45, 13.35];
  if (b === 0) { W.want = 0; A.shoeW = [0, 0]; return [{ wait: 5 }, call(() => { W.on = true; W.al = 1; W.want = 1; W.X = -17.4; W.Z = 12.2; W.hx = 1; W.hz = 0; W.carry = 3; A.shoeW = [0, 0]; }), go([[-14.5, 12], [-12.6, 12.4], shoeAt]), hold("crouch", 2.6, [1, -0.1]), call(() => { A.shoeW = [1, 1]; W.carry = 0; }), hold("crouch", 1.6, [1, -0.1]), hold("stand", 1.5, [1, 0.1]), lazy(-3.5, -3.7), hold("look", 60)]; }
  A.shoeW = [1, 1]; W.carry = 0;
  if (b === 1) { if (!W.on || W.al < 0.05) for (let k = 0; k < 13; k++) { const sd = k % 2 ? -1 : 1, p = fromShore(-4.8 - k * 0.72, -4.65); print(A, p.X - p.tz * sd * 0.13, p.Z + p.tx * sd * 0.13, p.tx, p.tz, 1, 12, HS, sd, 0.5 + k * 0.65); if (k === 0) W.v = 1.12; } appear(-4.6, -4.6, 0); return [lazy(3.6, -4.6), hold("look", 5), go([spot(2.6, -2.4)]), hold("crouch", 8), hold("stand", 1.4), lazy(-7.5, -4.5), hold("look", 6), lazy(5, -4.4), hold("look", 6), lazy(-3, -4.6), go([spot(-3.4, -2.2)]), hold("crouch", 7), hold("look", 4)]; }
  if (b === 2) { appear(-1, -3.4, 1); const c = spot(...SP), pts = []; for (let k = 0; k <= 66; k++) { const f = k / 66, a = -1.9 + f * TAU * 2.55, r = 0.36 + 2.24 * f; pts.push([c[0] + Math.cos(a) * r, c[1] + Math.sin(a) * r * 1.02]); }
    return [go([[c[0] + 0.6, c[1] - 0.2], c]), hold("stand", 0.8, [0.5, -0.4]), call(() => { A.draw.n = 0; A.draw.on = true; A.draw.keep = 60; A.quiet = 34; }), go(pts, 1.25), call(() => { A.draw.on = false; }), go([spot(-0.2, -5.4), spot(0.7, -6.4)], 1.2), call(() => { A.draw.keep = 40; swell(g, A, 0.62, 5.5); swell(g, A, 0.95, 12.5); swell(g, A, 1.15, 19.5, 9.6); swell(g, A, 0.8, 27); A.quiet = 30; }), hold("look", 4, [-0.75, 0.66]), hold("sit", 21, [-0.75, 0.66]), hold("stand", 1.6, [-0.75, 0.66]), go([spot(-2.6, -3.2)]), hold("look", 60)]; }
  if (b === 3) { appear(5.5, -2.6, 1); return [call(() => { A.podAt = [0.1, 0, 4.6]; }), lazy(4.6, -2.2), hold("look", 34), call(() => { A.podAt = [0.1, 1]; }), hold("look", 60)]; }
  if (b === 4) { appear(1, -2, 1); return [lazy(-1.6, -2.4), hold("look", 7), hold("arms", 26, [0.12, 1]), hold("look", 5), hold("sit", 60)]; }
  if (b === 5) { // two lines of prints, and one of them has nobody in it
    let q = here, dir = A.cdir || -1, set = 0; if (!W.on || W.al < 0.05 || q < -15 || q > 10) { dir = -1; q = 3.4; set = 1; if (W.on && W.al > 0.05) W.jump = [q, -4.9, 1]; else { const p = fromShore(q, -4.9); W.X = p.X; W.Z = p.Z; W.on = true; W.al = 0; W.want = 1; W.hx = -p.tx; W.hz = -p.tz; } } else dir = q > -1.5 ? -1 : 1; A.cdir = -dir;
    if (set) for (let k = 1; k < 11; k++) for (const [o, sz] of [[0, HS], [1.55, 1.02]]) { const sd = k % 2 ? -1 : 1, st = o ? 0.62 : 0.79, p = fromShore(q + k * st, -4.9 + o + 0.35 * Math.sin((q + k * st) * 0.55)); print(A, p.X - p.tz * sd * 0.09 * sz, p.Z + p.tx * sd * 0.09 * sz, -p.tx, -p.tz, 1, 13, sz, sd, 0.6 * k + 0.4); } // we looked up a little late
    const e = dir < 0 ? -8.6 : 6.4, m1 = q + (e - q) * 0.42, m2 = q + (e - q) * 0.72, at0 = dir < 0 ? "beside" : "besideL", way = (s, v) => ({ lazy: () => go(strand(sOf(W.X, W.Z), s, -4.9), v) });
    return [call(() => { A.ghost = { off: set ? 1.55 : 4.6, X: 0, Z: 0, hx: W.hx, hz: W.hz, m: 0, n: 0 }; A.quiet = 60; }), way(m1, 1.08), hold(at0, 5, "on"), way(m2, 1.02), call(() => swell(g, A, 0.8, 5.5, 4.15)), hold("look", 8.5), call(() => { A.ghost = null; }), hold(at0, 3.2, [dir, 0.12]), way(e, 1.1), hold("look", 5), ...(g.params.stay && g.params.moment === "company" ? [call(() => { A.plan = [null, ...plan(g, A, 5)]; })] : [])]; }
  if (b === 6) { appear(4.5, -3.2, 0); return [call(() => { A.whAt = 0.2; }), lazy(3, -2.9), hold("look", 60)]; }
  appear(-4, -2.2, 1); return [hold("look", 5), go([spot(-8.5, -3.6), [-10.9, 14], shoeAt]), hold("crouch", 2.2, [1, -0.1]), call(() => { A.shoeW = [0, 1]; W.carry = 1; }), hold("crouch", 1.3, [1, -0.1]), hold("look", 4.5, [0.35, 0.94]), go([[-12.6, 12.4], [-14.5, 12], [-18.2, 12.1]]), call(() => { W.on = false; W.want = 0; W.al = 0; }), { wait: 70 }];
}
function idle(g, A) { const s = sOf(A.W.X, A.W.Z), t = clamp(s + (A.rnd() < 0.5 ? -1 : 1) * (6 + 6 * A.rnd()), -8, 5.5); return [go(strand(s, t, -4.4)), hold("look", 8 + 10 * A.rnd()), ...(A.rnd() < 0.4 ? [hold("crouch", 6)] : []), hold("stand", 2 + 4 * A.rnd())]; }

function story(g, A, P, dt) {
  const start = A.mom === undefined, pick = MOMENTS[P.moment]; let fresh = A.mom !== P.moment; A.mom = P.moment;
  if (fresh && pick) A.q = BEATS[pick][1] + 0.0005; if (fresh && start && !pick) A.q = 0.118;
  if (!(pick && P.stay)) A.q = (A.q + dt / (P.night * 60)) % 1;
  let b = BEATS.length - 1; while (BEATS[b][1] > A.q) b--; if (b !== A.beat) fresh = true; const W = A.W;
  if (fresh) { A.beat = b; A.bm = 0; A.podAt = null; A.whAt = 0; A.draw.on = false; if (b !== 5) A.ghost = null; if (P.walker) A.plan = plan(g, A, b); else { A.plan = []; W.want = 0; A.shoeW = [0, 0]; } if (!P.walker) { if (b === 3) A.podAt = [0.1, 0, 4.6]; if (b === 6) A.whAt = 0.2; if (b === 2) for (const [a, e] of [[0.62, 14], [0.95, 21], [1.15, 28]]) swell(g, A, a, e, a > 1 ? 9.6 : 0); } A.wd.k = 0; if (start) for (let k = 0; k < 2; k++) A.shoe[k] = A.shoeW[k]; }
  if (P.walker !== A.pw) { if (!start && !fresh) { if (P.walker) { W.on = false; A.plan = plan(g, A, b); } else { W.want = 0; A.plan = []; A.ghost = null; A.shoeW = [0, 0]; } } A.pw = P.walker; }
  A.bm += dt; const len = Math.max(P.night * 60 * ((BEATS[b + 1] ? BEATS[b + 1][1] : 1) - BEATS[b][1]), 78); if (pick && P.stay && b !== 5 && A.bm > [0, 90, 98, 38, 84, 0, 50, 84][b]) { A.bm = 0; if (P.walker) A.plan = plan(g, A, b); else { if (b === 3) A.podAt = [0.1, 0, 4.6]; if (b === 6) A.whAt = 0.2; if (b === 2) for (const [a, e] of [[0.62, 14], [0.95, 21], [1.15, 28]]) swell(g, A, a, e, a > 1 ? 9.6 : 0); } }
  // the swell keeps coming, in its sets
  A.quiet = Math.max(0, (A.quiet || 0) - dt); A.wd.t -= dt; if (A.wd.t < 0) { const [, , , set, gap] = BEATS[b]; const a = set[A.wd.k++ % set.length]; if (!A.quiet || a < 0.3) swell(g, A, a, ARRIVE); A.wd.t = gap * (0.88 + 0.3 * A.rnd()); A.wd.r = A.wd.t * 0.5; } if (A.wd.r > 0) { A.wd.r -= dt; if (A.wd.r <= 0) swell(g, A, 0.15 + 0.08 * A.rnd(), ARRIVE); } // and small ones between
  if (A.podAt) { A.podAt[0] -= dt; if (A.podAt[0] < 0 && !(P.sealife && A.pod)) { if (P.sealife) pod(g, A, A.podAt[1], A.podAt[2]); A.podAt = null; } } if (A.whAt > 0) { A.whAt -= dt; if (A.whAt <= 0 && P.sealife && !A.whale) A.whale = { t: 0 }; }
  for (let k = 0; k < 2; k++) A.shoe[k] += clamp(A.shoeW[k] - A.shoe[k], -dt / (b === 0 ? 4 : 0.9), dt / 0.9); A.win += ((A.q > 0.03 && A.q < 0.95 ? 1 : 0) - A.win) * Math.min(1, dt * 0.4);
  walk(g, A, P, dt);
}
const tp = {}, sp0 = {};
function walk(g, A, P, dt) {
  const W = A.W; if (W.jump) { W.want = 0; if (W.al < 0.03) { const [s, d, l] = W.jump, q = fromShore(s, d); W.X = q.X; W.Z = q.Z; W.hx = l ? -q.tx : q.tx; W.hz = l ? -q.tz : q.tz; W.jump = null; W.want = 1; W.v = 0; A.plan.wait = 0; } }
  W.al += clamp(W.want - W.al, -dt / 1.2, dt / 1.4); if (!W.want && W.al < 0.01 && !W.jump && A.plan[0]?.wait === undefined && !P.walker) W.on = false;
  let a = A.plan[0], wantV = 0, tx = W.hx, tz = W.hz, pose = "stand"; if (W.jump) a = null;
  while (a && !W.jump && (a.call || a.lazy)) { if (a.call) { a.call(); A.plan.shift(); } else A.plan[0] = a.lazy(); a = A.plan[0]; } if (W.jump) a = null;
  if (!a && !W.jump && W.on && P.walker) { A.plan = idle(g, A); a = A.plan[0]; }
  if (a) { if (a.wait !== undefined) { a.wait -= dt; if (a.wait <= 0) A.plan.shift(); }
    else if (a.go) { const p = a.go[0]; if (!p) A.plan.shift(); else { const dx = p[0] - W.X, dz = p[1] - W.Z, d = Math.hypot(dx, dz); if (d < (a.go.length > 1 ? 0.34 : 0.12) || (d < 0.5 && dx * W.hx + dz * W.hz < 0)) a.go.shift(); tx = dx / (d + 1e-6); tz = dz / (d + 1e-6); wantV = a.v * (a.go.length <= 1 ? clamp(d / 0.7, 0.35, 1) : 1); } }
    else { pose = a.pose; if (a.face === "sea") { const q = fromShore(sOf(W.X, W.Z), -2); tx = -q.tz * 0.94 - q.tx * 0.34; tz = q.tx * 0.94 - q.tz * 0.34; } else if (a.face !== "on") { tx = a.face[0]; tz = a.face[1]; } a.t -= dt; if (a.t <= 0) A.plan.shift(); } }
  // turns like a person, not a compass needle
  const th = Math.atan2(W.hz, W.hx), tt = Math.atan2(tz, tx); let da = tt - th; da -= Math.round(da / TAU) * TAU; const nh = th + clamp(da * Math.min(1, dt * 4), -2.4 * dt, 2.4 * dt); W.hx = Math.cos(nh); W.hz = Math.sin(nh); wantV *= clamp(1.25 - Math.abs(da) * 1.1, 0, 1);
  W.v += clamp(wantV - W.v, -1.6 * dt, 1.3 * dt); if (!W.on) return; W.X += W.hx * W.v * dt; W.Z += W.hz * W.v * dt;
  const vb = W.v / HS, L = (0.5 + 0.72 * vb) * HS, p0 = W.ph; W.ph += (W.v * dt) / L; W.fs = (W.fs || 0) * Math.exp(-dt / 0.45); const w = at(A, W.X, W.Z); W.fl += ((w.film > 0 ? Math.min(1, 0.45 + w.E * 0.7 + W.v * 0.3) : 0) - W.fl) * Math.min(1, dt * 4); W.dep = (W.dep || 0) + ((w.film > 0 ? Math.min(0.62, (w.d > 0 ? 0.62 * depth(w.d) : 0) + 0.05 * Math.min(1, w.film) + w.H * 0.9) : 0) - (W.dep || 0)) * Math.min(1, dt * 7); W.wet += (Math.max(w.wet, w.film > 0 ? 1 : 0) * 0.9 - W.wet) * Math.min(1, dt * 2);
  { const q = fromShore(sOf(W.X, W.Z), 5), o = at(A, q.X, q.Z); W.lit += (Math.min(1.5, 0.22 + 1.1 * Math.max(o.E, w.E)) - W.lit) * Math.min(1, dt * 3); }
  if (Math.floor(W.ph * 2) !== Math.floor(p0 * 2) && W.v > 0.12 && W.al > 0.1) { const sd = Math.floor(W.ph * 2) % 2 ? -1 : 1, lt = 0.125 * HS * sd, X = W.X + W.hx * 0.3 * L + W.hz * lt, Z = W.Z + W.hz * 0.3 * L - W.hx * lt, q = at(A, X, Z), k = F / Z, wet = q.film > 0 ? 1 : q.wet; print(A, X, Z, W.hx, W.hz, 0.78 + 0.22 * wet, A.ghost ? 14 : 12, HS, sd); W.fs = 0.5 + 0.5 * wet; if (q.film > 0.05) { ringAt(A, X, Z, 0.08, 0.9, 1.3, 0.5); burst(g, A, k * X, k * HC, 5, k * 0.9, k * HC, 0.7); } }
  if (W.dep > 0.08 && W.al > 0.3) { const k = F / W.Z, x = k * W.X, y = k * HC - W.dep * k, e = (0.2 + 0.2 * Math.min(1, W.v + w.E)) * W.al; for (let b = 0; b < 12; b++) { const an = (b / 12) * TAU; splat(A, x + Math.cos(an) * 0.32 * k, y + Math.sin(an) * 0.08 * k, 1.8, 0.9, e * (0.7 + 0.3 * sn(A.T * 4 + b * 2))); } splat(A, x, y, 0.7 * k, 0.18 * k, 0.22 * e); }
  // whoever is beside them leaves only this: a smaller foot, on the side of the sea
  const G = A.ghost; if (G) { G.off += (1.55 - G.off) * Math.min(1, dt * 0.7); const q = fromShore(sOf(W.X, W.Z), -3), X = W.X - q.tz * G.off + W.hx * 0.25, Z = W.Z + q.tx * G.off + W.hz * 0.25; if (!G.X) { G.X = X; G.Z = Z; } const dx = X - G.X, dz = Z - G.Z, d = Math.hypot(dx, dz); if (d < 1.5) { G.m += d; if (d > 1e-4) { const u = Math.min(1, dt * 5); G.hx += (dx / d - G.hx) * u; G.hz += (dz / d - G.hz) * u; } if (G.m > 0.62) { G.m = 0; G.n++; const sd = G.n % 2 ? -1 : 1, l = Math.hypot(G.hx, G.hz) + 1e-6, hx = G.hx / l, hz = G.hz / l; print(A, X + hz * 0.12 * sd, Z - hx * 0.12 * sd, hx, hz, 1, 13, 1.02, sd); } } G.X = X; G.Z = Z; }
  if (A.draw.on && W.v > 0.2) { const D = A.draw, X = W.X - W.hx * 0.17, Z = W.Z - W.hz * 0.17, o = D.n * 5; if (D.n < 420 && (!D.n || Math.hypot(X - D.p[o - 5], Z - D.p[o - 4]) > 0.065)) { D.p[o] = X; D.p[o + 1] = Z; D.p[o + 2] = 0; D.p[o + 3] = 1; D.p[o + 4] = 0; D.n++; } }
  // the body: walking melts into standing and back
  const kp = Math.min(1, dt * (pose === "arms" ? 0.9 : pose === "crouch" || pose === "sit" ? 1.9 : 2.6)); for (const f of PK) W.st[f] += (POSE[pose][f] - W.st[f]) * kp; W.wk += ((W.v > 0.08 ? 1 : 0) - W.wk) * Math.min(1, dt * 5); gait(tp, W.ph, L / HS, G ? (W.hx < 0 ? 1 : -1) : 0); const e = W.wk; for (const f of PK) W.pose[f] = W.st[f] * (1 - e) + tp[f] * e;
  if (pose === "crouch" && W.st.hip < 0.52 && W.handX !== undefined) { const u = clamp(1 - (W.st.hip - 0.4) / 0.12) * W.al, T = A.T; splat(A, W.handX, W.handY, 5, 1.7, 0.85 * u * (0.85 + 0.15 * sn(T * 5))); for (let k = 0; k < 6; k++) splat(A, W.handX + (4 + k * 3.4) * sn(T * 1.1 - k * 0.35), W.handY + 0.6 * sn(T * 1.7 + k), 3, 1, 0.42 * u * (1 - k / 6)); W.lit = Math.max(W.lit, 0.9 * u); }
}

export default {
  name: "Blue Tide",
  description: "A beach on a moonless night when the plankton glow. Every wave, every footstep lights up and fades.",
  fps: 20, cell: { h: 2.7, aspect: 0.55 }, maxCells: 640000, background: "#070d1c",
  params: {
    moment: { label: "Moment", type: "select", options: ["whole night", ...Object.keys(MOMENTS)], default: "whole night" },
    stay: { label: "Stay in that moment", type: "toggle", default: true },
    speed: { label: "Speed", type: "range", min: 0.3, max: 2, step: 0.05, default: 1 },
    glow: { label: "Glow", type: "range", min: 0.3, max: 1.8, step: 0.05, default: 1 },
    surf: { label: "Surf", type: "range", min: 0.5, max: 1.6, step: 0.05, default: 1 },
    night: { label: "Night lasts (min)", type: "range", min: 8, max: 60, step: 1, default: 10 },
    walker: { label: "Someone on the beach", type: "toggle", default: true },
    sealife: { label: "Dolphins and the whale", type: "toggle", default: true },
  },
  setup(g) { build(g, null); for (let i = 0; i < g.bg.length; i++) if (!g.bg[i]) g.bg[i] = 0xff101c2c; },
  paramsChanged(g) {}, // everything is read as it goes, so nothing needs starting again
  draw(g, t, dt) {
    const A = g._a, P = g.params, { C, R, n, rH } = A, bg = g.bg, chars = g.chars; g.bgUsed = true; if (A.fn % 5 === 4 && sigOf(g, A) !== A.sig) { ranges(g, A); A.fn = 0; } const fr = A.fn++, stp = Math.min(0.1, dt) * P.speed, T = g.phase("t", P.speed) + 60;
    A.T = T; A.glo = A.glo === undefined ? P.glow : A.glo + (P.glow - A.glo) * Math.min(1, dt * 3); if (!A.waves) { A.waves = []; A.wd = { n: 1, t: 3, k: 0 }; }
    story(g, A, P, stp); const pick = MOMENTS[P.moment], to = lightAt(pick && P.stay ? BEATS[pick][2] : A.q); if (!A.L) A.L = to; else follow(A.L, to, Math.min(1, stp * 0.6)); A.hzc = this.haze(A.L);
    if (fr === 0 && !A.warm) { A.warm = 1; const set = BEATS[A.beat][3]; for (let k = 0; k < 4; k++) { swell(g, A, Math.min(0.48, set[k % set.length]), 22 - k * 8); A.waves[A.waves.length - 1].grow = 1; } for (let k = 0; k < 150; k++) sea(g, A, 0.05, T - 7.5 + k * 0.05); } // the sea was here before us
    A.sdt = (A.sdt || 0) + stp; if ((fr & 1) === 0) { sea(g, A, A.sdt, T); A.sdt = 0; } this.sky(g, A, T, fr, stp); bg.set(A.now); chars.fill(32);
    this.lights(g, A, T, stp); meteor(g, A, stp); lamps(g, A, T); this.ground(g, A, T);
    marks(g, A, stp); lull(g, A, stp, T); crab(g, A, stp, T); dolphins(g, A, stp, T, false); whale(g, A, stp, T, false); rings(A, stp); if (A.L.rain > 0.02) rain(g, A, stp, T, A.L.rain); sparks(A, stp); resolve(g, A);
    whale(g, A, 0, T, true); dolphins(g, A, 0, T, true); drawPool(g, A, stp, T); resolve(g, A); drawProps(g, A, T); crabUp(g, A); if (A.W.on) figure(g, A, A.W, T); grass(g, A, T); if (fr & 1 || fr < 2) this.bloom(A);
  },

  // the sky is painted off screen as whole pictures that melt into one another. Below the horizon the same picture, seen in the water
  sky(g, A, T, fr, stp) {
    const { C, R, n, rH, uw, uh, pics, now, cx } = A, mask = g.mask, CYC = 60, first = fr === 0, f = fr % CYC; if (f === 0 && !first) pics.push(pics.shift());
    if (f === 0) { const L = A.L; A.P = { sky: L.sky.map((c) => c.slice()), glow: L.glow.slice(), gk: L.gk, milk: L.milk, cloud: L.cloud, rain: L.rain, coff: this.drift(T + CYC * stp * 1.5), T: T + CYC * stp * 1.5, a: this.turn(A) }; }
    const paint = (base, r0, every, L) => { const cs = Math.cos(L.a), si = Math.sin(L.a), ct = Math.cos(A.tilt), st = Math.sin(A.tilt), top = 640;
      for (let r = r0; r < R; r += every) { const wet = r >= rH, [tr, tg, tb] = wet ? A.gaw : A.gal, a = Math.max(0, A.c0[r] - 4), b = Math.min(C, A.c1[r] + 4); let h = wet ? (r + 0.5 - rH) * uh * 1.02 : (rH - r - 0.5) * uh; const e = clamp(h / top); let k = 1; while (k < 4 && STOPS[k] < e) k++; const q = clamp((e - STOPS[k - 1]) / (STOPS[k] - STOPS[k - 1])), f = 0.5 * q + 0.5 * q * q * (3 - 2 * q), A0 = L.sky[k - 1], B0 = L.sky[k], s0 = A0[0] + (B0[0] - A0[0]) * f, s1 = A0[1] + (B0[1] - A0[1]) * f, s2 = A0[2] + (B0[2] - A0[2]) * f, gv = Math.exp(-((h / 58) ** 1.2)) * L.gk, gw = Math.exp(-((h / 210) ** 2)) * L.gk * 0.36, ag = 0.6 * Math.exp(-(((h - 95) / 90) ** 2)) * L.milk;
        for (let c = a, i = r * C + a; c < b; c++, i++) { const x = c * uw, wx = (x - cx + 130) / 620, gl = gv * (0.35 + 0.65 * Math.exp(-wx * wx * 1.8)) + gw * Math.exp(-wx * wx);
          let X = s0 + (L.glow[0] - s0) * gl, Y = s1 + (L.glow[1] - s1) * gl, Z = s2 + (L.glow[2] - s2) * gl;
          if (ag > 0.02) { const w = ag * (0.7 + 0.3 * sn(h * 0.07 + 0.004 * x + 1.3 * sn(x * 0.006 + L.T * 0.02) + 40)); X += 4 * w; Y += 11 * w; Z += 9 * w; } // airglow, in faint slow ripples
          if (L.milk > 0.03) { const hh = wet ? h : h, dx = x - A.pole[0], dy = hh - A.pole[1], gx = A.pole[0] + dx * cs - dy * si - A.core[0], gy = A.pole[1] + dx * si + dy * cs - A.core[1], l = (gx * ct + gy * st) / GP + GW / 2, bb = (-gx * st + gy * ct) / GP + GH / 2;
            if (l > 0 && l < GW - 2 && bb > 0 && bb < GH - 2) { const l0 = l | 0, b0 = bb | 0, fl = l - l0, fb = bb - b0, o = b0 * GW + l0, w0 = (1 - fl) * (1 - fb), w1 = fl * (1 - fb), w2 = (1 - fl) * fb, w3 = fl * fb, m = L.milk * (0.62 + 0.38 * smooth(0, 90, h)) * (wet ? 0.74 : 1); X += m * (tr[o] * w0 + tr[o + 1] * w1 + tr[o + GW] * w2 + tr[o + GW + 1] * w3); Y += m * (tg[o] * w0 + tg[o + 1] * w1 + tg[o + GW] * w2 + tg[o + GW + 1] * w3); Z += m * (tb[o] * w0 + tb[o + 1] * w1 + tb[o + GW] * w2 + tb[o + GW + 1] * w3); } }
          if (L.cloud > 0.02) { let k = cover(A, x, h, L.cloud, L.coff); if (k > 0.01) { k *= wet ? 0.7 : 0.94; const lit = L.gk * (1 - L.rain) * Math.exp(-h / 210), u = 0.62 + 0.2 * k; X += (s0 * u + (L.glow[0] - s0 * u) * lit - X) * k; Y += (s1 * u + (L.glow[1] * 0.82 - s1 * u) * lit - Y) * k; Z += (s2 * u + (L.glow[2] * 0.9 - s2 * u) * lit - Z) * k; } }
          if (!wet) { let q1 = (A.hil2[c] - h) / uh + 0.5; if (q1 > 0) { q1 = 0.62 * (q1 > 1 ? 1 : q1); X += (s0 * 0.34 - X) * q1; Y += (s1 * 0.4 - Y) * q1; Z += (s2 * 0.5 - Z) * q1; } q1 = (A.hill[c] - h) / uh + 0.5; if (q1 > 0) { q1 = 0.86 * (q1 > 1 ? 1 : q1); X += (6 - X) * q1; Y += (10 - Y) * q1; Z += (19 - Z) * q1; } }
          const di = DITHER[((r & 63) << 6) | (c & 63)]; base[i] = (BLACK | ((X + di) << 16) | ((Y + di) << 8) | (Z + di)) >>> 0; } } };
    if (first) { paint(pics[0], 0, 1, A.P); pics[1].set(pics[0]); now.set(pics[0]); }
    paint(pics[2], (f * 17) % CYC, CYC, A.P);
    if (f % 4 === 0) { const [a, b] = pics, m = Math.round((f / CYC) * 128), m0 = 128 - m; for (let r = 0; r < R; r++) for (let i = r * C + Math.max(0, A.c0[r] - 4), e = r * C + Math.min(C, A.c1[r] + 4); i < e; i++) { const p = a[i], q = b[i]; now[i] = p === q ? p : (BLACK | ((((p & 0xff00ff) * m0 + (q & 0xff00ff) * m) >> 7) & 0xff00ff) | ((((p & 0xff00) * m0 + (q & 0xff00) * m) >> 7) & 0xff00)) >>> 0; } }
  },
  drift(T) { return T * 1.6; },
  turn(A) { return 0.36 * (0.5 - A.q); },

  lights(g, A, T, stp) { // the stars
    const { C, R, uw, uh, rH, st, pole, tint, hill, hil2 } = A, bg = g.bg, fg = g.fg, chars = g.chars, mask = g.mask, a = this.turn(A), cs = Math.cos(a), si = -Math.sin(a), night = A.L.star, cl = A.L.cloud, co = this.drift(T);
    for (let k = 0; k < st.length; k += 6) {
      const x = pole[0] + st[k] * cs - st[k + 1] * si, h = pole[1] + st[k] * si + st[k + 1] * cs; if (h < 5) continue; const fc = x / uw, fr = rH - h / uh, c = fc | 0, r = fr | 0; if (c < 2 || r < 1 || c >= C - 2 || r >= rH) continue; const i = r * C + c; if (!mask[i]) continue; if (h < hill[c] + 2 || h < hil2[c] + 2) continue;
      const b = st[k + 2], v = clamp(night * 1.5 - (1 - Math.min(1, b)) * 0.8) * Math.min(1, b + 0.1) * (0.8 + 0.2 * sn(T * st[k + 4] * 1.6 + st[k + 3])) * smooth(0, 70, h + 12) * (cl > 0.02 ? 1 - cover(A, x, h, cl, co) : 1); if (v < 0.07) continue; const tn = tint[st[k + 5]], o = bg[i], a0 = (o >> 16) & 255, a1 = (o >> 8) & 255, a2 = o & 255, kk = Math.min(1, 0.3 + v);
      if (b > 1) { chars[i] = 0x2022; const z = v * 0.24; for (let q = -2; q <= 2; q++) for (let p = -1; p <= 1; p++) { const j = i + p * C + q, w = z * Math.exp(-(q * q * 0.45 + p * p * 1.4)), u = bg[j]; bg[j] = (BLACK | (Math.min(255, ((u >> 16) & 255) + tn[0] * w) << 16) | (Math.min(255, ((u >> 8) & 255) + tn[1] * w) << 8) | Math.min(255, (u & 255) + tn[2] * w)) >>> 0; } }
      else { const sx = fc - c > 0.5 ? 1 : 0, sy = ((fr - r) * 4) | 0; chars[i] = v > 0.72 ? 0x2022 : v > 0.42 ? 0xb7 : 0x2800 | (sx ? [8, 16, 32, 128][sy] : [1, 2, 4, 64][sy]); }
      if (v > 0.34 && b <= 1) { const w = v * 0.2; bg[i] = (BLACK | (Math.min(255, a0 + tn[0] * w) << 16) | (Math.min(255, a1 + tn[1] * w) << 8) | Math.min(255, a2 + tn[2] * w)) >>> 0; }
      fg[i] = ((a0 + (tn[0] - a0) * kk) << 16) | ((a1 + (tn[1] - a1) * kk) << 8) | (a2 + (tn[2] - a2) * kk);
    }
  },

  // sea and sand, drawn from the feet outwards: every step is lifted by the wave that is there, and hides what is behind it.
  // Every other pair of columns is worked out in one frame and the rest in the next, which halves the work and can't be seen.
  // Sampled in pairs of columns (square on the desk); foam, dither and glyphs are per cell
  ground(g, A, T) {
    const { C, C2, R, rH, K, gi, gf, gj, ge, y0, hs, hz, zk, tv, sandN, now, lace, rip, top, rc, fr, ar, ag, ab, ae, af, L, bl, bs, bw, bu, gs, sandD, fl, upx: lx, upy: ly, upz: lz } = A, { H, E, F: Fo, W, Q, V, off } = A.fields, bg = A.gB, fg = A.gF, chars = A.gC, B0 = rH * C, first = A.fn === 1, cb = A.cb || (A.cb = new Uint8Array(bs.length)), le = A.lasE || (A.lasE = new Float32Array(C2)), odd = A.fn & 1, stepc = first ? 1 : 2, gain = A.glo * L.tide;
    top.fill(R); lx.fill(0); ly.fill(0); lz.fill(0); le.fill(0); rc.fill(R - 1); fr.fill(1); ar.fill(0); ag.fill(0); ab.fill(0); ae.fill(0); af.fill(0); bs.fill(0);
    const [hr, hg, hb] = this.haze(L), [sr, sg, sb] = this.sandCol(L), r1 = (T * 9) | 0, r2 = (T * 5.3) | 0, r3 = (T * 3.1) | 0, SW = 107 * SN, fT = (T * 34) | 0;
    for (let r = rH; r < R; r++) { const o = (r >> 2) * bw, by = ((r & 3) + 0.5) * 0.25, d = (r - rH) * C2; for (let c = A.c0[r] >> 1, e = (A.c1[r] + 1) >> 1; c < e; c++) { const b = o + (c >> 2), x = ((c & 3) + 0.5) * 0.25; bu[d + c] = (bl[b] * (1 - x) + bl[b + 1] * x) * (1 - by) + (bl[b + bw] * (1 - x) + bl[b + bw + 1] * x) * by; } }
    for (let k = 0; k < K; k++) {
      const yk = y0[k], rk = Math.max(rH, Math.min(R - 1, yk | 0)), hk = hs[k], z = hz[k], zi = 1 - z, o0 = k * C2, tvk = tv[k], ra = ((tvk * 3 + r1) & 511) << 9, rb = ((tvk * 5 - r2) & 511) << 9, calm = 0.5 / (1 + zk[k] * 0.012), jit = zk[k] < 90 ? 3 : 0, c1 = (A.c1[rk] + 1) >> 1;
      for (let c = first ? A.c0[rk] >> 1 : ((A.c0[rk] >> 2) << 1) + odd; c < c1; c += stepc) {
        const G = gi[o0 + c], tp = top[c]; let y = yk, e = 0, fo = 0, w = 1, wt = 1, v = 0, tq = tvk;
        if (G >= 0) { const f = gf[o0 + c], f1 = 1 - f, h = gj[o0 + c], h1 = 1 - h, Gb = G + SN; y = yk - ((H[G] * f1 + H[G + 1] * f) * h1 + (H[Gb] * f1 + H[Gb + 1] * f) * h) * hk; if (y >= tp) continue; const Gd = ge[o0 + c]; e = E[Gd] * f1 + E[Gd + 1] * f; fo = Fo[Gd] * f1 + Fo[Gd + 1] * f; v = (V[G] * f1 + V[G + 1] * f) * h1 + (V[Gb] * f1 + V[Gb + 1] * f) * h; if (G < SW) { w = (Q[G] * f1 + Q[G + 1] * f) * h1 + (Q[Gb] * f1 + Q[Gb + 1] * f) * h; wt = W[Gd] * f1 + W[Gd + 1] * f; } tq += (off[gs[o0 + c]] * 30) | 0; }
        else { if (y >= tp) continue; if (G === -2) { w = 0; wt = 0; } }
        const ro = rc[c], cc = c << 1, rp = (rip[ra + ((cc + r3) & 511)] + rip[rb + ((cc * 2 + 90) & 511)]) * 0.00392 - 1; // -1..1
        const m = now[ro * C + cc + ((rp * jit) | 0)], m0 = (m >> 16) & 255, m1 = (m >> 8) & 255, m2 = m & 255; let X = 0, Y = 0, Z = 0;
        if (w > 0) { let q = 0.84 + rp * calm; if (v > 0) { const s = v > 0.42 ? 1 : v * 2.4; q *= 1 - 0.78 * s; X = m0 * q + 2 * s; Y = m1 * q + 13 * s; Z = m2 * q + 24 * s; } else { q *= 1 - v * 1.3; X = m0 * q; Y = m1 * q; Z = m2 * q; } }
        if (w < 1) { const s = sandN[o0 + c], b = s * (1 - 0.45 * wt), rf = 0.6 * wt, a0 = sr * b + m0 * rf, a1 = sg * b + m1 * rf, a2 = sb * b + m2 * rf; if (w > 0) { X = a0 + (X - a0) * w; Y = a1 + (Y - a1) * w; Z = a2 + (Z - a2) * w; } else { X = a0; Y = a1; Z = a2; } }
        if (z > 0) { X = X * zi + hr * z; Y = Y * zi + hg * z; Z = Z * zi + hb * z; e *= 1 - z * 0.4; }
        let dl = tp - y; top[c] = y; const f = fr[c], xl = lx[c], yl = ly[c], zl = lz[c], el = le[c]; le[c] = e; lx[c] = X; ly[c] = Y; lz[c] = Z;
        if (dl < f) { ar[c] += X * dl; ag[c] += Y * dl; ab[c] += Z * dl; ae[c] += e * dl; af[c] += fo * dl; fr[c] = f - dl; continue; }
        const sfl = w < 1 && G !== -1 ? (1 - w) * sandD[o0 + c] * fl[cc >> 3] : 0, face = v > 0.22 ? 1 : 0, sx = face ? (T * 7) | 0 : 0; let r = ro, i = ro * C + cc - B0, px = ar[c] + X * f, py = ag[c] + Y * f, pz = ab[c] + Z * f, pe = ae[c] + e * f, pf = af[c] + fo * f, u = face ? (r * 5 - T * 26 + 5000) | 0 : tq; const dt0 = dl; dl -= f; if (dt0 > 1.5) { const m = Math.max(0, 1 - 0.7 * f / dt0); px += (xl - X) * f * m; py += (yl - Y) * f * m; pz += (zl - Z) * f * m; }
        for (;;) { // one finished pair of cells: the foam's lace, the light in it, the glow all round
          if (pe > 0.1 && (v > 0.1 || G >= SW)) cb[(r >> 2) * bw + (cc >> 3)] = 2; if (face && dt0 > 1.5 && pe > 0.04) pe = (e + (Math.min(el, e) - e) * Math.min(1, (dl + f) / dt0) ** 0.6) * (0.3 + 1.3 * (rip[(((r * 5 - fT) & 511) << 9) + ((cc + ((r * 2.3) | 0)) & 511)] * 0.00392)); const bo = (r >> 2) * bw + (cc >> 3), B = bu[(r - rH) * C2 + c]; px += B * 5 + sfl * 6; py += B * 46 + sfl * 40; pz += B * 118 + sfl * 92;
          chars[i] = chars[i + 1] = 32; if (pf > 0.02 || pe > 0.02) { const lr = (u & 511) << 9; for (let s = 0; s < 2; s++) { const l = lace[lr + ((cc + s + sx) & 511)] * 0.00392; let fv = (l - 1.02 + pf) * 3; fv = fv < 0 ? 0 : fv > 1 ? 1 : fv; const pale = fv * (0.14 + 0.41 * pf); let x = px + 24 * pale, y = py + 33 * pale, z = pz + 43 * pale;
            const l2 = l * l, e = (pe * (0.3 + 0.26 * fv + 1.15 * l2 * l2 * (0.35 + 0.65 * fv)) + fv * pf * 0.13) * gain; if (e > 0.01) { bs[bo] += e; const q = e > 2.49 ? GN - 1 : (e * GK) | 0; x += GR[q]; y += GG[q]; z += GB[q]; }
            const di = DITHER[((r & 63) << 6) | ((cc + s) & 63)]; x = x > 254 ? 254 : x + di; y = y > 254 ? 254 : y + di; z = z > 254 ? 254 : z + di; bg[i + s] = (BLACK | (x << 16) | (y << 8) | z) >>> 0;
            if (fv > 0.2 && l > 0.8) { chars[i + s] = l > 0.94 ? 0x2a : l > 0.88 ? 0x6f : l > 0.84 ? 0xb0 : 0xb7; x = x * 1.35 + 22; y = y * 1.3 + 40; z = z * 1.15 + 48; fg[i + s] = ((x > 255 ? 255 : x) << 16) | ((y > 255 ? 255 : y) << 8) | (z > 255 ? 255 : z); } } }
          else { const d0 = DITHER[((r & 63) << 6) | (cc & 63)], d1 = DITHER[((r & 63) << 6) | ((cc + 1) & 63)]; bg[i] = (BLACK | ((px + d0) << 16) | ((py + d0) << 8) | (pz + d0)) >>> 0; bg[i + 1] = (BLACK | ((px + d1) << 16) | ((py + d1) << 8) | (pz + d1)) >>> 0; }
          r--; i -= C; if (dl < 1 || r < rH) break; dl--; u -= 5; const m = dt0 > 1.5 ? (dl + 0.5) / dt0 : 0; px = X + (xl - X) * m; py = Y + (yl - Y) * m; pz = Z + (zl - Z) * m; pe = e; pf = fo;
        }
        if (r < rH) { r = rH; dl = 0; } rc[c] = r; ar[c] = X * dl; ag[c] = Y * dl; ab[c] = Z * dl; ae[c] = e * dl; af[c] = fo * dl; fr[c] = 1 - dl;
      }
    }
    if (!first) for (let y = rH >> 2, bh = (R + 3) >> 2; y < bh; y++) for (let x = 1; x < bw - 1; x++) { const b = y * bw + x; if (cb[b] === 0) continue; cb[b]--; for (let r = Math.max(rH, y << 2); r < Math.min(R, (y << 2) + 4); r++) for (let c = (x << 3) + (odd ? 0 : 2); c < (x << 3) + 8; c += 4) { const i = r * C + c - B0; if (c + 3 >= C) break; const a = bg[i - 1], d = bg[i + 2], e = bg[i], ga = (a >> 8) & 255, gd = (d >> 8) & 255, ge2 = (e >> 8) & 255; if ((ga > ge2 + 16 && gd > ge2 + 16) || (ga < ge2 - 16 && gd < ge2 - 16)) { bg[i] = bg[i + 1] = (BLACK | (((a & 0xfefefe) >> 1) + ((d & 0xfefefe) >> 1))) >>> 0; chars[i] = chars[i + 1] = 32; } } }
    if (!first) for (let b = 0; b < bs.length; b++) bs[b] *= 2; g.bg.set(bg, B0); g.chars.set(chars, B0); g.fg.set(fg, B0);
  },
  haze(L) { return [0, 1, 2].map((e) => (L.sky[0][e] * (1 - L.gk) + L.glow[e] * L.gk) * 0.9); },
  sandCol(L) { const h = this.haze(L), a = 0.5 + 0.5 * (h[0] + h[1] + h[2]) / 160; return [29 * L.sand * a, 31 * L.sand * a, 41 * L.sand * a]; },
  bloom(A) { const { bw, bh, bl, bs, bt, rH, fl, fq } = A, r0 = Math.max(1, (rH >> 2) - 8); fq.fill(0); for (let y = (rH >> 2) + 9; y < bh; y++) for (let x = 0, o = y * bw; x < bw; x++) fq[x] += bs[o + x]; for (let p = 0; p < 2; p++) { let a = 0; for (let x = 0; x < bw; x++) a = fq[x] = a * 0.8 + fq[x] * 0.2; a = 0; for (let x = bw - 1; x >= 0; x--) a = fq[x] = a * 0.8 + fq[x] * 0.2; } for (let x = 0; x < bw; x++) fl[x] += (Math.min(1.5, fq[x] / 38) - fl[x]) * 0.58; // how brightly the sea is burning in front of each piece of sand
    // two passes of a wide soft blur
    for (let y = 0; y < bh; y++) { let a = 0; const o = y * bw; for (let x = 0; x < bw; x++) { a = a * 0.62 + bs[o + x]; bt[o + x] = a; } a = 0; for (let x = bw - 1; x >= 0; x--) { a = a * 0.62 + bs[o + x]; bt[o + x] = (bt[o + x] + a - bs[o + x]) * 0.24; } }
    for (let x = 0; x < bw; x++) { let a = 0; for (let y = 0; y < bh; y++) { const o = y * bw + x; a = a * 0.55 + bt[o]; bs[o] = a; } a = 0; for (let y = bh - 1; y >= 0; y--) { const o = y * bw + x; a = a * 0.55 + bt[o]; const v = (bs[o] + a - bt[o]) * 0.46 / 32; bl[o] += (v - bl[o]) * 0.75; } }
  },
};

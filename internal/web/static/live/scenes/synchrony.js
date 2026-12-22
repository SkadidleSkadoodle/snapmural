// Synchrony: a meadow at the edge of a wood, just after dusk. A child has opened a jar and let theirs go.
// One light blinks in the grass, another answers. Nobody leads: each firefly only watches the few beside it and
// leans a little toward their beat (coupled oscillators, nothing is scripted), and out of that come patches that
// agree, then waves that roll through the grass and up into the trees, then one heartbeat, and then, all together,
// the dark. Their light is the only thing that shows the world: the grass, the trunks, the mist, the child's face.
const TAU = Math.PI * 2, BLACK = 0xff000000;
const clamp = (v, a = 0, b = 1) => (v < a ? a : v > b ? b : v);
const smooth = (a, b, x) => { const t = clamp((x - a) / (b - a)); return t * t * (3 - 2 * t); };
const mixv = (a, b, t) => a + (b - a) * t;
const hex = (s) => [parseInt(s.slice(1, 3), 16), parseInt(s.slice(3, 5), 16), parseInt(s.slice(5, 7), 16)];
const SIN = new Float32Array(4096); for (let k = 0; k < 4096; k++) SIN[k] = Math.sin((k / 4096) * TAU);
const sn = (x) => SIN[((x * 651.8986) | 0) & 4095];
const DITHER = new Float32Array(4096); { let a = 9871; for (let k = 0; k < 4096; k++) { a = (Math.imul(a ^ (a >>> 15), 2246822519) + 1640531527) | 0; DITHER[k] = ((a ^ (a >>> 13)) >>> 0) / 4294967296; } }
// where each moment sits in the night
const MOMENTS = { "the first light": 0.03, "a few, at random": 0.17, "neighbours agree": 0.31, "waves in the grass": 0.43, "one heartbeat": 0.57, "the shared dark": 0.68, "moonrise": 0.84 };

// ---- the four lights of the night. Everything on the ground is painted once under each, and the night walks from one to the next.
// sky: from the horizon up; glow: what is left of the day (or the moon) in the gap between the trees; haze: the air between
// things; amb: light from the whole sky; dir: light from the gap, on edges that face it
const HORIZ = 168; // everything is laid out in "u": 364 to the height of the main screen, x from its left edge, y down from its top
const STOP = [0, 0.14, 0.36, 0.68, 1];
const KEYS = [
  { sky: ["#8f8a86", "#4f7184", "#284d6c", "#15304f", "#0c1c36"], glow: "#f2a268", gk: 0.85, gy: 172, gw: 250, gh: 74, haze: "#3e5d6b", hglow: 0.42, amb: [0.44, 0.52, 0.66], dir: [132, 92, 66], milk: 0.05 },
  { sky: ["#24495a", "#1b3b52", "#122a46", "#0b1a33", "#070f22"], glow: "#3f7f86", gk: 0.42, gy: 172, gw: 260, gh: 90, haze: "#1e3f4e", hglow: 0.28, amb: [0.29, 0.4, 0.54], dir: [40, 66, 74], milk: 1 },
  { sky: ["#5a7f92", "#38607a", "#1f4260", "#122a47", "#0b1b33"], glow: "#cfe2dc", gk: 0.66, gy: 96, gw: 170, gh: 110, haze: "#41636f", hglow: 0.5, amb: [0.36, 0.48, 0.6], dir: [128, 150, 150], milk: 0.28 },
  { sky: ["#a38d98", "#66748c", "#34506f", "#1b3453", "#0f213c"], glow: "#eeb0a0", gk: 0.62, gy: 176, gw: 330, gh: 80, haze: "#526a7a", hglow: 0.36, amb: [0.46, 0.52, 0.64], dir: [128, 96, 92], milk: 0.05 },
];
for (const k of KEYS) { k.sky = k.sky.map(hex); k.glow = hex(k.glow); k.haze = hex(k.haze); }
const FLY = [1.0, 0.98, 0.42]; // what firefly light does to a colour
const GAP = 330; // the middle of the clearing, where the sky comes down to the meadow

// a square of noise that joins up with itself, sampled smoothly: far cheaper than g.noise for a million points
const TN = 256;
function tile(g, oct, seed, base) { const t = new Float32Array(TN * TN); let lo = 9, hi = -9;
  for (let o = 0, a = 1, f = base; o < oct; o++, a *= 0.55, f *= 2) { const lat = new Float32Array(f * f); for (let k = 0; k < f * f; k++) lat[k] = g.hash(k + o * 7919, seed);
    const ix = new Int16Array(TN), wx = new Float32Array(TN); for (let x = 0; x < TN; x++) { const u = (x / TN) * f, i = u | 0, w = u - i; ix[x] = i; wx[x] = w * w * (3 - 2 * w); }
    for (let y = 0, i = 0; y < TN; y++) { const r0 = ix[y] * f, r1 = ((ix[y] + 1) % f) * f, wy = wx[y]; for (let x = 0; x < TN; x++, i++) { const c0 = ix[x], c1 = (c0 + 1) % f, w = wx[x], p = lat[r0 + c0] + (lat[r0 + c1] - lat[r0 + c0]) * w, q = lat[r1 + c0] + (lat[r1 + c1] - lat[r1 + c0]) * w; t[i] += a * (p + (q - p) * wy); } } }
  for (let i = 0; i < t.length; i++) { if (t[i] < lo) lo = t[i]; if (t[i] > hi) hi = t[i]; } for (let i = 0; i < t.length; i++) t[i] = (t[i] - lo) / (hi - lo); return t; }
function samp(t, x, y) { x += 65536; y += 65536; const xi = x | 0, yi = y | 0, u = x - xi, v = y - yi, a = (yi & 255) << 8, b = ((yi + 1) & 255) << 8, c = xi & 255, d = (xi + 1) & 255, p = t[a + c] + (t[a + d] - t[a + c]) * u, q = t[b + c] + (t[b + d] - t[b + c]) * u; return p + (q - p) * v; }

// how far the open sky reaches from the gap's middle at height y: a door in the wood below, wide open above
const open = (y) => (y > 0 ? 118 + 34 * smooth(170, 0, y) : 152 + 300 * smooth(0, -420, y));
const ppm = (y) => (y - HORIZ) / 0.84; // u per metre for something standing at y: the eye is a sitting child's, 84 cm up

// ---- painting. Half cells (C x 2R nearly square points), kept as what they are made of, so any light can be put on them later
function painter(g, A) {
  const { C, R, S, mx, my, cw, ch } = A, H = R * 2, N = C * H, kx = S / cw, ky = (2 * S) / ch, ox = mx / cw, oy = (2 * my) / ch, km = (kx + ky) / 2;
  const F = { sk: new Float32Array(N), hz: new Float32Array(N), r: new Float32Array(N), g: new Float32Array(N), b: new Float32Array(N), m: new Float32Array(N), e: new Float32Array(N), tag: new Uint8Array(A.n), C, H, kx, ky, ox, oy, km };
  F.sk.fill(1);
  F.X = (x) => ox + x * kx; F.Y = (y) => oy + y * ky;
  // a: cover, h: how much air is in front, r g b: its own colour (0..255), m: how much it faces the gap, e: how much it takes the fireflies' light
  F.dot = (i, a, h, r, gg, b, m, e) => { const k = 1 - a, w = a * (1 - h); F.sk[i] *= k; F.hz[i] = F.hz[i] * k + a * h; F.r[i] = F.r[i] * k + r * w; F.g[i] = F.g[i] * k + gg * w; F.b[i] = F.b[i] * k + b * w; F.m[i] = F.m[i] * k + m * w; F.e[i] = F.e[i] * k + e * w; };
  // a tapered limb, lit as if round: lx, ly point to the gap
  F.limb = (x0, y0, r0, x1, y1, r1, o, lx = 0, ly = 0, tx = null, run = 0) => {
    const ax = F.X(x0), ay = F.Y(y0), bx = F.X(x1), by = F.Y(y1), ra = r0 * km, rb = r1 * km, rm = Math.max(ra, rb) + 1, vx = bx - ax, vy = by - ay, l2 = vx * vx + vy * vy || 1e-6, L = Math.sqrt(l2), qx = -vy / L, qy = vx / L, ql = qx * lx + qy * ly;
    const X0 = Math.max(0, Math.floor(Math.min(ax, bx) - rm)), X1 = Math.min(C - 1, Math.ceil(Math.max(ax, bx) + rm)), Y0 = Math.max(0, Math.floor(Math.min(ay, by) - rm)), Y1 = Math.min(H - 1, Math.ceil(Math.max(ay, by) + rm));
    const J = F.join; // where a limb leaves its trunk: the bark of one runs into the other
    for (let Y = Y0; Y <= Y1; Y++) for (let X = X0; X <= X1; X++) { const px = X + 0.5 - ax, py = Y + 0.5 - ay, u = (px * vx + py * vy) / l2, t = u < 0 ? 0 : u > 1 ? 1 : u, dx = px - vx * t, dy = py - vy * t, d = Math.sqrt(dx * dx + dy * dy), r = ra + (rb - ra) * t; let a = r - d + 0.5; if (a <= 0) continue; if (a > 1) a = 1; if (r < 0.5) a *= r + 0.5; if (J) { a *= smooth(0.15, 1.05, ((X - J[0]) * J[2] + (Y - J[1]) * J[3]) / J[4]); if (a <= 0) continue; }
      const s = clamp((px * qx + py * qy) / Math.max(0.7, r), -1, 1), f = r > 0.7 ? clamp(s * ql) : 0.3; let k = 1; if (tx) { const w = s * (1 - 0.25 * s * s); k = 0.5 + 1.0 * samp(tx, w * r * 0.8 + 40, (run + u * L) * 0.13); if (r > 7) k *= 0.8 + 0.4 * samp(tx, w * r * 0.22 + 90, (run + u * L) * 0.05); }
      const ed = r > 2 ? 1 - 0.35 * s * s : 1; F.dot(Y * C + X, a * (o.a || 1), o.h, o.r * k * ed, o.g * k * ed, o.b * k * ed, (o.m || 0) * f * f * k, o.e * (0.5 + 0.75 * f) * k * ed); }
    return run + L;
  };
  F.leaf = (x, y, rx, ry, o, m, e, tag) => { const X0 = F.X(x), Y0 = F.Y(y), a = rx * kx, b = ry * ky; for (let Y = Math.max(0, Math.floor(Y0 - b)); Y <= Math.min(H - 1, Y0 + b); Y++) for (let X = Math.max(0, Math.floor(X0 - a)); X <= Math.min(C - 1, X0 + a); X++) { const u = (X + 0.5 - X0) / (a + 0.3), v = (Y + 0.5 - Y0) / (b + 0.3), d = u * u + v * v; if (d < 1) F.dot(Y * C + X, Math.min(1, (1 - d) * 2.2), o.h, o.r, o.g, o.b, m, e); } if (tag) { const X = X0 | 0, Y = Y0 | 0; if (X >= 0 && X < C && Y >= 0 && Y < H) F.tag[(Y >> 1) * C + X] = tag; } };
  // one leaf, pointed, lying any way
  F.blade = (x, y, ln, wd, an, r, gg, b, m, e, h = 0) => { const X0 = F.X(x), Y0 = F.Y(y), ca = Math.cos(an), sa = Math.sin(an), ra = ln * kx + 1, rb = ln * ky + 1, il = 1 / ln, iw = 1 / wd, soft = 1.6 * wd * km; for (let Y = Math.max(0, Math.floor(Y0 - rb)); Y <= Math.min(H - 1, Y0 + rb); Y++) for (let X = Math.max(0, Math.floor(X0 - ra)); X <= Math.min(C - 1, X0 + ra); X++) { const px = (X + 0.5 - X0) / kx, py = (Y + 0.5 - Y0) / ky, u = (px * ca + py * sa) * il, v = Math.abs(-px * sa + py * ca) * iw; if (u < -1.1 || u > 1.1) continue; const p = (1 - u * u) * (1 - 0.4 * u), a = (p - v) * soft + 0.35; if (a <= 0) continue; const l = v < 0.22 ? 1.12 : 1; F.dot(Y * C + X, a > 1 ? 1 : a, h, r * l, gg * l, b * l, m, e); } };
  return F;
}

// how a tree grows: a limb goes on, wanders, gives off a shoot now on one side, now on the other, each time a little thinner itself
// (what flows out of a fork is what flowed in), until only twigs are left. Everything it is made of ends up in segs; ends in tips
function grow(rnd, segs, tips, nodes, x, y, r, an, want, dep, run) {
  let w = 0, side = rnd() < 0.5 ? -1 : 1, next = r * (dep ? 1.6 : 2.6) + 5 * rnd(), go = 0; const r00 = r;
  for (let k = 0; k < 120 && r > 0.42; k++) {
    const step = clamp(r * 0.9, 2.4, 9); w = w * 0.55 + (rnd() - 0.5) * (r > 8 ? 0.3 : 0.5); an += w * 0.62 + (want(dep) - an) * (r > 6 ? 0.05 : r > 2 ? 0.035 : 0.085); const nx = x + Math.cos(an) * step, ny = y - Math.sin(an) * step, nr = r * (1 - step * (r > 6 ? 0.0036 : r > 2.2 ? 0.0066 : 0.02)) - step * (r > 2.2 ? 0.0035 : 0.006); segs.push(x, y, r * (0.94 + 0.12 * rnd()), nx, ny, nr, run); run += step; go += step; x = nx; y = ny; r = nr;
    if (r < 1.5 && rnd() < 0.75) tips.push(x, y, an, r); if (nodes && r > 2.8 && r < 15 && dep < 2) nodes.push([x, y, r, Math.abs(Math.sin(an))]);
    if (go > next && r > 0.7) { go = 0; next = 4 + r * (1.5 + 1.9 * rnd()); const f = r > 5 ? 0.26 + 0.3 * rnd() : 0.42 + 0.3 * rnd(), rc = r * f; side = rnd() < 0.78 ? -side : side; const da = 0.42 + 0.55 * rnd(); grow(rnd, segs, tips, nodes, x, y, rc, an + side * da, want, dep + 1, run); r = Math.sqrt(Math.max(0.16, r * r - rc * rc * 0.5)); an -= side * da * f * 0.42; if (dep > 5) break; }
  }
  tips.push(x, y, an, r);
}
// the whole tree as one body: the height of every limb over the picture, run together where they meet, then bark laid on it
function carve(F, A, segs, knots, base, moss) {
  const { C, H, kx, ky } = F, N = C * H, B = A.carve || (A.carve = { z: new Float32Array(N), a: new Float32Array(N), w: new Float32Array(N), l: new Float32Array(N), r: new Float32Array(N), qx: new Float32Array(N), qy: new Float32Array(N) }), { z, a, w, l, r, qx, qy } = B; let bx0 = C, bx1 = 0, by0 = H, by1 = 0;
  for (let k = 0; k < segs.length; k += 7) {
    const x0 = segs[k], y0 = segs[k + 1], r0 = segs[k + 2], r1 = segs[k + 5], vx = segs[k + 3] - x0, vy = segs[k + 4] - y0, l2 = vx * vx + vy * vy || 1e-6, L = Math.sqrt(l2), px = -vy / L, py = vx / L, rm = Math.max(r0, r1) + 1.2, X0 = Math.max(0, Math.floor(F.X(Math.min(x0, x0 + vx) - rm))), X1 = Math.min(C - 1, Math.ceil(F.X(Math.max(x0, x0 + vx) + rm))), Y0 = Math.max(0, Math.floor(F.Y(Math.min(y0, y0 + vy) - rm))), Y1 = Math.min(H - 1, Math.ceil(F.Y(Math.max(y0, y0 + vy) + rm))); if (X0 > X1 || Y0 > Y1) continue; if (X0 < bx0) bx0 = X0; if (X1 > bx1) bx1 = X1; if (Y0 < by0) by0 = Y0; if (Y1 > by1) by1 = Y1;
    for (let Y = Y0; Y <= Y1; Y++) { const wy = (Y + 0.5 - F.oy) / ky - y0; for (let X = X0, i = Y * C + X0; X <= X1; X++, i++) { const wx = (X + 0.5 - F.ox) / kx - x0; let t = (wx * vx + wy * vy) / l2; t = t < 0 ? 0 : t > 1 ? 1 : t; const dx = wx - vx * t, dy = wy - vy * t, d2 = dx * dx + dy * dy, R = r0 + (r1 - r0) * t; if (d2 > (R + 1.2) * (R + 1.2)) continue; const d = Math.sqrt(d2); let c = (R - d) * F.km + 0.5; if (c <= 0) continue; c = c > 1 ? 1 : c; if (R < 0.7) c *= 0.35 + 0.93 * R; if (c > a[i]) a[i] = c;
      const h = d < R ? Math.sqrt(R * R - d2) : 0, o = z[i], s = R * 0.55, q = s - Math.abs(o - h); if (h > o) { w[i] = (wx * px + wy * py) / R; l[i] = segs[k + 6] + t * L; r[i] = R; qx[i] = px; qy[i] = py; } z[i] = (h > o ? h : o) + (q > 0 && o > 0 ? (q * q * 0.25) / s : 0); } }
  }
  const T1 = A.T1, T2 = A.T2, bark = A.bark; bx0 = Math.max(1, bx0); bx1 = Math.min(C - 2, bx1); by0 = Math.max(1, by0); by1 = Math.min(H - 2, by1);
  for (let Y = by0; Y <= by1; Y++) { const y = (Y + 0.5 - F.oy) / ky; for (let X = bx0, i = Y * C + bx0; X <= bx1; X++, i++) { let al = a[i]; if (al < 0.02) continue; if (y > base) { al *= smooth(base + 15 + 16 * samp(T1, X * 2.2, 33), base + 2, y); if (al < 0.02) continue; } const x = (X + 0.5 - F.ox) / kx, R = r[i], h = z[i];
    let nx = -(z[i + 1] - z[i - 1]) * kx * 0.5, ny = -(z[i + C] - z[i - C]) * ky * 0.5, k = 1, hole = 0; if (nx > 3) nx = 3; else if (nx < -3) nx = -3; if (ny > 3) ny = 3; else if (ny < -3) ny = -3;
    let s = w[i], v = l[i]; if (R > 1.6) { let u = Math.asin(s > 1 ? 1 : s < -1 ? -1 : s) * R; for (const q of knots) { const dx = (x - q[0]) / q[2], dy = (y - q[1]) / (q[2] * 1.35), d = dx * dx + dy * dy; if (d < 9) { const e = Math.exp(-d * 0.8); u += Math.sign(dx || 1) * q[2] * 1.1 * e; const rg = Math.exp(-((Math.sqrt(d) - 1) ** 2) * 9), hl = smooth(0.75, 0.3, Math.sqrt(d)); k += 0.35 * rg; nx += dx * rg * 1.3; ny += dy * rg * 1.3; hole = Math.max(hole, hl); } }
      const sp = 16 / clamp(R * 0.2, 1.9, 6.2), wp = 5 * (samp(T1, u * 0.5 + 40, v * 0.12) - 0.5), rid = (e) => smooth(0.3, 0.62, samp(bark, (u + e) * sp + wp * 2.2, v * sp * 0.13 + 9)), b0 = rid(0), db = rid(0.55) - rid(-0.55), fine = samp(T2, u * 6 + 11, v * 1.6), dp = Math.min(1, R / 7); k *= 0.4 + 0.62 * b0 * dp + 0.62 * (1 - dp) * 0.8 + 0.5 * (fine - 0.4); nx -= qx[i] * db * 1.5 * dp; ny -= qy[i] * db * 1.5 * dp; } else k = 0.75 + 0.4 * samp(T2, x * 3, y * 3);
    const nl = 1 / Math.sqrt(nx * nx + ny * ny + 1), gx = GAP - x, gy = 110 - y, gl = 1 / Math.hypot(gx, gy), f = (nx * gx + ny * gy) * gl * nl, m = Math.max(0, f + 0.12), e = Math.max(0, 0.42 * nl + 0.62 * f + 0.22 * ny * nl); if (k < 0.08) k = 0.08; if (hole) k *= 1 - 0.8 * hole;
    const ms = moss * smooth(0.46, 0.66, samp(T1, x * 0.9 + 17, y * 0.5) * 0.72 + 0.28 * samp(T2, x * 3, y * 3)) * clamp(smooth(base - 150, base - 10, y) * 0.9 + smooth(-0.1, -0.75, ny * nl) * 1.1 + 0.55 * smooth(0.1, -0.7, f)) * (R > 2.4 ? 1 : 0), cr = mixv(48, 50, ms), cg = mixv(42, 70, ms), cb = mixv(37, 36, ms), kk = k * (0.7 + 0.3 * nl);
    F.dot(i, al, 0, cr * kk, cg * kk, cb * kk, 128 * m * m * k * (1 - 0.6 * ms), (0.16 + 1.05 * e) * k); } }
  for (let Y = by0 - 1; Y <= by1 + 1; Y++) { const p = Y * C + bx0 - 1, q = Y * C + bx1 + 2; z.fill(0, p, q); a.fill(0, p, q); }
}

// the creek: comes out of the wood behind the big oak and widens across the laptop. Middle and half width at height y
const creekX = (y) => { const t = clamp((y - 190) / 290, 0, 1.4); return -20 - 440 * Math.pow(t, 0.52) + 15 * Math.sin(y * 0.05) * smooth(200, 260, y); };
const creekW = (y) => 3 + 300 * Math.pow(clamp((y - 190) / 290, 0, 1.4), 1.12);
const TAGS = [32, 0x2f, 0x5c, 0x7c, 0x27, 0x2c, 0x22, 0x2a, 0x2e, 0x3a, 0xb0, 0x6f, 0x3b, 0x25, 0x26].concat(new Array(8).fill(32));

function paintWorld(g, A) {
  const { C, R } = A, F = (A.F = painter(g, A)), { H, kx, ky, ox, oy } = F, rnd = g.rand(77), T1 = (A.T1 = tile(g, 4, 3, 8)), T2 = (A.T2 = tile(g, 3, 5, 32)), T3 = (A.T3 = tile(g, 5, 9, 4)), bark = (A.bark = tile(g, 3, 13, 16));
  const xs = new Float32Array(C); for (let c = 0; c < C; c++) xs[c] = (c + 0.5 - ox) / kx;
  const yAt = (Y) => (Y + 0.5 - oy) / ky, Yh = Math.floor(F.Y(HORIZ + 14));
  // the far side of the meadow: a hill, asleep
  const far = new Float32Array(C); for (let c = 0; c < C; c++) far[c] = 30 + 26 * samp(T1, xs[c] * 0.11, 3) + 9 * samp(T2, xs[c] * 0.3, 90) + 11 * Math.exp(-(((xs[c] - GAP - 74) / 88) ** 2));
  for (let Y = Math.max(0, Math.floor(F.Y(90))); Y <= Yh; Y++) { const y = yAt(Y); for (let c = 0; c < C; c++) { const a = (y - (HORIZ + 6 - far[c])) * ky + 0.5; if (a > 0) F.dot(Y * C + c, Math.min(1, a), 0.74, 34, 52, 50, 10, 0.5); } }
  // a farmhouse, let into the brow of it, with its tree and a bit of hedge, all of it the colour of the air by now
  { const hx = GAP + 64, by = HORIZ + 6 - far[clamp(Math.round(F.X(hx)), 0, C - 1)] + 5, h = 0.58, rnd = g.rand(515), e = 0.4; A.house = [hx, by];
    const puff = (x, y, rx, ry, n, d) => { for (let k = 0; k < n; k++) { const a = rnd() * TAU, q = Math.sqrt(rnd()), f = d * (0.75 + 0.5 * rnd()) * (1.12 - 0.3 * Math.sin(a) * q); F.blade(x + Math.cos(a) * q * rx, y + Math.sin(a) * q * ry, 1.7, 1.2, rnd() * TAU, 24 * f, 36 * f, 32 * f, 6, e * f, h); } };
    const box = (x0, x1, fn, r, gg, b, y1) => { for (let Y = Math.floor(F.Y(by - 16)); Y <= F.Y(y1); Y++) for (let c = Math.floor(F.X(hx + x0)); c <= F.X(hx + x1); c++) { const x = xs[c] - hx, t = fn(x), y = yAt(Y), a = clamp((y - (by - t)) * ky + 0.5) * clamp((y1 - y) * ky + 0.5) * clamp((x1 - x) * kx + 0.5) * clamp((x - x0) * kx + 0.5); if (a > 0.02) F.dot(Y * C + c, a, h, r, gg, b, 8, e); } };
    box(-23.7, -22.3, () => 13, 20, 24, 26, by + 2); puff(hx - 23, by - 15, 6.4, 7.6, 84, 0.85); puff(hx - 19.5, by - 11, 3.6, 3.4, 22, 0.8); // its tree, a little way off
    box(-9.5, 9.5, () => 7.5, 32, 36, 40, by + 1.5); box(-11, 11, (x) => Math.min(15.5, 7 + (11 - Math.abs(x)) * 1.7), 21, 24, 30, by - 7); box(5, 7.2, () => 18.5, 23, 26, 31, by - 12); // walls, roof, chimney
    puff(hx + 21, by + 1, 9, 1.3, 26, 0.8); }
  // the meadow
  const edge = (A.edge = new Float32Array(C)); for (let c = 0; c < C; c++) edge[c] = 173 + 7 * samp(T1, xs[c] * 0.09, 40);
  for (let Y = Math.floor(F.Y(171)); Y < H; Y++) { const y = yAt(Y), z = 1 / Math.max(4, y - HORIZ), air = 0.62 * smooth(275, 174, y); for (let c = 0, i = Y * C; c < C; c++, i++) { const x = xs[c], a = (y - edge[c]) * ky; if (a <= 0) continue; const n = samp(T1, (x - 380) * z * 20 + 60, z * 9000), f = samp(T2, (x - 380) * z * 60 + x * 0.12, z * 26000 + y * 0.5), t = 0.34 + 0.5 * n + 0.42 * f, li = Math.exp(-(((x - GAP) / (150 + (y - 170) * 0.9)) ** 2)) * smooth(420, 190, y); F.dot(i, a > 1 ? 1 : a, air, 46 * t, 62 * t, 36 * t, (16 + 70 * li) * f, 0.62 * t); } }
  // the wood, four deep, each nearer row darker and clearer, with mist between the trunks
  const ROW = [{ y: 179, h: 0.66, w: 2.6, n: 150, k: 1.0, top: 58, lo: 34, s: 1.5, off: 0, f: 0.6 }, { y: 185, h: 0.5, w: 5, n: 84, k: 1.16, top: -30, lo: 62, s: 1.0, off: 37, f: 0.58 }, { y: 194, h: 0.34, w: 9, n: 40, k: 1.42, top: -170, lo: 104, s: 0.66, off: 71, f: 0.56 }, { y: 207, h: 0.18, w: 15, n: 17, k: 1.9, top: -330, lo: 170, s: 0.45, off: 113, f: 0.55 }];
  for (const [l, q] of ROW.entries()) {
    const o = { h: q.h, r: 38, g: 36, b: 34, m: 70, e: 0.62 };
    for (let k = 0; k < q.n; k++) { const x = -860 + (2220 * (k + 0.1 + 0.8 * rnd())) / q.n, d = Math.abs(x - GAP); if (d < (l ? 118 * q.k : 142) * (0.9 + 0.2 * rnd())) continue; const w = q.w * (0.5 + 0.85 * rnd()), top = Math.max(q.top + 50 + 70 * rnd(), l === 3 ? -120 - 60 * rnd() : -900), y0 = q.y + (rnd() - 0.4) * 9 * (0.5 + l * 0.4); let ln = (rnd() - 0.5) * 0.12, px = x, py = y0, r = w * 0.66, run = rnd() * 99, st = 0; const lx = x > GAP ? -0.9 : 0.9; if (l) F.limb(px - w * 0.8, py + 1, w * 0.12, px, py - w * 0.7, w * 0.4, o, lx, -0.3), F.limb(px + w * 0.8, py + 1, w * 0.12, px, py - w * 0.7, w * 0.4, o, lx, -0.3);
      while (py > top && py > -600 && r > 0.4) { ln += (rnd() - 0.5) * 0.06; const nx = px + ln * 20, ny = py - 20, nr = r * (st ? (Math.abs(px - GAP) < open(py) * q.k + 12 && py < q.y - 60 ? 0.72 : 0.962) : 0.8); run = F.limb(px, py, r, nx, ny, nr, o, lx, -0.3, r > 2.4 ? bark : null, run); if (l > 0 && py < y0 - q.lo * 0.7 && rnd() < 0.6) { const s = rnd() < 0.5 ? -1 : 1, bl = w * (2 + 3 * rnd()), hy = ny - bl * (0.3 + 0.5 * rnd()); F.limb(nx, ny, nr * 0.42, nx + s * bl * 0.55, (ny + hy) / 2 + bl * 0.08, nr * 0.26, o, lx, -0.3); F.limb(nx + s * bl * 0.55, (ny + hy) / 2 + bl * 0.08, nr * 0.26, nx + s * bl, hy - bl * 0.12, 0.3, o, lx, -0.3); } px = nx; py = ny; r = nr; st++;
        if (l && py < y0 - q.lo) { const u = clamp((y0 - q.lo - py) / (y0 - q.lo - top)), cr = w * (1.2 + 3.4 * Math.sin(Math.PI * Math.min(1, 0.25 + 0.75 * u)) * (0.6 + 0.7 * rnd())), n = 14 + 10 * l, s = (rnd() - 0.5) * cr; for (let e = 0; e < n; e++) { const a = rnd() * TAU, d = Math.sqrt(rnd()), f = 0.5 + 0.9 * rnd(), lr = (0.9 + 0.6 * l) * (0.7 + 0.7 * rnd()); F.blade(px + s + Math.cos(a) * d * cr, py + Math.sin(a) * d * 13, lr * 1.55, lr * 0.72, rnd() * TAU, 28 * f, 40 * f, 32 * f, 20 * f, 0.7 * f, q.h); } } } }
    const Y1 = Math.floor(F.Y(q.y + 2 + l)), sc = q.s; // leaves: noise with an edge to it; and ferns and brambles along the foot
    for (let Y = 0; Y <= Y1; Y++) { const y = yAt(Y), up = q.y - y, op = open(y) * q.k, vb = up < q.lo ? -0.75 + 0.75 * smooth(q.lo * 0.45, q.lo, up) : 0;
      for (let c = 0, i = Y * C; c < C; c++, i++) { const x = xs[c], d = Math.abs(x - GAP) - op; if (d < -60) continue; const ed = d < 90 ? -0.36 * (1 - (d + 60) / 150) : 0; const wv = up < 40 || y < q.top + 160 ? samp(T1, x * 0.13 * (1 + sc) + q.off, 7) : 0, tp = y < q.top + 160 ? smooth(q.top + 60, q.top - 50, y + 90 * (wv - 0.5) * 2) : 0, lim = q.f + vb + ed - tp, sh = up < 40 ? 0.95 * smooth((6 + 26 * wv * wv) * (0.6 + l * 0.35), -3, up) * smooth(-1.5 - l, 4 + l, up + (6 + 3 * l) * (samp(T2, x * 0.5, 60 + l) - 0.6)) : 0, bh = Math.max(lim, sh + ed); if (bh < 0.02) continue;
        const n = samp(T1, x * 0.34 * sc + q.off, y * 0.4 * sc + q.off), f = samp(T2, x * 1.7 * sc, y * 1.9 * sc + q.off), v = n * 0.6 + f * 0.4, a = (v - (1 - bh)) * 9; if (a <= 0) continue;
        const t = 0.4 + 1.1 * f; F.dot(i, a > 1 ? 1 : a, q.h, 28 * t, 40 * t, 32 * t, 50 * smooth(260, 0, d) * f * f, 0.7 * t); if (a > 0.5 && ((c * 7 + Y * 13) % 11) < 3) F.tag[(Y >> 1) * C + c] = f > 0.6 ? 7 : f > 0.5 ? 6 : 9; } }
    if (l < 3) { const m0 = [0.42, 0.36, 0.3][l]; for (let Y = Math.floor(F.Y(q.y - 90)); Y <= F.Y(q.y + 40); Y++) { const y = yAt(Y), e = Math.exp(-(((y - q.y + 3) / (y < q.y ? 34 : 14)) ** 2)) * m0; for (let c = 0, i = Y * C; c < C; c++, i++) { const a = e * (0.35 + 1.2 * samp(T3, xs[c] * 0.12 + q.off, y * 0.5)); F.dot(i, a > 0.8 ? 0.8 : a, 1, 0, 0, 0, 0, 0); } } }
  }
  A.limbs = []; A.oakL = -66; A.oakR = 934;
  // the creek
  const wet = (A.wet = new Uint8Array(C * H)), src = (A.src = new Int32Array(C * H));
  for (let Y = Math.floor(F.Y(197)); Y < H; Y++) { const y = yAt(Y), cx = creekX(y), w = creekW(y), Ym = clamp(Math.round(F.Y(2 * HORIZ - y)), 0, H - 1); for (let c = 0; c < C; c++) { const x = xs[c], ed = w * (1 + 0.42 * (samp(T1, x * 0.1 + 9, y * 0.3) - 0.5)) - Math.abs(x - cx) + (y - 200) * 0.09 * (samp(T2, x * 0.35, y * 0.4) - 0.5); if (ed > 0) { const i = Y * C + c; wet[i] = 1; src[i] = Ym * C + c; } else if (ed > -4 - (y - 196) * 0.03) { const i = Y * C + c, k = 0.6 * (1 + ed / (4 + (y - 196) * 0.03)); F.dot(i, k, 0, 12, 14, 12, 0, 0.35); } } }
  for (let Y = Math.floor(F.Y(197)); Y < H; Y++) { const y = yAt(Y), k = 0.92 - 0.24 * smooth(210, 480, y); for (let c = 0; c < C; c++) { const i = Y * C + c; if (!wet[i]) continue; const s = src[i]; // the wood upside down, a little darker
      F.sk[i] = F.sk[s] * k; F.hz[i] = F.hz[s] * k; F.r[i] = F.r[s] * k * 0.8 + 3; F.g[i] = F.g[s] * k * 0.85 + 5; F.b[i] = F.b[s] * k * 0.95 + 7; F.m[i] = F.m[s] * k * 0.6; F.e[i] = 0.55; } }
  // stones in it, wet and round
  A.stones = []; for (let k = 0, tr = 0; k < 34 && tr < 900; tr++) { const y = 214 + 300 * rnd() ** 0.8, x = creekX(y) + (rnd() < 0.7 ? (rnd() < 0.5 ? -1 : 1) * (0.72 + 0.34 * rnd()) : (rnd() - 0.5) * 1.3) * creekW(y), r = (y - HORIZ) * (0.045 + 0.1 * rnd() * rnd()); if (A.stones.some((s) => Math.abs(s[0] - x) < s[2] + r && Math.abs(s[1] - y) < (s[2] + r) * 0.6)) continue; A.stones.push([x, y, r]); k++; }
  A.stones.sort((a, b) => a[1] - b[1]);
  const stone = ([x, y, r]) => { const ho = 0.5 + 0.35 * rnd(), sk = (rnd() - 0.5) * 0.7, sd = rnd() * 200; for (let Y = Math.floor(F.Y(y - r * ho)); Y <= F.Y(y + r * 0.8); Y++) for (let c = Math.max(0, Math.floor(F.X(x - r * 1.15))); c <= Math.min(C - 1, F.X(x + r * 1.15)); c++) { if (Y < 0 || Y >= H) continue; const u = (xs[c] - x) / r, dy = (yAt(Y) - y) / r, i = Y * C + c, bmp = 0.34 * (samp(T1, xs[c] * 0.5 + sd, yAt(Y) * 0.6) - 0.5), v = dy < 0 ? -dy / ho : dy / 0.3, d = Math.hypot(u + sk * (dy < 0 ? -dy : 0), v) + bmp; 
      if (d > 1) { if (dy > 0 && wet[i]) { const d2 = Math.hypot(u, dy / 0.8) + bmp; if (d2 < 1) F.dot(i, 0.55 * (1 - d2), 0, 10, 14, 16, 0, 0.3); } continue; } // its shadow in the water
      const a = Math.min(1, (1 - d) * r * F.km * 0.9), lg = clamp(0.2 + 0.7 * (dy < 0 ? v : -v * 0.6) + (x < GAP ? 0.3 : -0.3) * u), n = samp(T2, xs[c] * 2.2, yAt(Y) * 2.4), k = (0.45 + 0.6 * n) * (dy > 0.05 ? 0.5 : 1); F.dot(i, a, 0, 74 * k, 78 * k, 76 * k, 64 * lg * lg, 0.3 + 0.7 * lg); wet[i] = 0; if (n > 0.55 && v > 0.45 && dy < 0) F.dot(i, 0.6, 0, 48, 70, 36, 20, 0.8); } }; // moss on top
  // the two old trees whose branches meet over everything
  const giant = (x, y, r, dir, spine, limbs, knots, crown) => {
    const rnd = g.rand(dir > 0 ? 31 : 12), segs = [], tips = [], nodes = dir > 0 ? A.limbs : null, turnd = (a) => (dir > 0 ? a : Math.PI - a);
    const at = (h) => { let k = 1; while (k < spine.length - 1 && spine[k][0] > h) k++; const p = spine[k - 1], q = spine[k], t = clamp((h - p[0]) / (q[0] - p[0])), s = t * t * (3 - 2 * t); return [x + dir * mixv(p[1], q[1], s), r * mixv(p[2], q[2], t)]; };
    let hy = y + 3, [px, pr] = at(y), run = 0; const top = spine[spine.length - 1][0]; while (hy > top) { const ny = hy - 7, p = at(ny), nr = p[1] * (1 + 0.5 * Math.exp((ny - y) / 17)) * (0.95 + 0.1 * samp(T1, ny * 0.55 + 30 * dir + 60, 77)), nx = p[0] + 3.4 * (samp(T1, ny * 0.4, 20 + 9 * dir) - 0.5); segs.push(px, hy, pr, nx, ny, nr, run); run += 7; hy = ny; px = nx; pr = nr; }
    for (const [s, ln, w] of [[-1.05, 0.95, 0.34], [1.0, 1.05, 0.36], [-0.5, 1.2, 0.3], [0.45, 1.1, 0.3], [0.05, 0.9, 0.3]]) { let qx = x + s * r * 0.62, qy = y - r * 1.75, a = Math.PI / 2 - s * 0.32, w0 = r * 0.08; for (let e = 0; e < 11; e++) { const st = r * 0.2 * ln, ex = qx + Math.cos(a) * st * (s < 0 ? 1 : 1), ey = qy + Math.sin(a) * st, w1 = r * w * (e < 4 ? 0.3 + 0.2 * e : 1.0 * 0.83 ** (e - 3)); segs.push(qx, qy, w0, ex, ey, w1, e * st); a += (s < 0 ? 0.15 : -0.15) * Math.abs(s) * 1.2 + (rnd() - 0.5) * 0.12; a = clamp(a, 0.92, Math.PI - 0.92); qx = ex; qy = ey; w0 = w1; } } // roots
    for (const [h, w, an, up] of limbs) { const p = at(h); grow(rnd, segs, tips, nodes, p[0], h, r * w, turnd(an), (d) => turnd(up + 0.05 * d), 0, 200 * rnd()); }
    for (const [da, k] of crown) grow(rnd, segs, tips, nodes, px, hy, pr * k, turnd(Math.PI / 2 - da), () => turnd(Math.PI / 2 - da * 1.3), 1, run);
    carve(F, A, segs, knots.map(([kx0, ky0, kr]) => [at(ky0)[0] + dir * kx0 * at(ky0)[1], ky0, kr]), y, dir > 0 ? 1 : 0.85);
    // leaves, in small sprays at the thin ends: dark ones within, lighter ones over them on the side the light is
    const NT = tips.length / 4; for (let pass = 0; pass < 2; pass++) for (let j = 0; j < NT; j++) { const X = tips[j * 4], Yy = tips[j * 4 + 1], an = tips[j * 4 + 2], d = Math.abs(X - GAP) / open(Yy), hol = samp(T1, X * 0.6 + 9, Yy * 0.7 + 50); if (hol < (d < 0.6 ? 0.47 : d < 1 ? 0.42 : 0.36)) continue; const n = Math.round((pass ? 4.5 : 5) * (0.5 + rnd()) * (d < 0.6 ? 0.6 : 1)), cx = X + Math.cos(an) * 2.5 + (rnd() - 0.5) * 5, cy = Yy - Math.sin(an) * 2.5 + (rnd() - 0.5) * 5, gx = GAP - X, gy = 130 - Yy, gl = 1 / Math.hypot(gx, gy);
      for (let e = 0; e < n; e++) { const a = rnd() * TAU, q = (pass ? 1.2 + 5.5 * rnd() : 7 * Math.sqrt(rnd())), ox1 = Math.cos(a) * q, oy1 = Math.sin(a) * q * 0.8, f = clamp(0.5 + ((ox1 * gx + oy1 * gy) * gl) / 8), up = clamp(0.5 - oy1 / 10), la = -an + (rnd() - 0.5) * 2.4 + 0.5 * Math.sign(ox1), k = pass ? 0.6 + 0.5 * rnd() + 0.55 * f * f : 0.3 + 0.24 * rnd(), ln = 1.9 + 1.7 * rnd(), ye = rnd() < 0.12 ? 1.35 : 1; F.blade(cx + ox1, cy + oy1, ln, ln * (0.42 + 0.2 * rnd()), la, 30 * k * ye, 45 * k, 29 * k, pass ? 120 * f * f * rnd() + 34 * up * up * rnd() : 4, k * (pass ? 0.62 + 0.6 * f : 0.55)); } }
  };
  // grass, blade by blade, far to near
  const put = (x, y, h, bow, wd, col, e, air) => { const n = Math.max(2, Math.ceil(h * ky)), X0 = F.X(x), Y0 = F.Y(y), W = wd * kx; for (let k = 0; k <= n; k++) { const f = k / n, Y = Math.round(Y0 - k * (1 - 0.25 * Math.abs(bow) * f)), X = X0 + bow * h * f * f * kx, w = Math.max(0.55, W * (1 - 0.8 * f)); if (Y < 0 || Y >= H) continue; const a = X - w / 2, b = X + w / 2, t = 0.42 + 0.72 * f; for (let c = Math.floor(a); c <= b; c++) { if (c < 0 || c >= C) continue; const cv = Math.min(b, c + 1) - Math.max(a, c); if (cv > 0.04) F.dot(Y * C + c, Math.min(1, cv), air, col[0] * t, col[1] * t, col[2] * t, 56 * f * f, e * (0.4 + 0.75 * f)); } }
    if (rnd() < 0.28) { const Y = Math.round(Y0 - n * 0.72), c = (X0 + bow * h * 0.5 * kx) | 0; if (Y >= 0 && Y < H && c >= 0 && c < C) F.tag[(Y >> 1) * C + c] = bow > 0.16 ? 1 : bow < -0.16 ? 2 : 3; } };
  F.tag.fill(0, (F.Y(176) >> 1) * C);
  const GR = [[70, 100, 50], [82, 112, 56], [98, 118, 62], [128, 118, 74], [58, 90, 52]], [CX, CY] = [A.cx, A.cy]; let si = 0, oL = false, oR = false;
  for (let y = 180; y < 566;) {
    const s = y - HORIZ; y += 0.018 * s + 0.12; while (si < A.stones.length && A.stones[si][1] < y) stone(A.stones[si++]);
    if (!oR && y > 246) { oR = true; giant(A.oakR, 246, 33, -1, [[246, 0, 1.1], [205, 1, 0.98], [90, 3, 0.86], [-40, 16, 0.76], [-190, 8, 0.6], [-330, 34, 0.44], [-440, 56, 0.32]], [[62, 0.27, 0.45, 0.3], [-60, 0.5, 0.42, 0.3], [-175, 0.34, 2.5, 2.3], [-190, 0.44, 0.6, 0.34], [-325, 0.32, 0.42, 0.2], [-390, 0.24, 2.4, 2.3]], [[0.3, 118, 6.5], [-0.35, -110, 5]], [[0.55, 0.78], [-0.5, 0.66]]); }
    if (!oL && y > 262) { oL = true; giant(A.oakL, 262, 37, 1, [[262, 0, 1.1], [215, 2, 0.97], [110, -6, 0.86], [0, 4, 0.8], [-120, 24, 0.66], [-260, 20, 0.47], [-400, 50, 0.33]], [[48, 0.25, 0.5, 0.36], [-70, 0.34, 2.5, 2.4], [-96, 0.5, 0.34, 0.16], [-215, 0.42, 0.66, 0.4], [-318, 0.3, 0.42, 0.16], [-350, 0.24, 2.3, 2.3]], [[0.34, 150, 7.5], [-0.25, 60, 5], [0.2, -30, 5.5]], [[0.6, 0.76], [-0.55, 0.68]]); }
    const n = Math.round(3300 / (s * 0.36 + 5)); const air = 0.5 * smooth(262, 176, y);
    for (let k = 0; k < n; k++) { const x = -850 + 2200 * rnd(), c = F.X(x) | 0, Y = F.Y(y) | 0; if (c < 0 || c >= C || Y >= H || Y < 0 || wet[Y * C + c]) continue; const cl = samp(T1, x * 0.35 * 40 / (s + 30), s * 0.6), q = rnd(); if (cl < 0.3 + 0.2 * rnd()) continue;
      let h = s * (0.1 + 0.34 * cl * (0.4 + 0.9 * q)); const nr = Math.abs(x - CX - 8); if (nr < 150 && y > CY - 14) { const lim = y - (CY - 11 + 40 * (nr / 150) ** 2 * -1); h = Math.min(h, Math.max(3, lim) * (0.7 + 0.5 * rnd()) * (nr < 100 ? 0.75 : 1)); }
      put(x, y, h, (rnd() - 0.46) * 0.75, s * 0.011, GR[(rnd() * rnd() * 5) | 0], 0.95, air); }
    if (y > 199) for (let k = 0; k < 9; k++) { const sd = rnd() < 0.5 ? -1 : 1; let x = creekX(y) + sd * creekW(y) * 0.7, m = 0; const Y = F.Y(y) | 0; if (Y >= H) break; while (m++ < 90) { const c = F.X(x) | 0; if (c < 2 || c >= C - 2) { m = 99; break; } if (!wet[Y * C + c]) break; x += sd * 0.02 * s; } if (m > 90) continue; x += sd * s * 0.09 * rnd(); put(x, y + 0.5, s * (0.12 + 0.3 * rnd() * rnd()), -sd * (0.15 + 0.75 * rnd()), s * 0.01, GR[(rnd() * 5) | 0], 0.95, air); // along the water, bowing over it
      if (y > 235 && rnd() < 0.055) { const L = s * (0.24 + 0.2 * rnd()), nf = 6; for (let f = 0; f < nf; f++) { const an = Math.PI * (0.1 + 0.8 * (f + rnd() * 0.6) / nf), n = Math.ceil(L * ky * 0.9); let px = x, py = y, a = an; for (let e = 0; e < n; e++) { const u = e / n, stp = L / n; a += (Math.cos(an) > 0 ? -1 : 1) * 1.25 / n * (0.4 + u); px += Math.cos(a) * stp; py -= Math.sin(a) * stp; const w = L * 0.17 * Math.sin(Math.PI * Math.min(1, 0.12 + u * 0.9)), t = 0.5 + 0.6 * u, q = e & 1 ? 1 : 0.55, c0 = F.X(px), Yy = F.Y(py) | 0, nx = Math.sin(a) * w * q, ny = Math.cos(a) * w * q; if (Yy < 1 || Yy >= H - 1) continue; F.limb(px - nx, py - ny + w * 0.25, 0.25, px, py, 0.5, { h: 0, r: 52 * t, g: 88 * t, b: 44 * t, m: 40 * u, e: 0.95 }); F.limb(px, py, 0.5, px + nx, py + ny + w * 0.25, 0.25, { h: 0, r: 58 * t, g: 96 * t, b: 48 * t, m: 40 * u, e: 0.95 }); } } } } // a fern
  }
}

// ---- how the world looks under each light, and what the fireflies add to it. Cells whose two halves differ keep both
function resolve(g, A) {
  const { C, R, n, F } = A, { H, kx, ky, ox, oy } = F, wet = A.wet, src = A.src, K = KEYS.length;
  const old = A.key; A.key = KEYS.map((_, k) => (old ? old[k] : [new Uint32Array(n), new Uint32Array(n)])); A.rb = old ? A.rb : new Uint32Array(n); A.rf = old ? A.rf : new Uint32Array(n); A.chr = old ? A.chr : new Uint32Array(n);
  const row = KEYS.map((q) => { const t = new Float32Array(H * 4); for (let Y = 0; Y < H; Y++) { const y = (Y + 0.5 - oy) / ky, e = clamp((HORIZ - y) / 760); let k = 1; while (k < 4 && STOP[k] < e) k++; const f0 = clamp((e - STOP[k - 1]) / (STOP[k] - STOP[k - 1])), f = 0.5 * f0 + 0.5 * f0 * f0 * (3 - 2 * f0); for (let m = 0; m < 3; m++) t[Y * 4 + m] = mixv(q.sky[k - 1][m], q.sky[k][m], f); t[Y * 4 + 3] = y; } return t; });
  const gx = KEYS.map((q) => { const t = new Float32Array(C); for (let c = 0; c < C; c++) { const x = (c + 0.5 - ox) / kx - GAP; t[c] = Math.exp(-((x / q.gw) ** 2)); } return t; }), gy = KEYS.map((q) => { const t = new Float32Array(H); for (let Y = 0; Y < H; Y++) { const y = (Y + 0.5 - oy) / ky - q.gy; t[Y] = Math.exp(-((Math.abs(y) / q.gh) ** 1.4)); } return t; });
  // the Milky Way stands over the clearing
  const milk = new Uint8Array(C * H); for (let Y = 0; Y < H; Y++) { const y = (Y + 0.5 - oy) / ky; if (y > 120) break; for (let c = 0; c < C; c++) { if (F.sk[Y * C + c] < 0.03) continue; const x = (c + 0.5 - ox) / kx - GAP - 70, u = x * 0.86 + (y + 260) * 0.51, l = (y + 260) * 0.86 - x * 0.51, w = 120 * (samp(A.T3, l * 0.16, u * 0.1 + 30) - 0.5), b = Math.exp(-(((u + w) / 92) ** 2)), v = samp(A.T3, u * 0.42 + 80, l * 0.3), z = Math.exp(-(((u + w * 1.5 + 8) / 20) ** 2)) * smooth(0.35, 0.65, samp(A.T3, l * 0.3 + 20, u * 0.4)); milk[Y * C + c] = 235 * clamp(b * (0.16 + 1.25 * v * v) * (1 - 0.75 * z)) * smooth(120, -120, y); } }
  const top = new Float32Array(K * 3 + 3), bot = new Float32Array(K * 3 + 3);
  const one = (i, c, Y, o) => { let j = i, Yr = Y; if (wet[i]) { j = src[i]; Yr = (j / C) | 0; } const sk = F.sk[i], hz = F.hz[i], r = F.r[i], gg = F.g[i], b = F.b[i], m = F.m[i] / 255, sol = Math.max(0.04, 1 - sk - hz), e = F.e[i] / sol;
    for (let k = 0, p = 0; k < K; k++, p += 3) { const q = KEYS[k], t = row[k], z = Yr * 4, gl = gx[k][c] * gy[k][Yr], gs = gl * q.gk, gh = gl * q.hglow, mk = sk > 0.03 ? milk[Yr * C + c] * q.milk * 0.3 * sk : 0, G = q.glow, hc = q.haze;
      o[p] = (t[z] + (G[0] - t[z]) * gs) * sk + (hc[0] + (G[0] - hc[0]) * gh) * hz + r * q.amb[0] + q.dir[0] * m + mk * 0.8; o[p + 1] = (t[z + 1] + (G[1] - t[z + 1]) * gs) * sk + (hc[1] + (G[1] - hc[1]) * gh) * hz + gg * q.amb[1] + q.dir[1] * m + mk * 0.9; o[p + 2] = (t[z + 2] + (G[2] - t[z + 2]) * gs) * sk + (hc[2] + (G[2] - hc[2]) * gh) * hz + b * q.amb[2] + q.dir[2] * m + mk * 1.08; }
    const w = wet[i] ? 0.8 : 1; o[K * 3] = (r * e * 1.5 * FLY[0] + 74 * hz + 7 * sk) * w; o[K * 3 + 1] = (gg * e * 1.5 * FLY[1] + 86 * hz + 9 * sk) * w; o[K * 3 + 2] = (b * e * 1.5 * FLY[2] + 34 * hz + 4 * sk) * w; };
  const pack = (r, gg, b, d) => ((r + d > 255 ? 255 : r + d) << 16) | ((gg + d > 255 ? 255 : gg + d) << 8) | (b + d > 255 ? 255 : b + d);
  A.vis = new Uint8Array(C * H); for (let i = 0; i < C * H; i++) A.vis[i] = wet[i] ? 0 : F.sk[i] * 255;
  A.near = new Uint8Array(n); A.water = []; const L = K * 3;
  for (let r = 0; r < R; r++) for (let c = 0; c < C; c++) {
    const i = r * C + c, a = 2 * r * C + c, b = a + C; one(a, c, 2 * r, top); one(b, c, 2 * r + 1, bot); const d = DITHER[((r & 63) << 6) | (c & 63)], d2 = DITHER[(((r + 31) & 63) << 6) | ((c + 17) & 63)];
    let df = 0; for (let m = 0; m < 3; m++) df += Math.abs(top[3 + m] - bot[3 + m]) + 0.35 * Math.abs(top[L + m] - bot[L + m]); const tag = F.tag[i]; let ch = 32, up = 1, ud = 1, ad = 0; const wt = wet[a] && wet[b];
    if (wt) A.water.push(i); else if (tag && df < 60) { ch = TAGS[tag]; } else if (df > 7) ch = 0x2580;
    const two = ch === 0x2580, rm = (m) => Math.min(two ? bot[L + m] : (top[L + m] + bot[L + m]) / 2, 150), fm = (m) => (two ? Math.min(150, top[L + m]) : Math.min(165, (top[L + m] + bot[L + m]) * 0.85 + 6)); if (!two && ch !== 32) { up = 1.38; ad = 3; }
    A.near[i] = F.hz[a] < 0.02 && F.sk[a] < 0.6 && 2 * r < A.F.Y(258) ? 1 : 0; A.chr[i] = ch; A.rb[i] = pack(rm(0), rm(1), rm(2), 0); A.rf[i] = pack(fm(0), fm(1), fm(2), 0);
    for (let k = 0, p = 0; k < K; k++, p += 3) { const lim = (v, z) => (v > 252 - z ? 252 - z : v), kb = A.key[k];
      if (two) { kb[0][i] = pack(lim(bot[p], rm(0)), lim(bot[p + 1], rm(1)), lim(bot[p + 2], rm(2)), d2); kb[1][i] = pack(lim(top[p], fm(0)), lim(top[p + 1], fm(1)), lim(top[p + 2], fm(2)), d); }
      else { const x = (top[p] + bot[p]) / 2, y = (top[p + 1] + bot[p + 1]) / 2, z = (top[p + 2] + bot[p + 2]) / 2; kb[0][i] = pack(lim(x, rm(0)), lim(y, rm(1)), lim(z, rm(2)), d); kb[1][i] = pack(lim(x * up + ad, fm(0)), lim(y * up + ad, fm(1)), lim(z * up + ad, fm(2)), 0); } }
  }
}

// ---- the fireflies. Each has a place it keeps to, a beat of its own, and the seven others nearest to it
const NB = 7;
function swarm(g, A, old) {
  const { C, R, F, wet } = A, rnd = g.rand(2024), N = Math.round(1180 * g.params.fireflies), H = R * 2; A.N = N;
  for (const f of ["x", "y", "gy", "sz", "th", "ph", "ts", "on", "w1", "w2", "lat", "rank", "p1", "j", "am", "X", "Y", "E", "S", "tier", "lag"]) A[f] = new Float32Array(N);
  const L = [], at = (x, y) => { const c = F.X(x) | 0, Y = F.Y(y) | 0; return c < 0 || Y < 0 || c >= C || Y >= H ? -1 : Y * C + c; };
  for (let k = 0, tr = 0; k < N && tr < 60000; tr++) { const u = rnd(); let x, y, gy, sz, tier, rk = rnd();
    if (u < 0.27) { x = -170 + 1330 * rnd(); y = -560 + 640 * rnd(); const i = at(x, y); if (i < 0 || A.vis[i] > 90 || F.hz[i] > 0.4) continue; gy = 0; sz = 0.38 + 0.26 * rnd(); tier = 0; rk = 0.3 + 0.7 * rk; } // up in the branches
    else if (u < 0.42) { x = -780 + 1840 * rnd(); gy = 179 + 26 * rnd(); if (Math.abs(x - GAP) < 120) continue; y = gy - 4 - 78 * rnd() * rnd(); sz = 0.26 + 0.2 * rnd(); tier = 0; } // between the trunks
    else if (u < 0.54) { gy = 215 + 270 * rnd(); x = creekX(gy) + (rnd() - 0.5) * 2.5 * creekW(gy); sz = clamp(ppm(gy) / 155, 0.35, 2.1); y = gy - ppm(gy) * (0.12 + 0.6 * rnd()); tier = 2; } // over the water
    else { gy = 183 + 330 * rnd() ** 1.5; x = -790 + 1850 * rnd(); const i = at(x, gy); if (i >= 0 && wet[i]) continue; sz = clamp(ppm(gy) / 155, 0.28, 2.1); y = gy - ppm(gy) * (0.12 + 0.85 * rnd() ** 1.4); tier = 1; if (Math.abs(x - A.cx - 10) < 95 && y > A.cy - 150 && gy > A.cy - 48 && gy < A.cy + 130) continue; }
    if (tier && gy > A.cy - 12 && Math.abs(x - A.cx - 36) < 122 && y > A.cy - 170 && y < A.cy + 36) continue; // nobody in front of her
    if (tier && sz > 1.2 && rnd() < 0.45) continue; // not too many close by
    if (tier === 1 && Math.hypot(x - 420, gy - 285) < 190) rk *= 0.45; L.push([x, y, gy, sz, tier, rk]); k++; }
  // hers comes first: out of the jar, and then to its place in the grass in front of her
  L.sort((a, b) => a[2] - b[2]); let her = 0, hd = 1e9; L.forEach((q, k) => { const d = Math.hypot(q[0] - 432, q[2] - 292); if (q[4] === 1 && d < hd) { hd = d; her = k; } }); A.her = her; A.N = L.length;
  L.forEach((q, k) => { A.x[k] = q[0]; A.y[k] = q[1]; A.gy[k] = q[2]; A.sz[k] = q[3]; A.tier[k] = q[4]; A.rank[k] = k === her ? 0 : 0.01 + 0.99 * q[5]; A.th[k] = rnd(); A.ph[k] = rnd(); A.ts[k] = 9; A.w1[k] = 1 + 0.32 * (rnd() - 0.5); A.w2[k] = 1 + 0.26 * (rnd() - 0.5); A.lat[k] = 0.8 * rnd(); A.p1[k] = rnd() * TAU; A.j[k] = (rnd() < 0.5 ? -1 : 1) * (0.5 + rnd()); A.am[k] = 0.7 + 0.5 * rnd(); });
  A.tx = new Float32Array(A.N * 14); A.ty = new Float32Array(A.N * 14); A.tn = new Uint16Array(A.N);
  let m = 0; while (m < A.N && A.gy[m] < A.cy) m++; A.mid = m; // those behind the child, those before
  A.nb = new Int16Array(A.N * NB); const d2 = new Float32Array(NB);
  for (let i = 0; i < A.N; i++) { d2.fill(1e12); for (let j = 0; j < A.N; j++) { if (j === i) continue; const dx = A.x[i] - A.x[j], dy = A.y[i] - A.y[j], dz = 40 * (Math.log(A.sz[i]) - Math.log(A.sz[j])), d = dx * dx + dy * dy + dz * dz; if (d >= d2[NB - 1]) continue; let e = NB - 1; while (e > 0 && d2[e - 1] > d) { d2[e] = d2[e - 1]; A.nb[i * NB + e] = A.nb[i * NB + e - 1]; e--; } d2[e] = d; A.nb[i * NB + e] = j; } }
  if (old && old.N) for (let k = 0; k < A.N; k++) { const o = k % old.N; for (const f of ["th", "ph", "ts", "on", "S"]) A[f][k] = old[f][o]; }
  if (A.d) pools(A, A.d);
}

// how it goes: how many are out, how much each heeds its neighbours, how much the glow of all, how much earlier the warm side
// of the meadow is than the cool one (that is what makes the waves), and how much of each round is dark
const TALE = [[0, 0, 0, 0, 0, 0.3], [0.05, 0.012, 0, 0, 0, 0.3], [0.09, 0.05, 0, 0, 0, 0.36], [0.2, 0.42, 0, 0, 0, 0.38], [0.26, 0.8, 0.15, 0, 0.1, 0.4], [0.34, 0.96, 0.4, 0.004, 0.3, 0.4], [0.4, 1, 2, 0.1, 1.4, 0.27], [0.47, 1, 2.2, 0.12, 1.4, 0.27], [0.54, 1, 1.4, 0.16, 0.06, 0.2], [0.63, 1, 1.4, 0.2, 0.05, 0.2], [0.66, 1, 1.4, 0.2, 0.05, 0.74], [0.71, 1, 1.4, 0.2, 0.1, 0.74], [0.75, 0.9, 0.9, 0.05, 0.9, 0.42], [0.84, 0.55, 0.2, 0, 0.3, 0.42], [0.92, 0.16, 0, 0, 0, 0.42], [0.965, 0.02, 0, 0, 0, 0.36], [0.985, 0, 0, 0, 0, 0.3], [1, 0, 0, 0, 0, 0.3]];
const tale = (q, o) => { let k = 1; while (k < TALE.length - 1 && TALE[k][0] < q) k++; const a = TALE[k - 1], b = TALE[k], t = smooth(a[0], b[0], q); for (let m = 0; m < 5; m++) o[m] = mixv(a[m + 1], b[m + 1], t); return o; };
const NIGHT = [[0, 0], [0.1, 0.12], [0.33, 1], [0.7, 1], [0.8, 2], [0.88, 2], [0.96, 3], [1, 4]]; // which light, when
const nightAt = (q) => { let k = 1; while (k < NIGHT.length - 1 && NIGHT[k][0] < q) k++; const a = NIGHT[k - 1], b = NIGHT[k]; return mixv(a[1], b[1], smooth(a[0], b[0], q)); };
const sc1 = (x) => SIN[((x * 4096) | 0) & 4095]; // sine of a turn

// coupled oscillators. th: the slow round of flashing and resting, ph: the flash. Nobody is told anything
function listen(A, dt, T, m, hurry) {
  const { N, th, ph, ts, on, w1, w2, nb, x, y, lat, rank, S } = A, K = m[1], Kg = m[2] + hurry * (K > 0.8 && m[2] > 0.05 ? 0.35 : 0), W = m[3], TB = 22.2, Tb = 3.7, K2 = K * 2.1, a = 0.3 + 0.5 * Math.sin(T * 0.017), ux = (Math.cos(a) * W) / 10900, uy = (Math.sin(a) * W) / 7600, G = A.lag; for (let i = 0; i < N; i++) G[i] = (x[i] - 180) * ux + (y[i] - 100) * uy; // while the waves last, each answers its neighbours a little late, by how far off they are
  let sx = 0, sy = 0, n = 0; for (let i = 0; i < N; i++) if (rank[i] < m[0]) { const v = th[i] + G[i]; sx += sc1(v + 2.25); sy += sc1(v + 2); n++; } n = n || 1; sx /= n; sy /= n; const R = Math.hypot(sx, sy), psi = Math.atan2(sy, sx) / TAU + 2; A.sync = R;
  // together, they count the same few beats, then rest: now one more, now one less. Settled while all are dark, so nobody is caught halfway
  const all = K > 0.8 && m[2] > 0.05, ps = psi - Math.floor(psi), nb0 = (1 - m[4]) * TB / Tb; if (!all) A.lit = 1 - m[4]; else if (A.lit === undefined || hurry || (ps > 0.8 && A.ps <= 0.8)) A.lit = (clamp(Math.round(nb0 + (nb0 > 2.5 ? 0.95 * sn(T * 0.071 + 40) : 0)), 1, 5) - 0.5) * Tb / TB; A.ps = ps; const lit = A.lit;
  const vary = clamp(K) * (1 - 0.6 * smooth(0.3, 1.1, W)), beat = 1 - 0.5 * vary * (0.5 - 0.32 * sn(T * 0.83 + 40) - 0.18 * sn(T * 0.31 + 40)); // a strong one, a softer one
  const up = Math.min(dt, 0.1);
  for (let i = 0; i < N; i++) {
    let c = 0, d = 0; const t0 = th[i], p0 = ph[i], v0 = t0 + G[i], u0 = p0 + 6 * G[i]; if (K > 0) { for (let e = i * NB, z = e + NB; e < z; e++) { const j = nb[e]; c += sc1(th[j] + G[j] - v0 + 3); if (th[j] < lit) d += sc1(ph[j] + 6 * G[j] - u0 + 9); } }
    A.E[i] = t0 + (up * w1[i]) / TB + up * ((K / NB) * c + Kg * R * sc1(psi - v0 + 3)); A.Y[i] = p0 + (up * w2[i]) / Tb + (up * K2 / NB) * d;
  }
  let B = 0;
  for (let i = 0; i < N; i++) {
    let t0 = A.E[i], p0 = A.Y[i], s = ts[i] + up; if (t0 >= 1) { t0 -= 1; if (K > 0) p0 = 1; } else if (t0 < 0) t0 += 1; if (p0 < 0) p0 += 1;
    if (p0 >= 1) { p0 -= 1; if (t0 < lit) { on[i] = rank[i] < m[0] && !A.mute ? beat : 0; s = -lat[i]; } }
    th[i] = t0; ph[i] = p0; ts[i] = s; const e = s < 0 || !on[i] ? 0 : (s < 0.24 ? smooth(0, 0.24, s) : Math.exp((0.24 - s) * 1.6)) * A.am[i] * on[i]; A.E[i] = e < 0.012 ? 0 : e;
    // the light it lends to the grass comes up slowly and goes slower: a breath, not a flash
    const w = s < 0 ? 0 : on[i] * A.am[i] * smooth(0, 0.95, s) * (1 - smooth(0.8, 3.0, s)), z = S[i]; S[i] = z + clamp(w - z, -up * 0.9, up * 2); B += S[i];
  }
  A.B = B / Math.max(60, N * 0.9);
}

// ---- the other way to spend the night: nobody listens to anybody. Each comes on slowly, glows a while as it wanders, goes out
// slower than it came, and rests; every time a little different, and every time somewhere else, for it has flown on in the dark
const APART = "drift on their own";
const ZN = [78, 40, 74, 44, 84, 36]; // how many keep to: the grass by the stream, the water, the far meadow, the near grass, the crowns, the wood
// when, how much of each of those is out; how much they seek company; how thick the mist; how much air is moving
const DTALE = [[0, 0.05, 0.05, 0.05, 0.04, 0.06, 0.08, 0, 0.2, 0.5], [0.05, 0.08, 0.08, 0.08, 0.05, 0.07, 0.12, 0, 0.2, 0.5], [0.12, 0.2, 0.18, 0.2, 0.16, 0.12, 0.25, 0, 0.3, 0.45], [0.2, 0.36, 0.3, 0.34, 0.3, 0.22, 0.4, 0.1, 0.4, 0.4], [0.29, 0.7, 0.45, 0.72, 0.7, 0.4, 0.4, 0.8, 0.5, 0.35], [0.34, 0.7, 0.5, 0.72, 0.7, 0.4, 0.4, 0.8, 0.6, 0.4], [0.4, 0.8, 1.25, 0.9, 1, 0.3, 0.5, 0, 1.5, 0.95], [0.47, 0.8, 1.25, 0.9, 1, 0.3, 0.5, 0, 1.5, 0.95], [0.54, 1.05, 1, 1.1, 1.05, 1.25, 1.2, 0, 0.6, 0.35], [0.625, 1.05, 1, 1.1, 1.05, 1.25, 1.2, 0, 0.6, 0.35], [0.665, 0.1, 0.1, 0.07, 0.05, 0.09, 0.1, 0, 0.7, 0.2], [0.705, 0.1, 0.1, 0.07, 0.05, 0.09, 0.1, 0, 0.7, 0.2], [0.76, 0.4, 0.5, 0.4, 0.35, 0.2, 0.4, 0, 0.9, 0.35], [0.88, 0.5, 0.7, 0.45, 0.45, 0.25, 0.5, 0.3, 1.1, 0.35], [0.95, 0.2, 0.2, 0.2, 0.15, 0.1, 0.25, 0, 0.7, 0.4], [1, 0.05, 0.05, 0.05, 0.04, 0.06, 0.08, 0, 0.2, 0.5]];
const dtale = (q, o) => { let k = 1; while (k < DTALE.length - 1 && DTALE[k][0] < q) k++; const a = DTALE[k - 1], b = DTALE[k], t = smooth(a[0], b[0], q); for (let m = 0; m < 9; m++) o[m] = mixv(a[m + 1], b[m + 1], t); return o; };
const MEET = [[-640, 300], [-420, 236], [-250, 330], [70, 262], [250, 214], [395, 330], [760, 236], [860, 330], [120, -210], [-60, -330], [820, -230], [700, -60]]; // where they like to gather
const rn = (D) => { const a = (D.seed + 0x6d2b79f5) | 0; D.seed = a; let t = Math.imul(a ^ (a >>> 15), 1 | a); t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t; return ((t ^ (t >>> 14)) >>> 0) / 4294967296; };
// the places where one can be, sorted by the six kinds of place
function pools(A, D) { const L = [[], [], [], [], [], []]; for (let k = 0; k < A.N; k++) { const t = A.tier[k], x = A.x[k], y = A.y[k]; L[t === 0 ? (y < 110 ? 4 : 5) : t === 2 ? 1 : x < 40 ? 0 : A.sz[k] < 0.75 ? 2 : 3].push(k); } D.pool = L.map((l) => Int16Array.from(l)); }
function loners(g, A) {
  let M = 2; for (const z of ZN) M += Math.ceil(z * 1.8); const D = { M, seed: 90210, o: new Float32Array(9), lv: new Float32Array(9), slow: 0, gk: -1, gt: 0, gd: 1, gw: 14, ga: 0, gs: 1, last: -1, lit: 0, n: new Float32Array(6), w: new Float32Array(6), on: new Uint8Array(6) };
  for (const f of ["X", "Y", "E", "S", "sz", "gy", "ts", "rk", "t", "du", "ch", "hd", "hw", "v", "am"]) D[f] = new Float32Array(M); D.tier = new Uint8Array(M); D.z = new Uint8Array(M); D.st = new Uint8Array(M); D.sit = new Int16Array(M).fill(-1);
  pools(A, D); D.tips = [[], []]; A.front.forEach((p, k) => { if (p.h < 38 || p.y < 352) return; const x = p.x + p.h * p.l, y = p.y - p.h * (1 - 0.2 * Math.abs(p.l)), c = A.F.X(x) | 0, r = A.F.Y(y) >> 1; if (c < 1 || r < 1 || c >= A.C - 1 || r >= A.R - 1 || !g.mask[r * A.C + c] || (Math.abs(x - A.cx - 36) < 122 && y < A.cy + 40)) return; D.tips[x < 40 ? 0 : 1].push(k); });
  let k = 2; ZN.forEach((c, z) => { const m = Math.ceil(c * 1.8); for (let e = 0; e < m; e++, k++) { D.z[k] = z; D.rk[k] = (e + 0.5) / m; D.ch[k] = rn(D); } }); A.d = D; return D;
}
const span4 = (D, k, a, b) => a + (b - a) * clamp(0.15 + 0.7 * D.ch[k] + 0.4 * (rn(D) - 0.5)); // its own way of doing it, never quite the same twice
// where to come on next: a few places are considered, and the one furthest from any light that is on is taken (or, when they seek company, the one nearest to where they meet)
function settle(g, A, D, k, near) {
  const z = D.z[k], P = D.pool[z], tp = z === 0 ? D.tips[0] : z === 3 ? D.tips[1] : null; D.sit[k] = -1; D.am[k] = 0.7 + 0.3 * rn(D); D.hd[k] = rn(D) * TAU; D.hw[k] = (rn(D) < 0.5 ? -1 : 1) * (0.16 + 0.3 * rn(D));
  if (tp && tp.length && rn(D) < (z === 3 ? 0.36 : 0.2)) { const e = tp[(rn(D) * tp.length) | 0]; let free = 1; for (let j = 2; j < D.M; j++) if (D.sit[j] === e) free = 0; if (free) { const p = A.front[e]; D.sit[k] = e; D.gy[k] = p.y; D.sz[k] = clamp(ppm(p.y) / 190, 0.6, 1.25); D.tier[k] = 1; D.v[k] = 0; return; } }
  if (!P.length) { D.am[k] = 0; return; }
  let best = -1e9, bh = P[0], bx = 0, by = 0; for (let e = 0; e < 5; e++) { const h = P[(rn(D) * P.length) | 0]; let x = A.x[h], y = A.y[h]; if (z === 4 && rn(D) < 0.3) { x += (rn(D) - 0.5) * 190; y -= 60 * rn(D) - 10; } const c = A.F.X(x) | 0, r = A.F.Y(y) >> 1; let s = c < 0 || r < 0 || c >= A.C || r >= A.R || !g.mask[r * A.C + c] ? -1e6 : 0, m = 1e9, w = 1e9;
    for (let j = 1; j < D.M; j++) if (D.st[j]) { const d = Math.hypot(D.X[j] - x, D.Y[j] - y); if (d < m) m = d; } for (let j = 0; j < MEET.length; j++) { const d = Math.hypot(MEET[j][0] - x, (MEET[j][1] - y) * 1.6); if (d < w) w = d; }
    s += Math.min(m, 90) * (1 - 0.75 * D.lv[6]) - 1.4 * w * D.lv[6]; if (near && A.E[h] * A.on[h] > 0.15) s += 400; if (s > best) { best = s; bh = h; bx = x; by = y; } }
  const s = A.sz[bh]; D.X[k] = bx; D.Y[k] = by; D.gy[k] = A.gy[bh]; D.sz[k] = s; D.tier[k] = A.tier[bh]; D.v[k] = (3 + 5.5 * rn(D)) * Math.sqrt(s) * (A.tier[bh] ? 1 : 0.6);
}
function begin(g, A, D) { for (let k = 0; k < D.M; k++) { D.E[k] = D.S[k] = 0; D.st[k] = 0; } for (let k = 2; k < D.M; k++) { const on = D.rk[k] < D.lv[D.z[k]] * g.params.fireflies / 1.8 && rn(D) < 0.44; if (on) settle(g, A, D, k, true); D.st[k] = on ? 1 + ((rn(D) * 2.99) | 0) : 0; D.du[k] = on ? span4(D, k, 1.4, 3.2) : span4(D, k, 4, 12); D.t[k] = rn(D) * D.du[k]; } D.st[0] = 0; D.du[0] = 5; D.t[0] = 0; }
// one breath of time for all of them
function drift(g, A, D, stp, T, wind) {
  const { M, X, Y, E, S, st, t, du, am, lv } = D, cnt = g.params.fireflies / 1.8, ez = Math.min(1, stp * 0.45); for (let m = 0; m < 9; m++) lv[m] += (D.o[m] - lv[m]) * ez; let lit = 0;
  // nobody keeps count, but where many are out the next one waits a little, and where it has got dark one comes sooner
  D.n.fill(0); D.w.fill(0); D.on.fill(0); for (let k = 2; k < M; k++) { const z = D.z[k]; if (D.rk[k] < D.o[z] * cnt) D.n[z]++; if (st[k]) D.w[z] += st[k] === 1 ? 1 : st[k] === 2 ? 1 : 1 - t[k] / du[k]; }
  for (let z = 0; z < 6; z++) { const f = D.n[z] * 0.37; D.on[z] = D.w[z] > f * 1.02 + 0.1 ? 2 : D.w[z] < f * 0.96 - 0.2 || D.w[z] < 0.6 ? 1 : 0; }
  for (let k = 0; k < M; k++) { if (k === 1) continue; t[k] += stp; let s = st[k]; if (!s && k > 1 && D.on[D.z[k]] === 1 && t[k] > 4 && D.rk[k] < D.o[D.z[k]] * cnt && rn(D) < stp * (D.w[D.z[k]] < 0.6 ? 1.6 : 0.2)) { du[k] = t[k]; D.on[D.z[k]] = 0; }
    if (t[k] >= du[k]) { t[k] -= du[k]; if (t[k] > du[k]) t[k] = 0;
      if (s === 0) { if (k === 0) { s = 1; D.am[0] = 0.95; D.sit[0] = -1; X[0] = A.x[A.her]; Y[0] = A.y[A.her]; D.gy[0] = A.gy[A.her]; D.sz[0] = A.sz[A.her]; D.tier[0] = 1; D.v[0] = 4; D.hd[0] = rn(D) * TAU; D.hw[0] = 0.3; } else if (D.rk[k] < D.o[D.z[k]] * cnt) { if (D.on[D.z[k]] === 2) { t[k] = du[k] - 0.4 - 0.8 * rn(D); st[k] = 0; E[k] = S[k] = 0; continue; } settle(g, A, D, k, false); s = 1; } } else s = (s + 1) & 3;
      st[k] = s; du[k] = s === 0 ? span4(D, k, 4, 12) : s === 1 ? span4(D, k, 0.8, 1.5) : s === 2 ? span4(D, k, 1.4, 4.6) : span4(D, k, 1.5, 3); }
    if (!s) { E[k] = S[k] = 0; continue; } lit++;
    const f = t[k] / du[k], e = (s === 1 ? smooth(0, 1, f) : s === 2 ? 1 : 1 - smooth(0, 1, f)) * am[k]; S[k] = e; E[k] = e * (0.95 + 0.05 * sn(T * 1.3 + k)); if (D.sit[k] >= 0) { const p = A.front[D.sit[k]], ln = p.l + wind * 0.15 * (0.5 + 0.5 * sn(p.x * 0.007 - (T - D.slow) * 0.5 + 400) + 0.24 * sn((T - D.slow) * 1.35 + p.ph)) * p.st; X[k] = p.x + p.h * ln; Y[k] = p.y - p.h * (1 - 0.2 * Math.abs(ln)) - (p.kind > 1 ? p.sz * 0.7 : 0.5); continue; }
    if (k === 0 && A.hv < 1) continue; const h = (D.hd[k] += D.hw[k] * (0.55 + 0.75 * sn(T * 0.23 + k * 1.7 + 40)) * stp), v = D.v[k] * stp; X[k] += v * Math.cos(h); Y[k] += v * (0.55 * Math.sin(h) - (D.tier[k] ? 0.12 : 0)); }
  D.lit = lit;
}
// now and then one has a reason: the jar it may remember, the child, the dog's nose; or it just comes very close
function guest(g, A, D, stp, T) {
  if (D.gk < 0) { D.gw -= stp; D.E[1] = D.S[1] = D.ga = 0; D.st[1] = 0; if (D.gw > 0) return; const c = g.params.child && A.hv >= 1, w = (rn(D) * 4) | 0; let k = c ? w : 3; if (k === D.last && c) k = (k + 1) & 3; D.last = D.gk = k; D.gt = 0; D.gd = [15, 17, 14, 13][k]; D.gs = rn(D) < 0.5 ? -1 : 1; D.gx = rn(D) < 0.4 ? -560 + 330 * rn(D) : 60 + 330 * rn(D); D.gw = 16 + 24 * rn(D); D.tier[1] = 1; D.st[1] = 1; }
  D.gt += stp; const u = D.gt / D.gd, a = smooth(0, 1.6, D.gt) * (1 - smooth(D.gd - 2.8, D.gd, D.gt)); if (u >= 1) { D.gk = -1; return; } let x, y, s = 0.85, gy = A.cy + 14, e = 0.8 + 0.2 * sn(T * 1.1 + 40); const wx = sn(T * 0.8 + 40), wy = sn(T * 1.07 + 42);
  if (D.gk === 0) { const i = smooth(0.02, 0.42, u), o = smooth(0.7, 1.05, u), fl = 1 - i + o; x = A.jx + 5 + (1 - i) * 74 * D.gs - 60 * o * D.gs + 5 * wx * fl; y = A.jy - 29 - 52 * (1 - i) * (1 - 0.35 * i) - 66 * o * o + 4 * wy * fl; s = 0.8; } // sits a while on the rim
  else if (D.gk === 1) { const an = D.gs * (u * 1.3 * TAU) + (D.gs > 0 ? 0.6 : 2.6); x = A.cx - 2 + (66 + 5 * wx) * Math.cos(an); y = A.cy - 74 - 16 * u + 13 * Math.sin(an) + 3 * wy; gy = A.cy + 14 * Math.sin(an) + (Math.sin(an) < 0 ? -2 : 2); s = 0.85 + 0.15 * Math.sin(an); } // once round her
  else if (D.gk === 2) { const i = smooth(0, 0.36, u), o = smooth(0.72, 1.02, u); x = A.dx - 45 + (1 - i) * 62 + o * 58 + 4 * wx; y = A.cy - 30 - 40 * (1 - i) - 48 * o + 3.4 * wy; s = 0.7; } // over the dog's nose
  else { x = D.gx + D.gs * (u - 0.5) * 120; y = A.cy + 14 + 22 * Math.sin(u * 3.4 + D.gx) + 4 * wy; s = 2.7; gy = A.cy + 130; e *= 0.8; }
  D.X[1] = x; D.Y[1] = y; D.gy[1] = gy; D.sz[1] = s; D.E[1] = e * a; D.S[1] = e * a * (D.gk === 3 ? 0.45 : 1); D.ga = D.gk === 3 ? 0 : e * a * (D.gk === 1 ? 0.3 + 0.7 * smooth(A.cy - 9, A.cy + 9, gy) : 1);
}

// ---- the ones who are there: a child, an old dog, a deer, an owl. Each is drawn in outlines, back to front, at two by two
// points to a cell, and kept as cover, colour, which way each point faces and how near an edge it is. The light does the rest
const SMAX = 420 * 300, SB = { W: 0, H: 0, c0: 0, r0: 0, ox: 0, oy: 0, kx: 1, ky: 1, size: 1, dir: 1, tx: null }; for (const f of ["a", "r", "g", "b", "nx", "ny", "rm"]) SB[f] = new Float32Array(SMAX);
const QUAD = [32, 0x2598, 0x259d, 0x2580, 0x2596, 0x258c, 0x259e, 0x259b, 0x2597, 0x259a, 0x2590, 0x259c, 0x2584, 0x2599, 0x259f, 0x2588];
let RX = 0, RY = 0, RC = 1, RS = 0, MX = 0, MY = 0; // turning a part about a joint, and moving it
const turn = (x, y, a, mx = 0, my = 0) => { RX = x; RY = y; RC = Math.cos(a); RS = Math.sin(a); MX = mx; MY = my; };
function sheet(A, x, y, size, dir, xl, xr, yb, yt) { // a clean sheet for a figure size high standing at x, y
  const F = A.F, kx = F.kx * 2, ky = F.ky, X = F.X(x), Y = F.Y(y); SB.c0 = Math.floor(X + Math.min(xl * dir, xr * dir) * size * F.kx) - 1; SB.r0 = Math.floor((Y - yt * size * ky) / 2) - 1;
  SB.W = Math.min(420, (Math.ceil((xr - xl) * size * F.kx) + 3) * 2); SB.H = Math.min(300, (Math.ceil(((yt - yb) * size * ky) / 2) + 3) * 2); SB.ox = (X - SB.c0) * 2; SB.oy = Y - SB.r0 * 2; SB.kx = kx; SB.ky = ky; SB.size = size; SB.dir = dir; SB.tx = A.T1; const n = SB.W * SB.H; for (const f of ["a", "r", "g", "b", "nx", "ny", "rm"]) SB[f].fill(0, 0, n); turn(0, 0, 0);
}
const PL = new Float32Array(4096); let PN = 0; // the outline being drawn, in u from the figure's foot, y down; with its half width
function flat(p, closed, st, step) { // a smooth curve through the points: x, y (and half width when st = 3)
  const n = p.length / st, m = closed ? n : n - 1, S = SB.size, D = SB.dir; PN = 0;
  for (let k = 0; k < m; k++) { const i0 = (closed ? (k + n - 1) % n : Math.max(0, k - 1)) * st, i1 = k * st, i2 = ((k + 1) % n) * st, i3 = (closed ? (k + 2) % n : Math.min(n - 1, k + 2)) * st;
    for (let e = 0; e < step; e++) { const t = e / step, a = -0.5 * t + t * t - 0.5 * t * t * t, b = 1 - 2.5 * t * t + 1.5 * t * t * t, c = 0.5 * t + 2 * t * t - 1.5 * t * t * t, d = -0.5 * t * t + 0.5 * t * t * t; put3(p[i0] * a + p[i1] * b + p[i2] * c + p[i3] * d, p[i0 + 1] * a + p[i1 + 1] * b + p[i2 + 1] * c + p[i3 + 1] * d, st === 3 ? mixv(p[i1 + 2], p[i2 + 2], t) : 0, S, D); } }
  if (closed) { PL[PN * 3] = PL[0]; PL[PN * 3 + 1] = PL[1]; PL[PN * 3 + 2] = PL[2]; PN++; } else { const e = (n - 1) * st; put3(p[e], p[e + 1], st === 3 ? p[e + 2] : 0, S, D); }
}
let ZX = 1, ZY = 1, OX = 0, OY = 0; // stretching the drawing: a child is not a small grown up
const fit = (zx, zy, ox = 0, oy = 0) => { ZX = zx; ZY = zy; OX = ox; OY = oy; };
function put3(x, y, w, S, D) { x = x * ZX + OX; y = y * ZY + OY; w *= (ZX + ZY) / 2; const t = x - RX, u = y - RY, o = PN * 3; PL[o] = (RX + MX + t * RC - u * RS) * S * D; PL[o + 1] = -(RY + MY + t * RS + u * RC) * S; PL[o + 2] = w * S; PN++; }
function lay(i, a, r, gg, b, nx, ny, rm) { const k = 1 - a; SB.a[i] = SB.a[i] * k + a; SB.r[i] = SB.r[i] * k + r * a; SB.g[i] = SB.g[i] * k + gg * a; SB.b[i] = SB.b[i] * k + b * a; SB.nx[i] = SB.nx[i] * k + nx * a; SB.ny[i] = SB.ny[i] * k + ny * a; SB.rm[i] = SB.rm[i] * k + rm * a; }
// a shape inside an outline, swelling gently from its edge. ink: r g b, how it takes an edge of light; inf: how round, oc: the
// shadow it lays on what is under it, tex: how rough the stuff is
function piece(p, ink, inf, oc = 0, al = 1, tex = 0) {
  flat(p, true, 2, 4); let x0 = 1e9, x1 = -1e9, y0 = 1e9, y1 = -1e9; for (let k = 0; k < PN; k++) { const x = PL[k * 3], y = PL[k * 3 + 1]; if (x < x0) x0 = x; if (x > x1) x1 = x; if (y < y0) y0 = y; if (y > y1) y1 = y; }
  const { W, H, kx, ky, ox, oy, size: S } = SB, I = inf * S, O = oc * S, mg = O * 2 + 1.5; const X0 = Math.max(0, Math.floor(ox + (x0 - mg) * kx)), X1 = Math.min(W - 1, Math.ceil(ox + (x1 + mg) * kx)), Y0 = Math.max(0, Math.floor(oy + (y0 - mg) * ky)), Y1 = Math.min(H - 1, Math.ceil(oy + (y1 + mg) * ky));
  for (let Y = Y0; Y <= Y1; Y++) { const y = (Y + 0.5 - oy) / ky; for (let X = X0; X <= X1; X++) { const x = (X + 0.5 - ox) / kx; let bd = 1e9, bx = 0, by = 0, inn = false;
    for (let k = 0, o = 0; k < PN - 1; k++, o += 3) { const ax = PL[o], ay = PL[o + 1], cx = PL[o + 3], cy = PL[o + 4], vx = cx - ax, vy = cy - ay, wx = x - ax, wy = y - ay; if (ay > y !== cy > y && x < (vx * wy) / vy + ax) inn = !inn; let t = (wx * vx + wy * vy) / (vx * vx + vy * vy || 1e-9); t = t < 0 ? 0 : t > 1 ? 1 : t; const dx = wx - vx * t, dy = wy - vy * t, d = dx * dx + dy * dy; if (d < bd) { bd = d; bx = dx; by = dy; } }
    const d = Math.sqrt(bd), q = d > 1e-6 ? 1 / d : 0; let nx = -bx * q, ny = -by * q; if (!inn) { nx = -nx; ny = -ny; } const px = Math.abs(nx) / kx + Math.abs(ny) / ky + 1e-6, sd = inn ? d : -d; let a = sd / px + 0.5; const i = Y * W + X;
    if (a <= 0) { if (O > 0 && d < O * 2) { const k = 1 - 0.5 * Math.exp(-((d / O) ** 2)) * al; SB.r[i] *= k; SB.g[i] *= k; SB.b[i] *= k; SB.rm[i] *= k; } continue; }
    if (a > 1) a = 1; const t = clamp(sd / I), w = (1 - t) * (1 - t * 0.3), k = tex ? 1 - tex + 2 * tex * samp(SB.tx, X * 1.9 + 300, Y * 0.8 + 90) : 1; lay(i, a * al, ink[0] * k, ink[1] * k, ink[2] * k, nx * w, ny * w, ink[3] * Math.exp(-((sd / 1.5) ** 2))); } }
}
// a stroke along a curve: a limb, a strand, a crease. p: x, y, half width
function stroke(p, ink, al = 1, oc = 0) {
  flat(p, false, 3, 4); let x0 = 1e9, x1 = -1e9, y0 = 1e9, y1 = -1e9; for (let k = 0; k < PN; k++) { const o = k * 3, x = PL[o], y = PL[o + 1], w = PL[o + 2]; if (x - w < x0) x0 = x - w; if (x + w > x1) x1 = x + w; if (y - w < y0) y0 = y - w; if (y + w > y1) y1 = y + w; }
  const { W, H, kx, ky, ox, oy, size: S } = SB, O = oc * S, mg = O * 2 + 1.5, X0 = Math.max(0, Math.floor(ox + (x0 - mg) * kx)), X1 = Math.min(W - 1, Math.ceil(ox + (x1 + mg) * kx)), Y0 = Math.max(0, Math.floor(oy + (y0 - mg) * ky)), Y1 = Math.min(H - 1, Math.ceil(oy + (y1 + mg) * ky));
  for (let Y = Y0; Y <= Y1; Y++) { const y = (Y + 0.5 - oy) / ky; for (let X = X0; X <= X1; X++) { const x = (X + 0.5 - ox) / kx; let bs = -1e9, bx = 0, by = 0, bw = 1;
    for (let k = 0, o = 0; k < PN - 1; k++, o += 3) { const vx = PL[o + 3] - PL[o], vy = PL[o + 4] - PL[o + 1], wx = x - PL[o], wy = y - PL[o + 1]; let t = (wx * vx + wy * vy) / (vx * vx + vy * vy || 1e-9); t = t < 0 ? 0 : t > 1 ? 1 : t; const dx = wx - vx * t, dy = wy - vy * t, w = PL[o + 2] + (PL[o + 5] - PL[o + 2]) * t, s = w - Math.sqrt(dx * dx + dy * dy); if (s > bs) { bs = s; bx = dx; by = dy; bw = w; } }
    const d = Math.hypot(bx, by), q = d > 1e-6 ? 1 / d : 0, nx = bx * q, ny = by * q, px = Math.abs(nx) / kx + Math.abs(ny) / ky + 1e-6, i = Y * W + X; let a = bs / px + 0.5; const thin = Math.min(1, (bw * 2) / px); if (a <= 0) { if (O > 0 && -bs < O * 2) { const k = 1 - 0.5 * Math.exp(-((bs / O) ** 2)) * al; SB.r[i] *= k; SB.g[i] *= k; SB.b[i] *= k; SB.rm[i] *= k; } continue; }
    if (a > 1) a = 1; const w = Math.min(1, d / Math.max(0.3, bw)); lay(i, a * al * (0.25 + 0.75 * thin), ink[0], ink[1], ink[2], nx * w * w, ny * w * w, ink[3] * Math.exp(-((Math.max(0, bs) / 1.1) ** 2))); } }
}
// done: keep the cells that hold something, and where each point should look for the light that falls on it. sink: how deep it is in grass
function lift(A, sp, sink) {
  const { W, H } = SB, n = W * H; if (!sp.a || sp.a.length < n) { for (const f of ["a", "r", "g", "b", "nx", "ny", "rm"]) sp[f] = new Float32Array(n); sp.off = new Int16Array(n); sp.cells = new Int32Array(n >> 2); }
  if (sink) { const S = sink * SB.size * SB.ky; for (let Y = Math.max(0, Math.floor(SB.oy - S)); Y < H; Y++) for (let X = 0; X < W; X++) { const h = (SB.oy - Y) / S, k = clamp(h * 1.6 - 1.1 * samp(SB.tx, X * 2.6 + 11, 5 + Y * 0.12) + 0.25), i = Y * W + X; if (k < 1) for (const f of ["a", "r", "g", "b", "nx", "ny", "rm"]) SB[f][i] *= k; } }
  for (let i = 0; i < n; i++) { const a = SB.a[i]; if (SB.rm[i] < 0.02) continue; const x = i % W + Math.round((SB.nx[i] / a) * 4.5), y = ((i / W) | 0) + Math.round((SB.ny[i] / a) * 3), o = x < 0 || y < 0 || x >= W || y >= H ? 0 : SB.a[y * W + x]; SB.rm[i] *= 1 - 0.86 * Math.min(1, o * 1.2); } // only the outer edge takes a rim of light
  let m = 0; for (let r = 0; r < H >> 1; r++) for (let c = 0; c < W >> 1; c++) { const p = 2 * r * W + 2 * c; if (Math.max(SB.a[p], SB.a[p + 1], SB.a[p + W], SB.a[p + W + 1]) > 0.02) sp.cells[m++] = r * (W >> 1) + c; }
  sp.m = m; sp.W = W; sp.H = H; sp.c0 = SB.c0; sp.r0 = SB.r0; sp.ox = SB.ox; sp.oy = SB.oy; sp.kx = SB.kx; sp.ky = SB.ky; for (const f of ["a", "r", "g", "b", "nx", "ny", "rm"]) sp[f].set(SB[f].subarray(0, n));
  for (let i = 0; i < n; i++) { const a = sp.a[i]; sp.off[i] = a > 0.01 ? Math.round((sp.ny[i] / a) * 3.2) * A.LW + Math.round((sp.nx[i] / a) * 3.2) : 0; }
}
const QC = new Float32Array(12); // four points, three colours
const SPLIT = [3, 5, 1, 2, 4, 8, 6];
function encode(g, i) { // the two colours and the block that say those four points best
  let lo0 = 999, hi0 = 0, lo1 = 999, hi1 = 0; for (let s = 0; s < 12; s += 3) { const x = QC[s] + QC[s + 2], y = QC[s + 1]; if (x < lo0) lo0 = x; if (x > hi0) hi0 = x; if (y < lo1) lo1 = y; if (y > hi1) hi1 = y; }
  let best = 1e12, bm = 0; if (hi0 - lo0 > 7 || hi1 - lo1 > 4) for (let e = 0; e < 7; e++) { const m = SPLIT[e]; let v = 0; for (let k = 0; k < 3; k++) { let a = 0, na = 0, b = 0, nb = 0, q = 0; for (let s = 0; s < 4; s++) { const z = QC[s * 3 + k]; q += z * z; if ((m >> s) & 1) { a += z; na++; } else { b += z; nb++; } } v += q - (a * a) / na - (b * b) / nb; } if (v < best - 0.5) { best = v; bm = m; } }
  let fr = 0, fgg = 0, fb = 0, nf = 0, br = 0, bgg = 0, bb = 0, nb = 0; for (let s = 0; s < 4; s++) { const o = s * 3; if ((bm >> s) & 1) { fr += QC[o]; fgg += QC[o + 1]; fb += QC[o + 2]; nf++; } else { br += QC[o]; bgg += QC[o + 1]; bb += QC[o + 2]; nb++; } }
  g.bg[i] = (BLACK | (Math.min(255, br / nb) << 16) | (Math.min(255, bgg / nb) << 8) | Math.min(255, bb / nb)) >>> 0; if (nf) { g.chars[i] = QUAD[bm]; g.fg[i] = (Math.min(255, fr / nf) << 16) | (Math.min(255, fgg / nf) << 8) | Math.min(255, fb / nf); } else g.chars[i] = 32;
}
// put it in the picture. al: how much of it is there, mist: how much air is in front, own: a small light of its own close by (x, y in u, how strong)
function show(g, A, sp, al, mist, front, rim, own, ex, ey, er) {
  const { C, R, lg, LW } = A, { W, a, r, b, rm, nx, ny, off, cells, m } = sp, sg = sp.g, am = A.amb, di = A.dir, hz = A.hz, mask = g.mask, bg = g.bg, fg = g.fg, chars = g.chars, w2 = W >> 1, lm = LW * A.LH, q = 1 - mist, X0 = sp.ox, Y0 = sp.oy, ikx = 1 / sp.kx, iky = 1 / sp.ky, ir = 1 / (er * er || 1);
  let gx = 0, gy = 0; { const c = clamp((sp.c0 + (w2 >> 1)) >> 2, 14, LW - 15), y = clamp((sp.r0 + (sp.H >> 2)) >> 1, 12, A.LH - 13), S = (dx, dy) => { let v = 0; for (let e = -1; e < 2; e++) for (let z = -1; z < 2; z++) v += lg[(y + dy + e * 4) * LW + c + dx + z * 4]; return v; }, l = S(-9, -1), r = S(9, -1), u = S(0, -7), d = S(0, 7), t = l + r + u + d + 60; gx = ((r - l) / t) * 3.2; gy = ((d - u) / t) * 2 - 0.42; const k = Math.hypot(gx, gy); if (k > 1) { gx /= k; gy /= k; } } sp.gx = sp.gx === undefined ? gx : sp.gx + (gx - sp.gx) * 0.25; sp.gy = sp.gy === undefined ? gy : sp.gy + (gy - sp.gy) * 0.25; gx = sp.gx; gy = sp.gy; // which side the light is on
  for (let e = 0; e < m; e++) { const z = cells[e], rr = (z / w2) | 0, cc = z - rr * w2, c = cc + sp.c0, y = rr + sp.r0; if (c < 0 || y < 0 || c >= C || y >= R) continue; const i = y * C + c; if (!mask[i]) continue;
    const two = chars[i] >= 0x2580 && chars[i] <= 0x259f, B = bg[i], Tt = two ? fg[i] : B, j = (y >> 1) * LW + (c >> 2), l0 = lg[j];
    for (let s = 0; s < 4; s++) { const p = (2 * rr + (s >> 1)) * W + 2 * cc + (s & 1), o = s < 2 ? Tt : B, k = a[p] * al, h = 1 - k, t = s * 3; let x0 = (o >> 16) & 255, y0 = (o >> 8) & 255, z0 = o & 255; if (k > 0.01) {
      let jj = j + off[p]; if (jj < 0 || jj >= lm) jj = j; const ld = lg[jj], ax = nx[p], ay = ny[p], n1 = Math.abs(ax) + Math.abs(ay), f = l0 * front * 0.0026 + ld * n1 * 0.0034 * (0.3 + Math.max(0, ax * gx + ay * gy)), up = Math.max(0, -ay * 0.75 - ax * A.side * 0.55), sd = Math.max(0, 0.12 + 1.05 * (ax * gx + ay * gy)), rl = rm[p] * rim * ld * 0.0125 * sd, rs = rm[p] * (0.1 + up);
      let u = r[p] * (am[0] + f) + 205 * rl + di[0] * rs * 0.42, v = sg[p] * (am[1] + f * 0.98) + 212 * rl + di[1] * rs * 0.42, w = b[p] * (am[2] + f * 0.45) + 96 * rl + di[2] * rs * 0.42;
      if (own > 0) { const dx = ex - (2 * cc + (s & 1) + 0.5 - X0) * ikx, dy = ey - (2 * rr + (s >> 1) + 0.5 - Y0) * iky, d2 = dx * dx + dy * dy, fd = d2 * ir; if (fd < 5) { const d = Math.sqrt(d2) + 0.01, fa = Math.max(0, 0.22 + (0.95 * (ax * dx + ay * dy)) / d) * own * Math.exp(-fd * 0.9); u += (r[p] * 1.5 + 34 * a[p]) * fa; v += (sg[p] * 1.5 + 34 * a[p]) * fa * 0.98; w += (b[p] * 1.2 + 10 * a[p]) * fa * 0.5; } }
      if (mist) { const g1 = a[p]; u = u * q + (hz[0] + l0 * 0.3) * mist * g1; v = v * q + (hz[1] + l0 * 0.34) * mist * g1; w = w * q + (hz[2] + l0 * 0.14) * mist * g1; } x0 = x0 * h + u * al; y0 = y0 * h + v * al; z0 = z0 * h + w * al; }
      QC[t] = x0; QC[t + 1] = y0; QC[t + 2] = z0; }
    encode(g, i); }
}
const lerpP = (p, q, t, o) => { o.length = p.length; for (let k = 0; k < p.length; k++) o[k] = p[k] + (q[k] - p[k]) * t; return o; };

// ink: colour, how brightly an edge of it catches the light
const INK = { hair: [58, 44, 38, 1], hair2: [84, 64, 52, 0.7], hair3: [34, 26, 24, 0], stray: [104, 78, 58, 1], skin: [176, 132, 108, 0.8], skin2: [112, 84, 72, 0.4], shirt: [84, 82, 80, 1], shirt2: [60, 59, 60, 0.4], fold: [38, 38, 42, 0.05], lit: [108, 106, 102, 0.2], cloth: [44, 46, 52, 0.9], cloth2: [30, 32, 38, 0.4], dog: [84, 66, 50, 1], dog2: [62, 48, 38, 0.8], dog3: [30, 23, 20, 0], doge: [50, 37, 30, 0.9], dogl: [122, 98, 74, 0.8], deer: [66, 52, 40, 0.9], deer2: [46, 37, 31, 0.5], pale: [96, 84, 70, 0.9], horn: [78, 68, 54, 1], owl: [50, 43, 38, 1], owl2: [78, 68, 57, 0.4], owl3: [28, 24, 23, 0.2], eye: [190, 138, 56, 0] };

// the child, 1 high sitting, seen from behind and a little to one side: one arm on a knee (or held out, palm up), leaning back on
// the other hand, looking up at them. up: how far the head is tipped, arm: 0 on the knee, 1 held out, w: the wind in the hair
const BZ = [0.86, 0.83], CHILD = { hx: -0.452 * BZ[0], hy: 0.642 * BZ[1] };
const LEG = [-0.02, 0.2, -0.13, 0.285, -0.225, 0.372, -0.283, 0.392, -0.326, 0.372, -0.342, 0.31, -0.348, 0.2, -0.372, 0.09, -0.392, 0.03, -0.345, 0.0, -0.302, 0.03, -0.285, 0.12, -0.262, 0.215, -0.2, 0.15, -0.12, 0.03, 0.02, -0.02];
const FOOT = [-0.33, 0.07, -0.385, 0.075, -0.435, 0.045, -0.478, 0.022, -0.472, -0.005, -0.4, -0.015, -0.325, -0.01];
const TORSO = [0.0, 0.69, -0.055, 0.665, -0.098, 0.62, -0.112, 0.54, -0.104, 0.44, -0.098, 0.34, -0.118, 0.22, -0.13, 0.12, -0.11, 0.05, 0.0, 0.02, 0.12, 0.02, 0.2, 0.05, 0.212, 0.14, 0.188, 0.25, 0.17, 0.35, 0.176, 0.45, 0.2, 0.54, 0.226, 0.61, 0.196, 0.662, 0.13, 0.69, 0.065, 0.705];
const HEAD = [-0.066, 0.948, -0.034, 0.988, 0.018, 1.008, 0.076, 1.0, 0.128, 0.962, 0.158, 0.9, 0.163, 0.83, 0.16, 0.77, 0.168, 0.722, 0.146, 0.712, 0.128, 0.69, 0.1, 0.702, 0.07, 0.684, 0.044, 0.7, 0.012, 0.69, -0.012, 0.716, -0.03, 0.752, -0.046, 0.79, -0.056, 0.84, -0.066, 0.9];
const FACE = [-0.07, 0.945, -0.094, 0.9, -0.1, 0.858, -0.104, 0.826, -0.095, 0.792, -0.068, 0.764, -0.03, 0.756, 0.02, 0.76, 0.03, 0.85, 0.0, 0.93];
const ARM = [[-0.062, 0.602, 0.058, -0.135, 0.505, 0.05, -0.2, 0.44, 0.043], [-0.062, 0.606, 0.058, -0.15, 0.52, 0.05, -0.228, 0.485, 0.043]], FORE = [[-0.19, 0.45, 0.032, -0.265, 0.425, 0.028, -0.335, 0.408, 0.02], [-0.215, 0.492, 0.032, -0.31, 0.532, 0.028, -0.395, 0.588, 0.019]];
const HANDP = [[-0.325, 0.432, -0.362, 0.424, -0.4, 0.396, -0.426, 0.352, -0.428, 0.322, -0.412, 0.326, -0.396, 0.352, -0.372, 0.374, -0.336, 0.386], [-0.386, 0.606, -0.418, 0.618, -0.45, 0.632, -0.492, 0.662, -0.503, 0.65, -0.482, 0.618, -0.448, 0.59, -0.41, 0.568, -0.38, 0.57]];
const TA = [], TB2 = [], TC = [];
function child(arm, br) {
  const I = INK, b = br * 0.004; fit(BZ[0], BZ[1]);
  turn(0, 0, 0, 0.062, 0.035); piece(LEG, I.cloth2, 0.06); turn(0, 0, 0); // the far leg
  piece([-0.14, -0.02, -0.13, 0.12, 0.0, 0.17, 0.15, 0.16, 0.222, 0.08, 0.215, -0.03, 0.0, -0.04], I.cloth, 0.08); // sitting
  piece(FOOT, I.skin2, 0.03, 0.02); piece(LEG, I.cloth, 0.07, 0.03); stroke([-0.25, 0.225, 0.003, -0.262, 0.28, 0.006, -0.3, 0.33, 0.002], I.cloth2, 0.6); stroke([-0.335, 0.1, 0.002, -0.31, 0.12, 0.006, -0.292, 0.12, 0.003], I.cloth2, 0.6);
  stroke([0.045, 0.66, 0.046, 0.034, 0.72, 0.036, 0.01, 0.82, 0.04], I.skin2, 1); // neck
  // the arm behind, straight down into the grass
  stroke([0.275, 0.33, 0.034, 0.306, 0.2, 0.029, 0.328, 0.07, 0.022, 0.335, 0.02, 0.022], I.skin2, 1); piece([0.312, 0.055, 0.345, 0.055, 0.385, 0.018, 0.4, -0.01, 0.33, -0.02, 0.3, 0.01], I.skin2, 0.03);
  piece([0.17, 0.675 + b, 0.222, 0.64 + b, 0.256, 0.56, 0.286, 0.45, 0.318, 0.325, 0.3, 0.3, 0.262, 0.292, 0.232, 0.31, 0.216, 0.42, 0.18, 0.52, 0.15, 0.6], I.shirt, 0.06); stroke([0.236, 0.335, 0.003, 0.266, 0.32, 0.007, 0.306, 0.332, 0.003], I.fold, 0.7); stroke([0.222, 0.47, 0.002, 0.25, 0.47, 0.006, 0.272, 0.5, 0.002], I.fold, 0.5); stroke([0.214, 0.5, 0.002, 0.242, 0.52, 0.005, 0.258, 0.55, 0.001], I.lit, 0.3);
  { const t = TORSO, q = TA; q.length = t.length; for (let k = 0; k < t.length; k += 2) { q[k] = t[k] + (t[k + 1] > 0.3 && t[k + 1] < 0.6 ? Math.sign(t[k] - 0.05) * b * 0.8 : 0); q[k + 1] = t[k + 1] + b * smooth(0.2, 0.6, t[k + 1]); } piece(q, I.shirt, 0.1, 0.028); }
  // how the shirt hangs: from the shoulder she leans on, along her back, loose at the waist
  stroke([0.205, 0.6, 0.002, 0.15, 0.545, 0.009, 0.075, 0.51, 0.002], I.fold, 0.55); stroke([0.2, 0.56, 0.002, 0.155, 0.48, 0.01, 0.105, 0.4, 0.002], I.fold, 0.5); stroke([0.182, 0.585, 0.001, 0.13, 0.53, 0.006, 0.07, 0.5, 0.001], I.lit, 0.35);
  stroke([0.055, 0.6, 0.004, 0.05, 0.45, 0.012, 0.035, 0.28, 0.005], I.shirt2, 0.45); stroke([0.175, 0.32, 0.002, 0.11, 0.265, 0.01, 0.03, 0.25, 0.002], I.fold, 0.6); stroke([0.19, 0.24, 0.002, 0.12, 0.185, 0.011, 0.0, 0.165, 0.002], I.fold, 0.6); stroke([0.18, 0.285, 0.001, 0.115, 0.232, 0.007, 0.02, 0.215, 0.001], I.lit, 0.32); stroke([-0.105, 0.3, 0.002, -0.06, 0.235, 0.009, 0.01, 0.2, 0.002], I.fold, 0.5); stroke([-0.09, 0.5, 0.002, -0.05, 0.47, 0.008, -0.03, 0.4, 0.002], I.fold, 0.4); stroke([-0.12, 0.09, 0.004, 0.04, 0.062, 0.008, 0.2, 0.085, 0.004], I.fold, 0.7);
  // the arm in front
  const fp = lerpP(FORE[0], FORE[1], arm, TB2); stroke(fp, I.skin, 1, 0.02); piece(lerpP(HANDP[0], HANDP[1], arm, TC), I.skin, 0.02); if (arm > 0.5) { const k = smooth(0.5, 1, arm); stroke([-0.42, 0.604, 0.012, -0.445, 0.64, 0.009, -0.452, 0.668, 0.005], I.skin, k); stroke([-0.44, 0.61, 0.002, -0.47, 0.63, 0.004, -0.49, 0.652, 0.002], I.skin2, 0.5 * k); } else stroke([-0.37, 0.4, 0.001, -0.4, 0.372, 0.004, -0.416, 0.335, 0.001], I.skin2, 0.5 * (1 - 2 * arm));
  stroke(lerpP(ARM[0], ARM[1], arm, TB2), I.shirt, 1, 0.024); { const x = mixv(-0.2, -0.228, arm), y = mixv(0.44, 0.485, arm); stroke([x + 0.012, y + 0.05, 0.003, x - 0.004, y, 0.008, x + 0.004, y - 0.044, 0.003], I.fold, 0.6); } stroke([-0.09, 0.56, 0.002, -0.12, 0.515, 0.008, -0.13, 0.46, 0.002], I.fold, 0.45);
  fit(1, 1);
}
function head(up, b, wind, T) { // the head, on its neck: a cheek, and hair with the wind in it
  const I = INK, Z = [1.06, 1.02]; b *= 0.004; fit(Z[0], Z[1], 0.03 - 0.035 * Z[0], 0.578 - 0.7 * Z[1]); RX = 0;
  turn(0.03, 0.578, -up, 0, b); piece(FACE, I.skin, 0.05); const s1 = wind * (0.5 + 0.5 * sn(T * 0.9 + 60)), s2 = wind * sn(T * 1.7 + 60);
  { const t = HEAD, q = TA; q.length = t.length; for (let k = 0; k < t.length; k += 2) { const lo = smooth(0.8, 0.69, t[k + 1]); q[k] = t[k] + lo * (0.012 * s1 + 0.006 * sn(k * 1.3 + T * 1.6 + 60) * wind); q[k + 1] = t[k + 1]; } piece(q, I.hair, 0.085, 0.022, 1, 0.12); }
  for (const p of STRAND) { const d = p[9] ? I.hair3 : I.hair2, k = 0.012 * s1; stroke([p[0], p[1], 0.002, p[2], p[3], p[4], p[5] + k, p[6], p[4] * 0.8, p[7] + k * 1.6, p[8], 0.001], d, p[9] ? 0.5 : 0.42); }
  const x = 0.02 * s1 + 0.008 * s2; stroke([0.14, 0.95, 0.0051, 0.178, 0.93, 0.0051, 0.21 + x * 1.5, 0.885, 0.0026], I.stray, 0.75); stroke([0.15, 0.76, 0.0068, 0.182 + x * 0.6, 0.71, 0.0051, 0.225 + x * 2, 0.675, 0.0017], I.stray, 0.8); stroke([0.158, 0.85, 0.0051, 0.184 + x * 0.5, 0.8, 0.0043, 0.206 + x * 1.8, 0.745, 0.0017], I.stray, 0.6); stroke([0.1, 0.71, 0.0068, 0.108 + x * 0.5, 0.675, 0.0051, 0.14 + x * 1.8, 0.63, 0.0017], I.stray, 0.7); stroke([0.02, 1.0, 0.0051, 0.055, 1.026, 0.0043, 0.115 + x, 1.035, 0.0017], I.stray, 0.75); stroke([-0.055, 0.96, 0.0051, -0.082, 0.948, 0.0043, -0.1 - x * 0.3, 0.915, 0.0017], I.stray, 0.7); stroke([0.03, 0.71, 0.0068, 0.026 + x * 0.6, 0.675, 0.0051, 0.038 + x * 1.3, 0.645, 0.0017], I.stray, 0.65); // and the loose ones
  turn(0, 0, 0); fit(1, 1);
}
const STRAND = [[0.03, 0.985, -0.022, 0.93, 0.006, -0.036, 0.87, -0.034, 0.8, 0], [0.04, 0.985, -0.002, 0.91, 0.007, -0.01, 0.81, -0.006, 0.73, 1], [0.045, 0.985, 0.035, 0.9, 0.007, 0.03, 0.8, 0.036, 0.715, 0], [0.05, 0.985, 0.072, 0.9, 0.007, 0.074, 0.8, 0.066, 0.71, 1], [0.055, 0.985, 0.106, 0.9, 0.007, 0.112, 0.8, 0.104, 0.72, 0], [0.06, 0.985, 0.134, 0.9, 0.006, 0.142, 0.81, 0.15, 0.74, 1]];

// an old dog, asleep in the grass against her hand, 1 long. up: 1 when it lifts its head to look
// lying down, one long line from the back of the neck to the rump, legs folded under, tail brought round to its feet, chin on a paw
function dog(up, br, ear) {
  const I = INK, b = br * 0.011, t = DT, B = DBK; for (let k = 0; k < B.length; k += 2) { t[k] = B[k]; t[k + 1] = B[k + 1] + (B[k + 1] > 0.2 ? b * smooth(-0.2, 0.06, B[k]) * smooth(0.42, 0.14, B[k]) : 0); } t.length = B.length;
  piece(t, I.dog, 0.2, 0, 1, 0.16);
  // the shoulder, and the folded foreleg with its elbow; the ribs going in at the flank; the thigh, and the hind foot under it
  stroke([-0.13, 0.27, 0.003, -0.055, 0.2, 0.012, -0.05, 0.12, 0.012, -0.1, 0.07, 0.005], I.dog3, 0.6);
  stroke([0.13, 0.03, 0.005, 0.105, 0.11, 0.012, 0.15, 0.185, 0.011, 0.235, 0.215, 0.003], I.dog3, 0.7);
  stroke([0.03, 0.26 + b, 0.002, 0.015, 0.19, 0.005, 0.03, 0.12, 0.002], I.dog3, 0.22); stroke([0.08, 0.255 + b, 0.002, 0.07, 0.19, 0.005, 0.075, 0.14, 0.002], I.dog3, 0.22);
  stroke([0.2, 0.035, 0.03, 0.08, 0.02, 0.028, -0.02, 0.014, 0.024], I.dog, 1, 0.012); // hind foot
  stroke([0.43, 0.15, 0.024, 0.505, 0.115, 0.036, 0.535, 0.055, 0.042, 0.47, 0.02, 0.044, 0.35, 0.028, 0.042, 0.24, 0.045, 0.034, 0.16, 0.075, 0.012], I.dog, 1, 0.02); stroke([0.27, 0.046, 0.02, 0.21, 0.06, 0.02, 0.165, 0.074, 0.008], I.dogl, 0.6); // tail
  stroke([-0.08, 0.06, 0.042, -0.2, 0.035, 0.036, -0.36, 0.018, 0.028, -0.5, 0.014, 0.027], I.dog, 1, 0.012); // foreleg
  const mx = 0.05 * up, my = 0.185 * up, a = -0.12 * up; if (up > 0.02) piece([-0.33, 0.1, -0.355 + mx, 0.14 + my * 0.85, -0.29 + mx, 0.24 + my * 0.75, -0.2 + mx * 0.5, 0.29 + my * 0.32, -0.1, 0.285, -0.14, 0.12], I.dog, 0.1, 0, Math.min(1, up * 4), 0.16); // neck
  turn(-0.27, 0.15, a, mx, my); fit(1.1, 1.14, 0.03, -0.004); piece(DHD, I.dog, 0.07, 0.014, 1, 0.14);
  stroke([-0.35, 0.075, 0.002, -0.44, 0.062, 0.006, -0.545, 0.068, 0.002], I.dog3, 0.6); // the line of the mouth
  { const e = ear * 0.03; piece([-0.262, 0.232, -0.315, 0.238, -0.35, 0.205, -0.362 - e * 0.5, 0.15, -0.352 - e, 0.082 + e, -0.322 - e, 0.052 + e, -0.288 - e, 0.088 + e, -0.262, 0.15, -0.245, 0.2], I.doge, 0.035, 0.014, 1, 0.1); stroke([-0.318, 0.232, 0.002, -0.352, 0.2, 0.005, -0.362 - e * 0.5, 0.15, 0.006, -0.352 - e, 0.085 + e, 0.005, -0.324 - e, 0.056 + e, 0.002], I.dogl, 0.55); } // a hanging ear
  stroke([-0.556, 0.112, 0.011, -0.57, 0.1, 0.014], I.dog3, 1); stroke([-0.43, 0.148, 0.002, -0.412, 0.14, 0.006, -0.392, 0.146, 0.002], I.dog3, 0.85 - 0.3 * up); fit(1, 1); turn(0, 0, 0);
}
const DT = [], DBK = [-0.3, 0.0, -0.33, 0.1, -0.29, 0.2, -0.2, 0.275, -0.1, 0.32, 0.02, 0.314, 0.14, 0.306, 0.26, 0.32, 0.35, 0.292, 0.425, 0.215, 0.455, 0.12, 0.44, 0.02, 0.36, -0.02, 0.0, -0.025];
const DHD = [-0.22, 0.12, -0.225, 0.2, -0.275, 0.24, -0.345, 0.236, -0.395, 0.205, -0.43, 0.168, -0.5, 0.145, -0.555, 0.13, -0.58, 0.1, -0.565, 0.062, -0.51, 0.045, -0.42, 0.04, -0.33, 0.035, -0.26, 0.055];

// a young deer, 1 to the shoulder, coming out of the mist. walk: how far through its stride, go: how much it is walking, hd: 0 head down to graze, 1 up
function leg(jx, jy, l1, l2, fx, fy, bend, r0, r1, r2, ink) { let dx = fx - jx, dy = fy - jy, d = Math.hypot(dx, dy); const m = (l1 + l2) * 0.999; if (d > m) { dx *= m / d; dy *= m / d; d = m; } const a = Math.acos(clamp((l1 * l1 + d * d - l2 * l2) / (2 * l1 * d), -1, 1)), t = Math.atan2(dy, dx) + bend * a, kx = jx + Math.cos(t) * l1, ky = jy + Math.sin(t) * l1; stroke([jx, jy, r0, mixv(jx, kx, 0.5), mixv(jy, ky, 0.5), mixv(r0, r1, 0.62), kx, ky, r1, mixv(kx, jx + dx, 0.3), mixv(ky, jy + dy, 0.3), r2, jx + dx, jy + dy, r2 * 0.9], ink); }
const DB = [[-0.33, 0.62, -0.37, 0.76, -0.41, 0.9, -0.47, 1.06, -0.52, 1.17, -0.46, 1.24, -0.39, 1.16, -0.33, 1.03, -0.22, 0.965, -0.02, 0.925, 0.18, 0.94, 0.34, 0.95, 0.45, 0.87, 0.48, 0.74, 0.41, 0.6, 0.24, 0.585, 0.02, 0.53, -0.18, 0.51], [-0.34, 0.6, -0.42, 0.62, -0.52, 0.52, -0.64, 0.37, -0.735, 0.255, -0.775, 0.31, -0.72, 0.46, -0.58, 0.68, -0.32, 0.905, -0.04, 0.92, 0.18, 0.94, 0.34, 0.95, 0.45, 0.87, 0.48, 0.74, 0.41, 0.6, 0.24, 0.585, 0.02, 0.53, -0.18, 0.51]];
function deer(walk, go, hd, ear) {
  const I = INK, foot = (p) => { p -= Math.floor(p); return p < 0.62 ? [mixv(-0.18, 0.18, p / 0.62) * go, 0] : [mixv(0.18, -0.18, smooth(0.62, 1, p)) * go, 0.12 * go * Math.sin(((p - 0.62) / 0.38) * Math.PI)]; }, b = 0.01 * go * Math.sin(walk * TAU * 2); turn(0, 0, 0);
  let f = foot(walk + 0.5); leg(-0.25, 0.6 + b, 0.3, 0.34, -0.22 + f[0], f[1], -1, 0.06, 0.024, 0.015, I.deer2); f = foot(walk + 0.75); leg(0.38, 0.68 + b, 0.34, 0.42, 0.4 + f[0], f[1], 1, 0.09, 0.028, 0.015, I.deer2);
  turn(0, 0, 0, 0, b); piece(lerpP(DB[1], DB[0], hd, TA), I.deer, 0.17, 0, 1, 0.08); stroke([0.46, 0.86, 0.02, 0.505, 0.78, 0.022, 0.5, 0.7, 0.008], I.pale, 0.9); turn(0, 0, 0);
  f = foot(walk); leg(-0.27, 0.6 + b, 0.3, 0.33, -0.29 + f[0], f[1], -1, 0.07, 0.026, 0.016, I.deer); f = foot(walk + 0.25); leg(0.37, 0.7 + b, 0.35, 0.42, 0.37 + f[0], f[1], 1, 0.11, 0.03, 0.016, I.deer);
  const jx = mixv(-0.735, -0.475, hd), jy = mixv(0.31, 1.19, hd) + b; turn(0, 0, mixv(1.0, 0.1, hd), jx, jy);
  piece([0.02, 0.06, 0.07, 0.09, 0.125, 0.15, 0.155, 0.215 - 0.05 * ear, 0.11, 0.2 - 0.05 * ear, 0.05, 0.15, 0.005, 0.09], I.deer2, 0.03); stroke([-0.01, 0.07, 0.011, 0.045, 0.17, 0.009, 0.05, 0.28, 0.005], I.horn, 0.9); stroke([0.043, 0.17, 0.008, -0.03, 0.23, 0.003], I.horn, 0.85); stroke([-0.035, 0.07, 0.009, -0.015, 0.18, 0.007, -0.035, 0.27, 0.004], I.horn, 0.7);
  piece([0.05, 0.045, 0.0, 0.072, -0.06, 0.066, -0.13, 0.024, -0.215, -0.008, -0.25, -0.03, -0.243, -0.058, -0.17, -0.062, -0.08, -0.07, 0.03, -0.06], I.deer, 0.04); piece([-0.02, 0.06, -0.045, 0.1, -0.03, 0.165, 0.01, 0.22 - 0.03 * ear, 0.035, 0.16, 0.02, 0.08], I.deer, 0.03); stroke([-0.235, -0.028, 0.012, -0.248, -0.036, 0.011], I.owl3, 0.8);
  turn(0, 0, 0);
}
// an owl, 1 high, on the limb. look: which way its head is turned, lid: 1 when it blinks
function owl(look, lid) {
  const I = INK, l = look; piece([-0.08, 0.1, -0.075, -0.16, -0.02, -0.25, 0.05, -0.24, 0.085, -0.12, 0.1, 0.1], I.owl3, 0.05);
  piece([-0.09, -0.02, -0.19, 0.1, -0.255, 0.3, -0.262, 0.5, -0.215, 0.68, -0.1, 0.75, 0.1, 0.75, 0.215, 0.68, 0.262, 0.5, 0.25, 0.28, 0.19, 0.08, 0.09, -0.03], I.owl, 0.16, 0, 1, 0.18);
  for (let k = 0; k < 7; k++) { const x = -0.12 + 0.04 * k, y = 0.5 + 0.05 * ((k * 3) % 4); stroke([x, y, 0.006, x + 0.004, y - 0.1, 0.012, x, y - 0.17, 0.004], I.owl2, 0.4); stroke([x + 0.018, y - 0.16, 0.005, x + 0.016, y - 0.25, 0.009, x + 0.012, y - 0.3, 0.003], I.owl2, 0.32); }
  stroke([-0.2, 0.62, 0.01, -0.19, 0.38, 0.02, -0.11, 0.1, 0.006], I.owl3, 0.6); stroke([0.2, 0.62, 0.01, 0.19, 0.38, 0.02, 0.11, 0.1, 0.006], I.owl3, 0.6); // wings folded
  const h = 0.02 * l; turn(0, 0.7, -0.06 * l, h, 0); piece([-0.15, 0.6, -0.225, 0.7, -0.232, 0.82, -0.215, 0.92, -0.232, 1.04, -0.15, 0.975, -0.05, 0.955, 0.05, 0.955, 0.15, 0.975, 0.232, 1.04, 0.215, 0.92, 0.232, 0.82, 0.225, 0.7, 0.15, 0.6, 0.0, 0.57], I.owl, 0.1, 0.03, 1, 0.14);
  const s = 0.055 * l; for (const q of [-1, 1]) { const k = 1 - 0.3 * Math.max(0, l * q); piece([q * 0.01 + s, 0.86, q * 0.09 * k + s, 0.9, q * 0.165 * k + s, 0.86, q * 0.175 * k + s, 0.76, q * 0.11 * k + s, 0.68, q * 0.015 + s, 0.71], I.owl2, 0.06, 0, 0.55); stroke([q * 0.012 + s, 0.86, 0.012, q * 0.08 * k + s, 0.905, 0.014, q * 0.18 * k + s, 0.95, 0.005], I.owl3, 0.55); const e = 1 - lid; if (e > 0.05) { stroke([q * 0.09 * k + s * 1.15, 0.812, 0.036 * (0.4 + 0.6 * e), q * 0.092 * k + s * 1.15, 0.812, 0.036 * (0.4 + 0.6 * e)], I.owl3, 1); stroke([q * 0.09 * k + s * 1.2, 0.812, 0.024 * (0.4 + 0.6 * e), q * 0.092 * k + s * 1.2, 0.812, 0.024 * (0.4 + 0.6 * e)], I.eye, 0.9); } }
  stroke([s, 0.77, 0.014, s, 0.725, 0.004], I.owl3, 0.9); turn(0, 0, 0);
}

function build(g, old) {
  const C = g.cols, R = g.rows, n = C * R, cw = g.cw, ch = g.ch, M = g.anchor || g.main;
  const mh = (M.r1 - M.r0 + 1) * ch, S = mh / 364, A = { C, R, n, cw, ch, S, mx: M.c0 * cw, my: M.r0 * ch, cx: 560, cy: 302, size: 124 };
  A.jx = A.cx - 88; A.jy = A.cy + 7; A.dx = A.cx + 92; A.side = 1; // the jar, open, beside her
  paintWorld(g, A); resolve(g, A); const F = A.F;
  A.LW = (C >> 2) + 3; A.LH = (R >> 1) + 3; A.lg = new Float32Array(A.LW * A.LH); A.line = new Float32Array(A.LW); A.W2 = (A.LW >> 1) + 3; A.H2 = (A.LH >> 1) + 3; A.l2 = new Float32Array(A.W2 * A.H2); A.Lat = (c, r) => A.lg[(r >> 1) * A.LW + (c >> 2)];
  A.cb = new Uint32Array(n); A.cf = new Uint32Array(n); A.code = -1; A.todo = 0; A.BW = Math.ceil(C / 4); A.kind = new Uint8Array(A.BW * R); for (let r = 0; r < R; r++) for (let c = 0; c < C; c++) { const i = r * C + c, b = r * A.BW + (c >> 2), sv = A.vis[2 * i - c] / 255; let w = A.rb[i]; if (sv > 0.2) { const kn = 1 - smooth(0.2, 0.6, sv) * (1 - smooth(9, 26, (w >> 16) & 255)); w = A.rb[i] = (Math.round(((w >> 16) & 255) * kn) << 16) | (Math.round(((w >> 8) & 255) * kn) << 8) | Math.round((w & 255) * kn); } const k = A.chr[i] !== 32 ? 2 : ((w >> 16) & 255) > 3 ? 1 : 0; if (k > A.kind[b]) A.kind[b] = k; }
  A.amb = [0, 0, 0]; A.dir = [0, 0, 0]; A.hz = [0, 0, 0]; A.m = [0, 0, 0, 0, 0, 0]; A.mw = [0, 0, 0, 0, 0, 0];
  // stars, only where the sky shows
  const rnd = g.rand(404), TINT = [[190, 208, 255], [225, 230, 255], [255, 244, 226], [255, 214, 170]]; A.star = [];
  for (let k = 0; k < 5200; k++) { const c = (rnd() * C) | 0, r = (rnd() ** 1.15 * F.Y(150) / 2) | 0, m = rnd(), i = 2 * r * C + c; if (i < 0 || i >= C * R * 2 - C || A.vis[i] < 225 || A.vis[i + C] < 225 || A.chr[r * C + c] !== 32) continue; const y = (2 * r - F.oy) / F.ky, x = (c - F.ox) / F.kx, u = (x - GAP - 70) * 0.86 + (y + 260) * 0.51; if (g.hash(k, 61) > 0.34 + 0.66 * Math.exp(-((u / 95) ** 2))) continue; A.star.push([r * C + c, 0.2 + 0.5 * m * m + 0.55 * m ** 16, rnd() * TAU, 0.3 + rnd(), TINT[(rnd() * 4) | 0], smooth(150, -60, y)]); }
  // grass close by, that moves; with a few things growing in it. kind 0 blade, 1 foxtail, 2 daisy, 3 dandelion clock, 4 fern
  const r2 = g.rand(88), GR = [[66, 94, 48], [80, 108, 54], [96, 114, 60], [124, 114, 72], [54, 84, 50]]; A.front = [];
  for (let k = 0; k < 560; k++) { const y = 352 + 225 * r2(), s = y - HORIZ, x = -800 + 1900 * r2(), cl = samp(A.T1, x * 0.3, y * 0.2), nr = Math.abs(x - A.cx - 5) / 120, w = Math.abs(x - creekX(y)) / creekW(y); if (w < 1.02 || (cl < 0.42 && r2() < 0.75)) continue; const q = r2(); let kind = q < 0.85 ? 0 : q < 0.9 ? 1 : q < 0.955 ? 2 : 3, h = s * (0.34 + 0.34 * r2() * (0.5 + cl)); if (kind) h *= 1.12; const mt = A.cy - 8 + 60 * Math.max(0, 1 - nr); if (nr < 1.25 && y - h < mt) h = Math.max(20, y - mt); A.front.push({ x, y, h, l: (r2() - 0.45) * 0.42, st: 0.6 + 0.7 * r2(), wd: s * 0.0125 * (kind ? 0.6 : 1), col: GR[(r2() * 5) | 0], ph: r2() * TAU, kind, sz: Math.min(7.5, s * 0.02) * (0.75 + 0.5 * r2()) }); }
  for (let k = 0; k < 84; k++) { const u = r2() * 2 - 1; A.front.push({ x: (k & 1 ? A.cx - 6 : A.cx + 94) + u * 74, y: A.cy + 3 + 9 * r2() + 6 * Math.abs(u), h: (9 + 20 * r2() * r2()) * (0.7 + 0.7 * Math.abs(u)), l: (r2() - 0.5) * 0.9, st: 0.5, wd: 1.5, col: GR[(r2() * 5) | 0], ph: r2() * TAU, kind: 0, sz: 3 }); } // she sits in it, not on it
  A.front.sort((a, b) => a.y - b.y);
  A.moon = []; for (let y = -30; y <= 30; y++) for (let x = -30; x <= 30; x++) { const d = Math.hypot(x, y) / 30; if (d < 1) A.moon.push(0); }
  // somewhere for the owl to sit: the big level limb on the left
  A.perch = null; { let best = -1e9; const see = (x, y) => { const X = F.X(x) | 0, Y = F.Y(y) | 0; return X < 0 || Y < 0 || X >= C || Y >= 2 * R ? 0 : A.vis[Y * C + X] / 255; }; for (const [x, y, r, st] of A.limbs) { if (st > 0.3 || x < 40 || x > 300 || y > -45 || y < -330) continue; let s = -Math.abs(x - 150) * 0.004 - Math.abs(y + 130) * 0.004 - Math.abs(r - 6) * 0.05; for (let e = 0; e < 12; e++) s += see(x + ((e % 3) - 1) * 9, y - r - 4 - 8 * (e / 3 | 0)) * 0.3; if (s > best) { best = s; A.perch = [x, y - r + 1]; } } }
  A.fr = 0; A.bk = 0; A.q = 0.375; A.np = nightAt(A.q); A.up = 0.1; A.arm = 0; A.hv = 1; A.mt = 0; A.beat = 99; A.moA = 0; A.moH = 0; A.ds = -1; A.dw = 999; A.sync = 0; A.B = 0; A.T0 = 0; A.fall = { t: 25, l: 0 };
  swarm(g, A, old); g._a = A;
  const w = pickNow(g, A); if (w) { A.q = MOMENTS[w]; A.np = nightAt(A.q); A.mom = w; } else A.mom = g.params.moment;
  tale(A.q, A.m); warm(A); g.fg.fill(0);
}
const pickNow = (g) => (MOMENTS[g.params.moment] !== undefined ? g.params.moment : null);
function warm(A) { for (let k = 0; k < 500; k++) listen(A, 0.1, 31 - 50 + k * 0.1, A.m, k < 60 ? 1 : 0); A.hv = A.q > 0.05 && A.q < 0.95 ? 1 : 0; }

// where hers is: 0 in the jar, 0.3 on its rim, 0.6 on the child's hand, 1 in its own place in the meadow
function herPath(A, h, X, Y, o) {
  const hx = A.cx + CHILD.hx * A.size, hy = A.cy - CHILD.hy * A.size, P = [[A.jx, A.jy - 9], [A.jx + 1, A.jy - 20], [A.jx - 2, A.jy - 36], [A.jx + 4, A.jy - 62], [hx - 4, hy - 7], [hx - 40, hy - 34], [X, Y]], u = clamp(h) * 6 / 1, w = u < 0 ? 0 : u, k = Math.min(5, w | 0), t = w - k, p0 = P[Math.max(0, k - 1)], p1 = P[k], p2 = P[k + 1], p3 = P[Math.min(6, k + 2)];
  for (let m = 0; m < 2; m++) o[m] = 0.5 * (2 * p1[m] + (p2[m] - p0[m]) * t + (2 * p0[m] - 5 * p1[m] + 4 * p2[m] - p3[m]) * t * t + (3 * p1[m] - p0[m] - 3 * p2[m] + p3[m]) * t * t * t);
}
const HAND = 4 / 6;
function splat(G, W, H, cx, cy, rx, ry, a) { const X0 = Math.max(0, Math.ceil(cx - rx)), X1 = Math.min(W - 1, cx + rx), Y0 = Math.max(0, Math.ceil(cy - ry)), Y1 = Math.min(H - 1, cy + ry), ix = 1 / (rx * rx), iy = 1 / (ry * ry); for (let r = Y0; r <= Y1; r++) { const v = 1 - (r - cy) * (r - cy) * iy; for (let c = X0, i = r * W + X0; c <= X1; c++, i++) { const d = v - (c - cx) * (c - cx) * ix; if (d > 0) G[i] += a * d * d; } } }

export default {
  name: "Synchrony",
  description: "Fireflies in a meadow at the edge of a wood. Nobody leads; each only watches the few beside it, and slowly the whole field finds one heartbeat. A child has opened a jar and let theirs join.",
  fps: 20,
  cell: { h: 2.7, aspect: 0.55 },
  maxCells: 640000,
  background: "#0b1a2c",
  params: {
    moment: { label: "Moment", type: "select", options: ["whole night", ...Object.keys(MOMENTS)], default: "whole night" },
    stay: { label: "Stay in that moment", type: "toggle", default: true },
    rhythm: { label: "Fireflies", type: "select", options: ["find each other", APART], default: "find each other" },
    night: { label: "Night lasts (min)", type: "range", min: 3, max: 60, step: 1, default: 11 },
    speed: { label: "Speed", type: "range", min: 0.3, max: 2, step: 0.05, default: 1 },
    fireflies: { label: "How many fireflies", type: "range", min: 0.2, max: 1.8, step: 0.05, default: 1 },
    glow: { label: "Their light", type: "range", min: 0.3, max: 1.6, step: 0.05, default: 1 },
    wind: { label: "Wind", type: "range", min: 0, max: 2, step: 0.05, default: 1 },
    child: { label: "Child", type: "toggle", default: true },
    visitors: { label: "Deer and owl", type: "toggle", default: true },
  },
  setup(g) { g._k = g.params.fireflies; build(g, null); },
  paramsChanged(g) { if (g.params.fireflies === g._k) return; g._k = g.params.fireflies; const A = g._a, o = {}; for (const f of ["N", "th", "ph", "ts", "on", "S"]) o[f] = A[f]; swarm(g, A, o); },
  draw(g, t, dt) {
    const A = g._a, P = g.params, { C, R, n, F, LW, LH, lg } = A, bg = g.bg, fg = g.fg, chars = g.chars, mask = g.mask, { ox, oy, kx, ky } = F;
    g.bgUsed = true; const stp = Math.min(0.1, dt) * P.speed, T = g.phase("t", P.speed) + 31; A.fr++;

    // ---- the story
    const pick = pickNow(g); if (A.mom !== P.moment) { A.mom = P.moment; A.beat = 0; A.mt = 0; if (pick) A.q = MOMENTS[pick]; }
    A.beat += stp; A.mt += stp; const held = pick && P.stay; if (!held) A.q = (A.q + stp / (P.night * 60)) % 1; const q = held ? MOMENTS[pick] : A.q;
    tale(q, A.mw); { const k = Math.min(1, stp * (A.beat < 12 ? 1.1 : 0.4)); for (let e = 0; e < 5; e++) A.m[e] += (A.mw[e] - A.m[e]) * k; }
    let want = q < 0.02 || q > 0.955 ? 0 : q < 0.05 ? HAND : 1; if (held && pick === "the first light") { const z = A.mt % 62; want = z < 5 ? 0 : z < 27 ? HAND : z < 48 ? 1 : 0; }
    { const d = want - A.hv; A.hv += Math.sign(d) * Math.min(Math.abs(d), stp * 0.05); }
    // together, or each on its own: dr goes from one to the other in a few seconds, and only what is seen is worked out
    const alone = P.rhythm === APART ? 1 : 0; if (A.dr === undefined) A.dr = alone; else A.dr += clamp(alone - A.dr, -Math.min(0.1, dt) / 3.6, Math.min(0.1, dt) / 3.6); const dr = smooth(0, 1, A.dr), tg = 1 - dr;
    A.mute = alone; if (tg > 0) listen(A, stp, T, A.m, A.beat < 14 ? 1 : 0); const B = A.B, N = A.N; let D = A.d, wind = P.wind;
    if (dr > 0) { const o = D ? D.o : null; if (!D) D = loners(g, A); dtale(q, D.o); if (!o || !A.don) { D.lv.set(D.o); begin(g, A, D); } wind *= 1 - dr * (1 - D.lv[8]); D.slow += stp * 0.35 * dr; drift(g, A, D, stp, T, wind); guest(g, A, D, stp, T); A.B = (tg > 0 ? B * tg : 0) + dr * 0.16 * D.lv[2]; } A.don = dr > 0; const Ts = D ? T - D.slow : T;
    { const w = nightAt(q); let d = (((w - A.np) % 4) + 6) % 4 - 2; A.np = (A.np + Math.sign(d) * Math.min(Math.abs(d), stp * (A.beat < 20 ? 0.3 - 0.18 * dr : 0.05)) + 4) % 4; }
    const k0 = Math.floor(A.np) % 4, k1 = (k0 + 1) % 4, kf = A.np - Math.floor(A.np), K0 = KEYS[k0], K1 = KEYS[k1], night = (w) => (k0 === w ? 1 - kf : 0) + (k1 === w ? kf : 0);
    for (let e = 0; e < 3; e++) { A.amb[e] = mixv(K0.amb[e], K1.amb[e], kf); A.dir[e] = mixv(K0.dir[e], K1.dir[e], kf); A.hz[e] = mixv(K0.haze[e], K1.haze[e], kf); }

    // ---- where everyone is, and the light they give: a coarse sheet of it, laid over the meadow
    const glow = P.glow, { X, Y, E, sz, gy, tier, ph, p1 } = A, hp = this.hp || (this.hp = [0, 0]);
    const G = B, lw = A.lw || (A.lw = [smooth(0.3, 1.1, A.m[3]), smooth(0.06, 0.15, A.m[2]) * (1 - smooth(0.2, 0.8, A.m[3])), smooth(0, 0.25, A.m[1])]), ek = Math.min(1, stp * 0.4); lw[0] += (smooth(0.3, 1.1, A.m[3]) - lw[0]) * ek; lw[1] += (smooth(0.06, 0.15, A.m[2]) * (1 - smooth(0.2, 0.8, A.m[3])) - lw[1]) * ek; lw[2] += (smooth(0, 0.25, A.m[1]) - lw[2]) * ek; const wv = lw[0], pk = lw[1] * tg, lk = tg * glow * (1 - 0.3 * lw[2] - 0.16 * wv - 0.55 * pk); A.pk = pk; // a wave is light in one place; one heartbeat is light everywhere at once
    lg.fill((0.02 + 0.095 * pk + 0.62 * G * glow * (1 - 0.72 * wv - 0.66 * pk)) * tg + (D ? dr * (0.03 + 0.038 * D.lv[2] * glow) : 0));
    const l2 = A.l2, W2 = A.W2, H2 = A.H2; l2.fill(0);
    if (tg > 0) for (let k = 0; k < N; k++) {
      const s = sz[k], f = ph[k], u = f < 0.42 ? f / 0.42 : 1, bk = f < 0.42 ? 1 : 1 - smooth(0.42, 1, f), jx = A.j[k] * 15 * s, x = A.x[k] + (9 * sn(T * 0.21 + p1[k] * 3 + 40) + 5 * sn(T * 0.47 + p1[k] * 7 + 40)) * s, y = A.y[k] + 7 * s * sn(T * 0.29 + p1[k] * 5 + 40);
      X[k] = x + jx * u * bk; Y[k] = y + 14 * s * bk * (0.42 * Math.sin(Math.min(1, u * 1.7) * Math.PI) - u * u);
      if (k === A.her) { const h = A.hv; if (h < 1) { herPath(A, h, X[k], Y[k], hp); X[k] = hp[0] + (h > 0.05 ? 2.2 * sn(T * 0.9 + 9) : 1.5 * sn(T * 0.4 + 9)); Y[k] = hp[1] + 1.6 * sn(T * 0.7 + 7); const br = 0.5 + 0.5 * sn(T * 1.9), w = smooth(1, 0.86, h), e = 0.3 + 0.75 * br * br; E[k] = E[k] * (1 - w) + e * w; A.S[k] = A.S[k] * (1 - w) + e * w; } }
      const e = A.S[k] * lk; if (e < 0.01) continue; const px = ox + X[k] * kx, py = oy + Y[k] * ky;
      if (tier[k] === 0) splat(lg, LW, LH, px * 0.25, py * 0.25, 7 * s + 1.6, 7 * s + 1.6, 0.6 * e); else if (s < 0.5) { splat(lg, LW, LH, px * 0.25, (py + (oy + gy[k] * ky - py) * 0.4) * 0.25, 14 * s + 1.5, 9 * s + 1.5, 0.85 * e); } else { splat(l2, W2, H2, px * 0.125, py * 0.125, 4.8 * s + 0.8, 4.8 * s + 0.8, 0.62 * e); splat(l2, W2, H2, px * 0.125, (oy + gy[k] * ky) * 0.125, 8.5 * s + 1, 3.3 * s + 0.8, 0.55 * e); }
    }
    A.hE = E[A.her] * tg; A.hX = X[A.her]; A.hY = Y[A.her];
    if (dr > 0) { const Q = D, h = A.hv, few = 0.7 + 0.3 * smooth(0.05, 0.6, D.lv[2]); if (h < 1) { herPath(A, h, Q.st[0] ? Q.X[0] : A.x[A.her], Q.st[0] ? Q.Y[0] : A.y[A.her], hp); const br = 0.5 + 0.5 * sn(T * 1.9), w = smooth(1, 0.86, h), e = 0.3 + 0.75 * br * br; Q.E[0] = Q.E[0] * (1 - w) + e * w; Q.S[0] = Q.S[0] * (1 - w) + e * w; Q.hx = Q.X[0]; Q.hy = Q.Y[0]; Q.X[0] = hp[0] + (h > 0.05 ? 2.2 * sn(T * 0.9 + 9) : 1.5 * sn(T * 0.4 + 9)); Q.Y[0] = hp[1] + 1.6 * sn(T * 0.7 + 7); if (!Q.st[0]) { Q.sz[0] = sz[A.her]; Q.gy[0] = gy[A.her]; Q.tier[0] = 1; } }
      for (let k = 0; k < Q.M; k++) { const e = Q.S[k] * glow * dr * few; if (e < 0.008) continue; const s = Q.sz[k], g0 = oy + Q.gy[k] * ky, px = ox + Q.X[k] * kx, py = oy + Q.Y[k] * ky; // the pool of light under each, wide and soft
        if (Q.tier[k] === 0) splat(lg, LW, LH, px * 0.25, py * 0.25, 11 * s + 2, 11 * s + 2, 0.62 * e); else if (s < 0.5) splat(lg, LW, LH, px * 0.25, (py + (g0 - py) * 0.4) * 0.25, 38 * s + 5, 15 * s + 2.5, 0.5 * e); else { splat(l2, W2, H2, px * 0.125, py * 0.125, 6.4 * s + 1, 6.4 * s + 1, 0.5 * e); splat(l2, W2, H2, px * 0.125, g0 * 0.125, 11 * s + 1.4, 4.4 * s + 1, 0.55 * e); } }
      A.hE += Q.E[0] * dr; A.hX = Q.X[0]; A.hY = Q.Y[0]; }
    for (let r = 0; r < LH; r++) { const j = (r >> 1) * W2, t = r & 1 ? 0.5 : 0; for (let c = 0, i = r * LW; c < LW; c++, i++) { const o = j + (c >> 1), p = l2[o] + (l2[o + W2] - l2[o]) * t; lg[i] += c & 1 ? (p + l2[o + 1] + (l2[o + 1 + W2] - l2[o + 1]) * t) * 0.5 : p; } } // the close ones' light is softer, and kept coarser
    for (let i = 0; i < lg.length; i++) { const v = lg[i]; lg[i] = (255 * v) / (v + 0.85); }

    // ---- the world under tonight's light, plus theirs. The light itself changes so slowly that an eighth of the cells, scattered, is enough each frame
    const a0 = A.key[k0][0], a1 = A.key[k1][0], f0 = A.key[k0][1], f1 = A.key[k1][1], rb = A.rb, rf = A.rf, dm = 256 - 2 * Math.round(6 * pk), m1 = Math.round(kf * dm), m0 = dm - m1, line = A.line, cb = A.cb, cf = A.cf, kind = A.kind, code = (k0 * 1000 + m1) * 1000 + dm, all = A.code === -1; if (code !== A.code) { A.code = code; A.todo = 8; }
    if (A.todo > 0) { A.todo--; const st = all ? 1 : 8, o = all ? 0 : (A.fr * 5) & 7; if (all) A.todo = 0; for (let r = 0; r < R; r++) for (let i = r * C + ((o + r * 3) & (st - 1)), z = r * C + C; i < z; i += st) { let p = a0[i], v = a1[i]; cb[i] = (BLACK | ((((p & 0xff00ff) * m0 + (v & 0xff00ff) * m1) >>> 8) & 0xff00ff) | ((((p & 0xff00) * m0 + (v & 0xff00) * m1) >>> 8) & 0xff00)) >>> 0; if (A.chr[i] !== 32) { p = f0[i]; v = f1[i]; cf[i] = ((((p & 0xff00ff) * m0 + (v & 0xff00ff) * m1) >>> 8) & 0xff00ff) | ((((p & 0xff00) * m0 + (v & 0xff00) * m1) >>> 8) & 0xff00); } } }
    chars.set(A.chr); bg.set(cb); fg.set(cf);
    for (let r = 0; r < R; r++) {
      const j = (r >> 1) * LW, w1 = r & 1 ? 0.5 : 0; for (let c = 0; c < LW; c++) line[c] = lg[j + c] + (lg[j + LW + c] - lg[j + c]) * w1;
      for (let b = 0, i0 = r * C, bi = r * A.BW; b < C; b += 4, bi++, i0 += 4) { const kd = kind[bi]; if (!kd) continue; let l = line[b >> 2]; const l2 = line[(b >> 2) + 1]; if (l < 1.5 && l2 < 1.5) continue; if (!mask[i0] && !mask[i0 + 3]) continue; const dl = (l2 - l) * 0.25, z = i0 + (C - b < 4 ? C - b : 4);
        for (let i = i0; i < z; i++, l += dl) { const L = l | 0, w = rb[i]; bg[i] += ((Math.imul(w & 0xff00ff, L) >>> 8) & 0xff00ff) + ((((w >>> 8) & 255) * L) & 0xff00); if (kd === 2) { const w = rf[i]; fg[i] += ((Math.imul(w & 0xff00ff, L) >>> 8) & 0xff00ff) + ((((w >>> 8) & 255) * L) & 0xff00); } } }
    }
    this.sky(g, A, T, stp, q, night, held ? pick : null);
    this.creek(g, A, Ts, k0, k1, m0, m1, night);
    this.mist(g, A, Ts, night, D ? dr * D.lv[7] : 0);
    if (P.visitors) this.visitors(g, A, T, stp, q, held ? pick : null, night);
    if (tg > 0) this.flies(g, A, A, 0, A.mid, glow, tg, 0); if (dr > 0) this.flies(g, A, D, 0, D.M, glow, dr, -1);
    if (P.child) this.child(g, A, T, stp, q);
    this.front(g, A, Ts, wind, true); if (dr > 0) this.seeds(g, A, D, Ts, dr);
    if (tg > 0) this.flies(g, A, A, A.mid, N, glow, tg, 0); if (dr > 0) { this.flies(g, A, D, 0, D.M, glow, dr, 1); if (A.hv < 1) { D.X[0] = D.hx; D.Y[0] = D.hy; } }
  },

  sky(g, A, T, stp, q, night, held) {
    const { C, R, F, vis } = A, bg = g.bg, fg = g.fg, chars = g.chars, mask = g.mask, dark = night(1) + 0.55 * night(2) + 0.3 * night(0) + 0.14 * night(3), adapt = (A.ad = A.ad === undefined ? 0 : A.ad + ((1 - Math.min(1, A.B * 2.4)) - A.ad) * Math.min(1, stp * 0.5)), S0 = dark * (0.72 + 0.4 * adapt); // eyes get used to the dark
    for (const s of A.star) { const i = s[0]; if (!mask[i]) continue; const big = s[1] > 0.92, v = clamp(S0 * 1.5 * s[5] - (1 - Math.min(1, s[1])) * 0.75) * Math.min(1, s[1] + 0.12) * (0.76 + 0.24 * sn(T * s[3] * 1.7 + s[2] + 40)); if (v < 0.05) continue; const tn = s[4], o = bg[i], x = (o >> 16) & 255, y = (o >> 8) & 255, z = o & 255, kk = Math.min(1, 0.25 + v), gl = v * (big ? 0.3 : 0.14); chars[i] = big ? 0x2726 : v > 0.42 ? 0x2022 : 0xb7; fg[i] = ((x + (tn[0] - x) * kk) << 16) | ((y + (tn[1] - y) * kk) << 8) | (z + (tn[2] - z) * kk); bg[i] = (BLACK | (Math.min(255, x + tn[0] * gl) << 16) | (Math.min(255, y + tn[1] * gl) << 8) | Math.min(255, z + tn[2] * gl)) >>> 0; if (big) for (let e = 0; e < 4; e++) { const d = e < 2 ? 2 * e - 1 : (2 * e - 5) * C, w = (e < 2 ? 0.12 : 0.09) * v; if (i + d > 0 && i + d < A.n) add(g, i + d, tn[0] * w, tn[1] * w, tn[2] * w); } }
    // the moon, late, through the gap
    const mw = night(2) + 0.3 * night(3) * (q > 0.8 ? 1 : 0), mh = held === "moonrise" ? 0.7 : smooth(0.735, 0.93, q); A.moA += (mw - A.moA) * Math.min(1, stp * 0.5); if (A.moA < 0.02) A.moH = 0; else A.moH += clamp(mh - A.moH, -1, stp * 0.03);
    if (A.moA > 0.02) { const mx = GAP + 14 + 22 * A.moH, my = 172 - 104 * A.moH, r = 17.5, X = F.X(mx), Y = F.Y(my), rx = r * F.kx, ry = r * F.ky, al = A.moA, low = 1 - A.moH;
      for (let row = Math.floor((Y - ry * 3.2) / 2); row <= (Y + ry * 3.2) / 2; row++) for (let c = Math.floor(X - rx * 3.2); c <= X + rx * 3.2; c++) { if (row < 0 || c < 0 || row >= R || c >= C) continue; const i = row * C + c; if (!mask[i]) continue; let T0 = chars[i] === 0x2580 ? fg[i] : bg[i], B0 = bg[i], hit = 0;
        for (let e = 0; e < 2; e++) { const vs = vis[(2 * row + e) * C + c] / 255; if (vs < 0.05) continue; const u = (c + 0.5 - X) / rx, v = (2 * row + e + 0.5 - Y) / ry, d = Math.sqrt(u * u + v * v), a = clamp((1 - d) * rx + 0.5) * al * vs, hl = d > 0.96 ? 0.2 * Math.exp(-(d - 1) * 1.4) * al * vs * (1 - smooth(2.2, 3.2, d)) : 0; if (a < 0.01 && hl < 0.01) continue; const o = e ? B0 : T0, mr = 0.92 + 0.16 * smooth(0.4, 0.62, samp(A.T3, u * 22 + 120, v * 22 + 60)), cr = Math.min(255, 250 * mr), cg = Math.min(250, (242 - 26 * low) * mr), cb = (220 - 66 * low) * mr, x = ((o >> 16) & 255) * (1 - a) + cr * a + 190 * hl, y = ((o >> 8) & 255) * (1 - a) + cg * a + 196 * hl, z = (o & 255) * (1 - a) + cb * a + 180 * hl, p = (Math.min(255, x) << 16) | (Math.min(255, y) << 8) | Math.min(255, z); if (e) B0 = p; else T0 = p; if (a > 0.3) hit = 1; }
        bg[i] = (BLACK | B0) >>> 0; if (chars[i] === 0x2580 || hit) { chars[i] = 0x2580; fg[i] = T0 & 0xffffff; } } }
    // now and then one falls, and only the child sees it
    const f = A.fall; if (dark > 0.5) { f.t -= stp; if (f.t < 0) { const h = g.hash(T | 0, 31); f.x = GAP + 110 * (h - 0.3) + 120; f.y = -330 - 130 * g.hash(T | 0, 32); f.l = 1; f.t = 40 + 50 * h; } }
    if (f.l > 0) { f.l -= stp * (0.85 - 0.4 * (A.dr || 0)); const h = 1 - f.l, kq = Math.sin(Math.min(1, h * 1.05) * Math.PI); for (let k = 0; k < 60; k++) { const p = h - k * 0.0065; if (p < 0) break; const c = F.X(f.x - p * 210) | 0, r = F.Y(f.y + p * 120) >> 1, i = r * C + c, a = kq * (1 - k / 60) ** 2; if (c < 0 || c >= C || r < 0 || r >= R || !mask[i] || vis[2 * i - c + C] < 60) continue; add(g, i, 190 * a, 200 * a, 200 * a); } }
    // someone is still up, across the fields; late, they turn in
    const on = q > 0.012 && q < 0.6 ? 1 : 0; A.win = A.win === undefined ? on : A.win + (on - A.win) * Math.min(1, stp * 0.6); if (A.win > 0.02) { const c = F.X(A.house[0] - 4) | 0, r = F.Y(A.house[1] - 3) >> 1, i = r * C + c; if (mask[i]) { chars[i] = 0x25aa; fg[i] = g.rgb(255 * A.win, 196 * A.win, 104 * A.win); for (const [d, w] of [[0, 90], [1, 34], [-1, 34], [C, 26], [-C, 26], [C + 1, 12], [C - 1, 12], [2, 10], [-2, 10]]) add(g, i + d, w * A.win, w * 0.62 * A.win, w * 0.22 * A.win); } }
  },

  creek(g, A, T, k0, k1, m0, m1, night) {
    const { C, F, lg, LW } = A, bg = g.bg, fg = g.fg, chars = g.chars, mask = g.mask, a0 = A.key[k0][0], a1 = A.key[k1][0], rb = A.rb, wet = A.wet, W = A.water, S0 = KEYS[k0].sky[1], S1 = KEYS[k1].sky[1], kf = m1 / 256, sr = mixv(S0[0], S1[0], kf) + 26, sg = mixv(S0[1], S1[1], kf) + 30, sb = mixv(S0[2], S1[2], kf) + 30; let lr = -1, y = 0, p = 0, q1 = 0, q2 = 0, q3 = 0, f1 = 0, f2 = 0, amp = 0, bend = 0;
    for (let e = 0; e < W.length; e++) { const i = W[e]; if (!mask[i]) continue; const r = (i / C) | 0, c = i - r * C; if (r !== lr) { lr = r; y = (2 * r + 1 - F.oy) / F.ky; const d = y - HORIZ; p = 150 / d; f1 = 0.06 * p / F.kx; f2 = 0.031 * p / F.kx; q1 = 400 + T * 0.75 + y * 0.12 * p; q2 = 400 - T * 1.05 + y * 0.34 * p; q3 = 400 + T * 1.5 - y * 0.5 * p; amp = d * 0.011; bend = y * 0.012; }
      const s1 = sn(c * f1 + q1 + 1.7 * sn(c * f2 * 0.6 + q2 * 0.4)), s2 = sn(c * f2 * 1.9 - c * f1 * 0.4 + q3), v = s1 * s2 * (0.35 + 0.95 * samp(A.T1, c * f1 * 1.3 + 7 + T * 0.4, y * 0.8 * p - T * 1.1 + 500)); let j = i + ((amp * (s1 + 0.5 * s2)) | 0); if (!wet[2 * r * C + (j - r * C)] || !wet[2 * r * C + C + (j - r * C)]) j = i;
      const L = lg[(r >> 1) * LW + ((c + s1 * 5) >> 2)] | 0; let b = a0[j]; const w = rb[j]; if (m1) { const z = a1[j]; b = ((((b & 0xff00ff) * m0 + (z & 0xff00ff) * m1) >>> 8) & 0xff00ff) | ((((b & 0xff00) * m0 + (z & 0xff00) * m1) >>> 8) & 0xff00); }
      let x = (b >> 16) & 255, u = (b >> 8) & 255, z = b & 255; if (v > 0) { const k = v * v * 0.5; x += (sr - x) * k; u += (sg - u) * k; z += (sb - z) * k; } else { const k = 1 + v * 0.28; x *= k; u *= k; z *= k; }
      const l = L * (0.0024 + (v > 0.3 ? (v - 0.3) * 0.0075 : 0)); const vg = v > 0.3 ? L * (v - 0.3) * 0.34 : 0; x += ((w >> 16) & 255) * l * 0.9 + vg; u += ((w >> 8) & 255) * l + vg * 1.06; z += (w & 255) * l;
      bg[i] = (BLACK | ((x > 255 ? 255 : x) << 16) | ((u > 255 ? 255 : u) << 8) | (z > 255 ? 255 : z)) >>> 0; if (v > 0.66) { chars[i] = 0x7e; fg[i] = (Math.min(255, x * 1.35 + 12) << 16) | (Math.min(255, u * 1.35 + 14) << 8) | Math.min(255, z * 1.3 + 14); } else chars[i] = 32; }
  },

  mist(g, A, T, night, more) { // it lies low over the meadow and lights up when they do
    const { C, R, F, T3 } = A, bg = g.bg, fg = g.fg, chars = g.chars, mask = g.mask, hz = A.hz, G0 = KEYS[Math.floor(A.np) % 4], th = 0.32 + 0.2 * night(2) + 0.1 * night(3) + 0.2 * more, r0 = Math.max(0, F.Y(120) >> 1), r1 = Math.min(R - 1, F.Y(272) >> 1), ik = 1 / F.kx, lg = A.lg, LW = A.LW;
    for (let r = r0; r <= r1; r++) { const y = (2 * r + 1 - F.oy) / F.ky, d = y - 188, e = Math.exp(-((d / (d < 0 ? 34 : 38)) ** 2)) * th; if (e < 0.012) continue; const v1 = y * 0.55 + 9, v2 = y * 0.9 - T * 0.1 + 300; const o1 = T * 0.55, o2 = -T * 0.32; let n0 = 0, n1 = 0;
      for (let c = 0, i = r * C, x = -F.ox * ik; c < C; c++, i++, x += ik) { if ((c & 7) === 0) { n0 = c ? n1 : samp(T3, x * 0.1 + o1, v1) * 1.5 + samp(T3, x * 0.23 + o2, v2) * 0.8 - 0.55; n1 = samp(T3, (x + 8 * ik) * 0.1 + o1, v1) * 1.5 + samp(T3, (x + 8 * ik) * 0.23 + o2, v2) * 0.8 - 0.55; } if (!mask[i]) continue; const a = (A.near[i] ? 0.12 : 1) * e * (n0 + (n1 - n0) * (c & 7) * 0.125); if (a < 0.015) continue; const l = lg[(r >> 1) * LW + (c >> 2)] * 0.42, R_ = hz[0] * 1.06 + l * 0.86, G_ = hz[1] * 1.06 + l, B_ = hz[2] * 1.06 + l * 0.42; let o = bg[i], k = a > 0.75 ? 0.75 : a, x0 = (o >> 16) & 255, y0 = (o >> 8) & 255, z0 = o & 255; bg[i] = (BLACK | ((x0 + (R_ - x0) * k) << 16) | ((y0 + (G_ - y0) * k) << 8) | (z0 + (B_ - z0) * k)) >>> 0; if (chars[i] !== 32) { o = fg[i]; x0 = (o >> 16) & 255; y0 = (o >> 8) & 255; z0 = o & 255; fg[i] = ((x0 + (R_ - x0) * k) << 16) | ((y0 + (G_ - y0) * k) << 8) | (z0 + (B_ - z0) * k); } } }
  },

  flies(g, A, Q, from, to, glow, amp, side) {
    const { C, R, F } = A, { X, Y, E, sz, gy, tier, ts } = Q, trail = Q === A, my0 = A.cy, { ox, oy, kx, ky } = F, fg = g.fg, bg = g.bg, chars = g.chars, mask = g.mask, wet = A.wet;
    const halo = (x, y, rx, ry, a) => { const X0 = Math.max(0, Math.ceil(x - rx - 0.5)), X1 = Math.min(C - 1, x + rx - 0.5), Y0 = Math.max(0, Math.ceil(y - ry - 0.5)), Y1 = Math.min(R - 1, y + ry - 0.5), ix = 1 / (rx * rx), iy = 1 / (ry * ry); for (let r = Y0; r <= Y1; r++) { const dy = r + 0.5 - y, v = dy * dy * iy; for (let c = X0; c <= X1; c++) { const i = r * C + c; if (!mask[i]) continue; const dx = c + 0.5 - x, d = 1 - v - dx * dx * ix; if (d <= 0.06) continue; const d2 = d * d, k = a * d2 * (0.42 + d2 * d2 * 0.9), kr = 200 * k, kg = 214 * k, kb = 74 * k, o = bg[i]; let p = ((o >> 16) & 255) + kr, q = ((o >> 8) & 255) + kg, z = (o & 255) + kb; bg[i] = (BLACK | ((p > 255 ? 255 : p) << 16) | ((q > 255 ? 255 : q) << 8) | (z > 255 ? 255 : z)) >>> 0; if (chars[i] !== 32) { const o = fg[i]; p = ((o >> 16) & 255) + kr; q = ((o >> 8) & 255) + kg; z = (o & 255) + kb; fg[i] = ((p > 255 ? 255 : p) << 16) | ((q > 255 ? 255 : q) << 8) | (z > 255 ? 255 : z); } } } };
    for (let k = from; k < to; k++) { const e0 = E[k] * amp; if (!(e0 > 0) || (side && gy[k] < my0 === side > 0)) continue; const s = sz[k], e = Math.min(1.25, e0 * (0.55 + 0.45 * glow)), x = ox + X[k] * kx, y = (oy + Y[k] * ky) / 2, c = x | 0, r = y | 0;
      if (c >= 0 && r >= 0 && c < C && r < R) { const i = r * C + c;
        if (trail && s > 0.75) { // close enough to see it move: the light it leaves behind it, a hook of it
          const tx = A.tx, ty = A.ty, tn = A.tn, o = k * 14; if (ts[k] < 0.06) tn[k] = 0; const h = tn[k]++ % 14; tx[o + h] = x; ty[o + h] = y; const m = Math.min(tn[k], 14); for (let j = 1; j < m; j += 2) { const z = o + ((h - j + 28) % 14), a = e * 0.95 * (1 - j / 14) ** 1.5; if (a > 0.05) halo(tx[z], ty[z], 1.1 + 0.5 * s, 0.8 + 0.3 * s, a); }
        }
        const hi = tier[k] === 0, rr = hi ? 2.1 + s * 2 : s < 0.6 ? 1.5 + s * 1.6 : 1.5 + 4.2 * s; if (!trail) { const w = rr * 1.9 + 1; halo(x, y, w, w * (kx / ky) * 0.62 + 0.25, 0.16 * e); } halo(x, y, rr, rr * (kx / ky) * 0.62 + 0.25, e * (hi ? 0.95 : s < 0.6 ? 0.5 + 0.5 * s : 0.85)); // those in the branches are easily taken for stars
        if (mask[i]) { chars[i] = s > 1.25 ? 0x25cf : s > 0.62 || e > 0.75 ? 0x2022 : 0xb7; const w = Math.min(1, e * 1.1), o = bg[i]; fg[i] = (Math.min(255, ((o >> 16) & 255) * (1 - w) + 250 * w) << 16) | (Math.min(255, ((o >> 8) & 255) * (1 - w) + 255 * w) << 8) | Math.min(255, (o & 255) * (1 - w) + (110 + 90 * w) * w); } }
      if (tier[k] === 2 || (tier[k] === 1 && X[k] < 80)) { const my = (oy + (2 * gy[k] - Y[k]) * ky) / 2, mr = my | 0; if (mr < 1 || mr >= R - 1 || c < 3 || c >= C - 3 || !wet[mr * 2 * C + c]) continue; // and again in the water, pulled long by the ripples
        for (let j = -2; j <= 3; j++) { const rr = mr + j; if (rr < 0 || rr >= R) continue; const cc = Math.round(x + 1.7 * s * sn(rr * 1.7 + A.wob + k)), i = rr * C + cc; if (cc < 1 || cc >= C - 1 || !mask[i] || !wet[2 * rr * C + cc]) continue; const a = e * (j === 0 ? 0.62 : 0.4 - 0.1 * Math.abs(j)) * (0.7 + 0.3 * s); if (a <= 0) continue; add(g, i, 190 * a, 200 * a, 78 * a); add(g, i - 1, 70 * a, 76 * a, 28 * a); add(g, i + 1, 70 * a, 76 * a, 28 * a); if (j === 0) { chars[i] = 0x2d; fg[i] = g.rgb(240 * a + 40, 244 * a + 40, 130 * a + 30); } } }
    }
  },

  child(g, A, T, stp, q) {
    const f = A.fall, h = A.hv, dark = A.mw[4] > 0.6, wUp = f.l > 0 ? 0.62 : A.ds > 5 && A.ds < 47 && g.params.visitors ? 0.06 : h < 0.2 ? -0.3 : h < 0.9 ? mixv(-0.25, 0.1, smooth(0.25, HAND, h)) : (0.1 + 0.3 * smooth(0.45, 0.56, q) * (1 - smooth(0.72, 0.8, q)) + (dark ? 0.12 : 0) + 0.07 * sn(T * 0.11 + 40)), wArm = h > 0.28 && h < 0.93 ? 1 : 0;
    A.up += (wUp - A.up) * Math.min(1, stp * (f.l > 0 ? 2.4 : 0.9)); A.arm += clamp(wArm - A.arm, -stp * 0.45, stp * 0.45); const arm = smooth(0, 1, A.arm), S = A.size;
    this.lay(g, A, A.cx - 6, 74, 11); this.lay(g, A, A.dx + 2, 56, 9); this.jar(g, A, T);
    const sp = A.sp || (A.sp = { child: { k: -1 }, head: { k: -1 }, dog: { k: -1 }, deer: { k: -1 }, owl: { k: -1 } }), hw = (T * 3) | 0, br = Math.round(2 * sn(T * 1.15 + 40)), wd = Math.min(1.4, g.params.wind * (0.6 + 0.6 * sn(T * 0.31 + 80)));
    { const w = A.ds > 6 && A.ds < 44 && g.params.visitors ? 1 : A.d && A.dr > 0.5 && A.d.gk === 2 && A.d.gt > 4 && A.d.gt < 11 ? 0.42 : 0; A.dg = A.dg === undefined ? 0 : A.dg + clamp(w - A.dg, -stp * 0.3, stp * 0.4); const u = smooth(0, 1, A.dg), b = Math.round(3 * sn(T * 1.05 + 40)), er = Math.max(0, sn(T * 0.7 + 40) * sn(T * 1.9 + 41)) ** 6, k = Math.round(u * 40) * 10000 + (b + 4) * 100 + Math.round(er * 8);
      if (sp.dog.k !== k && (sp.dog.k === -1 || A.fr - A.bk > 1)) { A.bk = A.fr; sp.dog.k = k; sheet(A, A.dx, A.cy + 3, 88, 1, -0.72, 0.62, -0.12, 0.72); dog(u, b / 3, er); lift(A, sp.dog, 0.06); } show(g, A, sp.dog, 1, 0, 0.75, 0.75, 0, 0, 0, 1); }
    { const k = Math.round(arm * 24) * 8 + br + 3, k2 = ((Math.round(A.up * 80) + 100) * 8 + br + 3) * 64 + (hw & 63); if (sp.child.k !== k && (sp.child.k === -1 || A.fr - A.bk > 1)) { A.bk = A.fr; sp.child.k = k; sheet(A, A.cx, A.cy + 3, S, 1, -0.48, 0.38, -0.05, 0.66); child(arm, br / 2); lift(A, sp.child, 0.075); }
      if (sp.head.k !== k2 && (sp.head.k === -1 || A.fr - A.bk > 1)) { A.bk = A.fr; sp.head.k = k2; sheet(A, A.cx, A.cy + 3, S, 1, -0.26, 0.36, 0.45, 1); head(A.up, br / 2, wd, T); lift(A, sp.head, 0); }
      const D = A.d, own = h > 0.05 && h < 0.98 ? A.hE * smooth(0.98, 0.8, h) : 0, by = D && A.dr > 0 ? D.ga * smooth(0, 1, A.dr) : 0, k3 = by > own, near = k3 ? by : own, nx = k3 ? D.X[1] : A.hX, ny = k3 ? D.Y[1] : A.hY; for (const z of [sp.child, sp.head]) show(g, A, z, 1, 0, 0.62, 1, near * 1.5, nx - A.cx, ny - A.cy - 3, 26); }
  },

  lay(g, A, x, w, h) { // it is darker where someone has pressed the grass down
    const { C, R, F } = A, X = F.X(x), Y = F.Y(A.cy + 3) / 2, rx = w * F.kx, ry = h * F.ky; for (let r = Math.max(0, Math.floor(Y - ry)); r <= Math.min(R - 1, Y + ry); r++) for (let c = Math.max(0, Math.floor(X - rx)); c <= Math.min(C - 1, X + rx); c++) { const i = r * C + c, d = ((c - X) / rx) ** 2 + ((r - Y) / ry) ** 2; if (d >= 1 || !g.mask[i]) continue; const k = 1 - 0.3 * (1 - d); let o = g.bg[i]; g.bg[i] = (BLACK | ((((o >> 16) & 255) * k) << 16) | ((((o >> 8) & 255) * k) << 8) | ((o & 255) * k)) >>> 0; o = g.fg[i]; g.fg[i] = ((((o >> 16) & 255) * k) << 16) | ((((o >> 8) & 255) * k) << 8) | ((o & 255) * k); }
  },

  seeds(g, A, D, T, dr) { // a few dandelion seeds on no wind to speak of; you see them when they come past a light
    const { C, R, F } = A, fg = g.fg, bg = g.bg, chars = g.chars, am = A.amb; for (let k = 0; k < 9; k++) { const w = (T * (2.2 + 0.35 * k) + k * 231) % 1900, x = w - 800, y = 215 + 95 * sn(k * 2.4 + 40) * 0.8 + 16 * sn(T * 0.13 + k * 1.9 + 40) + 5 * sn(T * 0.41 + k + 40), c = F.X(x) | 0, r = F.Y(y) >> 1; if (c < 1 || r < 1 || c >= C - 1 || r >= R - 1) continue; const i = r * C + c; if (!g.mask[i]) continue; const a = dr * smooth(0, 60, w) * smooth(1900, 1840, w), l = A.Lat(c, r), v = a * Math.min(1, 0.16 + l * 0.009), o = bg[i], x0 = (o >> 16) & 255, y0 = (o >> 8) & 255, z0 = o & 255; chars[i] = 0x2a; fg[i] = ((x0 + (225 - x0) * v) << 16) | ((y0 + (232 - y0) * v) << 8) | (z0 + (205 * (0.5 + am[2] * 0.5) - z0) * v); }
  },

  jar(g, A, T) { // a glass jar, its lid in the grass beside it
    const { C, R, F } = A, bg = g.bg, fg = g.fg, chars = g.chars, mask = g.mask, w = 9.6, h = 27, x0 = A.jx, y0 = A.jy, am = A.amb, di = A.dir, lit = A.hv < 0.24 ? A.hE * smooth(0.24, 0.16, A.hv) : 0;
    for (let r = F.Y(y0 - h - 6) >> 1; r <= F.Y(y0 + 5) >> 1; r++) for (let c = Math.floor(F.X(x0 - 34)); c <= F.X(x0 + w + 4); c++) { if (r < 0 || r >= R || c < 0 || c >= C) continue; const i = r * C + c; if (!mask[i]) continue; const l = A.Lat(c, r) / 255 + lit * 0.7; let ch = 0, o0 = chars[i] === 0x2580 ? fg[i] : bg[i], o1 = bg[i];
      for (let e = 0; e < 2; e++) { const x = (c + 0.5 - F.ox) / F.kx - x0, y = y0 - (2 * r + e + 0.5 - F.oy) / F.ky, hw = y > h - 5 ? w * 0.72 : y > h - 11 ? w * (0.72 + 0.28 * Math.sqrt(clamp((h - 5 - y) / 6))) : y < 3 ? w * (0.86 + 0.14 * Math.sqrt(clamp(y / 3))) : w; let a = 0, k = 0; // a: how much light the glass sends back; k: how much it hides
        if (y > -0.4 && y < h && Math.abs(x) < hw + 0.9) { const u = x / hw, ed = smooth(0.62, 1, Math.abs(u)); a = 0.09 + (u < 0 ? 0.5 : 0.3) * ed + (u > -0.68 && u < -0.4 ? 0.42 * smooth(3, 8, y) * smooth(h - 6, h - 12, y) : 0) + (u > 0.4 && u < 0.6 && y > 5 && y < 12 ? 0.18 : 0) + (y > h - 1.6 ? 0.62 : Math.abs(y - h + 4.4) < 0.8 ? 0.3 : 0) + (y < 1.5 ? 0.32 : 0); k = 0.1 + 0.16 * ed; }
        const lx = (x + 24) / 8.2, ly = (y - 1.2) / 2.6, ld = lx * lx + ly * ly; let mt = 0; if (ld < 1) { mt = ld > 0.55 ? 1 : 0.6; k = 0.9; } if (!a && !mt) continue; ch = 1; const o = e ? o1 : o0, q = 1 - k; const g0 = mt ? 150 * mt : 175 * a, v = ((o >> 16) & 255) * q + g0 * (am[0] * 0.8 + l * 1.1) + di[0] * 0.28 * (a + mt), s = ((o >> 8) & 255) * q + g0 * (am[1] * 0.85 + l * 1.12) + di[1] * 0.28 * (a + mt), z = (o & 255) * q + g0 * (am[2] * 0.95 + l * 0.55) + di[2] * 0.3 * (a + mt) , p = (Math.min(255, v) << 16) | (Math.min(255, s) << 8) | Math.min(255, z); if (e) o1 = p; else o0 = p; }
      if (ch) { chars[i] = 0x2580; fg[i] = o0 & 0xffffff; bg[i] = (BLACK | o1) >>> 0; } }
  },

  visitors(g, A, T, stp, q, held, night) {
    const { C, F } = A, chars = g.chars, fg = g.fg, mask = g.mask; if (!A.sp) A.sp = { child: { k: -1 }, head: { k: -1 }, dog: { k: -1 }, deer: { k: -1 }, owl: { k: -1 } };
    // the deer crosses the clearing in the dark they all keep together, stops, looks over, grazes, and goes on
    const go = held === "the shared dark" || (!held && q > 0.655 && q < 0.7); A.dw = A.ds >= 0 ? 0 : A.dw + stp; if (A.ds === undefined) A.ds = -1; if (A.ds < 0 && go && A.dw > (held ? 6 : 200)) A.ds = 0;
    if (A.ds >= 0) { A.ds += stp; const s = A.ds, w1 = 150, w2 = 175, e1 = clamp(s / 12), e2 = clamp((s - 36) / 14), d1 = w1 * (e1 < 0.8 ? e1 * 1.111 : 0.8889 + 0.1111 * (1 - (1 - (e1 - 0.8) * 5) ** 2)), d2 = w2 * (e2 < 0.2 ? e2 * e2 * 2.777 : 0.1111 + (e2 - 0.2) * 1.111), x = 168 + d1 + d2, y = 201 + 3 * e1, sz = ppm(y) * 1.12, wk = e1 < 1 ? smooth(1, 0.84, e1) : smooth(0, 0.14, e2), gr = s > 20 && s < 33 ? smooth(20, 22.5, s) * smooth(33, 30.5, s) : 0, al = smooth(0, 4, s) * smooth(50, 46, s);
      const sp = A.sp.deer, st = (d1 + d2) / (sz * 0.58); sheet(A, x, y, sz, -1, -1.1, 0.66, -0.05, 1.62); deer(st, wk, 1 - gr * (0.97 + 0.03 * sn(T * 5)) - 0.04 * wk, Math.max(0, sn(T * 0.9) * sn(T * 2.3 + 1)) ** 4); lift(A, sp, 0.2); show(g, A, sp, al, 0.36, 0.5, 0.75, 0, 0, 0, 1);
      if (gr < 0.3) { const c = F.X(x + sz * 0.56) | 0, r = F.Y(y - sz * 1.215) >> 1, i = r * C + c, l = smooth(60, 170, A.Lat(c, r)) * al; if (mask[i] && l > 0.05) { chars[i] = 0xb7; fg[i] = g.rgb(150 + 80 * l, 200 + 55 * l, 170 * l + 60); } } // its eye, when the light finds it
      if (s > 50) A.ds = -1; }
    // the owl on the big limb: a slow look about, a blink
    if (A.perch) { const a = T * 0.13, look = Math.tanh(3 * (sn(a + 40) + 0.6 * sn(a * 2.7 + 41))), bl = T * 0.21 - Math.floor(T * 0.21), lid = bl > 0.965 ? 1 - Math.abs(bl - 0.9825) / 0.0175 : 0, k = Math.round(look * 16) * 10 + Math.round(Math.min(1, lid * 1.6) * 4), sp = A.sp.owl; if (sp.k !== k) { sp.k = k; sheet(A, A.perch[0], A.perch[1], 30, 1, -0.4, 0.4, -0.3, 1.12); owl(Math.round(look * 16) / 16, Math.min(1, lid * 1.6)); lift(A, sp, 0); } show(g, A, sp, 1, 0, 0.9, 0.9, 0, 0, 0, 1); }
  },

  front(g, A, T, wind) { // the grass nearest to you moves; each blade takes the light where it is
    const { C, R, F, lg, LW } = A, { ox, oy, kx, ky } = F, bg = g.bg, fg = g.fg, chars = g.chars, mask = g.mask, am = A.amb, di = A.dir; A.wob = T * 2.4 + 60;
    let cr = 0, cg = 0, cb = 0, er = 0, eg = 0, eb = 0;
    const span = (a, b, r) => { for (let c = Math.floor(a); c <= b; c++) { if (c < 0 || c >= C) continue; let k = Math.min(b, c + 1) - Math.max(a, c); if (k <= 0.04) continue; if (k > 0.96) k = 0.96; const i = r * C + c; if (!mask[i]) continue; const l = lg[(r >> 1) * LW + (c >> 2)], x = cr + er * l, y = cg + eg * l, z = cb + eb * l, q = 1 - k; let o = bg[i]; bg[i] = (BLACK | (((o >> 16) & 255) * q + x * k) << 16 | (((o >> 8) & 255) * q + y * k) << 8 | ((o & 255) * q + z * k)) >>> 0; if (chars[i] !== 32) { if (k > 0.45 && (chars[i] < 0x2580 || chars[i] > 0x259f)) { chars[i] = 32; continue; } o = fg[i]; fg[i] = ((((o >> 16) & 255) * q + x * k) << 16) | ((((o >> 8) & 255) * q + y * k) << 8) | ((o & 255) * q + z * k); } } };
    const tint = (r, gg, b, t, m, e) => { cr = Math.min(170, r * am[0] * t + di[0] * m); cg = Math.min(170, gg * am[1] * t + di[1] * m); cb = Math.min(170, b * am[2] * t + di[2] * m); er = r * e * FLY[0] * 0.0059; eg = gg * e * FLY[1] * 0.0059; eb = b * e * FLY[2] * 0.0059; if (cr + er * 255 > 250) er = (250 - cr) / 255; if (cg + eg * 255 > 250) eg = (250 - cg) / 255; if (cb + eb * 255 > 250) eb = (250 - cb) / 255; };
    for (const p of A.front) {
      const gust = 0.5 + 0.5 * sn(p.x * 0.007 - T * 0.5 + 400) + 0.24 * sn(T * 1.35 + p.ph), lean = p.l + wind * 0.15 * gust * p.st, X0 = ox + p.x * kx, Y0 = (oy + p.y * ky) / 2, H = (p.h * ky) / 2, n = Math.ceil(H * (1 - 0.2 * Math.abs(lean))), bw = p.h * lean * kx, W = p.wd * kx, col = p.col, li = 0.4 * Math.exp(-(((p.x - GAP) / 420) ** 2)); { let see = 0; for (let e = 0; e < 4 && !see; e++) { const c = (X0 + (bw * e * e) / 9) | 0, r = (Y0 - (n * e) / 3) | 0; if (c >= 0 && r >= 0 && c < C && r < R && mask[r * C + c]) see = 1; } if (!see) continue; }
      for (let k = 0; k <= n; k++) { const f = k / n, r = (Y0 - k) | 0; if (r < 0 || r >= R) continue; if ((k & 1) === 0) tint(col[0], col[1], col[2], 0.3 + 0.62 * f, li * f * f, 0.3 + 0.85 * f); const x = X0 + bw * f * f, w = Math.max(0.6, W * (p.kind ? 0.8 : 1 - 0.8 * f * f)); span(x - w / 2, x + w / 2, r); }
      if (!p.kind) continue; const tx = X0 + bw, ty = (Y0 - n) * 2, z = p.sz * kx, i0 = ((Y0 - n) | 0) * C + (tx | 0); if (Y0 - n < 1 || Y0 - n >= R || tx < 1 || tx >= C) continue; const l = lg[((Y0 - n) >> 1) * LW + ((tx | 0) >> 2)];
      const blot = (x, y, rx, ry, col, fn) => { for (let Y = Math.floor(y - ry); Y <= y + ry; Y++) for (let c = Math.floor(x - rx); c <= x + rx; c++) { if (c < 0 || Y < 0 || c >= C || Y >= 2 * R) continue; const u = (c + 0.5 - x) / rx, v = (Y + 0.5 - y) / ry, a = fn(u, v); if (a > 0.03) half(g, C, c, Y, col, a > 1 ? 1 : a, l); } };
      const lit = (r, gg, b, t) => { const e = l * 0.0052; return (Math.min(255, r * (am[0] * t + e)) << 16) | (Math.min(255, gg * (am[1] * t + e)) << 8) | Math.min(255, b * (am[2] * t + e * 0.55)); };
      if (p.kind === 1) { const c1 = lit(92, 88, 54, 0.8), c2 = lit(126, 118, 76, 0.85), m = Math.max(4, Math.round(z * 2.7)), bx = bw / Math.max(6, n); for (let k = -m; k < m * 0.9; k++) { const f = (k + m) / (1.9 * m), w = z * 0.27 * Math.sin(Math.PI * Math.min(1, 0.1 + 0.86 * f)) + 0.25, x = tx - bx * k * 0.5; blot(x, ty + k + 0.5, w + 0.4 + 0.35 * (k & 1), 0.6, (k * 7) % 3 ? c1 : c2, (u) => 1.1 - u * u); } } // foxtail
      else if (p.kind === 2) { const r = z * 0.72, a0 = p.ph; blot(tx, ty, r, r * 0.72, lit(212, 214, 218, 0.62), (u, v) => { const d = u * u + v * v; return d > 1 ? 0 : (0.55 + 0.45 * Math.cos(9 * Math.atan2(v, u) + a0)) * 1.5 * (1 - d ** 4); }); blot(tx, ty, Math.max(0.9, r * 0.36), Math.max(0.8, r * 0.27), lit(226, 170, 60, 0.75), (u, v) => 1.6 - 1.6 * (u * u + v * v)); } // daisy
      else { const r = z * 0.95, a0 = p.ph; blot(tx, ty, r, r, lit(200, 206, 210, 0.72), (u, v) => { const d = Math.sqrt(u * u + v * v); return d > 1 ? 0 : 0.1 + (0.5 * d ** 3 + 0.22 * Math.max(0, Math.cos(14 * Math.atan2(v, u) + a0))) * (1 - d ** 9); }); blot(tx, ty + 0.3, 1, 0.9, lit(120, 96, 66, 0.8), (u, v) => 1 - u * u - v * v); } // dandelion clock
    }
  },
};

function half(g, C, c, Y, col, a) { const i = (Y >> 1) * C + c; if (!g.mask[i]) return; const q = 1 - a, two = g.chars[i] === 0x2580, B = g.bg[i], Tt = two ? g.fg[i] : B, o = Y & 1 ? B : Tt, p = ((((o >> 16) & 255) * q + ((col >> 16) & 255) * a) << 16) | ((((o >> 8) & 255) * q + ((col >> 8) & 255) * a) << 8) | ((o & 255) * q + (col & 255) * a); if (Y & 1) { g.bg[i] = (BLACK | p) >>> 0; if (!two) { g.chars[i] = 0x2580; g.fg[i] = Tt & 0xffffff; } } else { g.fg[i] = p; g.chars[i] = 0x2580; } }
function add(g, i, r, gg, b) { const o = g.bg[i], x = ((o >> 16) & 255) + r, y = ((o >> 8) & 255) + gg, z = (o & 255) + b; g.bg[i] = (BLACK | ((x > 255 ? 255 : x) << 16) | ((y > 255 ? 255 : y) << 8) | (z > 255 ? 255 : z)) >>> 0; if (g.chars[i] !== 32) { const p = g.fg[i], u = ((p >> 16) & 255) + r, v = ((p >> 8) & 255) + gg, w = (p & 255) + b; g.fg[i] = ((u > 255 ? 255 : u) << 16) | ((v > 255 ? 255 : v) << 8) | (w > 255 ? 255 : w); } }

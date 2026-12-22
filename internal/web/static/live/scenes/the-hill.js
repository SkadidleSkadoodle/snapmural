// The Hill: one old oak, an empty swing, a hill of tall grass. You never see the wind, only what it moves:
// first the grass in the valley, then the hill, then the leaves, and the swing last of all. Weather comes
// from the left and leaves to the right. Someone used to come here. The place keeps waiting, and it is all right.
const TAU = Math.PI * 2, BLACK = 0xff000000;
const clamp = (v, a = 0, b = 1) => (v < a ? a : v > b ? b : v);
const smooth = (a, b, x) => { const t = clamp((x - a) / (b - a)); return t * t * (3 - 2 * t); };
const hex = (s) => [parseInt(s.slice(1, 3), 16), parseInt(s.slice(3, 5), 16), parseInt(s.slice(5, 7), 16)];
const DITHER = new Float32Array(4096); { let a = 9871; for (let k = 0; k < 4096; k++) { a = (Math.imul(a ^ (a >>> 15), 2246822519) + 1640531527) | 0; DITHER[k] = ((a ^ (a >>> 13)) >>> 0) / 4294967296; } }
const SIN = new Float32Array(4096); for (let k = 0; k < 4096; k++) SIN[k] = Math.sin((k / 4096) * TAU);
const sn = (x) => SIN[((x * 651.8986) | 0) & 4095];
const EXP = new Float32Array(1025); for (let k = 0; k <= 1024; k++) EXP[k] = k === 1024 ? 0 : Math.exp(-k / 128); // e^-x for x 0..8

// a smooth cloudy texture that joins up with itself, 512 x 512
const TN = 512, NF = new Float32Array(TN * TN);
{
  const lat = (x, y, s) => { let h = (Math.imul(x, 374761393) + Math.imul(y, 668265263) + Math.imul(s, 1274126177)) | 0; h = Math.imul(h ^ (h >>> 13), 1274126177); return ((h ^ (h >>> 16)) >>> 0) / 4294967296; };
  let amp = 0.5; for (let o = 0; o < 6; o++) { const P = 4 << o, cell = TN / P;
    for (let y = 0; y < TN; y++) { const gy = y / cell, y0 = gy | 0, fy = gy - y0, v = fy * fy * (3 - 2 * fy), y1 = (y0 + 1) % P; for (let x0 = 0; x0 < P; x0++) { const x1 = (x0 + 1) % P, a = lat(x0, y0, o), b = lat(x1, y0, o), c = lat(x0, y1, o), d = lat(x1, y1, o), l = a + (c - a) * v, m = b + (d - b) * v; for (let k = 0; k < cell; k++) { const fx = k / cell, u = fx * fx * (3 - 2 * fx); NF[y * TN + x0 * cell + k] += amp * (l + (m - l) * u); } } }
    amp *= 0.52; }
  let lo = 9, hi = 0; for (const v of NF) { if (v < lo) lo = v; if (v > hi) hi = v; } for (let k = 0; k < NF.length; k++) NF[k] = clamp(((NF[k] - lo) / (hi - lo) - 0.5) * 1.25 + 0.5);
}
const tx = (x, y) => { x += 1e5 * TN; y += 1e5 * TN; const X = Math.floor(x), Y = Math.floor(y), fx = x - X, fy = y - Y, x0 = X & 511, x1 = (X + 1) & 511, y0 = (Y & 511) << 9, y1 = ((Y + 1) & 511) << 9; const a = NF[y0 | x0], b = NF[y0 | x1], c = NF[y1 | x0], d = NF[y1 | x1]; return a + (b - a) * fx + (c - a) * fy + (a - b - c + d) * fx * fy; };
const tq = (x, y) => NF[(((y | 0) & 511) << 9) | ((x | 0) & 511)]; // the same, quick and for positive places only

// smooth curve through points [[x, y], ...]
function curve(p, x) {
  const n = p.length; if (x <= p[0][0]) return p[0][1]; if (x >= p[n - 1][0]) return p[n - 1][1];
  let k = 1; while (p[k][0] < x) k++; const a = p[Math.max(0, k - 2)], b = p[k - 1], c = p[k], d = p[Math.min(n - 1, k + 1)], h = c[0] - b[0], t = (x - b[0]) / h;
  const m0 = k > 1 ? ((c[1] - a[1]) / (c[0] - a[0])) * h : c[1] - b[1], m1 = k < n - 1 ? ((d[1] - b[1]) / (d[0] - b[0])) * h : c[1] - b[1], t2 = t * t, t3 = t2 * t;
  return (2 * t3 - 3 * t2 + 1) * b[1] + (t3 - 2 * t2 + t) * m0 + (-2 * t3 + 3 * t2) * c[1] + (t3 - t2) * m1;
}
// keyframes over the day, eased
const key = (k, q) => { let e = 1; while (e < k.length - 1 && k[e][0] < q) e++; return k[e - 1][1] + (k[e][1] - k[e - 1][1]) * smooth(k[e - 1][0], k[e][0], q); };

// ---- the light -----------------------------------------------------------------------------------------
// sky: horizon to zenith. gl, gr: glow low on the left (west) and on the right (east). cl, cs: clouds, lit and in
// their own shade. amb, sun: what falls on the land (100 = as painted). hz: the colour of distance. co: the storm's ceiling, dark and lit
const LIGHTS = {
  sun: { sky: ["#c29a5e", "#a08c68", "#6c7a74", "#3c555e", "#1a2c3a"], gl: "#ffc468", gr: "#9a917c", cl: "#f2cf98", cs: "#6a6f74", amb: "#3f4650", sun: "#bc8842", hz: "#a8926c", co: "#39465a", cu: "#a89a86", n: [0.82, 0.12, 0, 0.9, 1] },
  build: { sky: ["#b48e62", "#85806e", "#566a70", "#2e4654", "#142532"], gl: "#f0ac54", gr: "#747a74", cl: "#f0c892", cs: "#485464", amb: "#3a4450", sun: "#a8783c", hz: "#948468", co: "#2f3c4a", cu: "#8a8678", n: [0.72, 0.1, 0, 0.9, 1] },
  hush: { sky: ["#7f8a62", "#58695a", "#36483f", "#22323a", "#14212c"], gl: "#a8a860", gr: "#4a5c56", cl: "#93977c", cs: "#28343c", amb: "#4c5a56", sun: "#26281a", hz: "#66735f", co: "#1c282e", cu: "#5e6e62", n: [0.34, 0.05, 0, 0.35, 0.9] },
  rain: { sky: ["#56666a", "#45555c", "#334149", "#253139", "#18232b"], gl: "#74807a", gr: "#46545a", cl: "#6a787c", cs: "#26323a", amb: "#4a5a64", sun: "#0c0e0c", hz: "#4c5b60", co: "#1b262e", cu: "#4a5960", n: [0.2, 0.05, 0, 0.05, 1.1] },
  gold: { sky: ["#c48a4c", "#8f7264", "#565672", "#303f62", "#182849"], gl: "#ffae48", gr: "#8a6a64", cl: "#f0b070", cs: "#4a4a66", amb: "#3c4258", sun: "#c88838", hz: "#a08468", co: "#262b42", cu: "#6e5a62", n: [0.78, 0.12, 0, 1, 0.8] },
  dusk: { sky: ["#8f5c4a", "#604a5c", "#363c60", "#1c284a", "#0d1630"], gl: "#f08040", gr: "#4a4662", cl: "#b06c5c", cs: "#2c2e4a", amb: "#333c56", sun: "#2c1c18", hz: "#59506a", co: "#1c2136", cu: "#523f50", n: [0.55, 0.05, 0.5, 0.3, 0.9] },
  night: { sky: ["#2a3a54", "#1e2e4c", "#142242", "#0c1730", "#070e20"], gl: "#2c3a58", gr: "#46597c", cl: "#5a6e90", cs: "#141e36", amb: "#1f2d48", sun: "#4c668e", hz: "#25344e", co: "#0e162a", cu: "#2c3a56", n: [0.1, 0.3, 1, 0.62, 0.9] },
  dawn: { sky: ["#b08872", "#8a7c84", "#586a8a", "#304a72", "#182d50"], gl: "#8a8494", gr: "#ffb878", cl: "#e0a890", cs: "#5c6482", amb: "#444e68", sun: "#9c6c48", hz: "#9a8c8e", co: "#3c4660", cu: "#a0868a", n: [0.1, 0.74, 0.12, 0.8, 1.15] },
};
const LN = ["s0", "s1", "s2", "s3", "s4", "gl", "gr", "cl", "cs", "amb", "sun", "hz", "co", "cu"], LK = LN.length * 3;
const [oGL, oGR, oCL, oCS, oAM, oSU, oHZ, oCO, oCU] = [15, 18, 21, 24, 27, 30, 33, 36, 39], nGL = LK, nGR = LK + 1, nST = LK + 2, nSH = LK + 3, nHZ = LK + 4, LNN = LK + 5;
// the other seasons: what is different from summer. spring is wet and clear, autumn as summer but mistier, winter low, peach and blue
const SEASONS = ["spring", "summer", "autumn", "winter"];
const LIGHTX = {
  spring: {
    sun: { sky: ["#c4b48c", "#9cac9a", "#6a8f9e", "#386684", "#1b3a56"], gl: "#ffdc98", gr: "#9cacA0", cl: "#f8e8ca", cs: "#748290", amb: "#455660", sun: "#b0924e", hz: "#a2ac98", cu: "#aab0a8" },
    build: { sky: ["#b0a07a", "#869088", "#567882", "#2c5266", "#14303f"], cl: "#f0dcb4", amb: "#40505a", sun: "#a08044" },
    hush: { sky: ["#93a090", "#728a8c", "#4d6a76", "#31505f", "#1d3646"], gl: "#c2c4a0", gr: "#6a8088", cl: "#c0c8bc", cs: "#44545e", amb: "#5b6c70", sun: "#34362a", hz: "#7e908a", co: "#33444e", cu: "#8a9a98" },
    rain: { sky: ["#8c9890", "#6a7f84", "#48626e", "#2f4856", "#1d313e"], gl: "#e0c890", gr: "#5c7078", cl: "#8a9c9e", cs: "#34454e", amb: "#5a6c70", sun: "#4a4428", hz: "#66797c", co: "#263640", cu: "#627680" },
    gold: { sky: ["#ccA060", "#988478", "#5a6484", "#30486c", "#183050"], cl: "#f6c890", sun: "#c49648", hz: "#a89880" },
  },
  autumn: { build: { sky: ["#c08a50", "#94765c", "#5c6266", "#344650", "#1a2a34"], gl: "#f4a448", gr: "#8a7868", cl: "#e8b078", cs: "#474c56", amb: "#404650", sun: "#a8703a", hz: "#96805e", co: "#33383f", cu: "#9a7c60" },
    hush: { sky: ["#a07c56", "#786a5e", "#4c5058", "#2e3841", "#1a242c"], gl: "#cc8c48", gr: "#6a6260", cl: "#a89074", cs: "#33363e", amb: "#505050", sun: "#3a2a1a", hz: "#786a58", co: "#26292f", cu: "#75685c" }, rain: { sky: ["#66686a", "#52585c", "#3c444a", "#29323a", "#1a232b"], gl: "#8a8272", amb: "#505a62", sun: "#14100c", hz: "#5e6466", cu: "#565e62" } },
  winter: {
    sun: { sky: ["#c89c84", "#a8989c", "#7888a2", "#48627f", "#23384f"], gl: "#ffb684", gr: "#a09aa8", cl: "#eeccb4", cs: "#6e768c", amb: "#4c5b76", sun: "#a26c46", hz: "#a89ea8", co: "#4a5668", cu: "#a69ea2", n: [0.8, 0.16, 0, 0.7, 1] },
    build: { sky: ["#a68c86", "#858692", "#5e6b7f", "#3a495d", "#202f3f"], gl: "#e0a084", gr: "#7c8492", cl: "#d8c0b4", cs: "#4e586a", amb: "#4c596e", sun: "#8a604a", hz: "#8e8a96", co: "#3a4555", cu: "#868d9c" },
    hush: { sky: ["#8c929a", "#727a86", "#545e6e", "#3a4454", "#27313e"], gl: "#a0a1a7", gr: "#727a86", cl: "#9ca2ac", cs: "#3c4654", amb: "#616c7d", sun: "#1c1a18", hz: "#828a96", co: "#343e4c", cu: "#788290" },
    rain: { sky: ["#7d8590", "#69727f", "#525c6a", "#3d4755", "#2b3440"], gl: "#768295", gr: "#667286", cl: "#88909a", cs: "#3a4450", amb: "#6b737f", sun: "#0c0e10", hz: "#64718a", co: "#333d4a", cu: "#6a7482" },
    gold: { sky: ["#d0967e", "#a0828e", "#6a6c90", "#3e4b76", "#212f58"], gl: "#ffac84", gr: "#98849a", cl: "#eeb4a0", cs: "#585a7c", amb: "#4a5575", sun: "#b07452", hz: "#a48c9c", co: "#383e56", cu: "#8a7886" },
    dusk: { sky: ["#8c6470", "#645678", "#3b436e", "#1f2d54", "#0f1a38"], gl: "#e88868", gr: "#565478", cl: "#a87682", cs: "#32365a", amb: "#3a4766", sun: "#2a1e20", hz: "#605a7c", co: "#262c48", cu: "#5a4c66" },
    night: { sky: ["#32465f", "#243856", "#182a4a", "#0f1d39", "#080f24"], gl: "#34466a", gr: "#4e6388", cl: "#647aa0", cs: "#1a2744", amb: "#303d53", sun: "#526077", hz: "#30425f", co: "#141f38", cu: "#36466a" },
    dawn: { sky: ["#c0928c", "#9086a0", "#5f769e", "#355382", "#1c345c"], gl: "#948ea4", gr: "#ffb890", cl: "#e8b4a4", cs: "#626a8c", amb: "#4a597b", sun: "#9c6a58", hz: "#a496a6" },
  },
};
const LS = SEASONS.map((s) => { const o = {}; for (const k of Object.keys(LIGHTS)) { const l = { ...LIGHTS[k], ...((LIGHTX[s] || {})[k] || {}) }, v = new Float32Array(LNN); [...l.sky, l.gl, l.gr, l.cl, l.cs, l.amb, l.sun, l.hz, l.co, l.cu].forEach((c, i) => v.set(hex(c), i * 3)); v.set(l.n, LK); o[k] = v; } return o; });
const STOPS = [0, 0.09, 0.3, 0.62, 1];
// one day, 0..1: late sun, the storm building, the hush, rain, gold, dusk, night, dawn
const HOURS = [[0, "sun"], [0.1, "sun"], [0.2, "build"], [0.27, "build"], [0.33, "hush"], [0.385, "hush"], [0.42, "rain"], [0.5, "rain"], [0.55, "gold"], [0.62, "gold"], [0.69, "dusk"], [0.72, "dusk"], [0.79, "night"], [0.885, "night"], [0.93, "dawn"], [0.96, "dawn"], [1, "sun"]];
function lightAt(q, out, S) { // S: how much there is of each season
  let k = 1; while (k < HOURS.length - 1 && HOURS[k][0] < q) k++; out.fill(0); const t = smooth(HOURS[k - 1][0], HOURS[k][0], q);
  for (let s = 0; s < 4; s++) { const w = S[s]; if (w === 0) continue; const a = LS[s][HOURS[k - 1][1]], b = LS[s][HOURS[k][1]]; for (let e = 0; e < LNN; e++) out[e] += w * (a[e] + (b[e] - a[e]) * t); } return out;
}
// the weather: name: keyframes over the day
const DAY = {
  cum: [[0, 1], [0.12, 1], [0.3, 0.35], [0.36, 0], [0.56, 0], [0.62, 0.5], [0.72, 0.3], [0.8, 0.18], [0.9, 0.12], [0.96, 0.4], [1, 1]], // fair weather clouds
  cir: [[0, 1], [0.2, 0.7], [0.32, 0], [0.56, 0], [0.62, 0.9], [0.72, 1], [0.8, 0.25], [0.9, 0.3], [0.95, 1], [1, 1]], // ice, high up
  grow: [[0, 0], [0.05, 0], [0.12, 0.12], [0.26, 0.92], [0.32, 1], [1, 1]], // the thunderhead
  tow: [[0, 0], [0.03, 0], [0.08, 1], [0.305, 1], [0.345, 0], [1, 0]], // how much of it is there
  in: [[0, -1.2], [0.27, -1.2], [0.335, 0.5], [0.375, 0.7], [0.41, 1.55], [0.8, 1.55], [1, 1.55]], // where the storm's ceiling has reached, in main screens
  out: [[0, -1.4], [0.47, -1.4], [0.555, 0.42], [0.615, 0.62], [0.68, 1.6], [1, 1.6]], // and where it has cleared again
  rin: [[0, -1.2], [0.37, -1.1], [0.43, 1.5], [1, 1.5]], rout: [[0, -1.4], [0.475, -1.4], [0.55, 1.05], [0.6, 1.7], [1, 1.7]], // the rain under it
  far: [[0, 0], [0.57, 0], [0.64, 1], [0.8, 1], [0.84, 0], [1, 0]], // the storm seen from behind, going away
  gust: [[0, 0.85], [0.2, 0.95], [0.29, 0.75], [0.325, 0.02], [0.372, 0.02], [0.385, 1.5], [0.43, 1.45], [0.47, 1.35], [0.5, 1], [0.56, 0.5], [0.66, 0.32], [0.78, 0.4], [0.9, 0.25], [0.94, 0.08], [0.97, 0.3], [1, 0.85]],
  wet: [[0, 0], [0.41, 0], [0.45, 1], [0.62, 1], [0.75, 0.4], [0.95, 0.35], [1, 0]],
  bow: [[0, 0], [0.545, 0], [0.575, 1], [0.625, 0.9], [0.655, 0], [1, 0]],
  moon: [[0, -0.2], [0.69, -0.2], [0.72, 0], [0.8, 0.7], [0.92, 1.15], [0.96, 1.2], [1, 1.2]], mlit: [[0, 0], [0.68, 0], [0.74, 1], [0.9, 1], [0.94, 0], [1, 0]],
  mist: [[0, 0.06], [0.05, 0], [0.36, 0], [0.52, 0.1], [0.58, 0.45], [0.66, 0.3], [0.8, 0.35], [0.9, 0.8], [0.945, 1], [0.985, 0.4], [1, 0.06]],
  disc: [[0, 0], [0.025, 1], [0.3, 0.9], [0.34, 0], [0.55, 0], [0.575, 1], [0.66, 1], [0.69, 0], [1, 0]], suny2: [[0, 128], [0.05, 140], [0.27, 168], [0.33, 180], [0.55, 186], [0.6, 206], [0.68, 262], [1, 128]], // the sun itself, low over the valley
  shaft: [[0, 0], [1, 0]], mac: [[0, 0], [1, 0]], bars: [[0, 0], [1, 0]], ice: [[0, 0], [1, 0]], halo: [[0, 0], [1, 0]], aur: [[0, 0], [1, 0]], flk: [[0, 0], [1, 0]], // showers drifting, mackerel sky, long low bars, ice, the ring it makes round the sun, northern light, a flake or two
  lamp: [[0, 0], [0.63, 0], [0.66, 1], [0.84, 1], [0.86, 0], [1, 0]],
  flash: [[0, 0], [0.24, 0], [0.32, 0.7], [0.42, 1], [0.48, 0.6], [0.52, 0.1], [0.6, 0.5], [0.72, 0.6], [0.79, 0.1], [0.83, 0], [1, 0]],
  sunx: [[0, -1], [0.7, -1], [0.75, 0.9], [0.96, 0.9], [1, -1]], suny: [[0, 0.42], [0.3, 0.36], [0.5, 0.26], [0.64, 0.1], [0.72, 0.3], [0.8, 0.7], [0.9, 0.75], [0.93, 0.2], [0.96, 0.35], [1, 0.42]],
};
const DAYX = { // where the weather of a season goes its own way
  spring: { tow: [[0, 0], [1, 0]], far: [[0, 0], [1, 0]], in: [[0, -1.2], [0.17, -1.2], [0.23, -0.62], [0.27, -0.12], [0.335, 0.42], [0.375, 0.7], [0.41, 1.55], [1, 1.55]], out: [[0, -1.4], [0.405, -1.4], [0.452, -0.42], [0.5, 0.05], [0.555, 0.5], [0.615, 0.66], [0.68, 1.6], [1, 1.6]], rout: [[0, -1.4], [0.41, -1.4], [0.452, -0.5], [0.5, 0.1], [0.55, 1.05], [0.6, 1.7], [1, 1.7]], bow: [[0, 0], [0.415, 0], [0.45, 0.5], [0.54, 0.75], [0.575, 1], [0.625, 0.9], [0.655, 0], [1, 0]], disc: [[0, 0], [0.025, 1], [0.3, 0.9], [0.34, 0], [0.42, 0], [0.45, 0.8], [0.575, 1], [0.66, 1], [0.69, 0], [1, 0]],
    cum: [[0, 1], [0.24, 1], [0.32, 0.85], [0.36, 0.7], [0.4, 0], [0.55, 0], [0.6, 0.7], [0.72, 0.5], [0.8, 0.12], [0.9, 0.1], [0.96, 0.5], [1, 1]], shaft: [[0, 0.9], [0.12, 1], [0.25, 1.5], [0.33, 0.8], [0.38, 0], [0.55, 0], [0.62, 0.9], [0.7, 0.4], [0.78, 0], [0.94, 0], [1, 1]], cir: [[0, 0.25], [0.2, 0.2], [0.32, 0], [0.56, 0], [0.62, 0.3], [0.8, 0.1], [1, 0.25]],
    gust: [[0, 0.95], [0.1, 0.7], [0.2, 1.1], [0.29, 0.9], [0.325, 0.02], [0.372, 0.02], [0.385, 1.3], [0.43, 1.2], [0.5, 1], [0.56, 0.7], [0.66, 0.4], [0.78, 0.4], [0.9, 0.2], [0.94, 0.08], [0.97, 0.4], [1, 0.95]],
    lamp: [[0, 0], [0.36, 0], [0.42, 0.8], [0.52, 0.8], [0.58, 0.1], [0.63, 0.2], [0.66, 1], [0.84, 1], [0.86, 0], [1, 0]] },
  autumn: { cum: [[0, 0], [1, 0]], cir: [[0, 0.2], [0.3, 0], [0.56, 0], [0.62, 0.3], [0.8, 0.2], [1, 0.2]], tow: [[0, 0], [1, 0]], far: [[0, 0], [1, 0]], in: [[0, -1.2], [0.13, -1.2], [0.2, -0.45], [0.27, 0.16], [0.335, 0.62], [0.375, 0.8], [0.41, 1.55], [1, 1.55]], flash: [[0, 0], [1, 0]],
    mac: [[0, 1], [0.12, 1], [0.24, 0.6], [0.31, 0], [0.55, 0], [0.61, 0.9], [0.7, 1], [0.79, 0.3], [0.9, 0.35], [0.95, 1], [1, 1]], bars: [[0, 1], [0.2, 1], [0.32, 0.5], [0.4, 0], [0.55, 0.2], [0.6, 1], [0.72, 1], [0.8, 0.45], [0.9, 0.5], [0.95, 1], [1, 1]], moon: [[0, -0.2], [0.69, -0.2], [0.72, 0.1], [0.8, 0.7], [0.92, 0.9], [0.96, 0.95], [1, 0.95]],
    lamp: [[0, 0.25], [0.2, 0.3], [0.34, 1], [0.52, 1], [0.58, 0.6], [0.66, 1], [0.87, 1], [0.93, 0.5], [1, 0.25]], mist: [[0, 0.2], [0.035, 0.02], [0.33, 0.02], [0.36, 0.1], [0.52, 0.25], [0.58, 0.6], [0.66, 0.45], [0.8, 0.5], [0.9, 0.9], [0.945, 1], [0.985, 0.6], [1, 0.2]] },
  winter: { cum: [[0, 0], [1, 0]], cir: [[0, 0], [1, 0]], tow: [[0, 0], [1, 0]], far: [[0, 0], [1, 0]], in: [[0, -1.2], [0.13, -1.2], [0.2, -0.5], [0.27, 0.06], [0.335, 0.6], [0.375, 0.8], [0.41, 1.55], [1, 1.55]],
    ice: [[0, 0.75], [0.14, 1], [0.27, 0.8], [0.34, 0], [0.55, 0], [0.61, 0.8], [0.7, 0.8], [0.8, 0.22], [0.9, 0.25], [0.95, 0.9], [1, 0.75]], halo: [[0, 1], [0.14, 1], [0.28, 0.6], [0.33, 0], [0.55, 0], [0.585, 1], [0.64, 0.9], [0.68, 0], [0.97, 0], [1, 1]], aur: [[0, 0], [0.735, 0], [0.79, 1], [0.87, 1], [0.915, 0], [1, 0]], flk: [[0, 0], [0.315, 0], [0.345, 0.2], [0.385, 0.32], [0.43, 1], [0.48, 1], [0.55, 0.2], [0.6, 0.05], [0.66, 0], [1, 0]],
    wet: [[0, 0], [1, 0]], bow: [[0, 0], [1, 0]], flash: [[0, 0], [1, 0]], lamp: [[0, 0.8], [0.25, 0.85], [0.33, 1], [0.88, 1], [0.95, 0.8], [1, 0.8]], mist: [[0, 0.05], [0.4, 0.05], [0.58, 0.2], [0.8, 0.15], [0.94, 0.7], [1, 0.05]],
    suny2: [[0, 156], [0.05, 166], [0.27, 188], [0.33, 198], [0.55, 200], [0.6, 214], [0.68, 262], [1, 156]], suny: [[0, 0.3], [0.3, 0.27], [0.5, 0.22], [0.64, 0.1], [0.72, 0.3], [0.8, 0.7], [0.9, 0.75], [0.93, 0.2], [0.96, 0.28], [1, 0.3]],
    gust: [[0, 0.7], [0.2, 0.9], [0.29, 0.7], [0.325, 0.02], [0.372, 0.02], [0.4, 0.42], [0.5, 0.4], [0.56, 0.45], [0.66, 0.32], [0.78, 0.35], [0.9, 0.25], [0.94, 0.08], [0.97, 0.3], [1, 0.7]] },
};
const DAYS = SEASONS.map((s) => ({ ...DAY, ...(DAYX[s] || {}) }));
const DK = Object.keys(DAY);
const dayKey = (e, q, S) => { let v = 0; for (let s = 0; s < 4; s++) if (S[s] > 0) v += S[s] * key(DAYS[s][e], q); return v; };
const dayAt = (q, S) => { const D = {}; for (const e of DK) D[e] = dayKey(e, q, S); return D; };
const mix4 = (t, S, o) => { for (let e = 0; e < o.length; e++) { let v = 0; for (let s = 0; s < 4; s++) v += S[s] * t[s][e]; o[e] = v; } return o; };
const TMP = [0, 0, 0];
// the moments that can be picked: where each sits in the day
const MOMENTS = { "late sun": 0.05, "storm building": 0.255, "the hush": 0.352, "rain": 0.452, "gold after rain": 0.588, "first stars": 0.7, "moonlight": 0.82 };

// ---- the place -----------------------------------------------------------------------------------------
// everything is laid out in S units from the top left corner of the main screen: 364 is its height, about 845 its width
const CREST = [[-1000, 338], [-760, 331], [-600, 324], [-489, 316], [-300, 305], [-150, 294], [0, 275], [150, 247], [300, 226], [430, 218], [520, 217], [620, 221], [740, 234], [860, 253], [1100, 300], [1400, 336]];
const HOR = 250; // the horizon
const TREE = 507, SWING = 366; // where the trunk stands, where the swing hangs
const PATH = [[0, 352], [4, 352], [12, 345], [24, 318], [38, 280], [52, 262], [68, 262], [86, 246], [104, 200], [124, 150], [150, 118], [185, 96], [230, 82], [290, 84], [360, 70]]; // the worn path: distance below the crest, place along it
// Two ways of standing here. "big": under the oak, its crown filling the screen above. "small": the same place from further
// back, the whole tree on the main screen and nothing but weather above it. dY: how much lower the horizon is. tk: the size of
// the tree. ok: how the near ground is squeezed
const VIEWS = {
  big: { small: false, crest: CREST, path: PATH, dY: 0, tk: 1, sk: 1, ok: 1, og: 1.066, os: 2.3, h0: 8, h1: 0.205, pw: (o) => 4.2 + 0.085 * o + 24 * Math.exp(-(((o - 9) / 11) ** 2)), towx: 0, tz: 1, anv: 0, tows: 1.08, fars: 0.66, moonk: 560, rb: 505, zen: 720, st0: 34, st1: 215, post: [32, 34.5, 1] },
  small: { small: true, dY: 56, tk: 0.573, sk: 0.8, ok: 0.6, og: 1.075, os: 1.35, h0: 4.2, h1: 0.232, pw: (o) => 3.2 + 0.1 * o + 15 * Math.exp(-(((o - 5) / 7) ** 2)), towx: 170, tz: 0.5, anv: 34, tows: 1.36, fars: 0.94, moonk: 650, rb: 560, zen: 860, st0: 22, st1: 160, post: [46, 24, 0.74],
    crest: [[-1000, 382], [-760, 377], [-600, 372], [-489, 366], [-300, 354], [-150, 342], [0, 330], [150, 318], [300, 309], [430, 304], [520, 303], [620, 306], [760, 315], [900, 326], [1100, 345], [1400, 370]],
    path: [[0, 424], [3, 423], [7, 414], [13, 388], [21, 352], [30, 334], [40, 336], [52, 326], [66, 292], [82, 248], [102, 210], [128, 178], [160, 158], [210, 150], [300, 120]] },
};
const fieldKind = [[78, 98, 46], [150, 138, 74], [176, 148, 80], [52, 78, 42], [100, 84, 62], [108, 122, 58], [88, 112, 52], [128, 132, 66]];

// the far fields through the year: 8 kinds of field, hedge, wood, the furthest ridge, a tree, blossom
const LAND = {
  spring: [[90, 124, 54], [116, 148, 64], [186, 172, 62], [64, 104, 46], [110, 88, 64], [118, 146, 68], [96, 130, 56], [132, 150, 76], [56, 78, 40], [80, 104, 52], [70, 98, 78], [86, 112, 50], [128, 146, 96]],
  autumn: [[106, 98, 50], [170, 136, 76], [186, 144, 78], [98, 84, 46], [104, 78, 58], [130, 108, 58], [114, 98, 52], [152, 126, 68], [80, 56, 32], [120, 78, 36], [88, 78, 60], [136, 82, 34], [164, 110, 40]],
  winter: [[124, 134, 153], [130, 139, 156], [118, 125, 140], [116, 126, 146], [126, 134, 150], [122, 132, 150], [126, 136, 154], [119, 128, 145], [58, 58, 66], [84, 88, 100], [110, 120, 139], [64, 62, 68], [112, 118, 132]],
};
function* landOf(A, s) { // the land in one season, softened like summer's
  const { C, R, n, kind, Lk, Lm, La } = A, T = LAND[SEASONS[s]], o = new Uint32Array(n); for (let i = 0; i < n; i++) { if (kind[i] !== 1) continue; if ((i & 65535) === 0) yield; const a = T[Lk[i]], m = Lm[i] / 128; o[i] = ((La[i] & 0xff000000) | (Math.min(255, a[0] * m) << 16) | (Math.min(255, a[1] * m) << 8) | Math.min(255, a[2] * m)) >>> 0; }
  const b = o.slice(); for (let r = 1; r < R - 1; r++) { if ((r & 15) === 0) yield; for (let c = 1; c < C - 1; c++) { const i = r * C + c; if (kind[i] !== 1 || Lk[i] > 10 || o[i] >>> 24 < 250) continue; let w = 0, x = 0, y = 0, z = 0; for (let e = 0; e < 5; e++) { const j = i + (e === 0 ? 0 : e === 1 ? -1 : e === 2 ? 1 : e === 3 ? -C : C), q = e === 0 ? 4 : 1.8; if (kind[j] !== 1 || o[j] >>> 24 < 250) continue; w += q; x += q * ((o[j] >> 16) & 255); y += q * ((o[j] >> 8) & 255); z += q * (o[j] & 255); } b[i] = ((255 << 24) | ((x / w) << 16) | ((y / w) << 8) | (z / w)) >>> 0; } }
  if (s === 3) for (let pass = 0; pass < 3; pass++) { yield; const p = b.slice(), hr = Math.floor((HOR + 13 - A.YF) / A.ay); for (let r = Math.max(1, hr - 40); r < Math.min(R - 1, hr); r++) for (let c = 6; c < C - 6; c++) { const i = r * C + c; if (kind[i] !== 1 || p[i] >>> 24 < 250) continue; let w = 0, x = 0, y = 0, z = 0; for (let e = -6; e < 7; e += 2) { const j = i + e + (e & 2 && r & 1 ? C : 0); if (kind[j] !== 1 || p[j] >>> 24 < 250) continue; w++; x += (p[j] >> 16) & 255; y += (p[j] >> 8) & 255; z += p[j] & 255; } if (w) b[i] = ((255 << 24) | ((x / w) << 16) | ((y / w) << 8) | (z / w)) >>> 0; } } // hills under snow have no corners
  return b;
}
function landNow(A, S, out) { // the land as it is now, between seasons
  let a = -1, b = -1; for (let s = 0; s < 4; s++) if (S[s] > 0.002 && A.land[s]) { if (a < 0 || S[s] > S[a]) { b = a; a = s; } else if (b < 0 || S[s] > S[b]) b = s; } if (a < 0) return A.La; if (b < 0) return A.land[a];
  const m = (128 * S[b] / (S[a] + S[b])) | 0, p = A.land[a], q = A.land[b], ix = A.landI; for (let k = 0; k < ix.length; k++) { const i = ix[k]; out[i] = ((p[i] & 0xff000000) | mixc(p[i], q[i], m)) >>> 0; } return out;
}
function* build(g, v, old) { // in small steps, so the other framing can be made while this one is on show
  const C = g.cols, R = g.rows, n = C * R, cw = g.cw, ch = g.ch, M = g.anchor || g.main;
  const mw = (M.c1 - M.c0 + 1) * cw, mh = (M.r1 - M.r0 + 1) * ch, S = mh / 364, ax = cw / S, ay = ch / S, X0 = -M.c0 * ax, Y0 = -M.r0 * ay;
  const A = { C, R, n, cw, ch, S, ax, ay, X0, Y0, X1: X0 + C * ax, Y1: Y0 + R * ay, W: mw / S, ux: mw / S / 845, v, small: v.small, dY: v.dY, YF: Y0 - v.dY, tk: v.tk }, ux = A.ux, { YF, dY, tk } = A;
  { const l = (g.monitors || []).map((m) => X0 + m.c0 * ax); A.xL = Math.max(-1e3, Math.min(0, ...l)); A.sunX = Math.max(-600 * ux, A.xL + 84); } // whatever the framing, the sun and the horse stand on the screen at the left
  const rnd = g.rand(20481);
  A.sky = old ? old.sky : [0, 1, 2, 3].map(() => new Uint32Array(n).fill(BLACK));
  A.cf = old ? old.cf : [0, 1, 2].map(() => ({ H: new Float32Array(n).fill(-1e3), V: new Float32Array(n), E: new Float32Array(n) }));
  const cr = (A.cr = new Float32Array(C + 1)); for (let c = 0; c <= C; c++) { const x = X0 + (c + 0.5) * ax; cr[c] = curve(v.crest, x / ux) + 1.6 * (g.noise(x * 0.03 + 60, 3, 0) - 0.5) + 0.8 * (g.noise(x * 0.11 + 60, 5, 0) - 0.5); }
  A.crest = (x) => cr[clamp(Math.floor((x - X0) / ax), 0, C - 1)];

  // -- the land beyond: ridges going blue, then the valley floor with its fields and hedges
  const Lk = (A.Lk = new Uint8Array(n)), Lm = (A.Lm = new Uint8Array(n)), kind = (A.kind = new Uint8Array(n)), La = (A.La = new Uint32Array(n)), Lh = (A.Lh = new Uint8Array(n)), Lf = (A.Lf = new Uint8Array(n)), Lu = (A.Lu = new Float32Array(n)), Lv = (A.Lv = new Float32Array(n));
  const h3 = new Float32Array(C), h2 = new Float32Array(C), h1 = new Float32Array(C), h0 = new Float32Array(C);
  for (let c = 0; c < C; c++) { const x = (X0 + c * ax) / ux + 2000;
    h3[c] = HOR - 6 - 44 * smooth(0.2, 0.85, 0.7 * g.noise(x * 0.0045 + 3, 1, 0) + 0.3 * g.noise(x * 0.014, 2, 0)) - 2 * g.noise(x * 0.06, 3, 0);
    h2[c] = HOR + 1 - 27 * smooth(0.25, 0.85, 0.75 * g.noise(x * 0.0065 + 9, 11, 0) + 0.25 * g.noise(x * 0.02, 12, 0)) - 1.6 * g.noise(x * 0.12, 13, 0);
    h1[c] = HOR + 6 - 17 * smooth(0.3, 0.85, g.noise(x * 0.009 + 5, 21, 0)) - 1.2 * g.noise(x * 0.16, 23, 0);
    h0[c] = HOR + 14 - 9 * smooth(0.3, 0.8, g.noise(x * 0.012 + 7, 31, 0)); }
  const patch = (u, v, seed) => { // which field, and how near its hedge
    const j = Math.floor(v), fv = v - j, w = 0.7 + 0.9 * g.hash(j, seed), U = u / w + 7.3 * g.hash(j, seed + 1), i = Math.floor(U), fu = U - i; return [(g.hash(i * 7 + 3, j * 13 + seed) * 8) | 0, Math.min(fu, 1 - fu) * w, Math.min(fv, 1 - fv), g.hash(i + 91, j + seed)]; };
  // the river: a ribbon that comes out from under the hills and wanders down past the farm. [x, y, half width]
  A.Lr = new Uint8Array(n); const RV = [], RB = [[-120, 262, 1.0], [-215, 264.5, 1.1], [-318, 267, 1.3], [-392, 270, 1.6], [-404, 274, 1.9], [-330, 277.5, 2.1], [-292, 281.5, 2.4], [-352, 286.5, 2.9], [-474, 290, 3.4], [-600, 294, 4], [-652, 301, 4.8], [-600, 309, 5.6], [-560, 320, 7]], RD = new Float32Array(n).fill(9);
  { const cx = RB.map((p, k) => [k, p[0]]), cy = RB.map((p, k) => [k, p[1]]), cw_ = RB.map((p, k) => [k, p[2]]); for (let k = 0; k <= 480; k++) { const t = k / 40; if (t > RB.length - 1) break; RV.push([curve(cx, t) * ux, curve(cy, t), curve(cw_, t)]); }
    for (const [rx, ry, w] of RV) for (let r = Math.max(0, Math.floor((ry - w - 5 - YF) / ay)); r <= Math.min(R - 1, (ry + w + 5 - YF) / ay); r++) for (let c = Math.max(0, Math.floor((rx - 3.4 * w - 14 - X0) / ax)); c <= Math.min(C - 1, (rx + 3.4 * w + 14 - X0) / ax); c++) { const d = Math.hypot((X0 + (c + 0.5) * ax - rx) * 0.34, YF + (r + 0.5) * ay - ry) - w, i = r * C + c; if (d < RD[i]) RD[i] = d; } }
  const river = (z) => -330 + 95 * Math.sin(z * 0.012 + 0.6) + 40 * Math.sin(z * 0.031 + 2);
  yield; for (let r = 0; r < R; r++) { if ((r & 3) === 0) yield; const y = YF + (r + 0.5) * ay; for (let c = 0; c < C; c++) { const i = r * C + c, off = y + dY - cr[c];
      if (off > 1.2) { kind[i] = 3; continue; } if (y < h3[c] - 1.2) continue;
      const x = (X0 + (c + 0.5) * ax) / ux; let a, hz, f, u, v, cov = clamp((y - h3[c]) / ay + 0.5), lk = 0, lm = 1;
      if (y >= h0[c]) { // the valley floor, seen from above
        const d = y - HOR + 4, z = 9000 / d, xw = ((x - 60) * z) / 300, w = 22 * (g.noise(xw * 0.008 + 40, z * 0.01, 5) - 0.5), P = patch((xw + w) / 170, (z + w * 1.6) / 74, 7); a = fieldKind[P[0]].slice(); const pxz = z / 300;
        const row = P[3] > 0.45 ? 0.9 + 0.16 * Math.sin((P[3] > 0.72 ? xw : z * 2 + xw * 0.4) * 0.55) * clamp(1.4 - pxz) : 1, m = row * (0.86 + 0.28 * g.noise(xw * 0.05 + 40, z * 0.05, 8)); a = a.map((q) => q * m); lk = P[0]; lm = m;
        if (P[1] * 170 < 1.6 + 1.2 * pxz || P[2] * 74 < 2 + 2.4 * pxz * pxz) { a = [34, 48, 26]; lk = g.hash(c, r) < 0.3 ? 12 : 8; lm = 0.8 + 0.4 * g.hash(r, c); }
        kind[i] = 1; if (RD[i] < 9) { const e = RD[i]; if (e < 2.2) a = a.map((q, k) => q * 0.45 + [30, 42, 24][k] * 0.55); A.Lr[i] = 255 * clamp(0.5 - e / 2.4); }
        hz = 0.62 * Math.exp(-(d - 8) / 40) + 0.12; f = 0.8; u = xw * 0.35; v = z * 0.7;
      } else {
        const L = y >= h1[c] - ay / 2 ? 1 : y >= h2[c] - ay / 2 ? 2 : 3, top = L === 1 ? h1[c] : L === 2 ? h2[c] : h3[c], H = L === 1 ? h1 : L === 2 ? h2 : h3, sl = (H[Math.min(C - 1, c + 14)] - H[Math.max(0, c - 14)]) / (28 * ax), t = y - top; if (L < 3) cov = clamp(t / ay + 0.5);
        const xs = x * (L === 1 ? 1 : 1.5), P = patch((xs + 9 * g.noise(x * 0.03 + 50, y * 0.1, 2)) / (L === 1 ? 62 : 80), (t + sl * 10) / (L === 1 ? 7 : 6), 40 + L), wood = g.noise(xs * 0.022 + 70, y * 0.05, 30 + L);
        a = fieldKind[P[0]].slice(); lk = P[0]; if (P[1] * 62 < 1.2 || P[2] < 0.12) { a = [36, 50, 30]; lk = 8; } if (wood > 0.52 || t < 1.5) { lk = 9; lm = 0.7 + 0.7 * g.noise(x * 0.5 + 50, y * 0.7, 3); a = [38, 56, 32].map((q) => q * lm); } if (L === 3) { lk = 10; lm = 0.85 + 0.3 * wood; a = [58, 74, 60].map((q) => q * lm); }
        hz = [0, 0.44, 0.62, 0.8][L] + 0.05 * clamp(t / 20); f = clamp(0.62 - sl * 2.2 + 0.3 * (g.noise(x * 0.02 + 50, y * 0.04, 60 + L) - 0.5), 0.12, 1); u = x * 0.3 * (1 + L * 0.3) + 90 * L; v = t * 3 + 100 * L; kind[i] = 1;
        if (cov < 1 && L < 3) { const j = Math.max(0, i - C); if (kind[j] === 1) { const o = La[j], oh = Lh[j] / 255; a = a.map((q, e) => q * cov + ((o >> (16 - 8 * e)) & 255) * (1 - cov)); hz = hz * cov + oh * (1 - cov); cov = 1; } }
      }
      La[i] = ((clamp(cov) * 255) << 24) | (a[0] << 16) | (a[1] << 8) | a[2]; Lk[i] = lk; Lm[i] = Math.min(255, lm * 128); Lh[i] = hz * 255; Lf[i] = f * 255; Lu[i] = u + 300; Lv[i] = v + 300;
    } }
  { const o = La.slice(), F0 = Lf.slice(), H9 = Lh.slice(); for (let r = 1; r < R - 1; r++) { if ((r & 3) === 0) yield; for (let c = 1; c < C - 1; c++) { const i = r * C + c; if (kind[i] !== 1) continue; let w = 0, a = 0, b = 0, d = 0, f = 0, h = 0; for (const [j, q] of [[i, 4], [i - 1, 2], [i + 1, 2], [i - C, 1.4], [i + C, 1.4], [i - 2, 0.8], [i + 2, 0.8]]) { if (kind[j] !== 1 || o[j] >>> 24 < 250) continue; w += q; a += q * ((o[j] >> 16) & 255); b += q * ((o[j] >> 8) & 255); d += q * (o[j] & 255); f += q * F0[j]; h += q * H9[j]; } if (w < 5 || o[i] >>> 24 < 250) continue; La[i] = ((255 << 24) | ((a / w) << 16) | ((b / w) << 8) | (d / w)) >>> 0; Lf[i] = f / w; Lh[i] = h / w; } } } // no hard steps between fields
  // trees along the hedges and in the fields, small with distance
  const blobs = []; for (let k = 0; k < 420; k++) { const y = HOR + 6 + 78 * rnd() ** 1.6, x = (A.X0 / ux) + rnd() * ((A.X1 - A.X0) / ux), d = y - HOR + 4, z = 9000 / d, xw = ((x - 60) * z) / 300, w = 22 * (g.noise(xw * 0.008 + 40, z * 0.01, 5) - 0.5), P = patch((xw + w) / 170, (z + w * 1.6) / 74, 7); if (Math.min(P[1] * 170 * 0.5, P[2] * 74) > 7 && rnd() > 0.06) continue; if (RD[clamp(Math.floor((y - YF) / ay), 0, R - 1) * C + clamp(Math.floor((x * ux - X0) / ax), 0, C - 1)] < 4) continue; blobs.push([x * ux, y, (0.9 + 0.115 * d) * (0.6 + 0.7 * rnd()), 0.9 + 0.5 * rnd()]); }
  A.house = { x: -226 * ux, y: 281 }; for (const [dx, dy, s] of [[-30, 1, 8.5], [-38, 2.5, 6], [27, 1, 7], [35, 2, 5], [45, 3.5, 4]]) blobs.push([A.house.x + dx, A.house.y + dy, s, 1.35]);
  blobs.sort((a, b) => a[1] - b[1]);
  for (const [x, y, s, tall] of blobs) { const cy = y - s * tall * 0.85; for (let r = Math.max(0, Math.floor((cy - s * tall - YF) / ay)); r <= Math.min(R - 1, (y - YF) / ay); r++) for (let c = Math.max(0, Math.floor((x - s - X0) / ax)); c <= Math.min(C - 1, (x + s - X0) / ax); c++) {
      const i = r * C + c; if (kind[i] === 3 || kind[i] === 0) continue; const u = (X0 + (c + 0.5) * ax - x) / s, v = (YF + (r + 0.5) * ay - cy) / (s * tall), e = u * u + v * v + 0.5 * (g.hash(c, r) - 0.5); if (e > 1 && !(v > 0 && Math.abs(u) < 0.12)) continue; const q = 0.62 + 0.5 * g.hash(c + 5, r); kind[i] = 1; Lk[i] = 11; Lm[i] = q * 128; La[i] = (255 << 24) | ((46 * q) << 16) | ((66 * q) << 8) | (30 * q); Lf[i] = 255 * clamp(0.5 - 0.42 * u - 0.45 * v, 0.05, 1); Lh[i] = 255 * (0.62 * Math.exp(-(y - HOR - 4) / 40) + 0.1); } }

  A.house.y += dY; { const l = []; for (let i = 0; i < n; i++) if (kind[i] === 1) l.push(i); A.landI = Int32Array.from(l); } A.land = [null, A.La, null, null]; A.Lc = A.La.slice(); A.Ld = A.La.slice(); A.S = Float32Array.from(g._s0 || [0, 1, 0, 0]); for (let s = 0; s < 4; s++) if (s !== 1 && A.S[s] > 0) A.land[s] = yield* landOf(A, s); yield;
  // -- the field: rows of grass from the crest down to our feet, each a strip of blades
  const OFF = [], HH = []; for (let o = 0; o < 400; o = o * v.og + v.os) { OFF.push(o); HH.push(v.h0 + v.h1 * Math.min(o, 170) + 0.1 * Math.max(0, o - 170)); } // small on the crest, up to our knees down here
  const J = (A.J = OFF.length), W2 = (A.W2 = 2 * C + 240); A.OFF = Float32Array.from(OFF); A.HH = Float32Array.from(HH);
  A.jt = OFF.findIndex((o) => o > 7 * tk); // the row the tree stands in
  const Hb = (A.Hb = new Float32Array(J * W2)), To = (A.To = new Uint8Array(J * W2)), sw = ax / 2, path = (o) => curve(v.path, o) * ux;
  A.path = path; A.pw = v.pw; // its half width, and the bare patch under the swing
  for (let j = 0; j < J; j++) { yield; const h = HH[j], k = h / 12, w = j * W2;
    for (let s = 0; s < W2; s++) { const x = X0 + (s - 120) * sw; { const n = g.noise(x * 0.42 / k ** 0.6 + 900, j * 9, 1); Hb[w + s] = 0.17 + 0.42 * n * n + 0.07 * g.hash(s, j); To[w + s] = (9 + 20 * n + 7 * g.hash(s >> 1, j)) << 2; } }
    const N = Math.round((W2 * sw) / (1.15 * k ** 0.8)); // blades
    for (let b = 0; b < N; b++) { const s0 = rnd() * W2, x = X0 + (s0 - 120) * sw, clump = g.noise(x * 0.035 / k ** 0.5 + 900, j * 0.9 + 50, 2), thin = smooth(0.3, 0.62, g.noise(x * 0.021 / k ** 0.5 + 900, j * 0.55 + 90, 12)), hgt = (0.34 + 0.44 * rnd() + 0.42 * (clump - 0.4)) * (0.7 + 0.36 * thin) * (rnd() < 0.09 ? 1.4 : 1), hw = (0.85 + 0.75 * k * (0.5 + 0.5 * rnd())) , tone = (16 + 34 * rnd() + 26 * (clump - 0.5)) | 0;
      const dry = g.noise(x * 0.012 / k ** 0.5 + 900, j * 0.35 + 20, 7), hue = rnd() < 0.13 + 1.5 * (dry - 0.5) ? 1 : rnd() < 0.09 + 0.9 * (0.42 - dry) ? 2 : 0;
      for (let s = Math.max(0, Math.ceil(s0 - hw)); s <= Math.min(W2 - 1, s0 + hw); s++) { const e = hgt * (1 - 0.55 * Math.abs((s - s0) / hw) ** 1.5); if (e > Hb[w + s]) { Hb[w + s] = e; To[w + s] = (clamp(tone + (s < s0 ? 5 : -5), 2, 63) << 2) | hue; } } }
    for (let s = 0; s < W2; s++) { const x = X0 + (s - 120) * sw, e = Math.abs(x - path(OFF[j])) / A.pw(OFF[j]), wob = 0.8 * (g.noise(x * 0.09 + 900, j * 0.8, 9) - 0.5) + 0.7 * (g.hash(s, j + 77) - 0.5); const cut = smooth(0.45, 1.75, e + wob); Hb[w + s] *= cut < 0.05 ? 0 : 0.2 + 0.8 * cut; } }
  // for a place below the crest: the nearest row of grass that can reach it, and the furthest
  A.JN = new Int8Array(1800); A.JF = new Int8Array(1800); for (let k = 0; k < 1800; k++) { const o = (k + 0.5) / 4 - 24; let a = -1, b = J; for (let j = 0; j < J; j++) { if (OFF[j] - HH[j] * 0.8 < o) a = j; if (OFF[j] >= o && b === J) b = j; } A.JN[k] = Math.min(a, J - 1); A.JF[k] = b; }
  A.CV = new Float32Array(40); for (let k = 0; k < 40; k++) A.CV[k] = ((k + 0.5) / 32) ** 1.7; // how a blade bows
  // bare ground: earth on the path, deep shade under the grass
  A.gnd = new Uint8Array(n); for (let r = 0; r < R; r++) { if ((r & 3) === 0) yield; for (let c = 0; c < C; c++) { const i = r * C + c, o = Y0 + (r + 0.5) * ay - cr[c]; if (o < -2 || o > 420) continue; const x = X0 + (c + 0.5) * ax, e = Math.abs(x - path(Math.max(0, o))) / A.pw(Math.max(0, o)) + 0.7 * (g.noise(x * 0.11 + 900, r * 0.3, 9) - 0.5), p = smooth(1.75, 0.5, e); A.gnd[i] = p > g.hash(c, r) * 0.94 + 0.03 ? ((clamp(27 + 7 * g.hash(c, r + 9) + 26 * (g.noise(x * 0.055 + 900, r * 0.35, 4) - 0.5) + 16 * (g.noise(x * 0.3 + 900, r * 0.8, 5) - 0.5) - 8 * smooth(0.6, 0.1, e), 0, 63) << 2) | 3) : ((11 + 7 * g.hash(c, r + 3)) | 0) << 2; } }
  yield;
  // wind over the grass, felt at a net of points: K along each row
  const K = (A.K = (C >> 2) + 2); A.bend = new Float32Array(J * K); A.bv = new Float32Array(J * K); A.dk = new Float32Array(J * K); A.shd = new Float32Array(J * K).fill(1); A.fsh = new Float32Array(J * K).fill(1); A.fsl = new Float32Array(J * K).fill(1);
  A.zs = Float32Array.from(HH, (h) => (12 / h) ** 0.34); // a step on the ground is smaller far away
  A.hr = new Float32Array(J * K); for (let k = 0; k < J * K; k++) A.hr[k] = rnd();
  A.sph = new Float32Array(J * K); for (let j = 0; j < J; j++) for (let k = 0; k < K; k++) { const x = X0 + k * 4 * ax; A.sph[j * K + k] = 20 - x * 0.014 + 9 * g.noise(x * 0.011 + 900, j * 0.16, 21) + 0.7 * A.hr[j * K + k]; } // where each place is in its sway: close to its neighbours, never quite with them
  A.LUT = new Int32Array(5 * 8 * 8 * 64); A.rmp = new Float32Array(60); A.cut = 0; A.snow = 0; // colour by kind, distance, shade, tone
  A.gz = new Int8Array(n).fill(-1); A.GA = new Int32Array(n); A.GB = new Int32Array(n);
  A.IH = Float32Array.from(HH, (h) => 1 / h); A.KH = Float32Array.from(HH, (h) => (h * 0.95) / sw); A.HD = Int32Array.from(HH, (h, j) => Math.min(7, ((j * 8) / J) | 0) << 9);
  { let r = 0; const top = Math.min(...cr); while (Y0 + (r + 0.5) * ay < top - 22) r++; A.fr0 = r; }
  A.H8 = Uint8Array.from(A.Hb, (v) => clamp(v * 200, 0, 160)); A.Hb = null; A.HC = (C >> 1) + 1; A.BK = new Float32Array(J * A.HC); A.UF = new Float32Array(J * A.HC); A.tr = new Float32Array(J * K); A.ln = new Float32Array(J * A.HC); for (let j = 0; j < J; j++) { if ((j & 7) === 0) yield; for (let h = 0; h < A.HC; h++) { const x = X0 + h * 2 * ax, q = Math.sqrt(HH[j] / 12); A.ln[j * A.HC + h] = 1.15 * (g.noise(x * 0.04 / q + 900, j * 3.7, 15) - 0.47) + 0.7 * (g.noise(x * 0.13 / q + 900, j * 5.1, 16) - 0.5); } } // no two tufts lean the same way
 
  // which way the tree's shadow falls comes later
  // the glow, by place along the horizon
  A.gt = new Float32Array(4 * C); for (let c = 0; c < C; c++) { const x = (X0 + c * ax) / ux, a = (x + 640) / 560, b = (x - 960) / 430; A.gt[c] = Math.exp(-a * a); A.gt[c + C] = Math.exp(-a * a * 0.3); A.gt[c + 2 * C] = Math.exp(-b * b); A.gt[c + 3 * C] = Math.exp(-b * b * 0.35); }
  yield; cloudPuffs(A, g); yield;
  { // the oak's shadow on the grass, with the light from the left, and from behind on the right
    const tX = TREE * ux, K = A.K; for (let j = 0; j < J; j++) for (let k = 0; k < K; k++) { const x0 = X0 + k * 4 * ax, x = tk === 1 ? x0 : tX + (x0 - tX) / tk, o = OFF[j] / v.ok, n1 = 0.55 * (g.noise(x * 0.05 + 90, o * 0.12, 51) - 0.5), n2 = g.noise(x * 0.16 + 90, o * 0.4, 52), e = ((x - tX - 270 * ux) / 290) ** 2 + ((o - 30) / 27) ** 2, a = smooth(1.15, 0.55, e + n1) * (0.72 + 0.28 * n2), tr = x > tX - 14 && x < tX + 170 ? smooth(1, 0.5, Math.abs(o - 7 - (x - tX) * 0.1) / 9) * 0.9 : 0; A.fsl[j * K + k] = 1 - 0.85 * Math.max(a, tr); const e2 = ((x - tX + 60 + o * 1.5) / (270 + o * 0.7)) ** 2 + ((o - 96) / 62) ** 2, b = smooth(1.15, 0.5, e2 + n1) * (0.66 + 0.34 * n2), t2 = o < 70 ? smooth(1, 0.5, Math.abs(x - tX + 6 + (o - 6) * 0.9) / (18 + o * 0.12)) * 0.9 : 0; A.fsh[j * K + k] = 1 - 0.85 * Math.max(b, t2); } } A.au = 0; A.lone = 20; A.low = 0.8; A.now = new Uint32Array(n).fill(BLACK); A.leafK = 1; A.shadeAt = 1; yield* buildTree(A, g); yield* laySnow(A, g); buildProps(A, g); yield;
  A.anvil = new Float32Array(12); A.rcol = new Float32Array(C); A.moon = [0, 0]; A.gusts = []; A.gt0 = 0.5; A.breeze = 0; A.windy = 0; A.fr = 0; A.pre = -1; A.ft = 1; A.mf = 1; A.r = 1; A.lag = 0; A.raining = 0; A.sx = -1; A.rf = 0; A.tr12 = new Float32Array(12).fill(1); A.q = 0.05; A.pin = -1; A.mask = g.mask;
  A.L = new Float32Array(LNN); A.Lt = new Float32Array(LNN); A.D = dayAt(0.05, A.S);
  return A;
}

// ---- clouds: heaps of round puffs, each a small ball with its own light, seen as one lumpy surface ----------
function cloudPuffs(A, g) {
  const rnd = g.rand(777), heap = (w, h, out, x0, y0, z0, v0, dep) => { // big lumps, smaller ones on their shoulders, smaller still on those
    const N = Math.max(3, Math.round(w / h * 3.2)); for (let k = 0; k < N; k++) { const u = N > 1 ? (k + 0.5 * rnd()) / (N - 0.5) * 2 - 1 : 0, env = Math.sqrt(Math.max(0.05, 1 - u * u)) * (0.55 + 0.6 * rnd()), r = h * (0.32 + 0.26 * rnd()) * (0.55 + 0.45 * env), x = x0 + u * w * 0.5, y = y0 - Math.max(0, h * env - r) * (0.35 + 0.65 * rnd()); add(out, x, y, z0 + 6 * rnd(), r, v0 + 0.5 * clamp((y0 - y) / h) - 0.1 * u, dep); } };
  const add = (out, x, y, z, r, v, dep) => { out.push(x, y, z, r, v); if (dep > 0) for (let k = 0, m = dep > 1 ? 8 : 5; k < m; k++) { const a = -Math.PI * (-0.12 + 1.24 * ((k + rnd()) / m)), p = 0.35 + 1.2 * Math.sqrt(rnd()), q = r * Math.sin(p) * 0.92; add(out, x + Math.cos(a) * q, y + Math.sin(a) * q * 0.94, z + r * Math.cos(p) * 0.8, r * (0.3 + 0.24 * rnd()), v + (0.15 * Math.sin(-a) - 0.13 * Math.cos(a)) * Math.sin(p), dep - 1); } };
  A.cum = []; const span = A.X1 - A.X0 + 500;
  for (const [fx, y, s] of [[0.02, 196, 0.42], [0.13, 60, 0.8], [0.2, 214, 0.3], [0.31, 150, 0.6], [0.4, -210, 1.5], [0.47, 205, 0.36], [0.57, 40, 0.9], [0.66, 168, 0.5], [0.72, -300, 1.7], [0.8, 212, 0.3], [0.86, -60, 1.15], [0.95, 120, 0.7]]) { const p = [], w = (120 + 130 * rnd()) * s, h = (44 + 26 * rnd()) * s; heap(w, h, p, 0, 0, 0, 0.28, 2); if (rnd() < 0.7) heap(w * 0.5, h * 0.6, p, w * (rnd() - 0.5) * 0.7, 0, 5, 0.3, 1); const v = 0.6 + 0.9 * s; if (s < 0.4) continue; A.cum.push({ sn: 1, x: fx * span + 31 * (0.5 + 1.3 * s), y, s, p: Float32Array.from(p), v, ph: rnd() * TAU }); }
  if (A.small) { const r2 = g.rand(4242), hp2 = (w, h, out, x0, y0) => { const N = Math.max(4, Math.round(w / h * 3.4)); for (let k = 0; k < N; k++) { const u = (k + 0.5 * r2()) / (N - 0.5) * 2 - 1, env = Math.sqrt(Math.max(0.05, 1 - u * u)) * (0.5 + 0.7 * r2()), r = h * (0.3 + 0.28 * r2()) * (0.5 + 0.5 * env), x = x0 + u * w * 0.5, y = y0 - Math.max(0, h * env - r) * (0.35 + 0.65 * r2()); add(out, x, y, 6 * r2(), r, 0.28 + 0.5 * clamp((y0 - y) / h) - 0.1 * u, 2); } };
    for (const [fx, y, s, wd] of [[0.655, -372, 2.9, 1], [0.44, -500, 1.35, 1.2], [0.24, -190, 1.7, 1.1], [0.985, -430, 1.7, 1.1]]) { const p = [], w = 150 * s * wd, h = 58 * s; hp2(w, h, p, 0, 0); hp2(w * 0.42, h * 1.15, p, -w * 0.12, 0); for (let u = -0.45; u < 0.46; u += 0.9 / Math.ceil(w / 26)) add(p, u * w, -h * 0.1, 8 + 5 * r2(), h * (0.2 + 0.08 * r2()) * (1 - 0.8 * Math.abs(u) ** 1.5), 0.3, 1); const v = 0.5 + 0.35 * s; A.cum.push({ sn: 1, x: fx * span, y, s, p: Float32Array.from(p), v, ph: r2() * TAU, hi: 1 }); } }
  { const r3 = g.rand(515), turret = (p, x0, w, h, z) => { const N = Math.max(2, Math.round(h / w * 2.5)), far = w < 60; for (let k = 0; k <= N; k++) { const t = k / N, sw = w * (0.46 - 0.12 * t + 0.09 * Math.sin(t * 7 + x0)) * (1 - 0.55 * smooth(0.72, 1, t)); for (const e of [-1, 0, 1]) { const r = w * (0.2 + 0.13 * r3()) * (e ? 1 : 1.25); add(p, x0 + e * Math.max(0, sw - r * 0.55) + (r3() - 0.5) * w * 0.14, -t * h * (0.94 + 0.12 * r3()) - r * 0.2, z + (e ? 0 : r * 0.7) + 5 * r3(), r, 0.2 + 0.58 * t - 0.13 * e, e || far ? 1 : 2); } } }; // spring: clean white towers with shoulders, and a shower trailing from the heavy ones
    const cloud = (X, y, w, h, sh) => { const p = [], s = w / 150, n = 5 + ((r3() * 2) | 0), top = 0.24 + 0.2 * r3(), t2 = top + 0.3 + 0.12 * r3(); for (let k = 0; k < n; k++) { const u = (k + 0.5) / n, e = Math.max(Math.exp(-(((u - top) / 0.22) ** 2)), 0.62 * Math.exp(-(((u - t2) / 0.2) ** 2))); turret(p, (u - 0.5) * w * 1.1, w * (0.26 + 0.1 * e), h * (0.2 + 0.74 * e) * (0.86 + 0.28 * r3()), 12 * e); } for (let u = -0.6; u < 0.61; u += 0.11) add(p, u * w, -w * 0.05, 8 + 8 * r3(), w * (0.075 + 0.05 * r3()) * (1 - 0.7 * Math.abs(u)), 0.2, 1); const v = 0.5 + 0.5 * s; A.cum.push({ sn: 0, w, sh, x: (X + 250 - A.X0 - 31 * v + 9 * span) % span, y, s, p: Float32Array.from(p), v, ph: r3() * TAU, hi: y < 0 ? 1 : 0 }); };
    if (A.small) { cloud(520, -165, 330, 300, 0); cloud(1080, -110, 260, 250, 0.5); cloud(90, -330, 210, 140, 0); cloud(900, -440, 180, 90, 0); cloud(1010, 196, 118, 84, 1); cloud(790, 206, 66, 36, 0.8); cloud(-60, 190, 100, 58, 0.9); cloud(-330, 205, 60, 30, 0.6); cloud(250, 210, 74, 34, 0.4); cloud(1300, 185, 110, 70, 0.7); cloud(-650, 180, 110, 70, 0.7); }
    else { cloud(840, -190, 260, 260, 0.4); cloud(60, -260, 230, 190, 0); cloud(1130, -60, 200, 190, 0.7); cloud(950, 152, 116, 88, 1); cloud(-70, 160, 100, 60, 0.9); cloud(-330, 172, 64, 34, 0.6); cloud(200, 176, 80, 34, 0.4); cloud(1290, 150, 120, 80, 0.7); cloud(-650, 150, 110, 70, 0.7); } }
  // the thunderhead: a mountain a hundred kilometres off. few, huge, soft billows; its left side to the sun, its right side in its own shade
  const t = [], TV = (x, y) => 0.5 * smooth(-30, 170, y) - 0.12 + 0.24 * smooth(120, 430, y) - 0.36 * clamp(x / 260, -1, 1), bil = (x, y, z, r, k) => { t.push(x, -y, z, r, TV(x, y)); for (let e = 0; e < k; e++) { const a = -Math.PI * (-0.08 + 1.16 * (e + 0.2 + 0.6 * rnd()) / k), p = 0.55 + 0.75 * rnd(), q = r * Math.sin(p), qr = r * (0.36 + 0.2 * rnd()), qx = x + Math.cos(a) * q, qy = y - Math.sin(a) * q * 0.95, qz = z + r * Math.cos(p) * 0.85; t.push(qx, -qy, qz, qr, TV(qx, qy) - 0.1 * Math.cos(a)); for (let m = 0; m < 4; m++) { const b = -Math.PI * (0.02 + 0.96 * (m + rnd()) / 4), w = qr * 0.85, c = qr * (0.3 + 0.2 * rnd()); t.push(qx + Math.cos(b) * w, -qy + Math.sin(b) * w, qz + qr * 0.35, c, TV(qx, qy) - 0.14 * Math.cos(b) + 0.05); } } };
  for (const [x, y, z, r, k] of [[4, 366, 6, 92, 0], [-52, 340, 8, 70, 6], [62, 336, 6, 76, 6], [-6, 282, 16, 96, 8], [-92, 250, 10, 64, 6], [98, 246, 6, 78, 6], [26, 190, 34, 100, 6], [-66, 168, 40, 88, 7], [-158, 146, 20, 64, 6], [172, 150, 14, 76, 6], [104, 92, 46, 96, 5], [-10, 80, 60, 96, 5], [-122, 72, 54, 80, 6], [-226, 62, 26, 52, 6], [252, 66, 20, 62, 6], [200, 24, 50, 66, 4], [-196, 20, 56, 56, 4], [-60, 10, 70, 70, 4], [70, 6, 70, 74, 4], [-300, 12, 24, 38, 5], [336, 14, 22, 44, 5]]) bil(x, y, z, r, k);
  A.tow = Float32Array.from(t); A.pl = new Float32Array(8 * 16000); A.np = 0;
}
// where every puff will be in the next picture
function gather(A, T, D) {
  const P = A.pl; let m = 0; const span = A.X1 - A.X0 + 500;
  const put = (x, y, z, r, v, w, b, fd, least = 1.1) => { if (m < 16000 && r > least) { const k = m++ * 8; P[k] = x; P[k + 1] = y; P[k + 2] = z; P[k + 3] = r; P[k + 4] = v; P[k + 5] = w; P[k + 6] = b; P[k + 7] = fd; } };
  if (D.cum > 0.02) for (const c of A.cum) { const sw_ = c.sn === 1 ? smooth(0.1, 0.9, D.se[1]) : smooth(0.1, 0.9, D.se[0]); if (sw_ < 0.02) continue; const x = A.X0 - 250 + ((c.x + T * c.v) % span), p = c.p, w = (1 - Math.max(D.tow * smooth(0, 0.5, D.grow) * smooth(620, 380, Math.abs(x - A.towX)) * smooth(-420, -300, c.y), D.far * smooth(420, 260, Math.abs(x - A.farX)))) * (1 - D.tow * smooth(0.25, 0.8, D.grow)) * (c.hi ? smooth(0.5, 0.95, D.cum) : clamp(D.cum * 1.25 - 0.25 * (0.5 + 0.5 * Math.sin(T * 0.013 + c.ph)), 0, 1)) * sw_, br = (0.9 + 0.1 * Math.sin(T * 0.021 + c.ph * 2)) * (0.45 + 0.55 * w); for (let e = 0; e < p.length; e += 5) put(x + p[e] * br, c.y + p[e + 1] * br, p[e + 2] - 200 + 40 * c.s, p[e + 3] * br, p[e + 4], Math.min(1, w * 1.6), c.y + 3 * c.s, c.sn === 0 ? Math.min(13, 2 + 9 * c.s) : 13); }
  const t = A.tow, go = (x0, y0, s, gr, w, boil) => { const kx = (0.42 + 0.58 * gr) * s, ky = (0.1 + 0.9 * gr) * s, kr = (0.3 + 0.7 * gr) * s; for (let e = 0; e < t.length; e += 5) put(x0 + t[e] * kx + 3 * s * Math.sin(boil * 0.043 + e), y0 + t[e + 1] * ky - 3 * s * Math.sin(boil * 0.037 + e * 1.7), t[e + 2] * s * A.v.tz, t[e + 3] * kr * (1 + 0.07 * Math.sin(boil * 0.05 + e * 0.7)), t[e + 4], w, y0 + (4 + gr * (10 + 4 * Math.sin(t[e] * 0.021 + 1) + 2 * Math.sin(t[e] * 0.063 + boil * 0.01))) * s, (7 + 11 * gr) * s, 2.7); };
  if (D.tow > 0.02) go(A.towX, 190, A.v.tows, D.grow, D.tow, T);
  if (D.far > 0.02) go(A.farX, 216, A.v.fars, 1, D.far, T);
  A.np = m;
}
function splat(A, F, k0, k1) {
  const { pl: P, C, R, ax, ay, X0, YF: Y0 } = A, { H, V, E } = F, mask = A.mask;
  for (let k = k0; k < k1; k++) { const o = k * 8, x = P[o], y = P[o + 1], z = P[o + 2], r = P[o + 3], v = P[o + 4], w = P[o + 5], b = P[o + 6], fd = P[o + 7], ir = 1 / r, sk = r * 0.72, isk = 0.5 / sk, r0 = Math.max(1, Math.floor((y - r - Y0) / ay)), r1 = Math.min(R - 2, (Math.min(y + r, b) - Y0) / ay), c0 = Math.max(1, Math.floor((x - r - X0) / ax)), c1 = Math.min(C - 2, (x + r - X0) / ax);
    for (let rr = r0; rr <= r1; rr++) { const yy = Y0 + (rr + 0.5) * ay, dy = (yy - y) * ir, e0 = 1 - dy * dy; if (e0 <= 0) continue; const bw = w * (b - yy > fd ? 1 : (b - yy) / fd); if (bw <= 0) continue;
      for (let c = c0, i = rr * C + c0, dx = (X0 + (c0 + 0.5) * ax - x) * ir, sx = ax * ir; c <= c1; c++, i++, dx += sx) { const e = e0 - dx * dx; if (e <= 0 || !(mask[i] || mask[i - 10] || mask[i + 10] || mask[i - 6 * C] || mask[i + 6 * C])) continue; const h = z + r * Math.sqrt(e), d = h - H[i]; if (d >= sk) { H[i] = h; V[i] = v; } else if (d > -sk) { const m = (d + sk) * isk; H[i] += d * m + sk * m * (1 - m); V[i] += (v - V[i]) * m; } const q = e * bw; if (q > E[i]) E[i] = q; } } }
}

const BOW = [[150, 60, 40], [205, 70, 48], [220, 130, 50], [205, 190, 70], [90, 180, 90], [60, 140, 190], [70, 80, 180], [96, 62, 150]];
// one picture of sky and far land, a few scattered rows at a time, never in view while it is being painted
const HIGH = { rip: [[0, 1], [0.12, 0.9], [0.21, 0], [0.9, 0], [0.96, 0.85], [1, 1]], vei: [[0, 0], [0.12, 0], [0.22, 1], [0.29, 1], [0.34, 0], [1, 0]], str: [[0, 0], [0.54, 0], [0.585, 1], [0.66, 0.8], [0.74, 0.45], [0.79, 0], [1, 0]] }; // what the high clouds are like through the day
const tb = (x, y) => { const X = x | 0, Y = y | 0, f = x - X, g = y - Y, p = X & 511, p1 = (X + 1) & 511, q = (Y & 511) << 9, q1 = ((Y + 1) & 511) << 9, a = NF[q | p], b = NF[q | p1], c = NF[q1 | p], d = NF[q1 | p1]; return a + (b - a) * f + (c - a) * g + (a - b - c + d) * f * g; }; // tq without steps
const wl4 = (X, y) => 2 * tb(X * 0.03 + 60, y * 0.05 + 200);
function paint(A, base, F, r0, step, L, D, T) {
  const La = D.land || A.La, wi = D.wi || 0, { C, R, ax, ay, X0, YF: Y0, kind, Lh, Lf, Lu, Lv, W, ux } = A, mask = A.mask, { H, V, E } = F, G = A.gt;
  let lx = D.sunx * 0.78, ly = -D.suny * 0.75, lz = 0.5; { const l = 1 / Math.hypot(lx, ly, lz); lx *= l; ly *= l; lz *= l; }
  const cir = 0.42 * D.cir, bow = D.bow, bx = 650 * ux, by = HOR + 14, RB = A.v.rb, zen = A.v.zen, hi = A.small, mx = A.moon[0], my = A.moon[1], ml = D.mlit, din = D.in, dout = D.out, rin = D.rin, rout = D.rout, an = A.anvil, wet = D.wet, hzk = L[nHZ], shk = L[nSH], NORM = 1 / 150, B = A.under, sX = A.sunX, sY = D.suny2, dsc = D.disc, heaps = D.cum > 0.02 || D.tow > 0.02 || D.far > 0.02, lead = 0.75 * smooth(-1.18, -0.7, rin), nst = L[nST], mw = hi && nst > 0.02, se = D.se || A.S, ho = se[1] + 0.5 * se[0], lid = se[2] + se[3], sk9 = D.sk9 || 0, vs9 = 1 + 0.7 * se[2] - 0.2 * se[3], soft9 = 1 - 0.5 * se[3], rip = hi ? key(HIGH.rip, D.hr || 0) * se[1] : 0, vei = hi ? key(HIGH.vei, D.hr || 0) * (se[0] + se[1]) : 0, str = hi ? key(HIGH.str, D.hr || 0) * (1 - 0.35 * nst) * ho : 0, W4 = D.mw, SH = A.shf, shw = D.shaft * se[0], mac = D.mac, bars = D.bars, ice = D.ice, halo = D.halo * (0.75 + 0.25 * Math.sin(T * 0.05)), aur = D.aur * smooth(-0.35, 0.5, Math.sin(T * 0.017 - 0.2)), MR = A.moon[2] || 14.5, mk = rip + vei + str;
  for (let r = r0; r < R; r += step) {
    const y = Y0 + (r + 0.5) * ay, h = HOR - y, hp = Math.max(0, h), e = clamp(h / zen); let k = 1; while (k < 4 && STOPS[k] < e) k++; const f = smooth(STOPS[k - 1], STOPS[k], e) * 0.5 + clamp((e - STOPS[k - 1]) / (STOPS[k] - STOPS[k - 1])) * 0.5, a = k * 3 - 3, b = k * 3;
    const s0 = L[a] + (L[b] - L[a]) * f, s1 = L[a + 1] + (L[b + 1] - L[a + 1]) * f, s2 = L[a + 2] + (L[b + 2] - L[a + 2]) * f, gv = Math.exp(-((hp / 100) ** 1.2)), gw = Math.exp(-((hp / 330) ** 2)) * 0.36;
    const calm = 0.45 * Math.exp(-hp / 40), kp = 300 / (hp + 330), cu0 = 900 - T * 0.5, vv = 175 * Math.log(hp + 70) + 30, gap = smooth(-6, 44, h), rf = smooth(520, 60, h);
    const m1 = Math.exp(-(((y - 268) / (y < 268 ? 15 : 34)) ** 2)) * D.mist, my1 = y * 1.7 + 400;
    for (let c = 0, i = r * C; c < C; c++, i++) {
      if (!mask[i]) continue; const kd = kind[i]; if (kd === 3) continue; const X = X0 + (c + 0.5) * ax, xf = X / W, gL = (gv * G[c] + gw * G[c + C]) * L[nGL], gR = (gv * G[c + 2 * C] + gw * G[c + 3 * C]) * L[nGR];
      let x = s0 + (L[oGL] - s0) * gL, yy = s1 + (L[oGL + 1] - s1) * gL, z = s2 + (L[oGL + 2] - s2) * gL; x += (L[oGR] - x) * gR; yy += (L[oGR + 1] - yy) * gR; z += (L[oGR + 2] - z) * gR;
      const lr = A.Lr[i], w1 = (tq(X * 0.33 + 900, y * 0.4 + 900) - 0.5), ra = rout < rin ? smooth(rout - 0.2, rout + 0.25, xf + w1 * 0.4) * smooth(rin + lead, rin + lead - 0.5, xf + w1 * 0.4) : 0; // out in the valley it rains well before it does here
      if (mw && h > 60) { // the Milky Way, leaning over the hill, with its dark lanes
        const wv = tq(X * 0.3 + 300, y * 0.3 + 700) - 0.5, t = y + W4[0] + (X - 480) * W4[1] + 90 * wv, d = t / W4[2], b = Math.exp(-d * d) * nst * W4[3]; if (b > 0.01) { const n1 = tq(X * 0.8 + 200, y * 0.8 + 900), n2 = tq(X * 2.3 + 50, y * 2.3 + 400), lane = smooth(0.62, 0.4, tq(X * 0.62 + 900 + y * 0.3, y * 0.62 + 120 + 60 * wv)) * Math.exp(-(((t - 14) / 44) ** 2)), q = b * (0.35 + 1.1 * n1 * n1 + 0.45 * (n2 - 0.4)) * (1 - 0.82 * lane) * smooth(120, 380, h), wm = clamp(0.5 + (X - 480) / 900); x += q * (50 + 24 * wm); yy += q * (56 + 8 * wm); z += q * (84 - 10 * wm); } }
      if (dsc > 0.01) { const dx = (X - sX), dy = (y - sY), d = Math.sqrt(dx * dx + dy * dy), hl = (Math.exp(-d / 26) * 0.5 + Math.exp(-d / 130) * 0.26) * dsc; x += (255 - x) * hl; yy += (214 - yy) * hl * 0.92; z += (140 - z) * hl * 0.7; const dc = clamp((12 - d) / 1.6) * dsc; x += (255 - x) * dc; yy += (240 - yy) * dc; z += (196 - z) * dc; }
      if (kd === 0 || La[i] >>> 24 < 255) {
        if (ml > 0.01) { const dx = X - mx, dy = y - my, d = Math.sqrt(dx * dx + dy * dy), hl = (Math.exp(-d / 34) * 0.42 + Math.exp(-d / 150) * 0.2) * ml; x += 150 * hl; yy += 170 * hl; z += 190 * hl; const dc = clamp((MR - d) / 1.1); if (dc > 0) { const s = 0.8 + 0.42 * (tq(dx * 5 + 830, dy * 5 + 77) - 0.5) - 0.12 * clamp(d / 14); const q = dc * ml; x += (226 * s - x) * q; yy += (222 * s - yy) * q; z += (204 * s - z) * q; } }
        // the thunderhead's anvil: ice combed out flat by the high wind
        for (let q = 0; q < 2; q++) { const o = q * 6, al = an[o + 5]; if (al < 0.01) continue; const u = (X - an[o]) / (X < an[o] ? an[o + 2] : an[o + 3]), au = u < 0 ? -u : u; if (au > 1.25) continue; const v = (y - an[o + 1] + 16 * u * (u > 0 ? 1 : 0)) / an[o + 4], tk = 1.05 - 0.66 * au + 0.9 * Math.exp(-au * au * 9), st = tq(X * 0.22 / an[o + 4] * 40 + 700, y * 1.7 + 200 + X * 0.1) - 0.5, st2 = tq(X * 0.9 + 100, y * 3.1 + 700) - 0.5; const t = v + 0.42 * st + 0.2 * st2; if (t < -0.3 || t > tk + 0.4) continue;
          const aa = al * smooth(-0.16, 0.1, t) * smooth(tk + 0.3, tk - 0.35, t) * smooth(1.2, 0.72, au + 0.5 * st + 0.2 * st2) * 0.94, li = clamp(0.95 - 0.8 * (v / tk) + 0.5 * st + 0.35 * st2 + 0.28 * u * D.sunx); const c0 = L[oCS] + (L[oCL] - L[oCS]) * li, c1 = L[oCS + 1] + (L[oCL + 1] - L[oCS + 1]) * li, c2 = L[oCS + 2] + (L[oCL + 2] - L[oCS + 2]) * li; x += (c0 - x) * aa; yy += (c1 - yy) * aa; z += (c2 - z) * aa; }
        if (aur > 0.01 && h > 30) { // northern light: a curtain or two, very soft, hung from nothing
          for (let q = 0; q < 2; q++) { const y0 = HOR - 150 - 130 * q + 46 * sn(X * 0.0052 + T * 0.021 + q * 2 + 40) + 24 * sn(X * 0.013 - T * 0.016 + 30 + q), dy = y0 - y, up = dy < 0 ? Math.exp(-dy * dy / 420) : Math.exp(-dy / (120 + 60 * q)); if (up < 0.02) continue; const ry = 0.3 + 0.9 * tb(X * 0.55 + 700 + T * 0.7 + 200 * q, 40 + T * 0.03) * (0.6 + 0.8 * tb(X * 0.13 + 300 - T * 0.2, 90 + 60 * q)), a = aur * up * ry * (q ? 0.55 : 1), vi = clamp(dy / 190); x += a * (12 + 40 * vi); yy += a * (74 - 40 * vi); z += a * (54 + 8 * vi); } }
        if (ice > 0.01 && h > 18) { // winter: ice drawn out thin as breath, and the ring it makes round a low sun
          const wq = tb(X * 0.1 + 500, y * 0.16 + 700) - 0.5, f = y * 1.5 + X * 0.34 + 150 * wq, n1 = tb(X * 0.05 + f * 0.1 + 300 - T * 0.05, f * 0.5 + 900), n2 = tb(X * 0.16 + 100 - T * 0.05, f * 1.9 + 500), q = 0.27 * ice * smooth(18, 150, h) * smooth(0.4, 0.95, n1 * 0.74 + n2 * 0.34) * (0.55 + 0.45 * wl4(X, y)); x += (L[oCL] - x) * q; yy += (L[oCL + 1] - yy) * q; z += (L[oCL + 2] - z) * q; }
        if (halo > 0.01) { const dx = X - sX, dy = y - sY, d = Math.sqrt(dx * dx + dy * dy); if (d < 200) { const e = (d - 118) / (d < 118 ? 3.6 : 11), rg = halo * 0.2 * Math.exp(-e * e) * (dy > 0 ? 0.7 : 1), rd = d < 119 ? 1 : 0.86; x += (255 - x) * rg; yy += (236 * rd - yy) * rg; z += (214 * rd - z) * rg; const pl = halo * 0.42 * Math.exp(-dx * dx / (26 + Math.abs(dy) * 0.16)) * Math.exp(-Math.abs(dy) / (dy < 0 ? 46 : 26)); x += (255 - x) * pl; yy += (214 - yy) * pl; z += (160 - z) * pl; for (let q = -1; q < 2; q += 2) { const u = (dx - q * 121) / (dx * q > 121 ? 13 : 5), v = dy / 8, a = halo * 0.5 * Math.exp(-u * u - v * v); if (a > 0.01) { x += (255 - x) * a; yy += (222 - yy) * a; z += (178 - z) * a; } } } }
        if (mac > 0.01 && h > 90) { // autumn: a mackerel sky, row behind row, each little cloud lit from under
          const ip = 1 / (h + 210), u = (X - 300) * 900 * ip + 3000, v = 7.2e5 * ip, big_ = tb(u * 0.06 + 80 + T * 0.02, v * 0.1 + 344), ev = mac * smooth(170, 330, h) * smooth(0.3, 0.72, big_);
          if (ev > 0.01) { const w = tb(u * 0.13 + 40, v * 0.13 + 90) - 0.5, w2 = tq(u * 0.5 + 640, v * 0.5 + 290) - 0.5, B1 = (v + u * 0.2 + w * 210 + w2 * 34 - T * 0.05) * 0.158, B2 = (u * 0.95 - v * 0.16 + w * 260 - w2 * 60) * 0.12, n = tq(u * 1.1 + 100, v * 1.4 + 400) - 0.5, n2 = tq(u * 2.6 + 310, v * 3 + 130) - 0.5, t = 0.36 * sn(B1 + 400) + 0.15 * sn(B2 + 400) + 1.25 * n + 0.6 * n2 + 0.5 * (ev - 0.45), q = 0.52 * ev * smooth(-0.32, 0.78, t), li = clamp(0.5 - 0.42 * sn(B1 + 401.1) + 0.55 * n2); x += (L[oCS] + (L[oCL] * 1.05 - L[oCS]) * li - x) * q; yy += (L[oCS + 1] + (L[oCL + 1] - L[oCS + 1]) * li - yy) * q; z += (L[oCS + 2] + (L[oCL + 2] * 0.96 - L[oCS + 2]) * li - z) * q; } }
        if (bars > 0.01 && h > 14 && h < 270) { // and long low streets of cloud over the valley, their undersides burning
          const sc_ = 0.5 + h * 0.006, yb = y / sc_, xb = X / sc_, f0 = (yy9) => tb(xb * 0.085 + 40 * k9 + 200 - T * 0.03, yy9 * 1.5 + 500) * 0.72 + 0.28 * tq(xb * 0.42 + 1400, yy9 * 2.6 + 1100), k9 = 1, a = f0(yb), b = a > 0.5 ? f0(yb + 3.4) : a, ev = bars * smooth(14, 40, h) * smooth(270, 150, h), q = 0.8 * ev * smooth(0.52, 0.68, a) * (1 - 0.8 * Math.exp(-((X - sX) * (X - sX) + (y - sY) * (y - sY) * 2.5) / 2600)), li = clamp(0.44 + (a - b) * 6.5 - 0.0006 * (X - sX)); if (q > 0.005) { x += (L[oCS] + (L[oCL] * 1.04 - L[oCS]) * li - x) * q; yy += (L[oCS + 1] + (L[oCL + 1] * 0.97 - L[oCS + 1]) * li - yy) * q; z += (L[oCS + 2] + (L[oCL + 2] * 0.9 - L[oCS + 2]) * li - z) * q; } }
        if (shw > 0.01) for (let q = 0; q < 20; q += 5) { const y0 = SH[q + 1], w = SH[q + 2]; if (w === 0) break; const dn = (y - y0) / (y0 < 0 ? 210 : HOR - y0 + 8); if (dn < -0.04 || dn > 1.05) continue; const u = (X - SH[q] + dn * w * 0.9) / (w * (1 + 0.25 * dn)); if (u < -1.25 || u > 1.25) continue; const st = tb(X * 0.9 + dn * w * 0.8 + 700 - T * 0.4, 60 + dn * 9), a = 0.5 * shw * SH[q + 3] * smooth(1.2, 0.3, Math.abs(u) + 0.7 * (st - 0.5)) * smooth(-0.04, 0.12, dn) * smooth(1.05, y0 < 0 ? 0.1 : 0.7, dn) * (0.55 + 0.9 * st); x += (L[oCS] * 0.86 + L[oHZ] * 0.16 - x) * a; yy += (L[oCS + 1] * 0.9 + L[oHZ + 1] * 0.16 - yy) * a; z += (L[oCS + 2] * 0.95 + L[oHZ + 2] * 0.16 - z) * a; }
        if (cir > 0.01 && h > 120) { const q = cir * smooth(120, 360, h) * smooth(0.5, 0.95, tq(X * 0.14 + y * 0.1 + 900 - T * 0.12, y * 0.62 + 40 * w1 + 300) + 0.25 * (tq(X * 0.5 + 100, y * 2.6 + 700) - 0.5)); if (q > 0.004) { x += (L[oCL] - x) * q; yy += (L[oCL + 1] - yy) * q; z += (L[oCL + 2] - z) * q; } }
        if (mk > 0.01 && h > 230) { // very high and thin: ripples on the sunny side, veils drawn to the anvil, or strips lit from below, after the hour
          const ed = smooth(230, 400, h), wl = tb(X * 0.16 + 700, h * 0.2 + 300) - 0.5, ip = 1 / (h + 250), u = (X - 300) * 1120 * ip + 3000, v = 1e6 * ip;
          if (rip > 0.01) { const dx = (X - 60) / 470, dy = (h - 660) / 330, ev = rip * ed * smooth(1.05, 0.15, Math.sqrt(dx * dx + dy * dy) + wl * 0.7);
            if (ev > 0.01) { const w = tb(u * 0.22 + 40, v * 0.22 + 90) - 0.5, w2 = tb(u * 0.3 + 1300, v * 0.3 + 20) - 0.5, B1 = (v * 0.94 + u * 0.34 - T * 0.05 + w * 150) * 0.165, n = tb(u * 0.9 + 100 + w2 * 60, v * 1.1 + 400) - 0.5, n2 = tb(u * 2.1 + 610, v * 2.4 + 130) - 0.5, t = 0.46 + 0.27 * sn(B1 + 400 + 5 * w2 + 2.2 * n) + 1.0 * n + 0.45 * n2, q = 0.34 * ev * smooth(0.12, 1.02, t + 0.35 * (ev - 0.6)), li = clamp(0.8 + 0.6 * n2 - 0.3 * dx); x += (L[oCS] + (L[oCL] - L[oCS]) * li - x) * q; yy += (L[oCS + 1] + (L[oCL + 1] - L[oCS + 1]) * li - yy) * q; z += (L[oCS + 2] + (L[oCL + 2] - L[oCS + 2]) * li - z) * q; } }
          if (vei > 0.01) { const dx = X - an[0], dy = an[1] - y, d = Math.max(60, dx + 620), ev = vei * ed * smooth(0, 90, dy - 0.05 * dx) * smooth(330, 110, dy + wl * 200) * smooth(1450, 800, d) * smooth(260, 620, d);
            if (ev > 0.01) { const f = (dy * 620) / d + 0.03 * d, n = tb(f * 0.8 + 300, d * 0.13 + 100), n2 = tb(f * 2.2 + 700, d * 0.24 + 500), q = 0.3 * ev * smooth(0.3, 0.85, n * 0.72 + n2 * 0.28); x += (L[oCL] - x) * q; yy += (L[oCL + 1] - yy) * q; z += (L[oCL + 2] - z) * q; } }
          if (str > 0.01) { const ev = str * ed * smooth(820, 560, h + wl * 160) * smooth(1000, 520, X + wl * 300);
            if (ev > 0.01) { const w = tb(u * 0.2 + 640, v * 0.2 + 190) - 0.5, rv = v + u * 0.16 + w * 150, n = tb(u * 0.36 + 220, rv * 0.7 + 60), n2 = tb(u * 0.95 + 90, rv * 1.6 + 310) - 0.5, ph = rv * 0.052 + 400, t = 0.42 * sn(ph) + (n - 0.5) * 1.5 + 0.35 * n2, q = 0.46 * ev * smooth(-0.05, 0.75, t), li = clamp(0.55 + 0.5 * sn(ph - 1.5) + 0.5 * n2); /* the side toward the horizon catches the light */
              const c0 = L[oCS] + (L[oCL] * 1.06 + 8 - L[oCS]) * li, c1 = L[oCS + 1] + (L[oCL + 1] * (0.84 + 0.16 * li) - L[oCS + 1]) * li, c2 = L[oCS + 2] + (L[oCL + 2] * 1.04 - L[oCS + 2]) * li; x += (c0 - x) * q; yy += (c1 - yy) * q; z += (c2 - z) * q; } } }
        if (heaps && (E[i] > 0 || (i > 9 * C && i < A.n - 9 * C && E[i - 15] + E[i + 15] + E[i - 8 * C] + E[i + 8 * C] + E[i - 7 - 4 * C] + E[i + 7 + 4 * C] + E[i - 7 + 4 * C] + E[i + 7 - 4 * C] > 0))) { const sf_ = smooth(40, 330, h), wa = tq(X * 0.9 + 300, y * 1.0 + 500) - 0.5, wb = tq(X * 0.9 + 1200, y * 1.0 + 200) - 0.5, wc = tq(X * 2.6 + 200, y * 2.8 + 900) - 0.5, fl = i > 9 * C && i < A.n - 9 * C ? (E[i] <= 0 ? (E[i - 3 * C] > 0 || E[i - 6 * C] > 0 || E[i - 3 * C + 8] > 0 || E[i - 3 * C - 8] > 0 ? -1 : 1) : E[i + 2 * C] <= 0 ? 0 : E[i + 4 * C] <= 0 ? 0.4 : E[i + 7 * C] <= 0 ? 0.7 : 1) : 0, ii = i + ((wa * 11 + wc * 0.9 + 20.5) | 0) - 20 + (((wb * 6 * fl + wc * 0.5 * fl + 20.5) | 0) - 20) * C, ce = fl >= 0 && ii > C && ii < A.n - C ? E[ii] : 0; /* fl: their undersides stay flat */ if (ce > 0.002) { // the edges of the heaps are pushed about, so nothing stays round
          const nz = tq(X * 1.1 + 300, y * 1.3 + 500) - 0.5, nf = tq(X * 3.3 + 900, y * 3.7 + 100) - 0.5, al = smooth(0.03, 0.75 - 0.4 * sf_, ce + (nz * (0.35 + 0.4 * sf_) + nf * 0.3 * sf_) * Math.min(1, ce * 3.5)); if (al > 0.004) {
            let gx = (H[ii + 3] - H[ii - 3]) / (6 * ax) + wa * 0.8, gy = (H[ii + C] - H[ii - C]) / (2 * ay) + wb * 0.8; gx = gx > 1.5 ? 1.5 : gx < -1.5 ? -1.5 : gx; gy = gy > 1.5 ? 1.5 : gy < -1.5 ? -1.5 : gy; const dt = (-gx * lx - gy * ly + lz) / Math.sqrt(gx * gx + gy * gy + 1);
            let li = clamp(V[ii] * 1.12 + dt * (0.22 + 0.12 * sf_) - 0.14 + nz * 0.26 + nf * 0.12 * sf_); li = li * li * (3 - 2 * li); let c0 = L[oCS] + (L[oCL] - L[oCS]) * li, c1 = L[oCS + 1] + (L[oCL + 1] - L[oCS + 1]) * li, c2 = L[oCS + 2] + (L[oCL + 2] - L[oCS + 2]) * li; const hz = 0.12 + 0.58 * Math.exp(-hp / 95); c0 += (x - c0) * hz; c1 += (yy - c1) * hz; c2 += (z - c2) * hz; x += (c0 - x) * al; yy += (c1 - yy) * al; z += (c2 - z) * al; } } }
        for (let q = 0; q < 12; q += 6) { const al = B[q + 4]; if (al < 0.01 || y < B[q + 1] - 60) continue; // its base: flat and dark, and the rain that hangs out of it, gone to haze where it meets the hills
          const u = (X - B[q] - 0.16 * (y - B[q + 1])) / B[q + 2], au = u < 0 ? -u : u; if (au > 1.15) continue; const dn = (y - B[q + 1]) / (HOR - B[q + 1]), st = tq(X * 0.5 + y * 0.09 + 900 - T * 0.2, y * 0.05 + 300) * 0.6 + 0.4 * tq(X * 1.5 + y * 0.26 + 100, y * 0.06 + 700), k1 = al * smooth(1.02, 0.55, au + 0.3 * w1) * smooth(-1.1, 0.05, dn) * (dn < 0 ? 0.88 : 0.88 * (1 - 0.45 * dn) + 0.7 * Math.min(1, dn * 3) * (st - 0.5)), j = B[q + 3] * smooth(0.1, 1, dn), kk = clamp(k1);
          x += (L[oCS] * 0.72 + (L[oHZ] * 0.8 - L[oCS] * 0.72) * j - x) * kk; yy += (L[oCS + 1] * 0.74 + (L[oHZ + 1] * 0.82 - L[oCS + 1] * 0.74) * j - yy) * kk; z += (L[oCS + 2] * 0.8 + (L[oHZ + 2] * 0.88 - L[oCS + 2] * 0.8) * j - z) * kk; }
        // the storm's ceiling, running away to the horizon
        const cw1 = xf + w1 * (0.3 + 0.3 * lid) - (0.00055 + 0.0009 * lid) * hp + 0.5 * Math.exp(-hp / 80), cv = dout < din ? smooth(dout - 0.16, dout + 0.12, cw1) * smooth(din + 0.05 + 0.2 * lid, din - 0.06 - 0.3 * lid, cw1) : 0;
        if (cv > 0.004) {
          const u = (X - 200) * kp * 0.66 + cu0, v9 = vv * vs9 + sk9, ru = u * 0.8 + v9 * 0.6, rv = v9 * 0.8 - u * 0.6 + 4e3, n1 = tq(ru * 0.55, rv * 0.55), wu = u * 1.25 + 34 * n1, wv = v9 * 1.25 + 60 * n1, n2 = tq(wu, wv), n5 = tq(wu + 1.5, wv + 6), b1 = tq(ru * 0.62 - rv * 0.5 + 300 + 30 * n1, rv * 0.62 + ru * 0.5 + 77), be = 1 - Math.abs(b1 * 2 - 1), n3 = clamp(0.44 + ((n1 - 0.5) * 0.75 + (n2 - n5) * 1.5 + (be * be - 0.45) * 0.62) * soft9), al = cv * clamp(gap + (n1 - 0.5) * 0.8 * (1 - gap)), back = din - cw1; // big sagging bellies, lit on their near side. back: how far behind the front we are
          const edge = back < 0.5 ? Math.exp(-back * 7) * (1 - lid) : 0, lam = edge > 0.03 ? edge * (0.5 + 0.5 * sn(back * 62 + n1 * 5 + 40)) : 0; // the shelf: smooth steps along its lip
          let li = clamp(smooth(0.2, 0.95, n3) * (1 - 0.75 * edge) + 0.8 * lam); li += (0.5 - li) * calm; const rim = dout > -0.7 ? smooth(0.55, 0, cw1 - dout) : 0, gg = L[nGL] * (gv * 0.6 + gw * 0.8) * (0.25 + li) * (0.35 + G[c + C]);
          let c0 = L[oCO] + (L[oCU] - L[oCO]) * li, c1 = L[oCO + 1] + (L[oCU + 1] - L[oCO + 1]) * li, c2 = L[oCO + 2] + (L[oCU + 2] - L[oCO + 2]) * li; c0 += (L[oGL] - c0) * gg * 0.6; c1 += (L[oGL + 1] - c1) * gg * 0.6; c2 += (L[oGL + 2] - c2) * gg * 0.6; if (ra > 0.01) { const q = 0.85 * ra * Math.exp(-hp / 60); c0 += (L[oHZ] * 0.94 - c0) * q; c1 += (L[oHZ + 1] * 0.97 - c1) * q; c2 += (L[oHZ + 2] * 1.03 - c2) * q; } const rr = rim * 0.75 * li * li; c0 += (L[oCL] - c0) * rr; c1 += (L[oCL + 1] - c1) * rr; c2 += (L[oCL + 2] - c2) * rr; x += (c0 - x) * al; yy += (c1 - yy) * al; z += (c2 - z) * al; }
        if (ra > 0.01) { const st = tq((X - h * 0.42) * 0.9 + 800 - T * 9, 33 + h * 0.05), c1 = smooth(0.42, 0.66, tq((X - h * 0.38) * 0.17 + 900 - T * 3.6, 90)), c2 = smooth(0.45, 0.62, tq((X - h * 0.3) * 0.3 + 1700 - T * 3, 210)), q = ra * rf * clamp(0.16 + 0.62 * c1 + 0.34 * c2 + 0.16 * (st - 0.5)), sk = 1.06 - (0.36 * c1 - 0.16 * c2 - 0.14 * (st - 0.5)) * (1 - 0.72 * wi); x += (L[oHZ] * 0.94 * sk - x) * q; yy += (L[oHZ + 1] * 0.97 * sk - yy) * q; z += (L[oHZ + 2] * 1.03 * sk - z) * q; }
        if (bow > 0.01) { const dx = X - bx, dy = y - by, d = Math.sqrt(dx * dx + dy * dy), t = (RB + 17 - d) / 34, ft = 0.55 + 0.45 * smooth(-30, 240, X), fd = smooth(620, 330, h) * 0.7 + 0.3; if (t > 0 && t < 1) { const q = t * 7.999, j = q | 0, w = q - j, p = BOW[j], p2 = BOW[j < 7 ? j + 1 : 7], ed = Math.min(1, t * 6, (1 - t) * 6), s = bow * ed * 0.38 * ft * fd, li = 13 * bow * ft * t; x += li; yy += li; z += li * 0.9; x += (p[0] + (p2[0] - p[0]) * w) * s; yy += (p[1] + (p2[1] - p[1]) * w) * s; z += (p[2] + (p2[2] - p[2]) * w) * s; } else if (t >= 1) { const s = bow * 13 * Math.exp((d - RB) / 120) * ft; x += s; yy += s; z += s * 0.9; }
          const t2 = (d - RB - 74) / 44; if (t2 > 0 && t2 < 1) { const p = BOW[(t2 * 7.99) | 0], s = bow * 0.13 * Math.min(1, t2 * 4, (1 - t2) * 4) * ft * fd; x += p[0] * s; yy += p[1] * s; z += p[2] * s; } }
      }
      if (kd) { // land, going blue with distance
        const q = La[i], cv = (q >>> 24) / 255, f = Lf[i] / 255; let R_, G_, B_;
{ const sh = 1 - shk * smooth(0.46, 0.62, tq(Lu[i] * 0.42 + 900 - T * 1.15, Lv[i] * 0.42)), s = f * sh * 1.15; R_ = ((q >> 16) & 255) * (L[oAM] + L[oSU] * s) * NORM; G_ = ((q >> 8) & 255) * (L[oAM + 1] + L[oSU + 1] * s) * NORM; B_ = (q & 255) * (L[oAM + 2] + L[oSU + 2] * s) * NORM; }
        const w = lr / 255; if (lr > 0) { const s = (0.98 + 0.05 * sn(X * 0.11 + y * 0.7 + 900 + T * 0.4)) * (1 + 0.35 * D.mlit * L[nGR]); R_ += ((L[0] + (L[oGL] - L[0]) * clamp(gL * 1.3 + 0.1)) * s + 22 * D.mlit - R_) * w; G_ += ((L[1] + (L[oGL + 1] - L[1]) * clamp(gL * 1.3 + 0.1)) * s + 28 * D.mlit - G_) * w; B_ += ((L[2] + (L[oGL + 2] - L[2]) * clamp(gL * 1.3 + 0.1)) * s + 36 * D.mlit - B_) * w; if (wi > 0) { const e = w * wi * 0.72, f1 = 0.82 + 0.34 * tq(X * 0.9 + 900, y * 3 + 200) - 0.3 * (1 - smooth(0, 0.035, Math.abs(tq(X * 0.5 + 700, y * 2.4 + 90) - 0.5))); R_ += (108 * f1 * (L[oAM] + L[oSU] * 0.5) * NORM - R_) * e; G_ += (126 * f1 * (L[oAM + 1] + L[oSU + 1] * 0.5) * NORM - G_) * e; B_ += (148 * f1 * (L[oAM + 2] + L[oSU + 2] * 0.5) * NORM - B_) * e; } } // the river carries the sky
        const cu = ra > 0.01 ? smooth(0.42, 0.66, tq(X * 0.17 + 900 - T * 3.6, 90)) : 0; let hz = clamp((Lh[i] / 255) * hzk * (1 - 0.45 * w) + ra * (0.1 + 0.45 * cu + wi * (0.12 + 0.5 * (Lh[i] / 255)))), H0 = L[oHZ], H1 = L[oHZ + 1], H2 = L[oHZ + 2]; H0 += (L[oGL] - H0) * gL * 0.6; H1 += (L[oGL + 1] - H1) * gL * 0.6; H2 += (L[oGL + 2] - H2) * gL * 0.6; { const dk = 1 - 0.4 * ra * (1 - 0.95 * wi); H0 *= dk; H1 *= dk; H2 *= dk; for (let q = 0; q < 12; q += 6) { const al = B[q + 4]; if (al > 0.01) { const u = (X - B[q]) / B[q + 2], m = 1 - 0.34 * (1 - 0.7 * wi) * al * smooth(1.05, 0.55, u < 0 ? -u : u) * smooth(HOR + 14, HOR - 4, y); H0 *= m; H1 *= m; H2 *= m * 1.04; } } } H0 += (L[oGR] - H0) * gR * 0.6; H1 += (L[oGR + 1] - H1) * gR * 0.6; H2 += (L[oGR + 2] - H2) * gR * 0.6;
        R_ += (H0 - R_) * hz; G_ += (H1 - G_) * hz; B_ += (H2 - B_) * hz; x += (R_ - x) * cv; yy += (G_ - yy) * cv; z += (B_ - z) * cv;
      }
      if (m1 > 0.01) { const q = clamp(m1 * (0.35 + 1.05 * tq(X * 0.5 + 900 - T * 1.1, my1))) * 0.86, m0 = L[0] * 0.9 + 14; x += (m0 + (L[oGR] - m0) * gR * 0.5 - x) * q; yy += (L[1] * 0.92 + 18 + (L[oGR + 1] - L[1]) * gR * 0.4 - yy) * q; z += (L[2] * 0.96 + 24 - z) * q; }
      const di = DITHER[((r & 63) << 6) | (c & 63)] * 1.6 - 0.3; x += di; yy += di; z += di; base[i] = (BLACK | ((x < 0 ? 0 : x > 255 ? 255 : x) << 16) | ((yy < 0 ? 0 : yy > 255 ? 255 : yy) << 8) | (z < 0 ? 0 : z > 255 ? 255 : z)) >>> 0;
    }
  }
}

// ---- the wind: gusts are long ragged fronts that come out of the west and sweep up over everything ---------
// a gust: p how far its front has come, v speed, c s direction, a strength (e: now), l length, m middle and w width across,
// q0 where it was born and q1 where it dies (small ones only live a little way)
let dkV = 0; // the slack behind a front, where the grass stands back up in shade
function gustAt(G, x, z, T) { // one gust at a place on the ground
  const u = x * G.c + z * G.s, la = (z * G.c - x * G.s - G.m) / G.w, wd = 1 - la * la; if (wd <= 0) return 0;
  const d = G.p - u + G.r * (tq(x * 0.16 + G.id * 53 + 4000 - G.p * 0.05, z * 0.7 + G.id * 37 + 600) - 0.5) + G.r * 0.4 * (tq(x * 0.6 + 900, z * 1.6 + G.id * 91 + 600) - 0.5); if (d < -48) return 0;
  const q = (d < 44 ? 0 : ((d - 44) / G.l) * 128) | 0; if (q > 900) return 0; const t = (d + 48) / 92, f = d < 44 ? t * t * (3 - 2 * t) : EXP[q], e = G.e * Math.min(1, wd * 1.7), k = (d - 60 - G.l * 1.9) / (G.l * 1.1); if (k * k < 1) dkV += e * (1 - k * k) * (1 - k * k);
  return e * f * (0.8 + 0.55 * (tq(x * 0.8 + 6000 - G.p * 0.55, z * 1.3 + G.id * 71 + 700) - 0.4));
}
function windAt(A, x, z, T) { let b = 0; for (const G of A.gusts) b += gustAt(G, x, z, T); return b < 0 ? 0 : b; } // 0 still .. about 1.3
function gustsStep(g, A, P, dt, T, fresh) {
  const D = A.D, h = (e) => g.hash((T * 20) | 0, e), big = (a, o) => { const th = (h(3) - 0.6) * 0.5; A.gusts.push({ id: (h(9) * 60) | 0, p: -790 + o, b0: o > 0 ? -790 + o : -1e9, v: (275 + 70 * h(1)) * (0.75 + 0.25 * Math.min(1.4, a)), c: Math.cos(th), s: Math.sin(th), a, e: a, l: 95 + 75 * h(4), m: 60 + 160 * h(5), w: 360 + 260 * h(6), r: 170 + 120 * h(7), q1: 1e9 }); };
  for (const G of A.gusts) { G.p += G.v * dt; if (G.b0 > -1e8) G.e = G.a * smooth(G.b0, G.b0 + 170, G.p); if (G.q1 < 1e8) G.e = G.a * smooth(G.q0, G.q0 + 90, G.p) * smooth(G.q1, G.q1 - 130, G.p); } for (let k = A.gusts.length - 1; k >= 0; k--) if (A.gusts[k].p > Math.min(A.gusts[k].q1, 1250 + A.gusts[k].l * 3.6)) A.gusts.splice(k, 1);
  const W = P.wind, amt = W < 1 ? W : 1 + (W - 1) * 0.5, still = D.gust < 0.1; A.windy = W; A.breeze = (0.045 + 0.07 * D.gust + 0.3 * smooth(0.95, 1.4, D.gust)) * W;
  if (fresh) { A.gt0 = 0.12; A.gtf = 1; }
  A.gt0 -= dt; if (A.gt0 < 0 && W > 0.02) { const lull = h(2) < 0.24, a = amt * (still ? 0.72 : (0.62 + 0.42 * Math.min(1.3, D.gust)) * (0.82 + 0.36 * h(8))); A.gt0 = still ? 48 + 14 * h(2) : (lull ? 11.5 + 4 * h(4) : 5 + 3.2 * h(4)) / (1 + 0.4 * Math.max(0, D.gust - 0.9)); big(a, A.gtf ? 250 : 0); A.gtf = 0; }
  A.gt1 = (A.gt1 || 1.5) - dt; if (A.gt1 < 0) { A.gt1 = (1.1 + 2.6 * h(12)) / (0.55 + D.gust); if (!still && W > 0.02) { const x = -760 + 1500 * h(13), z = 330 * h(14), th = (h(15) - 0.5) * 0.9, c = Math.cos(th), s = Math.sin(th), p = x * c + z * s; A.gusts.push({ id: (h(16) * 60) | 0, p, q0: p, q1: p + 260 + 260 * h(17), v: 150 + 90 * h(18), c, s, a: amt * (0.28 + 0.3 * h(19)), e: 0, l: 30 + 30 * h(20), m: z * c - x * s, w: 60 + 90 * h(21), r: 60 }); } } // cat's paws
}
function field(g, A, dt, T, D) {
  const { J, K, bend, bv, shd, fsh, fsl, zs, hr, dk, tr, sph } = A, hold = Math.exp(-dt / 11), GS = A.gusts, NG = GS.length, br = A.breeze, fr = A.fr, w2 = 34, dm = 5.2, sx = A.ax * 4, din = D.in, dout = D.out, shk = A.L[nSH] * (1 - 0.6 * A.S[3]), r = A.r, left = D.sunx < 0, lf = 0.12 + 0.88 * leafy(A.S), sl = Math.abs(D.sunx) * A.low;
  // with no gust about, the grass only leans and comes back, every three to five seconds, a little more here and less there
  const storm = smooth(0.95, 1.4, D.gust), va = 0.4 + 0.9 * storm, v0 = 1 - va * 0.5, sway = 0.024 * A.windy ** 0.2 * (1 - 0.5 * A.S[3]);
  const lazy = A.S[3] > 0.98 && fr > 2, dt0 = dt; if (lazy) dt = dt0 * 2; // under snow there is little to bend
  for (let j = lazy ? fr & 1 : 0; j < J; j += lazy ? 2 : 1) {
    const zz = zs[j], z = (1 - zz) * 900, o = j * K, shadeNow = r < 1 || (lazy ? (j & 7) === (fr & 7) : (j & 3) === (fr & 3)) || fr < 2;
    for (let k = 0; k < K; k++) {
      const x = (A.X0 + k * sx - 430) * zz + 430, i = o + k; const n = tx(x * 0.8 + 5000 - T * 26, z * 1.5 + 300); let b = br * (v0 + va * n), w = 0; dkV = 0;
      for (let e = 0; e < NG; e++) w += gustAt(GS[e], x, z, T);
      b += w; if (b < 0) b = 0; const gu = w <= 0 ? 0 : w > 0.3 ? 1 : w / 0.3, p = sph[i]; // gu: how much of a gust is here
      b += sway * (0.4 + 1.2 * n) * (1 - 0.7 * gu) * (0.62 * sn(T * 1.4 + p) + 0.38 * sn(T * 2.1 + p * 0.7 + hr[i])); b += tr[i]; tr[i] *= hold; if (b > 0.25) b += (b - 0.25) * 0.2 * gu * sn(T * 11 + hr[i] * 6 - x * 0.05); if (b > 1.3) b = 1.3 + (b - 1.3) * 0.3;
      const v = bv[i] + ((b - bend[i]) * w2 - bv[i] * dm) * dt; bv[i] = v; bend[i] += v * dt; dk[i] += (dkV - dk[i]) * Math.min(1, dt * 5);
      if (shadeNow) { const X = A.X0 + k * sx, xf = X / A.W, cv = dout < din ? smooth(dout - 0.16, dout + 0.12, xf) * smooth(din + 0.12, din - 0.16, xf) : 0; const s = 0.999 * (1 - shk * smooth(0.45, 0.6, tq(x * 0.34 + 900 - T * 3.4, z * 0.42 + 100 + zz * 40))) * (1 - 0.55 * cv) * (1 - sl * lf * (1 - (left ? fsl[i] : fsh[i]))); shd[i] = r < 1 ? shd[i] + (s - shd[i]) * r : s; }
    }
  }
}
// the grass through the year, from the dark at its foot to the light at its tip: green, dry, seeding, bare earth, and snow
const EARTH = [[34, 26, 20], [78, 62, 44], [122, 100, 74], [176, 152, 118]], SNOWR = [[59, 70, 93], [85, 97, 120], [112, 121, 138], [140, 145, 153]], GRN = [[13, 17, 11], [46, 54, 28], [112, 112, 60], [206, 196, 144]], DRY = [[17, 16, 10], [78, 68, 38], [154, 132, 80], [232, 212, 164]];
const RAMPS = [
  [[[15, 21, 12], [54, 70, 32], [108, 124, 60], [190, 196, 134]], [[17, 20, 12], [70, 80, 38], [136, 140, 74], [208, 206, 150]], [[14, 19, 14], [48, 62, 36], [98, 110, 64], [174, 184, 134]], EARTH, SNOWR],
  [GRN, DRY, [[12, 14, 12], [54, 52, 34], [120, 86, 58], [198, 158, 124]], EARTH, SNOWR],
  [GRN.map((c, k) => c.map((v, e) => v + (DRY[k][e] - v) * 0.42)), DRY, [[12, 14, 12], [54, 52, 34], [120, 86, 58], [198, 158, 124]], EARTH, SNOWR],
  [[[50, 48, 50], [88, 76, 60], [142, 120, 86], [184, 164, 130]], [[52, 48, 46], [98, 80, 58], [156, 130, 90], [196, 174, 136]], [[46, 46, 50], [84, 70, 60], [128, 102, 80], [176, 150, 124]], EARTH, SNOWR],
].map((t) => Float32Array.from(t.flat(2)));
const GROWN = [0.7, 1, 0.94, 0.66], CUT = [0, 0, 0, 170]; // how high it stands, and how deep in snow
function fillLut(A, from, to) { // tones of the grass in the light of the moment
  const L = A.L, U = A.LUT, NORM = 1 / 150, wet = A.D.wet, hzk = L[nHZ], M = mix4(RAMPS, A.S, A.rmp);
  for (let i = from; i < to; i++) { const v = i & 63, s = ((i >> 6) & 7) / 7, d = (i >> 9) & 7, kd = i >> 12, t = v / 21, k = t >= 3 ? 2 : t | 0, f = t - k, a = (kd * 4 + k) * 3, hz = (0.2 * (1 - d / 5) + 0.02) * hzk; let o = 0;
    const sh = wet * (v > 44 ? (v - 44) / 19 : 0) * 0.5; // wet blades glitter
    for (let e = 0; e < 3; e++) { let q = M[a + e] + (M[a + e + 3] - M[a + e]) * f; q = q * (1 - 0.18 * wet) * (L[oAM + e] + L[oSU + e] * s * 1.05) * NORM; q += sh * (L[oSU + e] * s * 0.7 + L[3 + e] * 0.25); if (hz > 0) q += (L[oHZ + e] - q) * hz; o = (o << 8) | (q > 255 ? 255 : q | 0); } U[i] = BLACK | o; }
}
// snow lying on the hill. snt: its own light and shade (drifts, ripples, footprints), sct: how early each place goes white,
// bsl, bsh: the shadow every branch of the bare oak throws on it, with the light from the left and from behind on the right
function* layShadow(A, W0, w, h) {
  const { C, R, n, X0, Y0, ax, ay, cr, tk } = A, Q = A.tree, bx = Q.bx, by = Q.by, bl = (A.bsl = new Uint8Array(n)), bh = (A.bsh = new Uint8Array(n)), at = (x, H) => { const p = Q.toX(x) | 0, q = Q.toY(H) | 0; return p < 0 || q < 0 || p >= w || q >= h ? 0 : W0[q * w + p]; };
  for (let r = A.fr0; r < R; r++) { if ((r & 7) === 0) yield; const y = Y0 + (r + 0.5) * ay; for (let c = 0; c < C; c++) { const o = (y - cr[c]) / tk - 7; if (o < -1 || o > 170) continue; const x = (X0 + (c + 0.5) * ax - bx) / tk, i = r * C + c;
      let a = 0, b = 0; for (let e = 0; e < 6; e++) { const oo = Math.max(0, o + (e / 6 - 0.5) * 2.96 / tk), H = oo / 0.15; if (H < 470) a += at(x - H * 0.92 - 4, H + 4); const G = oo / 0.36; if (G < 470) b += at(x + G * 0.62 + 3, G + 4); }
      bl[i] = Math.min(255, a / 6 * (1 - 0.35 * clamp(o / 70))); bh[i] = Math.min(255, b / 6 * (1 - 0.3 * clamp(o / 170))); } }
}
function* laySnow(A, g) {
  const { C, R, n, X0, Y0, ax, ay, cr } = A, st = (A.snt = new Uint8Array(n)), sc = (A.sct = new Uint8Array(n)), ok = A.v.ok, tX = A.tree.bx;
  for (let r = A.fr0; r < R; r++) { if ((r & 7) === 0) yield; const y = Y0 + (r + 0.5) * ay; for (let c = 0; c < C; c++) { const o = y - cr[c]; if (o < -3) continue; const x = X0 + (c + 0.5) * ax, oo = Math.max(0, o) / ok, z = 1 / (1 + oo * 0.011), px = (x - 430) * z * 1.5 + 2000, pz = 900 * Math.log(1 + oo * 0.02) + 100, i = r * C + c;
      const h = (dx, dz) => tb((px + dx) * 0.2, (pz + dz) * 0.26) + 0.35 * tb((px + dx) * 0.55 + 90, (pz + dz) * 0.7 + 70), h0 = h(0, 0), rip = tb(px * 0.5 + 300 + 0.4 * pz, pz * 1.9 + 60) - 0.5; // drifts lit from the left, then the wind's own ripples
      const pa = Math.abs(x - A.path(Math.max(0, o))) / A.pw(Math.max(0, o)), tro = smooth(1.7, 0.5, pa) * 0.5; // the path is trodden
      const wp = tb(px * 0.1 + 40, pz * 0.17 + 80), wp2 = tb(px * 0.33 + 400, pz * 0.6 + 10), ph = pz * 0.028 + px * 0.004 + 3.4 * wp + 0.55 * wp2, fr_ = ph - Math.floor(ph), mk = smooth(0.42, 0.62, tb(px * 0.09 + 210, pz * 0.13 + 330)), carve = mk * (fr_ < 0.07 ? 13 * (fr_ / 0.07) : 13 * Math.exp(-(fr_ - 0.07) * 26) - 19 * smooth(0.07, 0.16, fr_) * Math.exp(-(fr_ - 0.12) * 4.2)); // edges the wind has carved, bright along the lip and blue below it
      st[i] = 4 * clamp(37 + 128 * (h(9, 5) - h0) + 16 * (h0 - 0.68) + 1.35 * carve + 6 * rip + 3 * (g.hash(c, r) - 0.5) - 7 * tro + 6 * tro * (g.hash(c >> 1, r) - 0.5), 4, 63);
      sc[i] = 255 * clamp(0.08 + 0.75 * tb(px * 0.7 + 500, pz * 0.8 + 300) + 0.18 * g.hash(c, r + 5) - 0.1 + 0.25 * tro, 0.02, 0.97); } }
  { const { J, HC } = A; A.cl = new Float32Array(J * HC); for (let j = 0; j < J; j++) { const z = 2.4 + 7 * (1 - j / J); for (let h = 0; h < HC; h++) { const u = h * z * 0.16 + 40, a = tb(u + 700, j * 0.55 + 300), b = tb(u * 3.1 + 90, j * 1.7 + 60), k = smooth(0.6, 0.72, a * 0.66 + b * 0.34 + 0.05); A.cl[j * HC + h] = 1 + 9 * (1 - k) - 0.45 * k; } } }
  yield; const step = (x, y, w) => { const hy = ay; for (let r = Math.floor((y - w * 0.5 - Y0) / hy); r <= (y + w * 0.7 - Y0) / hy; r++) for (let c = Math.floor((x - w - X0) / ax); c <= (x + w - X0) / ax; c++) { if (r < 1 || r >= R || c < 1 || c >= C) continue; const u = (X0 + (c + 0.5) * ax - x) / (w * 0.62), v = (Y0 + (r + 0.5) * hy - y) / (w * 0.42), d = u * u + v * v; const i = r * C + c; if (d < 1) st[i] = 4 * clamp((st[i] >> 2) - 27 * (1 - 0.4 * d) + 8 * v, 3, 63); else if (d < 2 && v > 0) st[i] = Math.min(252, st[i] + 26 * (2 - d)); } }; // somebody walked up to the swing, and stood there, and went home
  for (let o = 4 * ok, k = 0; o < 330; k++) { const w = 2.5 * A.v.sk + 0.034 * o / ok * (A.small ? 0.8 : 1), x = A.path(o) + (k & 1 ? 1 : -1) * w * 0.85 + 1.5 * (g.hash(k, 3) - 0.5), y = A.crest(x) + o; step(x, y, w); o += w * 1.15; }
  const sx = A.tk === 1 ? SWING * A.ux : TREE * A.ux + (SWING - TREE) * A.ux * A.tk; for (let k = 0; k < 9; k++) step(sx - 4 + (g.hash(k, 51) - 0.5) * 34 * A.v.sk, A.crest(sx) + (5 + 7 * g.hash(k, 52)) * ok, 3 * A.v.sk);
}
// (one call per row, so the engine compiles it properly)
function grassRow(g, A, r, vl) {
  const { C, R, ay, Y0, cr, K, W2, OFF, H8, To, JN, JF, CV, bend, dk, shd, LUT, gnd, gz, GA, GB, snt, sct, cut } = A, wsn = A.snow, bs = A.D.sunx < 0 ? A.bsl : A.bsh, bsk = A.bsk, mask = g.mask, IH = A.IH, KH = A.KH, HD = A.HD, JL = A.J - 1, { HC, BK, UF } = A;
    const y = Y0 + (r + 0.5) * ay, dr = (r & 63) << 6;
    for (let c = (r + A.fr) & A.half, i = r * C + c, st = 1 + A.half; c < C; c += st, i += st) {
      if (mask[i] === 0) continue; const off = y - cr[c]; if (off < -22) continue;
      const qo = ((off + 24) * 4) | 0, k = c >> 2, f = (c & 3) * 0.25, jf = JF[qo], di = DITHER[dr | (c & 63)], cc = c + c + 120.5; let a = 0, b = 0, hit = -1;
      if (cut < 150) for (let j = JN[qo], m = j * HC + (c >> 1), w = j * W2; j >= jf; j--, m -= HC, w -= W2) {
        const uu = (OFF[j] - off) * UF[m]; if (uu > 160) continue; const s = w + ((cc - BK[m] * CV[(uu * 0.125) | 0]) | 0); if (cut > 0 && uu < ((To[s] >> 2) & 15) * cut * 0.02) continue; const la = a === 0 && uu < H8[s] - cut, lb = b === 0 && uu < H8[s + 1] - cut;
        if (la || lb) {
          const o = j * K + k, B = bend[o], sh = (shd[o] + (shd[o + 1] - shd[o]) * f) * 7 + B * 2.5 + di, base = HD[j] | ((sh > 7 ? 7 : sh) << 6), u1 = 0.3 + 0.00475 * uu, lift = (B * 0.18 - dk[o] * 0.1) * (uu + 60) + di * 2 - 1; if (hit < 0) hit = j;
          if (la) { const q = To[s]; let v = ((q >> 2) * u1 + lift) | 0; v = v < 0 ? 0 : v > 63 ? 63 : v; a = LUT[((q & 3) << 12) | base | v]; }
          if (lb) { const q = To[s + 1]; let v = ((q >> 2) * u1 + lift) | 0; v = v < 0 ? 0 : v > 63 ? 63 : v; b = LUT[((q & 3) << 12) | base | v]; }
          if (a !== 0 && b !== 0) break;
        }
      }
      if (off > 0) { if (a === 0 || b === 0) { const j = jf < JL ? jf : JL, q = gnd[i]; let e; if (wsn > 0 && sct[i] < wsn) { let v = (snt[i] >> 2) - ((bs[i] * bsk) >> 8); if (v < 0) v = 0; const o9 = j * K + k, o8 = o9 + (j < JL ? K : 0), jo = off - OFF[j]; let t9 = jo > 0 && j < JL ? jo / (OFF[j + 1] - OFF[j]) : 0; if (t9 > 1) t9 = 1; const s0 = shd[o9] + (shd[o9 + 1] - shd[o9]) * f, s1 = shd[o8] + (shd[o8 + 1] - shd[o8]) * f; let sh = (s0 + (s1 - s0) * t9) * 7 + di - bs[i] * bsk * 0.0006; if (sh > 7) sh = 7; if (sh < 0) sh = 0; e = LUT[16384 | HD[j] | (sh << 6) | v]; } else e = LUT[((q & 3) << 12) | HD[j] | ((shd[j * K + k] * 7 + di) << 6) | (q >> 2)]; if (a === 0) a = e; if (b === 0) b = e; if (hit < 0) hit = 0; } }
      if (vl !== 0 && hit >= 0) { const h = c >> 2, w0 = (VQ[h] + (VQ[h + 1] - VQ[h]) * f) | 0; if (w0 > 3) { const v = 256 - w0, k0 = VK[f > 0.4 ? h + 1 : h], x = (k0 & 0xff00ff) * w0, y1 = (k0 & 0xff00) * w0; if (a !== 0) { const p = a; a = BLACK | ((((p & 0xff00ff) * v + x) >>> 8) & 0xff00ff) | ((((p & 0xff00) * v + y1) >>> 8) & 0xff00); if (p === b) b = a; else if (b !== 0) b = BLACK | ((((b & 0xff00ff) * v + x) >>> 8) & 0xff00ff) | ((((b & 0xff00) * v + y1) >>> 8) & 0xff00); } else if (b !== 0) b = BLACK | ((((b & 0xff00ff) * v + x) >>> 8) & 0xff00ff) | ((((b & 0xff00) * v + y1) >>> 8) & 0xff00); } }
      gz[i] = hit; GA[i] = a; GB[i] = b;
    }
}
function grass(g, A, T) {
  const { HC, BK, UF, bend, KH, IH, K, ln, S, cl } = A, JL = A.J - 1, wi = S[3], tall = 1 / (S[0] * GROWN[0] + S[1] + S[2] * GROWN[2] + S[3] * GROWN[3]); A.cut = S[3] * CUT[3]; A.snow = 256 * smooth(0, 1, S[3] * 1.05); const bare = A.cut >= 150; A.bsk = 26 * smooth(0.55, 1, S[3]) * Math.min(1, (A.L[oSU] + A.L[oSU + 1] + A.L[oSU + 2]) / 260);
  if (!bare) for (let j = 0; j <= JL; j++) for (let h = 0, o = j * K, n = j * HC, kh = KH[j], ih = IH[j]; h < HC; h++, n++) { const k = o + (h >> 1), B = h & 1 ? (bend[k] + bend[k + 1]) * 0.5 : bend[k], E = B + ln[n] * (1 - 0.5 * Math.min(1, B < 0 ? 0 : B)); BK[n] = E * kh; UF[n] = ih * (200 + 60 * E * E) * tall * (wi > 0 ? 1 + wi * (cl[n] - 1) : 1); }
  const vl = veil(A, T), mi = A.D.mist; let any = 0; for (let r = A.fr0; r < A.R; r++) { if (vl !== 0 && ((r - A.fr0) & 1) === 0) any = veilRow(A, T, r, vl === 2, mi); grassRow(g, A, r, any); grassShow(g, A, r); }
}
function grassShow(g, A, r) { // what was worked out, over whatever is behind it
  const { C, GA, GB } = A, bg = g.bg, fg = g.fg, chars = g.chars, mask = g.mask;
  if (r < A.fr0 + 58) for (let i = r * C, e = i + C; i < e; i++) { // along the crest the tips are fine enough for the sky to come through
    if (mask[i] === 0) continue; const h = A.gz[i], w = A.kind[i] === 3 || h > 2 ? 0 : h === 0 ? 112 : h === 1 ? 72 : 34, v = 256 - w, s = A.now[i], s0 = (s >> 16) & 255, s1 = (s >> 8) & 255, s2 = s & 255;
    let a = GA[i], b = GB[i]; if ((a | b) === 0) continue; if (a !== 0 && w > 0) a = BLACK | (((((a >> 16) & 255) * v + s0 * w) >> 8) << 16) | (((((a >> 8) & 255) * v + s1 * w) >> 8) << 8) | (((a & 255) * v + s2 * w) >> 8); if (b !== 0 && w > 0) b = BLACK | (((((b >> 16) & 255) * v + s0 * w) >> 8) << 16) | (((((b >> 8) & 255) * v + s1 * w) >> 8) << 8) | (((b & 255) * v + s2 * w) >> 8);
    if (a !== 0 && b !== 0) { chars[i] = 0x258c; fg[i] = a & 0xffffff; bg[i] = b; } else if (b === 0) { chars[i] = 0x258c; fg[i] = a & 0xffffff; } else { chars[i] = 0x2590; fg[i] = b & 0xffffff; }
  } else for (let i = r * C, e = i + C; i < e; i++) { if (mask[i] === 0) continue; const a = GA[i], b = GB[i]; if (a === b) { if (a !== 0) bg[i] = a; } else if (b === 0) { chars[i] = 0x258c; fg[i] = a & 0xffffff; } else if (a === 0) { chars[i] = 0x2590; fg[i] = b & 0xffffff; } else { chars[i] = 0x258c; fg[i] = a & 0xffffff; bg[i] = b; } }
}

const LEAFY = [0.66, 1, 0.9, 0], leafy = (S) => S[0] * LEAFY[0] + S[1] + S[2] * LEAFY[2];

// ---- the oak -------------------------------------------------------------------------------------------
// drawn in half cells (each cell is an upper and a lower square), base at 0,0, up is up. Limbs first, by hand,
// with everything smaller grown from them; then the foliage as heaps of heaps of leaves, each leaf with its own light
const LIMBS = [ // [x, y, half width] along each; the first is the trunk, the second carries the swing
  [[0, -4, 25], [1, 8, 19.5], [3, 24, 16.5], [1, 44, 15.2], [-1, 64, 15.6], [1, 82, 16], [2, 92, 9]],
  [[-4, 76, 9.5], [-20, 92, 8.8], [-44, 105, 7.6], [-72, 110, 6.8], [-100, 108, 6.2], [-128, 112, 5.4], [-156, 113, 4.6], [-184, 121, 3.4], [-214, 119, 2]],
  [[-5, 84, 10], [-20, 112, 8.6], [-46, 136, 7.4], [-66, 166, 6.2], [-100, 192, 4.8], [-124, 222, 3.4], [-152, 246, 1.8]],
  [[0, 86, 10.5], [-6, 118, 9.2], [2, 150, 8], [-14, 186, 6.6], [-20, 224, 5.2], [-42, 262, 3.8], [-40, 306, 2]],
  [[5, 84, 10.5], [20, 112, 9], [26, 146, 7.6], [48, 180, 6.4], [56, 218, 5], [82, 254, 3.6], [90, 298, 1.8]],
  [[7, 80, 10], [30, 98, 8.6], [56, 122, 7.4], [92, 138, 6.2], [122, 164, 4.8], [160, 182, 3.4], [194, 210, 1.8]],
  [[9, 72, 7.6], [32, 82, 6.6], [62, 86, 5.8], [96, 98, 4.8], [132, 98, 3.8], [168, 108, 2.8], [204, 102, 1.6]],
];
const ROOTS = [[-12, 10, 10, -52, -7, 2.2], [-6, 6, 9, -30, -12, 3], [10, 10, 10, 50, -8, 2.4], [6, 6, 9, 26, -13, 3], [-14, 14, 7, -72, -3, 1.2], [14, 12, 7, 74, -5, 1.2]];
const MASS = [ // heaps of leaves: x, y, z (toward us), half width, half height
  [-52, 348, -8, 58, 32], [30, 362, -10, 62, 32], [-112, 316, 4, 54, 34], [98, 330, 2, 58, 34], [-12, 322, 18, 58, 36], [150, 296, 0, 50, 34],
  [-170, 274, 0, 50, 34], [-88, 276, 22, 54, 36], [58, 286, 24, 58, 36], [184, 254, 0, 50, 34], [-8, 262, 30, 50, 30], [122, 252, 26, 50, 30],
  [-212, 222, 0, 46, 30], [-146, 218, 26, 52, 30], [-66, 222, 30, 42, 25], [222, 206, 0, 46, 28], [156, 206, 28, 48, 28], [66, 222, 34, 42, 25],
  [-240, 172, 6, 40, 23], [-182, 168, 28, 44, 21], [-112, 172, 32, 38, 19], [246, 160, 4, 38, 22], [190, 156, 28, 44, 21], [118, 166, 34, 40, 19], [14, 204, -12, 44, 26],
  [-252, 134, 8, 28, 14], [238, 124, 10, 32, 15], [168, 128, 22, 28, 12], [-204, 138, 16, 30, 11], [-32, 372, -14, 30, 16], [72, 376, -14, 28, 14], [-196, 306, -8, 24, 14], [206, 300, -10, 22, 13], [-262, 196, -8, 22, 12],
  [-100, 250, -30, 80, 46], [70, 250, -30, 90, 50], [0, 310, -30, 100, 42], [-170, 200, -30, 66, 38], [180, 200, -30, 66, 38], [-50, 190, -34, 44, 28], [96, 186, -34, 48, 26],
];
const TS = 1.2; for (const l of [...LIMBS, ...MASS]) { const m = Array.isArray(l[0]); if (m) for (const p of l) for (let e = 0; e < 3; e++) p[e] *= TS; else for (let e = 0; e < 5; e++) l[e] *= TS; } for (const r of ROOTS) for (let e = 0; e < 6; e++) r[e] *= TS;
function* buildTree(A, g) { // worked out in the oak's own measure: seen from further off, a cell simply covers more of it
  const { C, R, tk } = A, rnd = g.rand(5150), bx = TREE * A.ux, by = A.crest(TREE * A.ux) + 7 * tk, ax = A.ax / tk, ay = A.ay / tk, X0 = tk === 1 ? A.X0 : bx - (bx - A.X0) / tk, Y0 = tk === 1 ? A.Y0 : by - (by - A.Y0) / tk, hy = ay / 2;
  const c0 = clamp(Math.floor((bx - 345 - X0) / ax), 0, C - 1), c1 = clamp(Math.ceil((bx + 345 - X0) / ax), 0, C - 1), r0 = clamp(Math.floor((by - 480 - Y0) / ay), 0, R - 1), r1 = clamp(Math.ceil((by + 18 - Y0) / ay), 0, R - 1), w = c1 - c0 + 1, h = (r1 - r0 + 1) * 2;
  const Q = (A.tree = { bx, by, c0, r0, w, h, px: null, pa: new Uint32Array(w * h) });
  const toX = (x) => (bx + x - X0) / ax - c0, toY = (y) => (by - y - Y0) / hy - r0 * 2; Q.toX = toX; Q.toY = toY;
  // -- wood
  const wh = new Float32Array(w * h), wtw = new Uint8Array(w * h), nod = [], old = []; nod.limbs = [];  let tw = 0; const wid = new Float32Array(w * h), wt = new Uint8Array(w * h), wn = new Int8Array(w * h), wf = new Float32Array(w * h), wz = new Float32Array(w * h);
  const seg = (xa, ya, ra, xb, yb, rb, z, fa, fb, behind, sd) => { const R0 = Math.max(ra, rb) + 1, L2 = (xb - xa) ** 2 + (yb - ya) ** 2 || 1, len = Math.sqrt(L2), ux = (xb - xa) / len, uy = (yb - ya) / len;
    for (let q = Math.max(0, Math.floor(toY(Math.max(ya, yb) + R0))); q <= Math.min(h - 1, toY(Math.min(ya, yb) - R0)); q++) for (let p = Math.max(0, Math.floor(toX(Math.min(xa, xb) - R0))); p <= Math.min(w - 1, toX(Math.max(xa, xb) + R0)); p++) {
      const x = (p + c0 + 0.5) * ax + X0 - bx, y = by - ((q + r0 * 2 + 0.5) * hy + Y0), t = clamp(((x - xa) * (xb - xa) + (y - ya) * (yb - ya)) / L2), dx = x - xa - (xb - xa) * t, dy = y - ya - (yb - ya) * t, r = ra + (rb - ra) * t, d = Math.sqrt(dx * dx + dy * dy), i = q * w + p; if (d > Math.max(r, 0.62)) continue; if (behind && wid[i] > r * 1.02) continue; if (!behind && wid[i] > 0 && d > r * 0.93 && r > 3) continue;
      const nx = dx / Math.max(r, 0.6), ny = dy / Math.max(r, 0.6), across = (-uy * dx + ux * dy), along = t * len + sd; const on = tw === 1 && wid[i] > 0 && wtw[i] !== 1; wid[i] = Math.max(r, 0.6); wn[i] = 100 * clamp(nx, -1, 1); wz[i] = ny; wf[i] = fa + (fb - fa) * t; wh[i] = Math.abs(ux); if (!on) wtw[i] = tw;
      const furrow = tx(across * (r > 10 ? 9 : 12) * (1 + 0.35 * Math.abs(nx)) + 26 * tx(along * 0.9, sd + 9), along * 0.85 + sd * 3), fine = g.hash(p, q); wt[i] = 255 * clamp(0.5 + (furrow - 0.5) * (r > 4 ? 1.5 : 0.8) + (fine - 0.5) * 0.22); } };
  const tips = [];
  const twig = (x, y, an, len, wd, dep, f, z) => { tw = 1; const N = Math.max(2, Math.round(len / 7)); let a = an; for (let k = 0; k < N; k++) { const u = k / N, w0 = wd * (1 - 0.62 * u), w1 = wd * (1 - 0.62 * (k + 1) / N), nx = x + Math.cos(a) * len / N, ny = y + Math.sin(a) * len / N; tw = 1; seg(x, y, w0, nx, ny, w1, z, f + u * 0.2, f + (k + 1) / N * 0.2, rnd() < 0.6, x * 3 + y); old.push([x, y, nx, ny, w0 * 1.5, f + (k + 1) / N * 0.2]); x = nx; y = ny; nod.push([x, y, f + (k + 1) / N * 0.2, w1, -1]); a += (rnd() - 0.5) * 0.75; if (Math.sin(a) < 0.12) a += (Math.cos(a) > 0 ? 0.35 : -0.35);
        if (dep > 0 && k > 0 && rnd() < 0.62) twig(x, y, a + (rnd() < 0.5 ? 1 : -1) * (0.45 + 0.65 * rnd()), len * (0.42 + 0.3 * rnd()), w1 * 0.66, dep - 1, f + 0.12 + u * 0.2, z); } tips.push([x, y]); tw = 0; };
  { const l = LIMBS[0], cx = l.map((p) => [p[1], p[0]]), rw = l.map((p) => [p[1], p[2]]); // the trunk, in one piece: deep furrows, a hollow where a branch came away
    for (let q = 0; q < h; q++) { const y = by - ((q + r0 * 2 + 0.5) * hy + Y0); if (y < -5 * TS || y > 90 * TS) continue; const c = curve(cx, y), rr = curve(rw, y); for (let p = 0; p < w; p++) { const x = (p + c0 + 0.5) * ax + X0 - bx, nx = (x - c) / rr, i = q * w + p; if (nx < -1 || nx > 1) continue; const an = Math.asin(nx) * 20, tw = 5 * tx(y * 0.9, 40), f1 = tx(an * 11 + tw * 6, y * 1.15 + 300), f2 = tx(an * 26 + tw * 9 + 90, y * 3.2 + 90), ridge = 1 - Math.abs(f1 * 2 - 1) * 1.6; wid[i] = rr; wn[i] = 100 * nx; wz[i] = 0; wf[i] = 0; wt[i] = 255 * clamp(-0.08 + 0.66 * f2 + 0.42 * ridge + 0.16 * (g.hash(p, q) - 0.5)); } } }
  for (let m = 1; m < LIMBS.length; m++) { yield; const l = LIMBS[m], pts = []; for (let k = 0; k < l.length - 1; k++) for (let e = 0; e < 5; e++) { const t = e / 5, q = [0, 1, 2].map((d) => { const p = l[Math.max(0, k - 1)][d], a = l[k][d], b = l[k + 1][d], n = l[Math.min(l.length - 1, k + 2)][d]; return 0.5 * (2 * a + (b - p) * t + (2 * p - 5 * a + 4 * b - n) * t * t + (3 * a - p - 3 * b + n) * t * t * t); }); if (m && k) { q[1] += (rnd() - 0.5) * 1.6; q[2] *= 0.94 + 0.12 * rnd(); } pts.push(q); } pts.push(l[l.length - 1]); let al = 0; { const o = pts.map((p, k) => [p[0], p[1], p[2], k / pts.length * 0.5]); o.low = m === 1 || m === 6; nod.limbs.push(o); }
    for (let k = 0; k < pts.length - 1; k++) { const a = pts[k], b = pts[k + 1], u = k / pts.length; seg(a[0], a[1], a[2], b[0], b[1], b[2], 0, m ? u * 0.5 : 0, m ? (k + 1) / pts.length * 0.5 : 0, (m === 2 || m === 5) && k < 5, al + m * 71); al += Math.hypot(b[0] - a[0], b[1] - a[1]); if (k > 2) nod.push([b[0], b[1], (k + 1) / pts.length * 0.5, b[2], -1]);
      if (m && u > 0.24 && rnd() < (m === 1 ? 0.3 : 0.42)) { const an = Math.atan2(b[1] - a[1], b[0] - a[0]), up = m === 1 || m === 6 ? 1 : rnd() < 0.5 ? 1 : -1, d = an + (m === 1 ? -up : up) * (0.5 + 0.6 * rnd()); if (m === 1 && a[0] > -190 && a[0] < -80 && Math.sin(d) < 0) continue; twig(a[0], a[1], d, 34 + 40 * rnd() * (1 - u * 0.4), a[2] * 0.55, 2, u * 0.4, 0); } } }
  tw = 0; const root = 2; tw = root; for (const [xa, ya, ra, xb, yb, rb] of ROOTS) seg(xa, ya, ra, xb, yb, rb, 1, 0, 0, false, xa * 5 + 300);
  yield; const W = []; for (let q = 0; q < h; q++) for (let p = 0; p < w; p++) { const i = q * w + p; if (!wid[i]) continue; const y = by - ((q + r0 * 2 + 0.5) * hy + Y0), x = (p + c0 + 0.5) * ax + X0 - bx, big = wid[i] > 10, knot = big ? Math.exp(-(((x - 7) / 5) ** 2 + ((y - 72) / 7.5) ** 2)) : 0, ring = big ? Math.exp(-((Math.hypot((x - 7) / 5, (y - 72) / 7.5) - 1.25) ** 2) * 14) : 0; W.push(p, q, wt[i] * (1 - 0.92 * knot) + 40 * ring, wn[i], 100 * wz[i], wf[i] * 100, clamp(wid[i] * 4, 1, 100), 255 * smooth(0.45, 0.75, g.noise(x * 0.14 + 60, y * 0.05 + 60, 3) + 0.2 * (wn[i] > 0 ? 1 : 0) - (y < 100 ? 0.08 : 0))); }
  Q.W = Float32Array.from(W); Q.wn = W.length / 8; Q.ws = new Float32Array(Q.wn);
  yield; yield* bareWood(A, g, Q, nod, wid, wh, wz, wn, wf, w, h, toX, toY, wtw, old);
  yield; // -- leaves
  const lv = []; const M = (Q.M = MASS.map((m) => ({ x: m[0], y: m[1], ox: 0, oy: 0, vx: 0, w: 0, ph: rnd() * TAU, f: 0.35 + 0.65 * smooth(120, 400, m[1]) * 0.7 + 0.3 * Math.abs(m[0]) / 280 })));
  const under = (x, y, me) => { let s = 0; MASS.forEach((m, k) => { if (k === me || m[2] < -24) return; const u = (x - m[0]) / (m[3] * 0.95), v = (y + 14 - m[1]) / m[4]; if (Math.abs(u) < 1 && v < 0.1 && v > -3.2) s += (1 - u * u) * (1 - Math.max(0, -v - 1) / 2.4) * 0.42; }); return Math.min(1, s); };
  for (let k = 0; k < MASS.length; k++) { yield; const m = MASS[k], back = m[2] < -24, [mx, my, mz, mw, mh] = m, subs = [], NS = back ? 9 : Math.round(9 + (mw * mh) / 130);
    for (let e = 0; e < NS; e++) { const a = rnd() * TAU, q = Math.sqrt(rnd()) * 0.92, nx = Math.cos(a) * q, ny = Math.sin(a) * q; subs.push([mx + nx * mw * 0.86, my + ny * mh * 0.86, Math.sqrt(1 - q * q), nx, ny, (10 + 9 * rnd()) * (0.8 + mw / 210)]); }
    for (const [sx, sy, sz, nx, ny, sr] of subs) { const NL = Math.round(sr * sr * (back ? 0.42 : 0.62) * A.leafK), sh = under(sx, sy, k), tone = rnd(), late = g.hash(lv.length, 77), bl = g.hash(lv.length, 79) < 0.62, gone = g.hash(lv.length, 83);
      for (let e = 0; e < NL; e++) { const a = rnd() * TAU, q = Math.sqrt(rnd()) * (rnd() < 0.12 ? 1.35 : 1), ux = Math.cos(a) * q, uy = Math.sin(a) * q, x = sx + ux * sr * 1.15, y = sy + uy * sr * 0.78 - 0.12 * sr * ux * ux, uz = Math.sqrt(Math.max(0, 1 - q * q)); if (y < (96 + 0.04 * Math.abs(x)) * TS && Math.abs(x) < 210 * TS) continue;
        let ax_ = 0.6 * ux + 0.4 * nx + 0.3 * x / 280 + 0.35 * (rnd() - 0.5), ay_ = 0.6 * uy + 0.4 * ny + 0.12 + 0.3 * (y - 270) / 200 + 0.35 * (rnd() - 0.5), az = 0.55 * uz + 0.4 * sz + 0.1; const l = 1 / Math.hypot(ax_, ay_, az), ao = clamp((back ? 0.34 : 0.62 + 0.2 * sz) + 0.3 * uy + 0.2 * ny - 0.62 * sh, 0.05, 1);
        lv.push([x, y, mz + 14 * sz + sr * 0.5 * uz, ax_ * l, ay_ * l, az * l, ao, k, rnd() * TAU, (rnd() < 0.1 + 0.2 * tone ? 1 : rnd() < 0.12 ? 2 : 0), rnd() < 0.45 ? 1 : 0, 255 * clamp(0.2 * g.hash(lv.length, 78) + 0.66 * gone + 0.14 * q)]); { const l = lv[lv.length - 1]; if (bl ? g.hash(lv.length, 80) < 0.84 : g.hash(lv.length, 80) < 0.1) l[9] += 4; } } } } yield;
  { const bk = Array.from({ length: 40 }, () => []); let c = 0; for (const l of lv) { bk[clamp(((l[2] + 60) / 3.6) | 0, 0, 39)].push(l); if ((++c & 8191) === 0) yield; } lv.length = 0; for (const q of bk) { q.sort((a, b) => a[2] - b[2]); for (const l of q) lv.push(l); yield; } } // from the back to the front, a slice at a time
  { const cov = new Uint8Array(w * h); let o = lv.length; for (let k = lv.length - 1; k >= 0; k--) { if ((k & 8191) === 0) yield; const l = lv[k], p = toX(l[0]) | 0, q = toY(l[1]) | 0; if (p < 1 || q < 1 || p >= w - 1 || q >= h - 1) { lv[--o] = l; continue; } const i = q * w + p; if (Math.min(cov[i], cov[i + 1], l[10] ? cov[i - w] : 9) >= 3) continue; cov[i]++; cov[i + 1]++; if (l[10]) cov[i - w]++; lv[--o] = l; } lv.splice(0, o); yield; const gw = (w >> 3) + 3, cnt = new Uint16Array(gw * ((h >> 3) + 3)), at = (l) => ((toY(l[1]) >> 3) + 1) * gw + (toX(l[0]) >> 3) + 1; for (const l of lv) cnt[at(l)]++; const ok = []; let c = 0; for (const l of lv) { if ((++c & 8191) === 0) yield; const i = at(l); let s = 0; for (const j of [-gw - 1, -gw, 1 - gw, -1, 0, 1, gw - 1, gw, gw + 1]) s += cnt[i + j] || 0; if (s > 9) ok.push(l); } lv.length = 0; for (const l of ok) lv.push(l); } // leaves nobody could ever see
  yield; const N = (Q.N = lv.length), F32 = (e) => { const o = new Float32Array(N); for (let k = 0; k < N; k++) o[k] = lv[k][e]; return o; }, F8 = (e) => { const o = new Uint8Array(N); for (let k = 0; k < N; k++) o[k] = lv[k][e]; return o; };
  for (const [e, k] of [["x", 0], ["y", 1], ["nx", 3], ["ny", 4], ["nz", 5], ["ao", 6], ["ph", 8]]) { Q[e] = F32(k); yield; } Q.m = F8(7); Q.hue = F8(9); Q.sz = F8(10); Q.rk = F8(11); yield; Q.tn = new Float32Array(N).fill(-1); Q.Nb = lv.findIndex((l) => l[2] > -14); Q.cx = new Float32Array(N); Q.cy = new Float32Array(N); Q.p1 = new Int32Array(N); Q.p2 = new Int32Array(N); for (let k = 0; k < N; k++) { if ((k & 16383) === 0) yield; Q.cx[k] = toX(Q.x[k]); Q.cy[k] = toY(Q.y[k]); const f = lv[k][8]; Q.p1[k] = f * 9 * 651.9; Q.p2[k] = (f * 5 + 7) * 651.9; } Q.mo = new Float32Array(MASS.length * 3); Q.m_ = 0; Q.p2x = new Uint32Array(w * h);
  Q.pal = new Uint32Array(8 * 64); Q.wpal = new Uint32Array(2 * 64); Q.spal = new Uint32Array(64); Q.tpal = new Uint32Array(64); Q.tips = tips; Q.t0 = 0;
}
const LEAF = { spring: [[94, 116, 48], [118, 134, 62], [76, 98, 44], [150, 156, 88]], summer: [[66, 74, 32], [98, 92, 36], [48, 62, 34], [130, 140, 96]], autumn: [[150, 84, 30], [186, 122, 38], [120, 52, 28], [200, 150, 90]], winter: [[112, 76, 46], [130, 92, 56], [92, 62, 42], [150, 120, 90]] };
const LEAFS = SEASONS.map((e) => LEAF[e].flat()), LNOW = new Float32Array(12), BLOOMS = SEASONS.map((e, s) => (s ? LEAF[e] : [[210, 158, 148], [222, 184, 168], [184, 124, 122], [226, 202, 180]]).flat()), BNOW = new Float32Array(12); // in spring whole clumps are blossom, with tender leaves between
// The oak without its leaves. From the limbs drawn by hand, twigs reach for every place in the crown where there would be
// leaves, and share the ways there; a branch is as thick as all it carries. Then the snow that lies along whatever is level
function* bareWood(A, g, Q, nod, wid, wh, wz, wn, wf, w, h, toX, toY, wtw, old) {
  const kd = A.tk < 1 ? 0.34 : 0.44, rnd = g.rand(8088), br = [], inside = (x, y) => { for (const [mx, my, mz, mw, mh] of MASS) { const u = (x - mx) / (mw * 1.06), v = (y - my) / (mh * 1.06); if (u * u + v * v < 1) return true; } return y < 210 * TS && Math.abs(x) < 190 * TS && y > 95 * TS; };
  const reach = (x, y, an) => { let d = 0; while (d < 260 && inside(x + Math.cos(an) * d, y + Math.sin(an) * d)) d += 8; return d; };
  const grow = (x, y, an, len, wd, dep, f, sd, free = 0) => { // one branch: crooked, thinning, always a little drawn to the open air outside the crown
    const st = 6.5, N = Math.max(2, Math.round(len / st)); let a = an, e = sd, since = 0; const bend_ = (rnd() - 0.5) * 0.09; for (let k = 0; k < N; k++) { const u = k / N, w0 = wd * (1 - 0.72 * u), w1 = wd * (1 - 0.72 * (k + 1) / N), out = Math.atan2(y - 128 * TS, x * 0.85), df = Math.atan2(Math.sin(out - a), Math.cos(out - a)); a += (rnd() - 0.5) * (0.34 + 0.16 * (dep < 2 ? 1 : 0)) + bend_ + 0.055 * df + (Math.sin(a) < -0.1 ? (Math.cos(a) > 0 ? 0.1 : -0.1) : 0);
      const nx = x + Math.cos(a) * st, ny = y + Math.sin(a) * st, nf = Math.min(1, f + 0.012); br.push([x, y, nx, ny, w0, nf, dep]); x = nx; y = ny; f = nf; if (k >= free && !inside(x, y) || Math.abs(x) > 268 + 66 * tq(y * 1.7 + 900, dep * 40 + 60) + 14 * rnd()) return; since++;
      if (dep > 0 && k > 0 && since > (dep > 1 ? 2 : 1) && rnd() < [0, kd * 0.8, kd * 1.15, kd * 1.5][dep]) { since = 0; e = -e; grow(x, y, a + e * (0.42 + 0.5 * rnd()), Math.max(14, (len * (1 - u) * 0.75 + 12) * (0.55 + 0.45 * rnd())), Math.max(0.5, w1 * (0.5 + 0.22 * rnd())), dep - 1, f, rnd() < 0.5 ? 1 : -1, free ? 4 : 0); } }
    if (dep > 1) for (const q of [-1, 1]) grow(x, y, a + q * (0.2 + 0.25 * rnd()), 16 + 22 * rnd(), Math.max(0.45, wd * 0.26), dep - 1, f, q, free ? 4 : 0); };
  for (const l of nod.limbs) { yield; const n = l.length; let e = 1; for (let k = Math.round(n * 0.3); k < n; k++) { const [x, y, wd, f] = l[k], p = l[k - 1], an = Math.atan2(y - p[1], x - p[0]); if (k === n - 1) { if (l.low) { const o = x < 0 ? -1 : 1; for (const [q, ln_] of [[0.05, 62], [0.5, 54], [-0.3, 40], [0.95, 38]]) grow(x, y, an + q * o, ln_, Math.max(1.3, wd * (q === 0.05 ? 1.25 : 0.9)), 3, f, o, 9); continue; } for (const q of [-0.32, 0.08, 0.42]) grow(x, y, an + q, Math.min(120, reach(x, y, an + q) * 1.05 + 8), Math.max(1.4, wd * (q === 0.08 ? 1.3 : 1)), 3, f, 1); continue; } if ((k - Math.round(n * 0.3)) % 4 && rnd() < 0.86) continue; e = -e; const an2 = an + e * (0.62 + 0.45 * rnd()); if (l.low && Math.sin(an2) < 0.1) { if (k > n * 0.7) grow(x, y, an - e * 0.35, 30, 1.2, 1, f, e, 6); continue; } grow(x, y, an2, Math.max(l.low && k > n * 0.5 ? 44 : 0, Math.min(150, reach(x, y, an2) * (0.8 + 0.25 * rnd()) + 6)), Math.min(5.6, Math.max(1.6, wd * (0.42 + 0.2 * rnd()) * 1.45)), 3, f, e, l.low ? 7 : 0); } }
  const cov = new Float32Array(w * h), fl = new Float32Array(w * h), lev = new Float32Array(w * h), thick = new Float32Array(w * h);
  const put = (p, q, a, f, u, r) => { if (p < 1 || q < 1 || p >= w - 1 || q >= h - 1 || a <= 0) return; const i = q * w + p; cov[i] = 1 - (1 - cov[i]) * (1 - Math.min(1, a)); if (f > fl[i]) fl[i] = f; if (r > thick[i]) { thick[i] = r; lev[i] = u; } };
  const by_ = (q) => (toY(0) - q) / (toY(0) - toY(1)), cx = toX(1) - toX(0), cy = toY(0) - toY(1); // cells to a unit
  const draw = (a, b, wd, f) => { const u0 = toX(a[0]), v0 = toY(a[1]), u1 = toX(b[0]), v1 = toY(b[1]), du = u1 - u0, dv = v1 - v0, lv_ = Math.abs(b[0] - a[0]) / (Math.hypot(b[0] - a[0], b[1] - a[1]) || 1);
    if (Math.abs(dv) >= Math.abs(du)) { const W = Math.max(wd * cx, 0.16) / 2, s = dv < 0 ? -1 : 1; for (let q = Math.floor(Math.min(v0, v1)); q <= Math.max(v0, v1); q++) { const lo = Math.max(q, Math.min(v0, v1)), hi = Math.min(q + 1, Math.max(v0, v1)), c = hi - lo; if (c < 0.02) continue; const u = u0 + du * ((((lo + hi) / 2 - v0) * s) / Math.abs(dv)); for (let p = Math.floor(u - W); p <= u + W; p++) put(p, q, c * (Math.min(p + 1, u + W) - Math.max(p, u - W)), f, lv_, wd); } }
    else { const W = Math.max(wd * cy, 0.16) / 2, s = du < 0 ? -1 : 1; for (let p = Math.floor(Math.min(u0, u1)); p <= Math.max(u0, u1); p++) { const lo = Math.max(p, Math.min(u0, u1)), hi = Math.min(p + 1, Math.max(u0, u1)), c = hi - lo; if (c < 0.02) continue; const v = v0 + dv * ((((lo + hi) / 2 - u0) * s) / Math.abs(du)); for (let q = Math.floor(v - W); q <= v + W; q++) put(p, q, c * (Math.min(q + 1, v + W) - Math.max(q, v - W)), f, lv_, wd); } } };
  for (let k = 0; k < br.length; k++) { if ((k & 1023) === 0) yield; const [xa, ya, xb, yb, wd, f] = br[k]; draw([xa, ya], [xb, yb], Math.max(A.tk < 1 ? 0.8 : 0.55, wd), f); } Q.nbr = br.length;
  yield; const T = [], S = [], C = []; // twigs: place, how solid, light from the left, from the right, how it bends, snow. snow on the big wood; snow heaped above it
  for (let q = 1; q < h - 1; q++) for (let p = 1; p < w - 1; p++) { const i = q * w + p; if (wid[i] && wtw[i] !== 1) continue; const a = cov[i]; if (a < 0.05) continue; const x = (p - toX(0)) / cx / 300, y = (toY(230) - q) / cy / 220, rn = g.hash(p, q + 31), up = cov[i - w] < a * 0.6 ? 1 : 0; T.push(p, q, 255 * Math.min(1, a * 1.12), clamp(26 - 15 * x + 9 * y + 16 * (rn - 0.5) + 6 * up, 2, 63), clamp(26 + 15 * x + 9 * y + 16 * (rn - 0.5) + 6 * up, 2, 63), 100 * fl[i], 255 * up * smooth(0.45, 0.85, lev[i]) * smooth(1.3, 3, thick[i]) * (0.8 + 0.2 * g.hash(p >> 1, q))); }
  Q.T = Float32Array.from(T); Q.tn_ = T.length / 7; const sn_ = [], wo = [], wk = [];
  for (let o = 0; o < Q.W.length; o += 8) { const p = Q.W[o], q = Q.W[o + 1], i = q * w + p, big = wid[i], solid = (j) => wid[j] && wtw[j] !== 1, open = q > 0 && !solid(i - w), sec = q > 1 && solid(i - w) && !solid(i - 2 * w); wk.push(wtw[i] === 2 && by_(q) < 1.5 ? 1 + 200 * g.hash(p >> 1, q + 13) : 0); wo.push(wtw[i] === 1 ? 1 + 254 * g.hash(p, q + 71) : 0); if (wtw[i] === 1) { sn_.push(0); continue; } let v = 0; if (big < 14 * TS || wh[i] > 0) { const l = smooth(0.4, 0.82, wh[i]); v = open ? l : sec && big > 4 ? l * 0.8 * smooth(-0.1, 0.4, wz[i]) : 0; if (open && big > 2.4 && l > 0.3) C.push(p, q - 1, 255 * clamp(l * (0.35 + big / 11) * (0.75 + 0.4 * g.hash(p >> 1, q))), 100 * wf[i]); } else if (wn[i] < -55) v = 0.5 * smooth(-55, -95, wn[i]) * (g.hash(p, q) < 0.7 ? 1 : 0) * g.hash(p, q >> 2); // and driven against the weather side of the trunk
    if (wtw[i] === 2) v = wz[i] > 0.12 + 0.5 * g.hash(p >> 1, q + 5) || by_(q) < 5 * g.hash(p >> 1, 17) ? 0.95 : 0; sn_.push(255 * v * (0.75 + 0.25 * g.hash(p >> 1, q + 9))); }
  Q.wsn = Uint8Array.from(sn_); Q.wo = Uint8Array.from(wo); Q.wk = Uint8Array.from(wk); Q.C = Float32Array.from(C); Q.cn = C.length / 4;
  const W0 = new Uint8Array(w * h); for (let i = 0; i < w * h; i++) W0[i] = wid[i] && wtw[i] !== 1 ? 255 : 230 * cov[i]; yield; yield* layShadow(A, W0, w, h);
}
function twigs(Q, icx, vis, snow, sx) { // drawn thin: each square only as solid as the twig that crosses it
  const { T, w, tpal, spal } = Q, px = Q.bk, mo = Q.limb[0] * 1.6 * icx, n = Q.tn_ * 7, r = (sx + 1) / 2; for (let o = 0; o < n; o += 7) { const f = T[o + 5] * 0.01, i = T[o + 1] * w + ((T[o] + f * f * mo + 0.5) | 0), t = (T[o + 3] + (T[o + 4] - T[o + 3]) * r) | 0, a = (T[o + 2] * vis) | 0; px[i] = ((a << 24) | ((T[o + 6] > snow ? spal[t + 14 > 63 ? 63 : t + 14] : tpal[t]) & 0xffffff)) >>> 0; }
}
function caps(Q, icx, sn) { const { C, w, spal } = Q, px = Q.bk, mo = Q.limb[0] * 1.6 * icx, n = Q.cn * 4; for (let o = 0; o < n; o += 4) { const f = C[o + 3] * 0.01, i = C[o + 1] * w + ((C[o] + f * f * mo + 0.5) | 0), a = (C[o + 2] * sn) | 0; if (a < 12) continue; const p = px[i], c = spal[50] & 0xffffff; px[i] = p >>> 24 === 0 ? ((a << 24) | c) >>> 0 : ((Math.max(p >>> 24, a) << 24) | (mixc(p, c, a >> 1) & 0xffffff)) >>> 0; } }
function treeMotion(A, dt, T) { // each heap of leaves leans with the wind where it is, and swings back late
  const Q = A.tree, M = Q.M; let lw = 0; for (const m of M) { const x = Q.bx + m.x * A.tk, w = windAt(A, x, 40 - m.y * 0.12, T) + A.breeze * (0.7 + 0.6 * sn(T * 0.8 + m.ph + 9)); m.w += (w - m.w) * Math.min(1, dt * 3.5); m.vx += ((m.w * (9 + 20 * m.w) * m.f + m.w * (3 + 3 * m.w) * m.f * sn(T * 2.3 + m.ph + 20) - m.ox) * 9 - m.vx * 2.4) * dt; m.ox += m.vx * dt; m.oy = -Math.abs(m.ox) * 0.16 + m.w * 0.8 * sn(T * 3.1 + m.ph * 2 + 30); lw += m.w; } A.lw = lw / M.length; // what the leaves feel, the swing feels after them
}
function leaves(Q, a, b, T, icx, icy) { // a run of leaves, each one a couple of squares
  const { cx, cy, m, p1, p2, mo, tn, hue, sz, pal, w, h, rk, dn } = Q, px = Q.bk, t1 = (T * 6.5 * 651.9) | 0, t2 = (T * 8 * 651.9) | 0;
  for (let k = a; k < b; k++) {
    if (rk[k] >= dn) continue; const e = m[k] * 3, wv = mo[e + 2], f = SIN[(t1 + p1[k]) & 4095], p = (cx[k] + mo[e] + f * wv * 1.5 * icx) | 0, q = (cy[k] - mo[e + 1] - wv * SIN[(t2 + p2[k]) & 4095] * 1.2 * icy) | 0; if (p < 0 || q < 1 || p >= w - 1 || q >= h) continue;
    let t = (tn[k] + (f > 0.1 ? wv * 17 : 0)) | 0; if (t > 63) t = 63; const u = hue[k] << 6, c = pal[u | t], i = q * w + p; px[i] = c; px[i + 1] = c; if (sz[k] === 1) px[i - w] = pal[u | (t > 57 ? 63 : t + 5)];
  }
}
function wood(Q, icx) { const { W, ws, wpal, w, wsn, spal } = Q, px = Q.bk, sno = Q.sno, wo = Q.wo, tv = Math.min(1, Q.tv * 2.2) * 256, wk = Q.wk, bur = Q.bur, W8 = Q.wn * 8, mo = Q.limb[0]; for (let o = 0, k = 0; o < W8; o += 8, k++) { if (wo[k] > 0 && wo[k] < tv || wk[k] > 0 && wk[k] < bur) continue; const fl = W[o + 5] / 100, i = W[o + 1] * w + ((W[o] + fl * fl * mo * 1.6 * icx + 0.5) | 0), c = wsn[k] > sno ? spal[Math.min(63, 22 + ws[k] * 0.62) | 0] : wpal[(W[o + 7] > 205 ? 64 : 0) | ws[k]]; px[i] = c; if (fl > 0.05 && px[i + 1] === 0) px[i + 1] = c; } }
function treeRowThin(g, A, r) { // the same, where the sky shows through the twigs
  const { px, w, c0, r0 } = A.tree, bg = g.bg, fg = g.fg, chars = g.chars, mask = g.mask, gz = A.gz, jt = A.jt;
  for (let c = 0, i = (r + r0) * A.C + c0, a = r * 2 * w; c < w; c++, i++, a++) { const u = px[a], d = px[a + w]; if ((u | d) === 0 || mask[i] === 0 || gz[i] >= jt) continue; const b = bg[i], x = u >>> 24 === 255 ? u : mixc(b, u, u >>> 25), y = d >>> 24 === 255 ? d : mixc(b, d, d >>> 25); chars[i] = 0x2580; fg[i] = x & 0xffffff; bg[i] = (BLACK | y) >>> 0; }
}
function treeRow(g, A, r) {
  const { px, w, c0, r0 } = A.tree, bg = g.bg, fg = g.fg, chars = g.chars, mask = g.mask, gz = A.gz, jt = A.jt;
  for (let c = 0, i = (r + r0) * A.C + c0, a = r * 2 * w; c < w; c++, i++, a++) { const u = px[a], d = px[a + w]; if ((u | d) === 0 || mask[i] === 0 || gz[i] >= jt) continue; if (u === d) { bg[i] = u; chars[i] = 32; } else if (d === 0) { chars[i] = 0x2580; fg[i] = u & 0xffffff; } else if (u === 0) { chars[i] = 0x2584; fg[i] = d & 0xffffff; } else { chars[i] = 0x2580; fg[i] = u & 0xffffff; bg[i] = d; } }
}
function treeLight(A, all) { // the light each leaf and each bit of bark gets, a few at a time as the sun moves
  const Q = A.tree, D = A.D, hy = A.ay / 2, N = Q.N; let lx = D.sunx * 0.8, ly = D.suny, lz = D.sunx < 0 ? 0.2 : -0.1; { const l = 1 / Math.hypot(lx, ly, lz); lx *= l; ly *= l; lz *= l; }
  const { nx, ny, nz, ao, tn, W, ws } = Q, bk = lz < 0 ? 0.32 : 0, thru = D.sunx < 0 ? 0.55 * smooth(0.6, 0.25, D.suny) : 0, st = all ? 1 : 12, g12 = A.fr % 12, f = A.mf, f0 = A.tr12[g12], e = all || f >= 1 && f0 >= 1 ? 1 : f0 > f ? f : (f - f0) / Math.max(1e-6, 1 - f0); A.tr12[g12] = f; // e: how far to go towards the new light
  for (let k = all ? 0 : A.fr % 12; k < N; k += st) { let d = nx[k] * lx + ny[k] * ly + nz[k] * lz; if (bk) d = d * 0.8 + bk * (0.4 + 0.6 * Math.max(0, nx[k])); else if (nx[k] < 0) d += thru * nx[k] * nx[k] * (1 - 0.7 * nz[k]); /* light through the leaves at the edge */ tn[k] += (clamp(ao[k] * 0.38 + (d > 0 ? d : 0) * (0.2 + 0.8 * ao[k]) * 0.66, 0, 1) * 63 - tn[k]) * e; }
  for (let k = all ? 0 : A.fr % 12, o = k * 8; k < Q.wn; k += st, o += st * 8) { const n0 = W[o + 3] / 100, n1 = W[o + 4] / 100, nn = Math.sqrt(Math.max(0, 1 - n0 * n0 - n1 * n1)), d = Math.max(0, n0 * lx + n1 * ly + nn * lz), up = clamp((Q.h - W[o + 1]) * hy / A.tk / 130), sd = W[o + 6] > 24 ? 1 : 0.8; ws[k] += (clamp((0.14 + 0.36 * nn + 0.8 * d) * (0.3 + 1.15 * W[o + 2] / 255) * (1 - 0.35 * smooth(0.55, 0.95, up)) * sd, 0, 1) * 63 - ws[k]) * e; }
}
function treeColours(A) {
  const Q = A.tree, { pal, wpal, spal, tpal } = Q, L = A.L, D = A.D, NORM = 1 / 150, cv = A.shadeAt, rnv = 0.12 * rainAt(A, 0.6) + 0.12 * D.mist, sunK = 1.3 * cv * (1 - 0.26 * A.S[0]), wet = D.wet, P = mix4(LEAFS, A.S, LNOW), P2 = mix4(BLOOMS, A.S, BNOW), wi = A.S[3];
  for (let k = 0; k < 512; k++) { const t = (k & 63) / 63, P9 = k > 255 ? P2 : P, j = ((k >> 6) & 3) * 3, am = 0.16 + 1.0 * Math.min(1, t * 1.7), su = sunK * smooth(0.36, 1, t), warm = (0.85 + 0.55 * t) * (1 - 0.24 * wet * (1 - t)); let o = 0; for (let e = 0; e < 3; e++) { let q = P9[j + e] * warm * (L[oAM + e] * am + L[oSU + e] * su) * NORM + (t > 0.8 ? wet * L[oSU + e] * 0.2 : 0); q += (L[oHZ + e] - q) * rnv; o = (o << 8) | (q > 255 ? 255 : q | 0); } pal[k] = (BLACK | o) >>> 0; }
  for (let k = 0; k < 128; k++) { const t = (k & 63) / 63, a = k < 64 ? BARK : MOSS; let o = 0; for (let e = 0; e < 3; e++) { const q = a[e] * (0.35 + 0.9 * t) * (1 - 0.3 * wet) * (L[oAM + e] * (0.3 + 0.8 * t) + L[oSU + e] * sunK * smooth(0.35, 1, t)) * NORM; o = (o << 8) | (q > 255 ? 255 : q | 0); } wpal[k] = (BLACK | o) >>> 0; }
  if (wi > 0 || A.S[0] > 0 || A.S[2] > 0) for (let k = 0; k < 64; k++) { const t = k / 63; let o = 0, u = 0; for (let e = 0; e < 3; e++) { let q = SNOWC[e] * (0.62 + 0.5 * t) * (L[oAM + e] * (0.75 + 0.35 * t) + L[oSU + e] * sunK * 0.8 * smooth(0.3, 0.95, t)) * NORM, v = TWIG[e] * (0.4 + 0.8 * t) * (L[oAM + e] * (0.4 + 0.6 * t) + L[oSU + e] * sunK * smooth(0.25, 0.95, t)) * NORM; q += (L[oHZ + e] - q) * rnv; v += (L[oHZ + e] - v) * (rnv + 0.06); o = (o << 8) | (q > 255 ? 255 : q | 0); u = (u << 8) | (v > 255 ? 255 : v | 0); } spal[k] = (BLACK | o) >>> 0; tpal[k] = (BLACK | u) >>> 0; }
}
const SNOWC = [146, 150, 160], TWIG = [70, 57, 52];
const BARK = [132, 111, 90], MOSS = [88, 92, 62];
function treeDraw(g, A, T, dt) { // a new picture of the tree every other frame, half of it painted in each
  const Q = A.tree, icx = A.tk / A.ax, icy = 2 * A.tk / A.ay, all = A.fr === 0, mid = Q.Nb + (((Q.N - Q.Nb) * 0.36) | 0), run = (a, b) => { for (let k = a; k < b; k += 2048) leaves(Q, k, Math.min(b, k + 2048), Q.t0, icx, icy); };
  treeLight(A, all);
  if (all || (A.fr & 1) === 0) { Q.t0 = T; treeColours(A); let s = 0; for (let k = 0, M = Q.M; k < M.length; k++) { const m = M[k]; Q.mo[k * 3] = m.ox * icx; Q.mo[k * 3 + 1] = m.oy * icy; Q.mo[k * 3 + 2] = m.w; s += m.ox; } s /= Q.M.length; const l = Q.limb || (Q.limb = [0, 0]); l[0] += (s - l[0]) * 0.5; Q.bk = Q.px === Q.pa ? Q.p2x : Q.pa; Q.bk.fill(0); const lf = leafy(A.S), tv = Math.min(1, (1 - lf) * 2.2), wi = A.S[3]; Q.dn = lf >= 1 ? 256 : lf * 262; Q.sno = 256 - 250 * smooth(0.15, 1, wi); Q.bur = 256 * smooth(0.3, 0.95, wi); Q.thin = tv > 0.01; Q.tv = tv; if (lf > 0) run(0, Q.Nb); if (Q.thin) twigs(Q, icx, tv, 256 - 226 * smooth(0.3, 1, wi), A.sx); wood(Q, icx); if (wi > 0.2) caps(Q, icx, smooth(0.2, 1, wi)); if (lf > 0) run(Q.Nb, mid); }
  if (all || (A.fr & 1) === 1) { if (leafy(A.S) > 0) run(mid, Q.N); Q.px = Q.bk; Q.pthin = Q.thin; }
  for (let r = 0; r < Q.h / 2; r++) if (r + Q.r0 < A.R) (Q.pthin ? treeRowThin : treeRow)(g, A, r);
}

// ---- small things, drawn in half cells ------------------------------------------------------------------
let cR = 0, cG = 0, cB = 0;
function lit(A, a, f) { const L = A.L, k = 1 / 150; cR = Math.min(255, a[0] * (L[oAM] + L[oSU] * f) * k); cG = Math.min(255, a[1] * (L[oAM + 1] + L[oSU + 1] * f) * k); cB = Math.min(255, a[2] * (L[oAM + 2] + L[oSU + 2] * f) * k); }
function toward(A, o, k) { cR += (A.L[o] - cR) * k; cG += (A.L[o + 1] - cG) * k; cB += (A.L[o + 2] - cB) * k; }
function dot(g, A, c, q, a, jz) { // half cell: column c, half row q, opacity a, standing in grass row jz
  if (c < 0 || q < 0 || c >= A.C || q >= A.R * 2) return; const i = (q >> 1) * A.C + c; if (g.mask[i] === 0 || A.gz[i] > jz) return; const ch = g.chars[i];
  if (ch !== 0x2580) { if (ch === 0x2584) { const f = g.fg[i]; g.fg[i] = g.bg[i] & 0xffffff; g.bg[i] = (BLACK | f) >>> 0; } else if (ch === 0x258c || ch === 0x2590) { const f = g.fg[i], b = g.bg[i], m = ((f >> 1) & 0x7f7f7f) + ((b >> 1) & 0x7f7f7f); g.fg[i] = m; g.bg[i] = (BLACK | m) >>> 0; } else g.fg[i] = g.bg[i] & 0xffffff; g.chars[i] = 0x2580; }
  const o = q & 1 ? g.bg[i] : g.fg[i], r = (o >> 16) & 255, G = (o >> 8) & 255, b = o & 255, m = ((r + (cR - r) * a) << 16) | ((G + (cG - G) * a) << 8) | (b + (cB - b) * a); if (q & 1) g.bg[i] = (BLACK | m) >>> 0; else g.fg[i] = m;
}
function line(g, A, x0, y0, x1, y1, w, a, jz) { // a soft edged stroke w wide
  const hy = A.ay / 2, u0 = (x0 - A.X0) / A.ax, v0 = (y0 - A.Y0) / hy, u1 = (x1 - A.X0) / A.ax, v1 = (y1 - A.Y0) / hy, du = u1 - u0, dv = v1 - v0;
  if (Math.abs(dv) >= Math.abs(du)) { const s = dv < 0 ? -1 : 1, n = Math.abs(dv), W = Math.max(w / A.ax, 0.2) / 2; for (let k = Math.floor(Math.min(v0, v1)); k <= Math.max(v0, v1); k++) { const lo = Math.max(k, Math.min(v0, v1)), hi = Math.min(k + 1, Math.max(v0, v1)), cov = hi - lo; if (cov <= 0.02) continue; const u = u0 + du * (n ? (((lo + hi) / 2 - v0) * s) / n : 0); for (let c = Math.floor(u - W); c <= u + W; c++) { const e = Math.min(c + 1, u + W) - Math.max(c, u - W); if (e > 0.03) dot(g, A, c, k, a * e * cov, jz); } } }
  else { const s = du < 0 ? -1 : 1, n = Math.abs(du), W = Math.max(w / hy, 0.2) / 2; for (let k = Math.floor(Math.min(u0, u1)); k <= Math.max(u0, u1); k++) { const lo = Math.max(k, Math.min(u0, u1)), hi = Math.min(k + 1, Math.max(u0, u1)), cov = hi - lo; if (cov <= 0.02) continue; const v = v0 + dv * ((((lo + hi) / 2 - u0) * s) / n); for (let q = Math.floor(v - W); q <= v + W; q++) { const e = Math.min(q + 1, v + W) - Math.max(q, v - W); if (e > 0.03) dot(g, A, k, q, a * e * cov, jz); } } }
}
function glow(g, A, x, y, rad, r_, g_, b_, a) { // a little light in the air
  const { C, R, ax, ay, X0, Y0 } = A, bg = g.bg, fg = g.fg; for (let r = Math.max(0, Math.floor((y - rad - Y0) / ay)); r <= Math.min(R - 1, (y + rad - Y0) / ay); r++) for (let c = Math.max(0, Math.floor((x - rad - X0) / ax)); c <= Math.min(C - 1, (x + rad - X0) / ax); c++) { const i = r * C + c; if (!g.mask[i]) continue; const dx = (X0 + (c + 0.5) * ax - x) / rad, dy = (Y0 + (r + 0.5) * ay - y) / rad, d = 1 - dx * dx - dy * dy; if (d <= 0) continue; const k = a * d * d * d, o = bg[i]; bg[i] = (BLACK | (Math.min(255, ((o >> 16) & 255) + r_ * k) << 16) | (Math.min(255, ((o >> 8) & 255) + g_ * k) << 8) | Math.min(255, (o & 255) + b_ * k)) >>> 0; if (g.chars[i] !== 32) { const f = fg[i]; fg[i] = (Math.min(255, ((f >> 16) & 255) + r_ * k) << 16) | (Math.min(255, ((f >> 8) & 255) + g_ * k) << 8) | Math.min(255, (f & 255) + b_ * k); } }
}
// a picture worked out once from a function of place: list of half cells with opacity and what they are
function sprite(A, x0, y0, x1, y1, fn) {
  const l = [], hy = A.ay / 2; for (let q = Math.floor((y0 - A.Y0) / hy); q <= (y1 - A.Y0) / hy; q++) for (let c = Math.floor((x0 - A.X0) / A.ax); c <= (x1 - A.X0) / A.ax; c++) { const n = {}; let best = 0, id = 0; for (let e = 0; e < 9; e++) { const m = fn(A.X0 + (c + (e % 3) / 3 + 1 / 6) * A.ax, A.Y0 + (q + ((e / 3) | 0) / 3 + 1 / 6) * hy); if (m) { n[m] = (n[m] || 0) + 1; if (n[m] > best) { best = n[m]; id = m; } } } let s = 0; for (const k in n) s += n[k]; if (s) l.push(c, q, s / 9, id); } return Float32Array.from(l);
}
let PX = 0, PY = 0;
function cap(ax, ay, bx, by, r0, r1) { const vx = bx - ax, vy = by - ay, wx = PX - ax, wy = PY - ay, l = vx * vx + vy * vy; let t = l ? (wx * vx + wy * vy) / l : 0; t = t < 0 ? 0 : t > 1 ? 1 : t; const dx = wx - vx * t, dy = wy - vy * t, r = r0 + (r1 - r0) * t; return dx * dx + dy * dy < r * r; }

// the farm: 1 wall, 2 wall in shade, 3 roof, 4 roof in shade, 5 chimney, 6 window, 7 the other window, 8 door, 9 barn, 10 barn roof
function inFarm(x, y) {
  if (y < 0) return 0;
  if (x > -11 && x < 11) { const top = 9.6; if (y < top) { if (x < -4.6) { return y > 3.6 && y < 6.6 && x > -9.2 && x < -6.6 ? 7 : 1; } if (y > 3.4 && y < 6.6 && ((x > -1.6 && x < 1) || (x > 6.4 && x < 9))) return 6; if (x > 2.6 && x < 4.9 && y < 5.4) return 8; return 2; } }
  if (x > -12 && x < 12.4 && y >= 9 && y < 17) { const gable = 16.6 - Math.abs(x + 7.8) * 1.75; if (x < -4.2 && y < gable && y < 16.6) return y < gable - 1.5 ? 1 : 3; if (x >= -7.8 && x < 12.2 - (y - 9) * 0.22 && y < 16.4) return 4; }
  if (x > 7 && x < 9.6 && y >= 15 && y < 20) return 5;
  if (x > 14 && x < 30) { if (y < 6.4) return x > 19 && x < 24 && y < 5 ? 8 : 9; if (y < 11.5 && x > 13.2 + (y - 6.4) * 0.5 && x < 30.8 - (y - 6.4) * 0.5) return 10; }
  return 0;
}
const FARM = [0, [190, 176, 150], [150, 142, 128], [132, 66, 48], [104, 54, 44], [120, 78, 62], [40, 44, 52], [44, 48, 56], [70, 52, 38], [112, 58, 44], [74, 70, 72]], FARMF = [0, 1, 0.45, 1, 0.55, 0.8, 0.2, 0.2, 0.4, 0.55, 0.7];

// a horse, 1 at the shoulder, feet at 0, facing left. k: 0 grazing, 1 head up, looking. 1 body, 2 mane and tail, 3 legs behind
function inHorse(x, y, k, sway) {
  PX = x; PY = y; if (y < -0.02 || y > 1.7 || x < -1.3 || x > 0.95) return 0;
  const nx = -0.78 + 0.08 * k, ny = 0.42 + 0.83 * k, mx = -0.62 + 0.09 * k, my = 0.72 + 0.32 * k; // poll, and the middle of the neck
  const tx_ = 0.62 + 0.05 * sway; if (cap(0.56, 0.9, tx_ + 0.05, 0.72, 0.04, 0.055) || cap(tx_ + 0.05, 0.72, tx_ + 0.03 + 0.06 * sway, 0.34, 0.055, 0.03)) return 2; // tail
  const jx = nx - 0.13 - 0.12 * k, jy = ny - 0.25 + 0.03 * k; // muzzle
  if (cap(nx + 0.02, ny + 0.05, nx + 0.045, ny + 0.13, 0.03, 0.012)) return 1; // ear
  if (cap(nx + 0.055, ny + 0.03, mx + 0.13, my + 0.1, 0.035, 0.05) || cap(mx + 0.13, my + 0.1, -0.33, 1.0, 0.05, 0.03)) return 2; // mane
  if (cap(nx, ny, jx, jy, 0.085, 0.05) || cap(nx + 0.02, ny - 0.04, nx - 0.05, ny - 0.08, 0.075, 0.07)) return 1; // head
  if (cap(nx + 0.02, ny, mx, my, 0.08, 0.13) || cap(mx, my, -0.34, 0.84, 0.13, 0.2)) return 1; // neck
  if (cap(-0.3, 0.78, 0.0, 0.73, 0.2, 0.185) || cap(0.0, 0.73, 0.38, 0.8, 0.185, 0.21) || cap(-0.3, 0.88, -0.18, 0.9, 0.12, 0.1)) return 1; // barrel, quarters, withers
  if (cap(-0.36, 0.7, -0.38, 0.38, 0.085, 0.045) || cap(-0.38, 0.38, -0.37, 0.05, 0.042, 0.03) || cap(-0.37, 0.05, -0.4, 0.02, 0.04, 0.04)) return 1; // near fore
  if (cap(0.42, 0.72, 0.5, 0.42, 0.13, 0.055) || cap(0.5, 0.42, 0.46, 0.06, 0.045, 0.03) || cap(0.46, 0.04, 0.43, 0.02, 0.04, 0.04)) return 1; // near hind
  if (cap(-0.26, 0.66, -0.24, 0.36, 0.07, 0.04) || cap(-0.24, 0.36, -0.27, 0.03, 0.038, 0.03) || cap(0.3, 0.66, 0.36, 0.4, 0.1, 0.045) || cap(0.36, 0.4, 0.3, 0.03, 0.04, 0.03)) return 3;
  return 0;
}
function buildProps(A, g) {
  const ux = A.ux, rnd = g.rand(99), H = A.house, W = 1.34; A.farm = sprite(A, H.x - 18 * W, H.y - 21 * W, H.x + 32 * W, H.y + 1, (x, y) => inFarm((x - H.x) / W, (H.y - y) / W));
  A.smoke = Array.from({ length: 16 }, (_, k) => k / 16);
  // old fence posts along the shoulder of the hill, leaning as they please
  A.post = []; const [pn, pd, ph] = A.v.post; for (let k = 0; k < pn; k++) { const x = (-851 + k * pd + 5 * rnd()) * ux, o = 3.4 + 2.2 * Math.sin(k * 0.5), last = k > pn - 3; A.post.push([x, A.crest(x) + o * ph, (21 + 3 * rnd()) * ph, ((rnd() - 0.5) * 3.4 + (last ? 5 : 0)) * ph]); } A.post = A.post.filter((p) => p[0] < 232 * ux);
  A.horse = { x: Math.max(-438 * ux, A.xL + 64), h: 19, k: 0, t: 6, up: 0, z: null, zk: -1, look: 0 }; A.horse.y = A.crest(A.horse.x) - 4;
  // flowers, in drifts: red poppies, white daisies, blue cornflowers. [x, row, height, kind, phase]
  A.flower = []; for (let k = 0; k < 2600 && A.flower.length < 430; k++) { const j = 1 + ((rnd() ** 0.8 * (A.J - 2)) | 0), x = A.X0 + rnd() * (A.X1 - A.X0), z = A.OFF[j], n1 = g.noise(x * 0.013 / A.zs[j] ** -0.6 + 700, z * 0.04, 71), n2 = g.noise(x * 0.016 + 300, z * 0.05, 72); const kind = n1 > 0.64 ? 0 : n2 > 0.66 ? 1 : n1 < 0.27 ? 2 : -1; if (kind < 0 || rnd() < 0.25) continue; if (Math.abs(x - A.path(z)) < A.pw(z) * 1.4) continue; A.flower.push([x, j, 0.62 + 0.3 * rnd(), kind, rnd() * TAU]); }
  { const r2 = g.rand(611), tx_ = A.tree.bx, add = (x, o, u, kd) => { const j = A.OFF.findIndex((v) => v >= o); if (j > 0 && Math.abs(x - A.path(o)) > A.pw(o) * 1.1) A.flower.push([x, j, u, kd, r2() * TAU, 1]); }; // spring only: bluebells in the shade of the oak, daffodils in clumps down the bank
    for (let k = 0; k < 330; k++) { const a = r2() + r2() - 1, o = (8 + 88 * r2() ** 1.3) * A.v.ok; add(tx_ + (30 + a * 230 + 40 * Math.sin(k)) * (A.tk < 1 ? 0.72 : 1), o, 0.5 + 0.3 * r2(), 2); }
    for (let c = 0; c < 44; c++) { const cx = A.X0 + r2() * (A.X1 - A.X0), co = (14 + 200 * r2() ** 1.2) * A.v.ok; for (let k = 0; k < 13; k++) add(cx + (r2() - 0.5) * (26 + co * 0.3), co + (r2() - 0.5) * (8 + co * 0.14), 0.75 + 0.35 * r2(), r2() < 0.86 ? 0 : 1); } }
  // the long ones near us: blades that bow over, oats, foxtails. [x, row, length, lean, kind, tone, phase]
  A.stem = []; for (let k = 0; k < 900 && A.stem.length < 230; k++) { const o = A.v.st0 + A.v.st1 * rnd() ** 0.8, j = A.OFF.findIndex((v) => v > o), x = A.X0 + rnd() * (A.X1 - A.X0), cl = g.noise(x * 0.014 + 300, o * 0.02, 44); if (cl < 0.46 || Math.abs(x - A.path(o)) < A.pw(o) * 1.7) continue; const m = rnd(); A.stem.push([x, j, A.HH[j] * (0.95 + 0.6 * rnd()), (rnd() - 0.42) * 0.95, m < 0.42 ? 0 : m < 0.72 ? 1 : 2, 0.75 + 0.5 * rnd(), rnd() * TAU]); } A.stem.sort((a, b) => a[1] - b[1]);
  { const r4 = g.rand(733), tf = (A.tuft = []); for (let c = 0; c < 58; c++) { const o0 = (3 + 250 * r4() ** 1.25) * A.v.ok, x0 = A.X0 + r4() * (A.X1 - A.X0), big = r4() ** 3, n = 1 + ((2 + 9 * r4()) * (0.3 + big)) | 0, near = 0.42 + 0.9 * (o0 / A.v.ok / 250); // what stands out of the snow: tufts, a few big ones and many small
      for (let k = 0; k < n; k++) { const x = x0 + (r4() - 0.5) * (30 + 90 * big) * near * 1.6, o = Math.max(2, o0 + (r4() - 0.5) * (6 + 16 * big) * near), h = (7 + 26 * big * (0.4 + 0.6 * r4()) + 7 * r4()) * near; if (Math.abs(x - A.path(o)) < A.pw(o) * 1.5) continue; tf.push([x, o, h, 3 + ((3 + 7 * r4()) * (0.5 + 0.6 * big)) | 0, r4(), Math.max(0, A.OFF.findIndex((v) => v >= o))]); } } tf.sort((a, b) => a[1] - b[1]);
    A.glint = Array.from({ length: 300 }, () => [A.X0 + r4() * (A.X1 - A.X0), 2 + 260 * r4() ** 1.2 * A.v.ok, r4() * 64, 0.3 + 0.5 * r4()]); A.drift = Array.from({ length: 170 }, () => ({ l: 0 })); }
  A.seed = Array.from({ length: 70 }, () => ({ l: 0 })); A.fall = Array.from({ length: 46 }, () => ({ l: 0 })); A.drip = Array.from({ length: 40 }, () => ({ l: 0 }));
  A.drop = new Float32Array(4 * 2600); for (let k = 0; k < 2600; k++) { A.drop[k * 4] = A.X0 + rnd() * (A.X1 - A.X0); A.drop[k * 4 + 1] = A.Y0 + rnd() * (A.Y1 - A.Y0); A.drop[k * 4 + 2] = rnd(); A.drop[k * 4 + 3] = rnd(); }
  A.star = []; for (let k = 0; k < 2600; k++) { const x = A.X0 + rnd() * (A.X1 - A.X0), y = HOR - 10 - 720 * rnd() ** 0.8, m = rnd(); A.star.push([x, y, 0.18 + 0.5 * m * m + 0.5 * m ** 16, rnd() * TAU, 0.3 + rnd(), [[190, 208, 255], [225, 230, 255], [255, 244, 226], [255, 214, 170]][(rnd() * 4) | 0]]); } { const e = [96 * ux, 120, 2.1, 0, 0.2, [255, 242, 214]]; e[7] = 1; A.star.push(e); } if (A.small) { const r2 = g.rand(909); for (let k = 0; k < 1100; k++) { const x = A.X0 + r2() * (A.X1 - A.X0), m = r2(), b9 = 150 * (r2() + r2() + r2() - 1.5), y = b9; A.star.push([x, y, 0.2 + 0.5 * m * m + 0.45 * m ** 14, r2() * TAU, 0.3 + r2(), [[190, 208, 255], [225, 230, 255], [255, 244, 226], [255, 214, 170]][(r2() * 4) | 0], undefined, 2]); } A.fall = Array.from({ length: 110 }, () => ({ l: 0 })); }
  { const W9 = [255, 250, 240], B9 = [196, 214, 255], add = (se, cx, cy, z, l) => { for (const [u, v, m, c] of l) A.star.push([(cx + u * z) * ux, cy + v * z, m, (u * 7 + 9) % TAU, 0.35, c || W9, undefined, 3 + se]); }, sm = A.small; // the ones people have names for
    add(3, sm ? 372 : 140, sm ? -215 : -330, 118, [[-0.38, -0.66, 1.25, [255, 196, 150]], [0.3, -0.58, 1.05, B9], [-0.13, 0.04, 1.1, B9], [0.01, 0, 1.12, B9], [0.15, -0.05, 1.1, B9], [-0.25, 0.68, 1.02, B9], [0.44, 0.6, 1.35, B9], [0, 0.24, 0.8], [0.01, 0.33, 0.86, [255, 210, 220]], [0.02, 0.42, 0.75], [-0.03, -0.86, 0.75], [-1.25, 1.02, 1.7, B9]]);
    add(0, sm ? 420 : 300, sm ? -330 : -420, 150, [[-1, 0.02, 1.08], [-0.62, -0.16, 1.05], [-0.34, -0.1, 1.05], [0, 0, 1], [0.1, 0.3, 1.02], [0.62, 0.32, 1.05], [0.72, -0.12, 1.15]]);
    add(2, sm ? 330 : 190, sm ? -420 : -400, 92, [[-0.8, -0.2, 1.05], [-0.42, 0.28, 1.1], [0, -0.04, 1.12], [0.36, 0.34, 1.05], [0.72, -0.24, 1.02]]); }
  // the swing: where it is tied, how long, and how it moves
  const by = A.tree.by; const sx = A.tk === 1 ? SWING * ux : TREE * ux + (SWING - TREE) * ux * A.tk, sk = A.v.sk; A.sw = { x: sx, y: by - 124 * A.tk, L: A.crest(sx) + 5 * sk - 27 * sk - (by - 124 * A.tk), a: 0.2, v: 0.12, tilt: 0, tv: 0, tw: 0, w: 0, bow: 0, load: 0 };
  A.vis = { t: 0, on: 0, s: 0 }; buildYear(A, g);
  A.bird = Array.from({ length: 11 }, (_, k) => ({ x: (80 + 60 * k) * ux, y: 60 + 14 * k, u: 60, v: 0, ph: rnd() * TAU, s: 0.8 + 0.4 * rnd(), here: 1 }));
}
// ---- the swing -------------------------------------------------------------------------------------------
function swingStep(A, dt, T) {
  const s = A.sw, w = A.lw; s.w1 = (s.w1 || 0) + (w - (s.w1 || 0)) * Math.min(1, dt * 2.4); s.w += (s.w1 - s.w) * Math.min(1, dt * 1.9); const W0 = 1.86, push = 4.2 * s.w * s.w / (1 + 2.6 * s.w * s.w) * (0.85 + 0.3 * sn(T * 1.9 + 9)) * (1 - 0.8 * s.load); let ac = -W0 * Math.sin(s.a) - (0.085 + 0.27 * (1 - s.load) + 0.06 * s.load) * s.v - 0.12 * s.v * Math.abs(s.v) + push;
  if (s.load > 0) { const amp = Math.sqrt(s.a * s.a + (s.v * s.v) / W0), want = 0.4 * s.drive; ac += s.load * s.v * clamp((want - amp) * 1.6, -0.5, 0.4) + (amp < 0.05 && s.drive > 0.1 ? 0.12 : 0); }
  s.v += ac * dt; s.a += s.v * dt; s.tv += ((s.a - s.tilt) * 30 - s.tv * (2.2 + 4 * s.load) - 0.5 * s.w * sn(T * 5.3)) * dt; s.tilt += s.tv * dt; s.tw += ((0.5 * s.w * sn(T * 0.9 + 5) + 0.1 * sn(T * 0.37)) * (1 - s.load) - s.tw) * dt * 1.5; s.bow += ((-s.v * 3.4 + s.w * 3.2) * (1 - 0.85 * s.load) - s.bow) * Math.min(1, dt * 5);
}
function swingDraw(g, A, T) {
  const s = A.sw, z = A.v.sk, zw = z < 1 ? 0.86 : 1, sa = Math.sin(s.a), ca = Math.cos(s.a), jz = A.jt, limb = A.tree.limb ? A.tree.limb[0] * 0.22 * A.tk : 0, hang = s.L + 1.6 * s.load * z, cx = s.x + limb, cy = s.y - 0.8 * Math.abs(s.a), sh = A.shadeAt;
  const half = 10.5 * z * Math.cos(0.42 + 0.5 * s.tw), dep = 10.5 * z * Math.sin(0.42 + 0.5 * s.tw) * 0.34, bxx = cx + sa * hang * 0.96, byy = cy + ca * hang, ti = s.tilt * 0.55;
  for (const e of [-1, 1]) { // two ropes, a little slack in them
    const x0 = cx + e * 10 * z, y0 = cy + e * 1.2 * z - 3 * z, x1 = bxx + e * half, y1 = byy + e * dep, bow = (s.bow + e * 0.6 * s.tw) * z, n = 14;
    for (let m = 0; m < 2; m++) { lit(A, m ? [170, 140, 100] : [58, 44, 32], m ? 0.8 * sh : 0.12); let px = x0, py = y0; for (let k = 1; k <= n; k++) { const t = k / n, b = Math.sin(Math.PI * Math.min(1, t * 1.02)) * (0.6 + 0.6 * t) * bow, x = x0 + (x1 - x0) * t + b * ca, y = y0 + (y1 - y0) * t - b * sa, o = m ? 0.75 * (A.D.sunx < 0 ? -1 : 1) : 0; line(g, A, px + o, py, x + o, y, m ? 0.55 : 1.9 * zw, m ? 0.6 : 1, jz); px = x; py = y; } }
    lit(A, [120, 98, 70], 0.4 * sh); line(g, A, x0 - 1.7 * z, y0 - 9 * z, x0 - 1.5 * z, y0 + 1, 1.4 * zw, 0.95, jz); line(g, A, x0 + 1.5 * z, y0 - 9 * z, x0 + 1.2 * z, y0 + 1, 1.4 * zw, 0.85, jz); // round the limb, twice
    lit(A, [58, 44, 32], 0.12); line(g, A, x1 + e * 0.2, y1 - 1, x1 + e * 0.8 - 2 * sa, y1 + 7 * z, 1.7 * zw, 1, jz); // the knot, and its loose end
  }
  // the seat: a plank worn smooth, its near edge in shade
  const dx = 3.6 * z * Math.cos(ti), dy = (1.1 + 1.8 * Math.sin(ti)) * z, x0 = bxx - half - 2.6 * z, x1 = bxx + half + 2.6 * z, y0 = byy - dep, y1 = byy + dep;
  for (let k = 0; k <= 8; k++) { const t = k / 8 - 0.5; lit(A, [150, 112, 74], (k < 3 ? 1 : 0.6) * sh); line(g, A, x0 + dx * t * 2, y0 + dy * t * 2, x1 + dx * t * 2, y1 + dy * t * 2, 1.2, 1, jz); }
  lit(A, [58, 40, 28], 0.15); line(g, A, x0 + dx, y0 + dy + 1.8, x1 + dx, y1 + dy + 1.8, 2.4 * zw, 1, jz); s.px = bxx; s.py = byy;
}
// ---- what each season brings, small and quiet ------------------------------------------------------------
// a village a long way off to the right: a church with a spire, three roofs. 1 wall, 2 wall in shade, 3 roof, 4 window
function inVillage(x, y) {
  if (y < 0) return 0; if (x > -4 && x < 1.4 && y < 11) return x < -1.4 ? 1 : 2; { const t = (y - 11) / 11; if (t >= 0 && t < 1 && Math.abs(x + 1.3) < 3 * (1 - t)) return 3; }
  if (x > 1.4 && x < 16 && y < 5.4) return y > 1.6 && y < 4.4 && ((x > 4 && x < 5.8) || (x > 8 && x < 9.8) || (x > 12 && x < 13.8)) ? 4 : 2; if (y >= 5.4 && y < 9.6 && x > 1 && x < 16.6 - (y - 5.4) * 0.5) return 3;
  for (const [a, w, h] of [[-21, 9, 3.6], [-33, 7, 3], [23, 8, 3.4], [35, 10, 3.6]]) { const u = (x - a) / w; if (u > 0 && u < 1) { if (y < h) return u > 0.3 && u < 0.52 && y > 1 && y < h - 0.6 ? 4 : u < 0.3 ? 1 : 2; if (y < h + 3 && u > (y - h) * 0.06 && u < 1 - (y - h) * 0.06) return 3; } } return 0;
}
const VIL = [0, [176, 164, 142], [132, 126, 116], [92, 66, 58], [48, 52, 60]];
// a sheep, 1 at the shoulder, facing left. k: head down 0 .. up 1. 1 wool, 2 face and legs
function inSheep(x, y, k) {
  PX = x; PY = y; const hx = -0.86 + 0.06 * k, hy = 0.28 + 0.62 * k; if (cap(hx, hy, hx - 0.14, hy - 0.16, 0.13, 0.09) || cap(hx + 0.08, hy + 0.08, hx + 0.2, hy + 0.06, 0.05, 0.03)) return 2; if (cap(hx + 0.06, hy + 0.02, -0.5, 0.72, 0.13, 0.24)) return 1;
  if (cap(-0.4, 0.68, 0.42, 0.7, 0.33, 0.35) || cap(-0.2, 0.86, 0.3, 0.86, 0.2, 0.22) || cap(0.7, 0.66, 0.76, 0.5, 0.08, 0.05)) return 1; for (const [a, b] of [[-0.42, -0.4], [-0.22, -0.26], [0.34, 0.3], [0.54, 0.56]]) if (cap(a, 0.4, b, 0.02, 0.07, 0.05)) return 2; return 0;
}
// a deer. a: antlers. 1 coat, 2 dark, 3 antler, 4 the pale patch behind
function inDeer(x, y, k, a) {
  PX = x; PY = y; const nx = -0.74 + 0.16 * k, ny = 0.36 + 1.12 * k; // the poll
  if (a && k > 0.3) { for (const e of [0, 0.12]) { if (cap(nx + 0.04 + e, ny + 0.06, nx + 0.24 + e, ny + 0.34, 0.03, 0.028) || cap(nx + 0.24 + e, ny + 0.34, nx + 0.16 + e, ny + 0.66, 0.028, 0.02) || cap(nx + 0.08 + e, ny + 0.12, nx - 0.12 + e, ny + 0.26, 0.026, 0.016) || cap(nx + 0.2 + e, ny + 0.28, nx + 0.02 + e, ny + 0.46, 0.026, 0.016) || cap(nx + 0.22 + e, ny + 0.44, nx + 0.36 + e, ny + 0.6, 0.026, 0.016)) return 3; } }
  if (cap(nx + 0.08, ny + 0.03, nx + 0.2, ny + 0.1, 0.05, 0.02)) return 1; if (cap(nx, ny, nx - 0.22, ny - 0.13 - 0.05 * (1 - k), 0.085, 0.05)) return 1; if (cap(nx + 0.02, ny - 0.02, -0.5 + 0.05 * k, 0.86 + 0.16 * k, 0.075, 0.12) || cap(-0.5 + 0.05 * k, 0.86 + 0.16 * k, -0.34, 0.86, 0.13, 0.17)) return 1;
  if (cap(0.56, 0.9, 0.62, 0.78, 0.07, 0.05)) return 4; if (cap(-0.34, 0.84, 0.02, 0.83, 0.18, 0.165) || cap(0.02, 0.83, 0.42, 0.88, 0.165, 0.18)) return 1;
  if (cap(-0.36, 0.74, -0.37, 0.4, 0.07, 0.036) || cap(-0.37, 0.4, -0.38, 0.03, 0.034, 0.028) || cap(0.46, 0.8, 0.54, 0.44, 0.12, 0.045) || cap(0.54, 0.44, 0.5, 0.03, 0.038, 0.028)) return 1; if (cap(-0.26, 0.7, -0.22, 0.4, 0.06, 0.034) || cap(-0.22, 0.4, -0.25, 0.03, 0.032, 0.026) || cap(0.36, 0.7, 0.4, 0.42, 0.09, 0.04) || cap(0.4, 0.42, 0.34, 0.03, 0.034, 0.026)) return 2; return 0;
}
// a round bale, end on and a little from the side: rings of straw. 1 light 2 mid 3 dark
function inBale(x, y) { const dy = y - 0.96; const q = Math.hypot(x / 0.8, dy); if (q < 1) { const s = (q * 3.4 + Math.atan2(dy, x) / TAU + 9) % 1; return q < 0.12 ? 3 : s < 0.3 ? 2 : 1; } if (x > 0 && x < 1.24 && Math.abs(dy) < 1 - 0.0) { const u = x - 1.24 + 0.8; if (u < 0 || Math.hypot(u / 0.8, dy) < 1) return (Math.floor((dy + 1) * 5) & 1) ? 4 : 5; } return 0; }
const BEASTC = { sheep: [0, [196, 188, 170], [58, 50, 46]], deer: [0, [126, 88, 62], [66, 48, 40], [150, 128, 100], [196, 180, 158]], bale: [0, [206, 168, 98], [168, 128, 70], [110, 82, 48], [172, 134, 76], [148, 112, 62]] };
// things by the oak. x from its middle, y up from the ground there
function inBasket(x, y) { // 1 weave light 2 weave dark 3 rim, handle 4 yellow 5 white 6 leaves
  if (y >= 0 && y < 9 && Math.abs(x) < 8.4 + y * 0.26) return y > 7.6 ? 3 : ((Math.floor((x + 20) / 2.4) + Math.floor(y / 2)) & 1 ? 1 : 2); const a = Math.hypot(x / 9.6, (y - 8) / 11.5); if (y > 8 && a < 1 && a > 0.84) return 3; for (const [u, v, r, k] of [[-6, 11, 2.2, 4], [-1.6, 12.4, 2.3, 4], [3, 11.2, 2, 5], [6.4, 11.6, 2.1, 4], [0.8, 10, 1.8, 5]]) if (Math.hypot(x - u, y - v) < r) return k; return y >= 9 && y < 11.4 && Math.abs(x) < 9 ? 6 : 0;
}
function inBook(x, y) { // a book, shut on its place, and a mug on top of it. 1 cover 2 pages 3 mug 4 mug in shade 5 tea 6 ribbon
  if (x > -11 && x < 10 && y >= 0 && y < 5.4) return y < 1.2 || y > 4.2 || x < -9.6 ? 1 : 2; if (y >= -2.4 && y < 1 && x > 5 && x < 6.6) return 6; const u = x + 1.4, v = y - 5.4; if (v >= 0 && v < 8.6) { if (Math.abs(u) < 4) return v > 7.4 && Math.abs(u) < 3 ? 5 : u > 1 ? 4 : 3; const q = Math.hypot((u - 4) / 3, (v - 4.4) / 2.9); if (u >= 4 && q < 1 && q > 0.5) return 4; } return 0;
}
function inSledge(x, y) { PX = x; PY = y; // 1 wood in light 2 wood in shade 3 iron 4 rope
  if (cap(-17, 0.8, 13, 0.8, 0.9, 0.9) || cap(13, 0.8, 18, 3, 0.9, 0.8) || cap(18, 3, 19.6, 7.6, 0.8, 0.8) || cap(19.6, 7.6, 17.4, 9.8, 0.8, 0.7)) return 3; if (y > 7.2 && y < 9.2 && x > -18 && x < 15) return ((x + 40) % 8) < 0.9 ? 2 : 1; if (y >= 1 && y <= 7.2 && (Math.abs(x + 13) < 0.9 || Math.abs(x) < 0.9 || Math.abs(x - 11) < 0.9)) return 2; if (cap(18.4, 8.6, 24, 3, 0.5, 0.5) || cap(24, 3, 30, 0.6, 0.5, 0.5) || cap(30, 0.6, 27, -1.4, 0.5, 0.5) || cap(27, -1.4, 20, -1.8, 0.5, 0.5)) return 4; return 0;
}
function inRake(x, y) { PX = x; PY = y; // leaning on the trunk, teeth up. 1 handle 2 head
  if (cap(24, 0, 6, 44, 1.25, 1.15)) return 1; if (cap(0.5, 41.6, 12.4, 46, 1.2, 1.2)) return 2; for (let e = 0; e < 7; e++) { const a = 0.9 + e * 1.85, b = 41.8 + e * 0.69; if (cap(a, b, a - 1.5, b + 4.4, 0.6, 0.5)) return 2; } return 0; }
function inHeap(x, y, h) { const w = 21, e = 11 * (1 - (x / w) ** 2) ** 1.3 * (0.86 + 0.28 * h(Math.round(x / 2.2), 5)); return Math.abs(x) < w && y >= -1.5 && y < e ? 1 + ((h(Math.round(x / 1.9), Math.round(y / 1.8)) * 3) | 0) + (y < e * 0.35 ? 3 : 0) : 0; }
const PROPC = {
  basket: [0, [176, 132, 82], [128, 92, 56], [150, 108, 64], [236, 202, 62], [232, 228, 206], [84, 116, 48]], book: [0, [150, 52, 46], [186, 172, 142], [196, 190, 176], [140, 138, 138], [96, 60, 40], [196, 150, 62]],
  sledge: [0, [176, 118, 70], [104, 68, 44], [84, 62, 50], [176, 152, 112]], rake: [0, [120, 84, 52], [72, 50, 38]], heap: [0, [214, 122, 44], [184, 82, 34], [226, 158, 62], [132, 70, 30], [112, 52, 26], [146, 96, 40]],
};
function buildYear(A, g) {
  const ux = A.ux, tk = A.tk, bx = A.tree.bx, sk = A.v.sk, W = A.small ? 1.12 : 1, h = (a, b) => g.hash(a + 400, b + 90);
  const vx = 985 * ux, vy = HOR + 13 + A.dY; A.vil = { x: vx, y: vy, z: sprite(A, vx - 36, vy - 25, vx + 48, vy + 1, (x, y) => inVillage(x - vx, vy - y)) };
  // the ones on the shoulder of the hill, out to the right. [kind, x, down the slope, size, which season, facing, antlers]
  const f = A.small ? 0.86 : 1, l = [["sheep", 905, 9, 9.6, 0, 1], ["sheep", 938, 13, 10, 0, -1], ["sheep", 988, 7, 9, 0, 1], ["lamb", 924, 17, 6.4, 0, 1], ["lamb", 955, 18, 6.2, 0, -1], ["lamb", 966, 12, 6, 0, 1], ["bale", 846, 8, 9.4, 2, 1], ["bale", 942, 20, 11, 2, 1], ["bale", 1012, 11, 9.8, 2, 1], ["deer", 902, 9, 17, 3, 1, 1], ["deer", 948, 13, 15, 3, -1], ["deer", 974, 10, 14.4, 3, 1]];
  A.beast = l.map(([k, x, o, s, se, d, a], n) => { const X = x * ux, O = o * A.v.ok + 4 * A.v.ok, b = { k: k === "lamb" ? "sheep" : k, lamb: k === "lamb", x: X, y: A.crest(X) + O, s: s * f, se, d, a: a || 0, n, up: 0, h: 0, t: 3 + 5 * h(n, 1), c: {} }; b.j = Math.max(0, A.OFF.findIndex((v) => v >= O) - 1); return b; });
  const at = (dx, o) => { const x = bx + dx; return [x, A.crest(x) + o * A.v.ok]; }, p = (kind, se, dx, o, z, fn, R) => { const [x, y] = at(dx * (0.35 + 0.65 * tk), o); return { kind, se, x, y, z, s: sprite(A, x + R[0] * z, y - R[3] * z, x + R[2] * z, y - R[1] * z, (u, v) => fn((u - x) / z, (y - v) / z)) }; }, z = A.small ? 0.92 : 1.06;
  A.prop = [p("basket", 0, 74, 13, z, inBasket, [-11, 0, 11, 21]), p("book", 1, 70, 12, z, inBook, [-12, -3, 8, 15]), p("rake", 2, 20, 7, z, inRake, [-4, 0, 24, 52]), p("heap", 2, 78, 14, z, (x, y) => inHeap(x, y, h), [-22, -2, 22, 14]), p("sledge", 3, 78, 14, z, inSledge, [-19, -3, 32, 12])];
  A.gee = { t: 14, x: 0 }; A.rob = { p: 0, to: 0, t: 0, d: 1 };
}
function villageDraw(g, A, T) {
  const v = A.vil, on = A.D.lamp, w = A.S[3], hz = clamp(0.36 + 0.3 * A.L[nHZ] + 0.3 * rainAt(A, v.x / A.W)); for (let k = 0; k < v.z.length; k += 4) { const id = v.z[k + 3]; if (id === 3 && w > 0) { for (let e = 0; e < 3; e++) TMP[e] = VIL[3][e] + (SNOWC[e] - VIL[3][e]) * w * 0.9; lit(A, TMP, 0.6); } else lit(A, VIL[id], id === 1 ? 0.95 : 0.45); toward(A, oHZ, hz); if (id === 4) { const o = on * (g.hash(v.z[k] >> 1, 3) < 0.75 ? 0.95 : 0.2); cR += (250 - cR) * o; cG += (180 - cG) * o; cB += (92 - cB) * o; } dot(g, A, v.z[k], v.z[k + 1], v.z[k + 2], 0); }
  if (on > 0.05) glow(g, A, v.x + 6, v.y - 4, 26, 150, 90, 34, 0.32 * on);
}
function beastsDraw(g, A, T, dt) {
  const D = A.D, night = D.mlit, rain = A.raining ? 1 : 0; for (const b of A.beast) { const a = b.se === 0 ? A.S[0] + A.S[1] * (b.lamb ? 0.0 : 1) : A.S[b.se]; if (a < 0.03) continue;
    if (b.k !== "bale") { b.t -= dt; if (b.t < 0) { b.up = b.up ? 0 : 1; b.t = b.up ? (b.k === "deer" ? 9 : 3) + 7 * g.hash(T | 0, b.n + 60) : 8 + 14 * g.hash(T | 0, b.n + 80); } if (A.vis.on) b.up = 1; b.h += ((b.up || (b.a && night < 0.5) ? 1 : 0) - b.h) * Math.min(1, dt * 1.6); }
    const st = Math.round(b.h * 8), k = st / 8; let z = b.c[st]; if (!z) { const fn = b.k === "sheep" ? inSheep : b.k === "deer" ? inDeer : inBale; z = b.c[st] = sprite(A, b.x - 1.5 * b.s, b.y - 2.4 * b.s, b.x + 1.5 * b.s, b.y + 1, (x, y) => (y > b.y ? 0 : fn(((x - b.x) / b.s) * b.d, (b.y - y) / b.s, k, b.a))); }
    const i = b.j * A.K + (((b.x - A.X0) / A.ax) >> 2), sh = A.shd[clamp(i, 0, A.shd.length - 1)], hop = b.lamb && !rain && night < 0.4 ? Math.max(0, Math.sin(T * 7)) * (Math.sin(T * 0.37 + b.n * 2) > 0.86 ? 2.6 : 0) | 0 : 0, hy = A.ay / 2, C9 = BEASTC[b.k], sx = A.D.sunx < 0 ? -1 : 1;
    if (b.k === "bale" || A.S[3] > 0.3) { lit(A, A.S[3] > 0.3 ? [84, 96, 124] : [40, 36, 24], 0.1); line(g, A, b.x, b.y + 0.4, b.x - sx * b.s * 1.7, b.y + 1.6, 2.4, 0.4 * a * sh, 1); }
    for (let e = 0; e < z.length; e += 4) { const id = z[e + 3], y = (b.y - (A.Y0 + (z[e + 1] + 0.5) * hy)) / b.s, x = (A.X0 + (z[e] + 0.5) * A.ax - b.x) / b.s; lit(A, C9[id], clamp((b.k === "bale" ? (id > 3 ? 0.35 : 0.75) + 0.25 * y : 0.16 + 0.85 * y) + 0.4 * sx * x, 0.06, 1.3) * (0.4 + 0.6 * sh)); toward(A, oHZ, 0.1); dot(g, A, z[e], z[e + 1] - hop, z[e + 2] * a, b.j); }
    if (b.k !== "sheep" && A.S[3] < 0.5 && b.k === "bale") continue; }
}
function propsDraw(g, A, T) { // by the oak: somebody was here a moment ago
  const w0 = A.S, hy = A.ay / 2; for (const p of A.prop) { const a = smooth(0.35, 0.8, w0[p.se]); if (a < 0.02) continue; const C9 = PROPC[p.kind], s = p.s, right = 0.45 + 0.55 * A.shadeAt; { lit(A, p.se === 3 ? [84, 96, 124] : [30, 32, 20], 0.08); if (p.kind !== "rake") line(g, A, p.x - 15 * p.z, p.y + 0.8, p.x + 18 * p.z, p.y + 0.8, 2.4 * p.z, 0.5 * a, 127); }
    for (let k = 0; k < s.length; k += 4) { const id = s[k + 3], x = (A.X0 + (s[k] + 0.5) * A.ax - p.x) / p.z; lit(A, C9[id], clamp(0.82 - 0.022 * x * (A.D.sunx < 0 ? 1 : -1), 0.3, 1.2) * right); dot(g, A, s[k], s[k + 1], s[k + 2] * a, 127); }
    if (p.kind === "sledge") { lit(A, SNOWC, 0.9 * right); line(g, A, p.x - 17 * p.z, p.y - 9.8 * p.z, p.x + 7 * p.z, p.y - 9.8 * p.z, 1.6 * p.z, 0.95 * a, 127); }
    if (p.kind === "book" && !A.raining) for (let k = 0; k < 6; k++) { const f = (T * 0.22 + k / 6) % 1, x = p.x + (-1.4 + 2.2 * sn(T * 0.7 + f * 5 + 9) * f) * p.z + 6 * f * f * A.breeze * 8, y = p.y - (14.5 + 15 * f) * p.z; cR = 226; cG = 224; cB = 216; dot(g, A, Math.floor((x - A.X0) / A.ax), Math.floor((y - A.Y0) / hy), 0.3 * a * f * (1 - f) * 4, 127); } }
}
function scarfDraw(g, A, T) { // a child's scarf, tied to the rope so it would not be lost
  const a = smooth(0.4, 0.85, A.S[3]); if (a < 0.02) return; const s = A.sw, z = A.v.sk, limb = A.tree.limb ? A.tree.limb[0] * 0.22 * A.tk : 0, half = 10.5 * z * Math.cos(0.42 + 0.5 * s.tw), x0 = s.x + limb + 10 * z, y0 = s.y, x1 = s.px + half, y1 = s.py, t0 = 0.66, kx = x0 + (x1 - x0) * t0, ky = y0 + (y1 - y0) * t0, w = Math.min(1.1, s.w + A.breeze), f = 0.85 * (0.4 + 0.6 * A.shadeAt);
  for (let e = 0; e < 2; e++) { let px = kx, py = ky; const n = e ? 7 : 9, a0 = 1.5 - 1.25 * w - e * 0.12; for (let k = 1; k <= n; k++) { const an = a0 + (0.1 + 0.5 * w) * sn(T * (2 + 2.4 * w) - k * 0.6 + e * 2 + 60) * (k / n), L = 2.9 * z, qx = px + Math.cos(an) * L, qy = py + Math.sin(an) * L; lit(A, k === n || k === n - 3 ? [222, 206, 176] : [176, 46, 40], f * (e ? 0.75 : 1)); line(g, A, px, py, qx, qy, 3.8 * z, a, 127); px = qx; py = qy; } }
  lit(A, [150, 36, 34], f); line(g, A, kx - 1.8 * z, ky - 1.6 * z, kx + 2 * z, ky + 1.4 * z, 4.6 * z, a, 127);
}
function yardDraw(g, A, T) { // by the farmhouse door
  const S = A.S, H = A.house, W = 1.34, on = A.D.lamp, hz = 0.2 * A.L[nHZ] + 0.08, hy = A.ay / 2, P = (x, y, a) => dot(g, A, Math.floor((H.x + x * W - A.X0) / A.ax), Math.floor((H.y - y * W - A.Y0) / hy), a, 0), c = (r, G, b, f) => { TMP[0] = r; TMP[1] = G; TMP[2] = b; lit(A, TMP, f); toward(A, oHZ, hz); };
  if (on > 0.02) { const fl = 0.9 + 0.1 * sn(T * 3.1) * sn(T * 1.3); cR = 255; cG = 204; cB = 120; P(5.9, 5.4, 0.95 * on); glow(g, A, H.x + 5.9 * W, H.y - 5 * W, 13, 220, 130, 44, 0.45 * on * fl); // the lantern, and light lying on the ground before the house
    const { C, R, ax, ay, X0, Y0 } = A, k9 = on * (0.24 + 0.34 * S[3]) * fl; for (let r = Math.floor((H.y - 1 - Y0) / ay); r <= Math.min(R - 1, (H.y + 13 - Y0) / ay); r++) for (let q = Math.max(0, Math.floor((H.x - 34 - X0) / ax)); q <= Math.min(C - 1, (H.x + 40 - X0) / ax); q++) { const i = r * C + q; if (!g.mask[i] || A.gz[i] > 1) continue; const dx = (X0 + (q + 0.5) * ax - H.x - 3) / 36, dy = (Y0 + (r + 0.5) * ay - H.y) / 13, d = 1 - dx * dx - dy * dy; if (d <= 0) continue; const e = k9 * d * d, o = g.bg[i]; g.bg[i] = (BLACK | (Math.min(255, ((o >> 16) & 255) + 170 * e) << 16) | (Math.min(255, ((o >> 8) & 255) + 104 * e) << 8) | Math.min(255, (o & 255) + 40 * e)) >>> 0; } }
  const su = S[1] * (1 - 0.92 * smooth(0.3, 0.9, on)) * (A.raining ? 0.15 : 1); if (su > 0.05) { const w = windAt(A, H.x - 30, 60, T) + A.breeze; c(96, 84, 70, 0.6); for (let y = 0; y < 9; y++) P(-33, y, 0.8 * su); for (let x = -33; x < -12; x += 0.8) P(x, 8.4 - 1.2 * Math.sin(((x + 33) / 21) * Math.PI), 0.4 * su); [[214, 206, 190], [96, 128, 164], [204, 92, 72], [220, 212, 196]].forEach((q, k) => { for (let m = 0; m < 3; m++) for (let y = 0; y < (k === 3 ? 5 : 3.6); y += 0.9) { const x = -30.6 + k * 4.6 + m * 1.2, t = y / 5; c(q[0], q[1], q[2], 0.95 - 0.25 * sn(T * 4 + k + m * 1.2 + 9) * Math.min(1, w)); P(x + 2.6 * w * t * (1 + 0.3 * sn(T * 5 + k * 2 + 9)), 7.4 - 0.8 * Math.sin(((x + 33) / 21) * Math.PI) - y * (1 - 0.35 * Math.min(1, w) * t), 0.92 * su); } }); }
  if (S[2] > 0.05) for (const [x, y, b] of [[-2.6, 0.4, 1], [1.2, 0.3, 0], [6.6, 0.3, 1], [9.2, 0.5, 1], [10.8, 0.3, 0], [8, 1.8, 0], [-13.4, 0.3, 1]]) { c(222, 122, 38, 0.95); P(x, y, 0.95 * S[2]); if (b) { P(x + 1.2, y, 0.95 * S[2]); c(236, 146, 56, 1.1); P(x, y + 1, 0.95 * S[2]); c(196, 100, 34, 0.8); P(x + 1.2, y + 1, 0.95 * S[2]); } }
  if (S[3] > 0.05) { const a = S[3], x0 = -19; for (let y = 0; y < 14; y += 0.55) { const hw = y < 1.4 ? 0.8 : 5.4 * (1 - (y - 1.4) / 13) * (0.82 + 0.3 * (((y * 0.34) % 1))); for (let x = -hw; x <= hw; x += 0.6) { const sn_ = y > 1.4 && ((y * 0.34) % 1) > 0.74 && x < -hw * 0.1; if (y < 1.4) c(70, 50, 38, 0.4); else if (sn_) c(150, 156, 168, 0.8); else c(34, 70, 46, 0.7 - 0.05 * x); P(x0 + x, y, 0.95 * a); } }
    for (let k = 0; k < 11; k++) { const y = 2 + k * 1.02, hw = 4.6 * (1 - (y - 1.4) / 13), x = x0 + hw * Math.sin(k * 2.4), tw = (0.45 + 0.55 * on) * (0.72 + 0.28 * sn(T * (0.7 + 0.1 * k) + k * 2 + 9)) * a, q = [[255, 206, 120], [255, 120, 84], [255, 214, 140], [140, 200, 255]][k & 3]; cR = q[0]; cG = q[1]; cB = q[2]; P(x, y, tw); } cR = 255; cG = 226; cB = 150; P(x0, 14.2, 0.95 * a); if (on > 0.05) glow(g, A, H.x + x0 * W, H.y - 6 * W, 20, 210, 130, 60, 0.42 * on * a);
    c(46, 84, 48, 0.8); P(3.2, 4.4, 0.9 * a); P(4.4, 4.4, 0.9 * a); P(3.8, 5.3, 0.9 * a); c(204, 44, 40, 1); P(3.8, 3.6, 0.95 * a); } // a wreath on the door
}
// a small bird in half cells, facing left (d 1) or right. pal: back, breast, belly, beak. f: wings 0 folded .. 1 up
function smallBird(g, A, x, y, z, d, pal, f, a) {
  const l = (x0, y0, x1, y1, w, c, k) => { lit(A, c, k * (0.35 + 0.65 * A.shadeAt)); line(g, A, x - d * x0 * z, y - y0 * z, x - d * x1 * z, y - y1 * z, w * z, a, 127); };
  l(0.6, 0, 0.6, 2, 0.7, [70, 50, 40], 0.5); l(-0.8, 0, -0.8, 2, 0.7, [70, 50, 40], 0.5); l(-2.2, 4, -6.4, 5.2, 1.8, pal[0], 0.7); l(-2, 4, 1.6, 4, 4.6, pal[0], 0.8); l(-1, 2.8, 1.6, 2.8, 2.4, pal[2], 1); l(1.8, 4.6, 2.8, 4.6, 4, pal[1], 1.1); l(1.6, 7.4, 2.8, 7.4, 3.2, pal[0], 0.95); l(2.6, 6.4, 3.6, 6.4, 2, pal[1], 1.1); l(4, 7, 5.2, 6.8, 0.8, pal[3], 0.8); if (f > 0.05) { l(-0.6, 5.4, -3.6, 5.4 + 6 * f, 2.4, pal[0], 1); }
}
const ROBIN = [[104, 82, 62], [208, 84, 36], [206, 198, 186], [44, 36, 32]], TIT = [[74, 104, 140], [214, 196, 88], [220, 208, 128], [40, 40, 44]];
function robinDraw(g, A, T, dt) { // winter: a robin that has the swing for its own, until the wind wants it. spring: a pair building in the oak
  const s = A.sw, z = A.v.sk, r = A.rob, calm = Math.abs(s.v) < 0.16 && Math.abs(s.a) < 0.16 && s.load < 0.05 && s.w < 0.3; r.t -= dt; if (!calm && r.to === 0) { r.to = 1; r.t = 9 + 8 * g.hash(T | 0, 4); } else if (r.to === 1 && calm && r.t < 0) { r.to = 0; r.t = 6; } const v = r.to - r.p; r.p += clamp(v, -dt * 1.1, dt * 1.1); if (r.p === r.to && g.hash((T * 1.4) | 0, 9) < 0.004) r.d = -r.d;
  const e = smooth(0, 1, r.p), x0 = s.px - 4.5 * z, y0 = s.py - 3.2 * z, x1 = s.x + 30 * A.tk + 10, y1 = s.y - 8 * A.tk - 2, x = x0 + (x1 - x0) * e, y = y0 + (y1 - y0) * e - 16 * Math.sin(Math.PI * e) * z, fly = r.p > 0.01 && r.p < 0.99 ? 0.5 + 0.5 * sn(T * 60) : 0, bob = sn(T * 0.9 + 4) > 0.97 ? 1 : 0;
  const a = smooth(0.5, 0.9, A.S[3]) * (A.D.mlit > 0.5 ? 0 : 1); r.a = (r.a === undefined ? a : r.a + (a - r.a) * Math.min(1, dt * 0.8)); if (r.a > 0.03) smallBird(g, A, x, y + bob, z * 1.4, fly ? (v > 0 ? -1 : 1) : r.d, ROBIN, fly, r.a);
  const sp = smooth(0.4, 0.85, A.S[0]); if (sp > 0.03) { const nx = s.x + 34 * A.tk + 8, ny = s.y - 7 * A.tk - 2, h = (k) => g.hash(k, 77); lit(A, [92, 70, 48], 0.6 * A.shadeAt + 0.2); line(g, A, nx - 6 * z, ny - 2.4 * z, nx + 6 * z, ny - 2.4 * z, 3 * z, sp, 127); line(g, A, nx - 4 * z, ny - 0.6 * z, nx + 4 * z, ny - 0.6 * z, 2 * z, sp, 127); lit(A, [150, 122, 82], 0.7 * A.shadeAt + 0.2); line(g, A, nx - 7 * z, ny - 3.8 * z, nx + 5 * z, ny - 3.4 * z, 0.8 * z, 0.8 * sp, 127);
    const day = A.D.mlit < 0.5 && !A.raining, c = (T * 0.045) % 1, gx = s.x - 40 * z, gy = A.crest(gx) + 8 * A.v.ok, q = !day ? 1 : c < 0.42 ? 0 : c < 0.47 ? smooth(0.42, 0.47, c) : c < 0.94 ? 1 : 1 - smooth(0.94, 1, c), fl = q > 0.01 && q < 0.99 ? 0.5 + 0.5 * sn(T * 50) : 0, hop = q === 0 ? Math.floor(T * 0.8) : 0, hx = q === 0 ? (h(hop) - 0.5) * 22 * z : 0; smallBird(g, A, gx + (nx - gx) * q + hx * (1 - q), gy + (ny - 3.4 * z - gy) * q - 26 * z * Math.sin(Math.PI * q), z * 0.95, q > 0.5 || h(hop + 3) > 0.5 ? 1 : -1, TIT, fl, sp); }
}
function geeseDraw(g, A, T, dt) { // autumn: they go over once in a while, talking
  const G = A.gee, a = smooth(0.5, 0.9, A.S[2]); if (a < 0.02) return; const ok = A.D.mlit < 0.3 && !A.raining; G.t -= dt; if (G.t < 0) { if (!G.on) { if (!ok) { G.t = 8; return; } G.on = 1; G.x = A.X1 + 60; G.y = -120 - 200 * g.hash(T | 0, 31) + A.dY * 0.6; G.t = 1e9; } } if (!G.on) return; G.x -= 46 * dt; if (G.x < A.X0 - 260) { G.on = 0; G.t = 40 + 50 * g.hash(T | 0, 32); return; }
  cR = A.L[6] * 0.16 + 10; cG = A.L[7] * 0.16 + 10; cB = A.L[8] * 0.16 + 14; const r0 = cR, g0 = cG, b0 = cB; for (let k = 0; k < 13; k++) { const m = (k + 1) >> 1, e = k & 1 ? 1 : -1, x = G.x + m * 19 + 3 * sn(T * 0.5 + k * 2 + 9), y = G.y + e * m * (e > 0 ? 9 : 6.4) + 0.05 * (A.X1 - G.x) * -0.4 + 2 * sn(T * 0.6 + k * 1.7 + 9), f = sn(T * 5.2 + k * 0.9 + 9); if (k > 10 && e < 0) continue; cR = r0; cG = g0; cB = b0; line(g, A, x - 6, y - 0.4, x + 3.4, y + 0.4, 1.5, a, 127); line(g, A, x - 0.6, y, x + 1.8, y - 5.4 * f, 1.8, 0.9 * a, 127); line(g, A, x + 1.8, y - 5.4 * f, x + 4, y - 7.6 * f, 1.1, 0.7 * a, 127); }
}

// ---- the rest of what is here ----------------------------------------------------------------------------
function farmDraw(g, A, T, dt) {
  const { D, L, farm, house: H } = A, on = D.lamp, hz = 0.3 * L[nHZ] + 0.12, ra = (A.rf += ((D.rout < D.rin ? smooth(D.rout, D.rout + 0.3, -0.25) * smooth(D.rin, D.rin - 0.3, -0.25) : 0) - A.rf) * A.r), W = 1.34;
  for (let k = 0; k < farm.length; k += 4) { const id = farm[k + 3], wi = A.S[3]; if (wi > 0 && (id === 3 || id === 4 || id === 10)) { for (let e = 0; e < 3; e++) TMP[e] = FARM[id][e] + (SNOWC[e] * 1.04 - FARM[id][e]) * wi * (0.86 + 0.14 * g.hash(farm[k], farm[k + 1])); lit(A, TMP, FARMF[id] * (0.725 - 0.225 * A.sx)); } else lit(A, FARM[id], FARMF[id] * (0.725 - 0.225 * A.sx)); toward(A, oHZ, clamp(hz + 0.35 * ra)); if (id === 6 || id === 7) { const w = on * (id === 7 ? smooth(0.5, 1, on) * 0.75 : 1); cR += (255 - cR) * w; cG += (186 - cG) * w; cB += (92 - cB) * w; } dot(g, A, farm[k], farm[k + 1], farm[k + 2], 0); }
  if (on > 0.02) { const fl = 0.94 + 0.06 * sn(T * 2.3) * sn(T * 0.71); glow(g, A, H.x - 0.4 * W, H.y - 5 * W, 30, 200, 120, 40, 0.5 * on * fl); glow(g, A, H.x + 7.6 * W, H.y - 5 * W, 22, 200, 120, 40, 0.34 * on * fl); }
  // smoke from the chimney leans with the wind down there
  const w = windAt(A, H.x, 60, T) + A.breeze; A.smw = (A.smw || 0) + (w - (A.smw || 0)) * Math.min(1, dt); const sc = [L[3] * 0.7 + 40, L[4] * 0.7 + 42, L[5] * 0.7 + 44];
  for (let k = 0; k < A.smoke.length; k++) { let f = (A.smoke[k] += dt * 0.055); if (f > 1) f = A.smoke[k] -= 1; const y = H.y - 20 * W - 40 * f ** 0.8, x = H.x + 8.3 * W + f * f * (14 + 60 * A.smw) + 2.4 * f * sn(T * 0.6 + k * 2 + 3), a = 0.36 * Math.min(1, f * 8) * (1 - f) ** 1.3, r = 1.5 + 8 * f; cR = sc[0]; cG = sc[1]; cB = sc[2]; const hy = A.ay / 2; for (let q = Math.floor((y - r - A.Y0) / hy); q <= (y + r - A.Y0) / hy; q++) for (let c = Math.floor((x - r - A.X0) / A.ax); c <= (x + r - A.X0) / A.ax; c++) { const dx = (A.X0 + (c + 0.5) * A.ax - x) / r, dy = (A.Y0 + (q + 0.5) * hy - y) / r, d = 1 - dx * dx - dy * dy; if (d > 0) dot(g, A, c, q, a * d, 0); } }
}
function fenceDraw(g, A) {
  let p0 = null; for (const [x, y, h, lean] of A.post) { lit(A, [112, 98, 82], 0.5 * A.lightL); if (p0) for (const e of [0.52, 0.86]) { const xa = p0[0] + p0[3] * e, ya = p0[1] - p0[2] * e, xb = x + lean * e, yb = y - h * e, xm = (xa + xb) / 2, ym = (ya + yb) / 2 + 1.6; line(g, A, xa, ya, xm, ym, 0.5, 0.5, 1); line(g, A, xm, ym, xb, yb, 0.5, 0.5, 1); } p0 = [x, y, h, lean]; line(g, A, x, y, x + lean, y - h, 2.5, 0.95, 1); lit(A, [140, 124, 102], 1.0 * A.lightL); line(g, A, x - 0.9, y, x + lean - 0.9, y - h, 0.8, 0.7, 1); }
}
function horseDraw(g, A, T, dt) {
  const H = A.horse, D = A.D; H.t -= dt; if (H.t < 0) { H.up = H.up ? 0 : 1; H.t = H.up ? 5 + 8 * g.hash(T | 0, 5) : 14 + 22 * g.hash(T | 0, 6); } const up = A.vis.on || D.wet > 0.7 && A.D.flash > 0.3 ? 1 : D.mlit > 0.5 && !H.up ? 0.62 : H.up; H.k += (up + (up ? 0 : 0.1 * Math.max(0, sn(T * 0.9 + 3)) * (Math.sin(T * 0.31) > 0 ? 1 : 0.2)) - H.k) * Math.min(1, dt * 1.4); const w = windAt(A, H.x, 10, T), tail = clamp(Math.sin(T * 1.7) * 0.4 * (Math.sin(T * 0.23) > 0.3 ? 1 : 0.15) + w * 1.1, -1, 2), key_ = Math.round(H.k * 20) * 100 + Math.round(tail * 6);
  if (H.zk !== key_) { H.zk = key_; const k = Math.round(H.k * 20) / 20, tl = Math.round(tail * 6) / 6; H.z = sprite(A, H.x - 1.35 * H.h, H.y - 1.75 * H.h, H.x + 1.0 * H.h, H.y + 1, (x, y) => inHorse((x - H.x) / H.h, (H.y - y) / H.h, k, tl)); }
  const z = H.z, hy = A.ay / 2; for (let k = 0; k < z.length; k += 4) { const id = z[k + 3], y = (H.y - (A.Y0 + (z[k + 1] + 0.5) * hy)) / H.h, x = (A.X0 + (z[k] + 0.5) * A.ax - H.x) / H.h; lit(A, id === 2 ? [30, 23, 20] : id === 3 ? [38, 28, 24] : [84, 54, 38], (id === 3 ? 0.05 : clamp(0.1 + 1.7 * (y - 0.7) + 0.5 * A.sx * x, 0.03, 1.5)) * (0.5 + 0.5 * A.lightH)); toward(A, oHZ, 0.06); dot(g, A, z[k], z[k + 1], z[k + 2], 1); }
}
const STEMS = [[[104, 136, 52], [142, 150, 74], [136, 146, 80]], [[112, 116, 52], [176, 152, 92], [158, 146, 98]], [[134, 112, 60], [178, 148, 90], [160, 138, 92]], [[148, 130, 100], [164, 142, 108], [156, 138, 110]]].map((t) => t.flat()), STEM = [[0, 0, 0], [0, 0, 0], [0, 0, 0]], SNOW9 = new Float32Array(9);
const EAR = [206, 178, 116], EARW = [172, 150, 122];
function stemsDraw(g, A, T, dt) { // f[7]: how far each is in its nodding, quicker in a gust (added up, so a change of wind never makes it jump)
  const { stem, bend, K, OFF, shd, ax, X0, Y0, C, S } = A, few = 1 - 0.45 * S[0] - 0.35 * S[3], len = 1 - 0.25 * S[0] - 0.22 * S[3]; mix4(STEMS, S, SNOW9); for (let e = 0; e < 9; e++) STEM[(e / 3) | 0][e % 3] = SNOW9[e]; for (let n9 = 0; n9 < stem.length * few; n9++) { const f = stem[(n9 * 37) % stem.length];
    const j = f[1], c = (f[0] - X0) / ax, k = (c / 4) | 0; if (k < 0 || k >= K - 1) continue; const i0 = j * K + k, B = bend[i0], L = f[2] * len, kd = f[4], le = f[3] + B * 0.95 + (0.03 + 0.05 * B) * sn((f[7] = (f[7] || 0) + dt * (1.4 + 4 * Math.max(0, B))) + f[0] * 0.02 + f[6] * 0.35 + 20), y0 = A.cr[c | 0] + OFF[j], s = shd[i0], n = kd ? 6 : 7, col = STEM[kd], dr = kd ? 0.34 : 0.62; let px = f[0], py = y0 - L * 0.12;
    if (y0 - L > A.Y1 || g.mask[clamp(((y0 - L * 0.7 - Y0) / A.ay) | 0, 0, A.R - 1) * C + (c | 0)] === 0) continue;
    for (let e = 1; e <= n; e++) { const t = 0.12 + 0.88 * e / n, x = f[0] + L * le * (0.25 * t + 0.75 * t * t) * 0.8, y = y0 - L * t * (1 - dr * Math.min(1.2, le * le) * t * t); lit(A, col, s * f[5] * (0.35 + 0.8 * t) + 0.5 * B * t); line(g, A, px, py, x, y, kd ? 0.95 : 2.5 * (1.05 - t), 0.92, j); px = x; py = y; }
    const a = Math.atan2(le * 0.9, 1) + 0.25 * le, dx = Math.sin(a), dy = -Math.cos(a) + 0.5 * Math.abs(le), H = L * 0.2; for (let e = 0; e < 3; e++) TMP[e] = EAR[e] + (EARW[e] - EAR[e]) * S[3]; lit(A, TMP, s * f[5] * (1.15 - 0.35 * S[3]) + 0.4 * B); if (kd === 2) { line(g, A, px, py, px + dx * H * 0.5, py + dy * H * 0.5, 3, 0.95, j); line(g, A, px + dx * H * 0.5, py + dy * H * 0.5, px + dx * H, py + dy * H, 1.8, 0.85, j); }
    else if (kd === 1) for (let e = 0; e < 5; e++) { const t = e / 5, w = (e & 1 ? 1 : -1) * (3.4 - 2 * t), x = px + dx * H * t * 1.2, y = py + dy * H * t * 1.2; line(g, A, x, y, x + w + B * 2, y + 2.4, 1.3, 0.85, j); }
  }
}
const PETALS = [[[232, 196, 52], [228, 226, 190], [98, 100, 206]], [[196, 44, 30], [226, 222, 204], [84, 104, 206]], [[176, 84, 40], [200, 186, 160], [138, 100, 156]], [[120, 92, 66], [140, 120, 96], [110, 88, 74]]].map((t) => t.flat()), PETAL = [[0, 0, 0], [0, 0, 0], [0, 0, 0]];
function flowerDraw(g, A, T, dt) {
  const { flower, bend, K, OFF, HH, shd, ax, X0, Y0 } = A, hy = A.ay / 2, S = A.S, bloom = S[0] + S[1] + 0.34 * S[2] + 0.05 * S[3], low = 1 / (S[0] * GROWN[0] * 0.92 + S[1] + S[2] * GROWN[2] + S[3] * GROWN[3]); mix4(PETALS, S, SNOW9); for (let e = 0; e < 9; e++) PETAL[(e / 3) | 0][e % 3] = SNOW9[e]; for (let n9 = 0; n9 < flower.length; n9++) { const f = flower[n9]; if (f[5] && (S[0] < 0.3 || S[0] < 0.3 + 0.6 * ((f[4] * 17) % 1))) continue; if ((f[4] * 40) % 1 > bloom) continue; const j = f[1], c = (f[0] - X0) / ax, k = (c / 4) | 0; if (k < 0 || k >= K - 1) continue; const B = bend[j * K + k], u = f[2] / low, h = HH[j], x = f[0] + B * h * 0.95 * (u * 0.8) ** 1.7 + 0.5 * B * sn((f[6] = (f[6] || 0) + dt * (1.5 + 4.5 * Math.max(0, B))) + f[4]), y = A.cr[clamp(c | 0, 0, A.C - 1)] + OFF[j] - h * u * (1 - 0.22 * B * B), s = shd[j * K + k], q = Math.floor((y - Y0) / hy), cc = Math.floor((x - X0) / ax), big = h > 22; lit(A, PETAL[f[3]], s * 1.05); dot(g, A, cc, q, 0.92, j); if (h > 15) dot(g, A, cc + 1, q, big ? 0.92 : 0.5, j); if (big) { dot(g, A, cc, q + 1, 0.8, j); dot(g, A, cc + 1, q + 1, 0.8, j); if (h > 29) { dot(g, A, cc - 1, q, 0.6, j); dot(g, A, cc + 2, q, 0.6, j); } lit(A, f[3] === 1 ? [220, 170, 50] : [40, 30, 34], s); dot(g, A, cc + (h > 29 ? 0 : 1), q + 1, 0.75, j); } }
}
// in autumn, what has already fallen lies under the tree and along the path
function litterDraw(g, A) { if (A.au < 0.02) return; const Q = A.tree, hy = A.ay / 2; let l = A.lit9; if (!l) { l = A.lit9 = new Float32Array(4 * 700); for (let k = 0; k < 700; k++) { const a = A.small ? 0.42 + (g.hash(k, 11) + g.hash(k, 21) + g.hash(k, 31) - 1.42) * 0.42 : g.hash(k, 11), o = (3 + 150 * g.hash(k, 12) ** 1.8) * A.v.ok, x = Q.bx + (a - 0.42) * (560 + o) * A.tk; l.set([Math.floor((x - A.X0) / A.ax), Math.floor((A.crest(x) + o - 2 - A.Y0) / hy), g.hash(k, 13), o > 30 * A.v.ok ? 1 : 0], k * 4); } }
  for (let k = 0; k < 700; k++) { const o = k * 4; lit(A, LEAF.autumn[k % 3], 0.55 + A.shadeAt * 0.7 * l[o + 2]); dot(g, A, l[o], l[o + 1], 0.85 * A.au, 127); if (l[o + 3]) dot(g, A, l[o] + 1, l[o + 1], 0.7 * A.au, 127); } }
// a kite that got caught in the crown one summer; its tail still flies
function kiteDraw(g, A, T, dt) {
  const Q = A.tree, m = Q.M[2], kz = A.small ? 0.68 : 1, iz = 0.8 / kz, kx = Q.bx - 176 * A.tk, ky = Q.by - 418 * A.tk, w = windAt(A, kx, 0, T) + A.breeze; A.kw = (A.kw || 0) + (w - (A.kw || 0)) * Math.min(1, dt * 2.5); const x0 = kx + m.ox * 0.8 * A.tk, y0 = ky, an = -0.5 + 0.05 * sn(T * 1.3) + 0.16 * A.kw * sn(T * 3.7 + 2) + 0.1 * A.kw, ca = Math.cos(an), sa = Math.sin(an), hy = A.ay / 2, f = clamp(0.75 + 0.35 * A.D.sunx * -1) * A.shadeAt;
  let px = x0 + sa * 0 - Math.sin(an) * 19 * kz, py = y0 + ca * 19 * kz; const n = 22, a0 = 1.45 - 1.25 * Math.min(1, A.kw * 1.1); lit(A, [190, 176, 150], f); for (let k = 1; k <= n; k++) { const s = k / n, a = a0 + (0.25 + 0.75 * A.kw) * 0.75 * s * sn(T * (2.2 + 3 * A.kw) - k * 0.55 + 60) + 0.35 * (1 - s) * (1 - A.kw), qx = px + Math.cos(a) * 3.6 * kz, qy = py + Math.sin(a) * 3.6 * kz; line(g, A, px, py, qx, qy, 0.9, 0.9, 127); if (k % 4 === 0) { lit(A, k % 8 ? [186, 60, 44] : [206, 186, 140], f); line(g, A, qx - 2.6 * kz, qy - 1.4 * kz, qx + 2.6 * kz, qy + 1.4 * kz, 2.4 * kz, 0.95, 127); lit(A, [190, 176, 150], f); } px = qx; py = qy; }
  for (let q = Math.floor((y0 - 26 * kz - A.Y0) / hy); q <= (y0 + 26 * kz - A.Y0) / hy; q++) for (let c = Math.floor((x0 - 22 * kz - A.X0) / A.ax); c <= (x0 + 22 * kz - A.X0) / A.ax; c++) { const dx = (A.X0 + (c + 0.5) * A.ax - x0) * iz, dy = (A.Y0 + (q + 0.5) * hy - y0) * iz, u = dx * ca + dy * sa, v = -dx * sa + dy * ca, wd = v < -4 ? (v + 17) / 13 : (16 - v) / 20, d = wd * 11.5 - Math.abs(u); if (wd <= 0 || d < -0.4) continue; if (v > 3 && g.hash(c, q) < 0.5) continue; const spar = Math.abs(u) < 0.75 || Math.abs(v + 4) < 0.7; lit(A, spar ? [92, 70, 50] : (u > 0) === (v > -4) ? [192, 58, 42] : [204, 178, 132], f * (u > 0 ? 0.85 : 1.05)); if (A.S[3] > 0.3 && v < -2 && d < 3.4 * smooth(0.3, 1, A.S[3]) + 1.5 * (g.hash(c, 9) - 0.5)) lit(A, SNOWC, f * 0.9); dot(g, A, c, q, clamp(d + 0.5) * 0.96, 127); }
}
// marks cut in the bark at the height of someone's head, one a year. Two ladders. Both of them stop
function marksDraw(g, A) { const Q = A.tree, f = 0.5 * A.shadeAt, z = A.tk, fa = z < 1 ? 0.7 : 1; for (const [x, hs, w] of [[-9, [23, 28, 32.5, 37, 41, 44, 46], 5.5], [1.5, [18, 23.5, 28.5, 33], 4.6]]) for (const h of hs) { lit(A, [226, 196, 152], f + 0.2); line(g, A, Q.bx + x * z, Q.by - h * z, Q.bx + x * z + w * z, Q.by - h * z - 0.6 * z, 1.3 * z, 0.72 * fa, 127); lit(A, [40, 30, 24], 0.2); line(g, A, Q.bx + x * z, Q.by - h * z + 1.4 * z, Q.bx + x * z + w * z, Q.by - h * z + 0.8 * z, 0.8 * z, 0.45 * fa, 127); } }
// rain left in the hollow that feet wore under the swing: a little piece of sky
function puddleDraw(g, A, T, dt) { const s = A.sw, z = A.v.sk, w = clamp(A.D.wet * 1.5 - 0.25) * (1 - A.S[3]); if (A.ring) { A.ring.t += dt; if (A.ring.t > 1.4) A.ring = null; } poolDraw(g, A, T, w, s.x - 3 * z, A.crest(s.x) + (A.small ? 6.5 : 11), 25 * z, 4.6 * z, 6);
  const w2 = A.S[0] * Math.max(0.62, Math.min(1, A.D.wet * 1.5)); if (w2 > 0.05) for (const [o, k] of [[46, 0.34], [84, 0.5], [138, 0.62], [205, 0.8]]) { const u = o * A.v.ok, x = A.path(u) + 5 * Math.sin(o); poolDraw(g, A, T, w2, x, A.crest(x) + u, Math.min(A.pw(u) * 0.95, 34 * k) , 6.4 * k, 127); } }
function poolDraw(g, A, T, w, cx, cy, RX, RY, jz) {
  if (w < 0.03) return; const L = A.L, s = A.sw, z = A.v.sk, rx = RX * Math.sqrt(w), ry = RY * Math.sqrt(w), hy = A.ay / 2, rg = A.ring; const rain = rainAt(A, 0.45);
  for (let q = Math.floor((cy - ry - A.Y0) / hy); q <= (cy + ry - A.Y0) / hy; q++) for (let c = Math.floor((cx - rx - A.X0) / A.ax); c <= (cx + rx - A.X0) / A.ax; c++) { const dx = (A.X0 + (c + 0.5) * A.ax - cx) / rx, dy = (A.Y0 + (q + 0.5) * hy - cy) / ry, d = 1 - dx * dx - dy * dy + 0.35 * (tq(c * 9 + 90, q * 14 + 40) - 0.5); if (d <= 0) continue; const e = 0.5 + 0.5 * dy; let m = 0.92 + 0.1 * sn(dx * 9 + T * 0.8 + 40) * (0.4 + A.breeze * 4); if (rg) { const rr = Math.hypot((A.X0 + (c + 0.5) * A.ax - rg.x), (dy * ry) * 3.4), z = rr - rg.t * 16; m += 0.6 * Math.exp(-z * z / 3) * (1 - rg.t / 1.4); } if (rain > 0.1 && g.hash(c + ((T * 9) | 0), q) < 0.12 * rain) m += 0.35; const gl = 0.55 * L[nGL] * (1 - e * 0.5), gr = 0.5 * L[nGR]; cR = (L[3] * (1 - e) + L[6] * e); cG = (L[4] * (1 - e) + L[7] * e); cB = (L[5] * (1 - e) + L[8] * e); toward(A, oGL, gl); toward(A, oGR, gr); const ml = 90 * A.D.mlit * Math.exp(-((dx - 0.35) * (dx - 0.35)) * 40); cR = Math.min(255, (cR + ml) * m); cG = Math.min(255, (cG + ml) * m); cB = Math.min(255, (cB + ml) * m); if (Math.abs(A.X0 + (c + 0.5) * A.ax - s.px) < 11 * z && dy > -0.1 && dy < 0.35) { cR *= 0.5; cG *= 0.5; cB *= 0.5; } dot(g, A, c, q, Math.min(1, d * 5) * w, jz); }
}
// swallows: high up on a fine day, skimming the grass before rain, gone while it lasts
function birdsDraw(g, A, T, dt) {
  const D = A.D, day = D.mlit < 0.1 && A.q > 0.02 && A.q < 0.69 ? 1 : 0, wet = D.rin > D.rout, low = smooth(0.24, 0.33, A.q) * (A.q < 0.4 ? 1 : 0), S0 = 95;
  A.bird.forEach((b, k) => {
    const want = day && !(wet && D.rin > -0.7) && k < (A.S[3] > 0.4 ? 0 : A.q > 0.5 ? 6 : 11); if (A.fr < 2) b.here = want ? 1 : 0; if (b.here === 0) { if (want && g.hash((T * 2) | 0, k + 40) < 0.02) { b.here = 1; b.x = A.X1 + 20; b.y = 60 + 100 * g.hash(k, T | 0); b.u = -S0; b.v = 0; } return; }
    const cx = (250 + 420 * Math.sin(T * 0.061 + k * 0.9) + 90 * Math.sin(T * 0.21 + k * 2)) * A.ux, gy = A.crest(clamp(b.x, A.X0, A.X1 - 1)), hi = A.small ? -200 + 260 * Math.sin(T * 0.083 + k * 1.7) : -70 + 130 * Math.sin(T * 0.083 + k * 1.7), cy = hi + (gy - 24 - 16 * Math.sin(T * 0.4 + k) - hi) * low; let ax_ = (cx - b.x) * 0.55, ay_ = (cy - b.y) * (0.6 + low); if (!want) { ax_ = 90; ay_ = -20; } ax_ += 70 * sn(T * 0.9 + b.ph * 3 + 9); ay_ += 55 * sn(T * 1.3 + b.ph * 5 + 9) * (1 - 0.6 * low); if (b.y > gy - 12) ay_ -= (b.y - gy + 12) * 22; b.u += ax_ * dt; b.v += ay_ * dt; const sp = Math.hypot(b.u, b.v) + 0.01, ws = S0 * (1 + 0.35 * low); b.u *= 1 + (ws / sp - 1) * Math.min(1, dt * 2); b.v *= 1 + (ws / sp - 1) * Math.min(1, dt * 2); b.x += b.u * dt; b.y += b.v * dt; if (!want && (b.x > A.X1 + 20 || b.x < A.X0 - 40)) { b.here = 0; return; }
    const dir = Math.atan2(b.v, b.u), c = Math.cos(dir), s = Math.sin(dir), gl = smooth(-0.2, 0.5, Math.sin(T * 0.7 + b.ph * 7)), roll = 0.72 + 0.28 * sn(T * 0.8 + b.ph + 9), fl = roll * (gl + (1 - gl) * (0.62 + 0.38 * sn(T * 23 + b.ph * 9))), z = (A.small ? 4.4 : 5) * b.s, bk = sn(T * 0.45 + b.ph * 2 + 9) * gl, P = (u, v) => [b.x + u * c - v * s * 0.92, b.y + u * s + v * c * 0.92]; cR = A.L[6] * 0.08 + 6; cG = A.L[7] * 0.08 + 7; cB = A.L[8] * 0.1 + 12;
    const [x0, y0] = P(z * 0.75, 0), [x1, y1] = P(-z * 0.55, 0); line(g, A, x0, y0, x1, y1, 1.5, 0.95, 127); // a swallow from below: long bowed wings, a forked tail
    for (let e = -1; e < 2; e += 2) { const f = fl * (1 + 0.45 * e * bk); let [px, py] = P(z * 0.3, 0); for (let m = 1; m <= 6; m++) { const t = m / 6, [qx, qy] = P(z * (0.3 + 1.15 * t - 2.35 * t * t), e * z * 2.1 * f * (t - 0.16 * t * t)); line(g, A, px, py, qx, qy, 1.35 * (1.1 - t), 0.9 - 0.35 * t, 127); px = qx; py = qy; } const [a3, b3] = P(-z * 1.35, e * z * 0.22); line(g, A, x1, y1, a3, b3, 0.5, 0.6, 127); } // sickle wings, one dipped when it banks
  });
}
// Very rarely, on a still night or in the hush before rain, the grass along the path parts at a walking pace, and the
// swing moves more than the wind explains. The horse looks up. Nobody says who
function someone(g, A, P, dt, T) {
  const v = A.vis, s = A.sw, q = A.q, still = A.D.gust < 0.45 && (A.D.mlit > 0.8 || (q > 0.335 && q < 0.372)); if (!v.on) { s.load += (0 - s.load) * Math.min(1, dt * 0.8); s.drive = 0; v.w = (v.w === undefined ? (A.vw || 70) : v.w) - (still && P.someone ? dt : 0); if (v.w < 0 && P.someone) { v.on = 1; v.t = 0; v.calm = 1; } else return; }
  v.t += dt; const t = v.t, step = (o) => { const x = A.path(o) + 7 * A.zs[2], ft = 0.5 + 0.5 * sn(T * 5.6), x2 = x + (ft > 0.5 ? 3 : -3) * (1 + o * 0.01); for (let j = 0; j < A.J; j++) { const dz = Math.abs(A.OFF[j] - o) / (4 + 0.09 * o); if (dz > 1) continue; const wd = 14 + 0.15 * o, k0 = (x2 + A.pw(o) * 0.9 - A.X0) / (4 * A.ax); for (let k = Math.max(0, Math.floor(k0 - 6)); k <= Math.min(A.K - 1, k0 + 6); k++) { const e = ((k - k0) * 4 * A.ax) / wd; if (e * e < 1) { const i = j * A.K + k, w = (1 - Math.abs(e)) * (1 - dz) * (e > 0 ? 1 : -1); if (Math.abs(w) > Math.abs(A.tr[i])) A.tr[i] += (w - A.tr[i]) * Math.min(1, dt * 7); } } } };
  if (t < 26) step((150 * (1 - t / 26) ** 1.15 + 8) * A.v.ok); // up the path
  else if (t < 74) { s.load += ((t < 71 ? 1 : 0) - s.load) * Math.min(1, dt * 1.6); s.drive = smooth(27, 40, t) * smooth(71, 60, t); }
  else if (t < 104) { s.load += (0 - s.load) * Math.min(1, dt * 2); s.drive = 0; step((8 + 142 * ((t - 74) / 30) ** 1.15) * A.v.ok); } // and away again
  else { v.on = 0; v.w = 200 + 220 * g.hash(T | 0, 77); }
}

// snow that lies on things: the posts, the swing, the kite
function snowOn(g, A, T) {
  const w = A.S[3]; if (w < 0.25) return; const a = smooth(0.25, 1, w), s = A.sw, z = A.v.sk, sh = A.shadeAt;
  for (const [x, y, h, lean] of A.post) { lit(A, SNOWC, 0.75 * A.lightL); line(g, A, x + lean - 1.7, y - h - 0.6, x + lean + 1.7, y - h - 0.6, 2.6 * a, 0.95 * a, 1); }
  let p0 = null; for (const [x, y, h, lean] of A.post) { if (p0) for (const e of [0.52, 0.86]) { const xa = p0[0] + p0[3] * e, ya = p0[1] - p0[2] * e, xb = x + lean * e, yb = y - h * e, xm = (xa + xb) / 2, ym = (ya + yb) / 2 + 1.6; lit(A, SNOWC, 0.7 * A.lightL); line(g, A, xa + 1.5, ya - 0.9, xm, ym - 0.9, 0.8, 0.6 * a, 1); line(g, A, xm, ym - 0.9, xb - 1.5, yb - 0.9, 0.8, 0.6 * a, 1); } p0 = [x, y, h, lean]; }
  const on = a * (1 - 0.8 * s.load) * smooth(0.5, 0.2, Math.abs(s.a)), half = 10.5 * z * Math.cos(0.42 + 0.5 * s.tw), dep = 10.5 * z * Math.sin(0.42 + 0.5 * s.tw) * 0.34, ti = s.tilt * 0.55; if (on > 0.03) { const x0 = s.px - half - 2 * z, x1 = s.px + half + 2 * z, y0 = s.py - dep - 1.2 * z, y1 = s.py + dep - 1.2 * z; for (let k = 0; k <= 5; k++) { const t = k / 5 - 0.5, dx = 3.2 * z * Math.cos(ti) * t * 2, dy = (1 + 1.8 * Math.sin(ti)) * z * t * 2; lit(A, SNOWC, (0.9 - 0.3 * k / 5) * sh); line(g, A, x0 + dx + k * 0.5, y0 + dy - 1.1 * z, x1 + dx - k * 0.5, y1 + dy - 1.1 * z, 1.7 * z, on, A.jt); } }
}

// winter's own small things on the ground: dry tufts with a skirt of snow, and the sparkle when the sun is low
const STRAW = [[120, 96, 66], [164, 136, 94], [92, 72, 54]];
function tuftsDraw(g, A, T, dt) {
  const w = A.S[3]; if (w < 0.4) return; const { K, shd, bend, ax, X0, Y0, C, R } = A, few = smooth(0.4, 1, w), hy = A.ay / 2;
  for (const f of A.tuft) { if (f[4] > few) continue; const x = f[0], j = f[5], c = (x - X0) / ax, k = (c / 4) | 0; if (k < 0 || k >= K - 1) continue; const y = A.cr[c | 0] + f[1], h = f[2] * few; if (y - h > A.Y1 || g.mask[clamp(((y - h * 0.5 - Y0) / A.ay) | 0, 0, R - 1) * C + (c | 0)] === 0) continue; const i0 = j * K + k, B = bend[i0], s = shd[i0], sx = A.D.sunx < 0 ? 1 : -1, sw = 1.2 + h * 0.34;
    f[6] = (f[6] || 0) + dt * (1.5 + 3.5 * Math.max(0, B)); lit(A, [92, 104, 132], 0.12); for (let e = 0; e < 3; e++) line(g, A, x + sx * sw * 0.2, y + 1 + e * 0.9, x + sx * sw * (1.5 - 0.3 * e), y + 1.4 + e * 0.9, 1.4, 0.34 * few * s, 127); // its shadow
    for (let m = 0; m < f[3]; m++) { const h1 = g.hash(m, f[4] * 997 | 0), h2 = g.hash(m + 31, f[4] * 997 | 0), le = (h1 - 0.45) * 1.5 + B * 0.9 + 0.05 * B * sn(f[6] + m + f[4] * 40), L = h * (0.45 + 0.6 * h2), x0 = x + (h1 - 0.5) * sw * 0.8; lit(A, STRAW[m % 3], s * (0.55 + 0.6 * h2)); let px = x0, py = y; for (let e = 1; e < 4; e++) { const t = e / 3, qx = x0 + L * le * (0.25 * t + 0.6 * t * t), qy = y - L * t * (1 - 0.34 * Math.min(1.2, le * le) * t); line(g, A, px, py, qx, qy, 1.5 * (1.15 - t), 0.9, 127); px = qx; py = qy; } }
    lit(A, SNOWC, 0.8 * s); line(g, A, x - sw * 0.75, y + 0.6, x + sw * 0.55, y + 0.2, 1.7, 0.75 * few, 127); } // and the snow it stands in
  const L = A.L, sun = clamp((L[oSU] + L[oSU + 1] + L[oSU + 2] - 150) / 200) * smooth(0.7, 1, w) * (1 - (A.raining ? 0.8 : 0)); if (sun > 0.02) for (const p of A.glint) { const v = sn(T * p[3] + p[2]); if (v < 0.86) continue; const c = ((p[0] - X0) / ax) | 0; if (c < 0 || c >= C) continue; const k = c >> 2, j = Math.max(0, A.OFF.findIndex((v) => v >= p[1])), a = (v - 0.86) * 7 * sun * shd[j * K + k]; if (a < 0.05) continue; cR = 255; cG = 240; cB = 226; dot(g, A, c, Math.floor((A.cr[c] + p[1] - Y0) / hy), Math.min(0.85, a), 0); }
}
// spindrift: in a gust the loose snow gets up and runs along the ground
function driftDraw(g, A, T, dt) {
  const w = A.S[3]; if (w < 0.7) return; const h = (e) => g.hash((T * 20) | 0, e); let born = 0;
  for (let k = 0; k < A.drift.length; k++) { const s = A.drift[k]; if (s.l <= 0) { if (born < 7 && h(k + 2300) < 0.12) { const x = A.X0 + h(k + 2500) * (A.X1 - A.X0), o = 2 + 210 * h(k + 2700) ** 1.5 * A.v.ok, b = windAt(A, x, 330 - o, T); if (b > 0.42) { s.l = 1; s.x = x; s.o = o; s.v = (90 + 90 * h(k + 2900)) * (0.5 + 0.8 * o / 200); s.p = h(k + 3100) * 40; s.b = b; born++; } } continue; }
    s.l -= dt * 0.9; s.x += s.v * dt; const c = ((s.x - A.X0) / A.ax) | 0; if (c < 2 || c >= A.C - 2) { s.l = 0; continue; } const y = A.cr[c] + s.o - 1 - (1 - s.l) * 5 + 1.6 * sn(T * 3 + s.p), len = (9 + 26 * s.o / 200) * Math.min(1, (1 - s.l) * 5), a = 0.3 * Math.min(1, s.l * 3) * Math.min(1, s.b * 1.4); lit(A, SNOWC, 0.95 * A.shadeAt + 0.2); line(g, A, s.x - len, y + 1, s.x, y, 1.6, a, 127); line(g, A, s.x - len * 0.6, y - 1.2, s.x - len * 0.15, y - 1.8, 1.2, a * 0.6, 127); }
}

// ---- light and water in the air ---------------------------------------------------------------------------
function starsDraw(g, A, T, dt) {
  const n = A.L[nST], { C, R, ax, ay, X0, YF: Y0, D } = A, bg = g.bg, fg = g.fg, chars = g.chars, e6 = A.ft < 1 ? A.r : A.pre >= 0 ? 0 : 0.12; if (n < 0.03) return; const F = A.cf[0]; let b9 = 0; for (let e = 1; e < 4; e++) if (A.S[e] > A.S[b9]) b9 = e; const M9 = MILKY[b9], f9 = smooth(0.55, 0.9, A.S[b9]), sp9 = A.X1 - A.X0, of9 = [0.37, 0, 0.61, 0.83][b9] * sp9;
  for (const s of A.star) {
    const v = clamp(n * 1.45 - (1 - Math.min(1, s[2])) * 0.8) * Math.min(1, s[2] + 0.1) * (0.74 + 0.26 * sn(T * s[4] * 1.7 + s[3] + 40)) * (s[7] === 1 ? 1 : f9); if (v < 0.05) continue; const g7 = s[7]; if (g7 > 2 && g7 - 3 !== b9) continue; let sx = s[0], sy = s[1]; if (g7 === undefined || g7 === 2) { sx += of9; if (sx > A.X1) sx -= sp9; if (g7 === 2) sy = s[1] * M9[2] / 105 - M9[0] - (sx - 480) * M9[1]; } const c = ((sx - X0) / ax) | 0, r = ((sy - Y0) / ay) | 0; if (c < 3 || r < 1 || c >= C - 3 || r >= R - 1) continue; const i = r * C + c; if (!g.mask[i] || A.kind[i]) continue; if (e6 > 0 || s[6] === undefined) { let k = F.E[i] > 0.1 ? 0 : 1; if (D.out < D.in) k *= 1 - smooth(D.out - 0.1, D.out + 0.1, sx / A.W) * smooth(D.in + 0.1, D.in - 0.1, sx / A.W); k *= 1 - 0.8 * D.mlit * Math.exp(-Math.hypot(sx - A.moon[0], sy - A.moon[1]) / 130); s[6] = s[6] === undefined ? k : s[6] + (k - s[6]) * e6; } const k = v * s[6]; /* s[6]: how clear the sky is in front of it */ if (k < 0.05) continue;
    const big = s[2] > 0.95, o = bg[i], a0 = (o >> 16) & 255, a1 = (o >> 8) & 255, a2 = o & 255, tn = s[5], kk = Math.min(1, 0.2 + k), gl = k * (big ? 0.3 : 0.15); chars[i] = big ? 0x2726 : k > 0.42 ? 0x2022 : 0xb7; fg[i] = ((a0 + (tn[0] - a0) * kk) << 16) | ((a1 + (tn[1] - a1) * kk) << 8) | (a2 + (tn[2] - a2) * kk);
    bg[i] = (BLACK | (Math.min(255, a0 + tn[0] * gl) << 16) | (Math.min(255, a1 + tn[1] * gl) << 8) | Math.min(255, a2 + tn[2] * gl)) >>> 0; if (big) glow(g, A, sx, sy + A.dY, 7, tn[0], tn[1], tn[2], 0.22 * k);
  }
}
// lightning, deep inside: the cloud lights up from within, twice or three times, and is dark again
function flashDraw(g, A, T, dt) {
  const { D, C, R, ax, ay, X0, YF: Y0 } = A, f = A.fl || (A.fl = { t: 6, l: 0, x: 0, y: 0, r: 1, s: 0 }); if (A.pre >= 0 || A.ft < 1) f.t = Math.max(f.t, 1.5); else if (D.flash > 0.03) f.t -= dt * (0.35 + 0.65 * D.flash); if (f.t < 0) { const h = (e) => g.hash((T * 10) | 0, e), far = D.far > 0.4; f.t = 5 + 14 * h(1); f.l = 1; f.s = 0; f.far = far; f.x = far ? A.farX + 160 * (h(2) - 0.4) : D.in > D.out ? (Math.max(D.out, -0.9) + (Math.min(1.2, D.in) - Math.max(D.out, -0.9)) * (0.1 + 0.8 * h(2))) * A.W : A.towX + 220 * (h(2) - 0.5); f.y = far ? 110 - 170 * h(3) : D.in > D.out ? 190 - 420 * h(3) : 60 - 260 * h(3); f.r = (far ? 125 : 185) * (0.8 + 0.6 * h(4)); f.a = (far ? 0.62 : 0.6) * (0.5 + 0.5 * D.flash) * (0.6 + 0.5 * h(5)); f.id = (h(6) * 60) | 0; }
  if (f.l <= 0) { A.fk = 0; return; } f.s += dt; const s = f.s, k = f.a * (Math.exp(-((s - 0.2) ** 2) / 0.018) * 0.5 + (s < 0.56 ? 0.9 * Math.exp(-((s - 0.56) ** 2) / 0.018) : 0.9 * Math.exp(-(s - 0.56) * 2.8))) ; if (s > 1.9) f.l = 0; A.fk = k; if (k < 0.01) return;
  const F = A.cf[0].E, bg = g.bg, cov = D.in > D.out; for (let r = Math.max(0, Math.floor((f.y - f.r - Y0) / ay)); r <= Math.min(R - 1, (f.y + f.r - Y0) / ay); r++) for (let c = Math.max(0, Math.floor((f.x - f.r * 1.5 - X0) / ax)); c <= Math.min(C - 1, (f.x + f.r * 1.5 - X0) / ax); c++) { const i = r * C + c; if (!g.mask[i] || A.kind[i] === 3) continue; const X = X0 + (c + 0.5) * ax, Y = Y0 + (r + 0.5) * ay, dx = (X - f.x) / (f.r * 1.5), dy = (Y - f.y) / f.r, d = 1 - dx * dx - dy * dy; if (d <= 0) continue; const o = bg[i], lum = (((o >> 16) & 255) + ((o >> 8) & 255) + (o & 255)) / 330, w = Math.min(1, F[i] * 2.2 + (cov ? 1 : 0)); if (w < 0.02) continue; const q = k * d * d * d * w * (0.25 + 1.5 * tq(X * 0.7 + f.id * 50 + 900, Y * 0.9 + 700) ** 2 + 0.5 * lum) * 112; bg[i] = (BLACK | (Math.min(255, ((o >> 16) & 255) + q * 0.86) << 16) | (Math.min(255, ((o >> 8) & 255) + q * 0.9) << 8) | Math.min(255, (o & 255) + q * 1.12)) >>> 0; }
}
// rain: fast slanting strokes, thick and thin as the sheets of it go over. rn: how hard it is raining at a place across
const rainAt = (A, xf) => A.rcol[clamp((xf * A.W - A.X0) / A.ax | 0, 0, A.C - 1)];
const rainOf = (D, xf) => { return D.rout < D.rin ? smooth(D.rout - 0.05, D.rout + 0.28, xf) * smooth(D.rin + 0.04, D.rin - 0.25, xf) : 0; };
function rainDraw(g, A, T, dt) {
  const { C, R, ax, ay, X0, Y0, X1, Y1, D, drop, L, sw } = A, bg = g.bg, fg = g.fg, chars = g.chars, mask = g.mask; if (!A.raining || A.S[3] > 0.97) return; const dry = 1 - A.S[3], W = X1 - X0, H = Y1 - Y0, wind = A.rw = (A.rw || 0.4) + ((0.28 + 0.5 * windAt(A, 420, 60, T)) - (A.rw || 0.4)) * Math.min(1, dt), N = drop.length / 4; const c0 = L[3] * 0.4 + 136, c1 = L[4] * 0.4 + 148, c2 = L[5] * 0.4 + 158;
  for (let k = 0; k < N; k++) { const o = k * 4, z = drop[o + 2], v = (330 + 330 * z) * dt; let x = drop[o] + v * wind, y = drop[o + 1] + v; if (y > Y1) { y -= H; } if (x > X1) x -= W; drop[o] = x; drop[o + 1] = y; const m = rainAt(A, x / A.W); if (m < 0.02) continue; const sheet = tq(x * 0.55 + 4000 - T * 60 + y * 0.2, y * 0.16 + 300) * 2 - 0.2; if (drop[o + 3] > m * sheet * dry) continue;
    const c = ((x - X0) / ax) | 0, r = ((y - Y0) / ay) | 0; if (c < 1 || r < 1 || c >= C || r >= R) continue; const i = r * C + c, a = 0.34 + 0.46 * z, ne = 2 + ((z * 3.4) | 0), ch = wind > 0.33 ? 0x5c : 0x7c; for (let e = 0; e < ne; e++) { const j = i - e * (C + (ch === 0x5c ? 1 : 0)); if (j < 0 || !mask[j]) continue; const cv = chars[j], b = bg[j]; if (cv === 0x2580 || cv === 0x258c || cv === 0x2590 || cv === 0x2584) { const f = fg[j]; bg[j] = (BLACK | (((f >> 1) & 0x7f7f7f) + ((b >> 1) & 0x7f7f7f))) >>> 0; } const p = bg[j], r0 = (p >> 16) & 255, g0 = (p >> 8) & 255, b0 = p & 255; chars[j] = ch; fg[j] = ((r0 + (c0 - r0) * a) << 16) | ((g0 + (c1 - g0) * a) << 8) | (b0 + (c2 - b0) * a); } }
}
function splashes(g, A, T) { // where drops land in the grass, for a blink
  const { C, R, ax, ay, X0, Y0, W } = A, s = (T * 20) | 0; cR = A.L[3] * 0.4 + 140; cG = A.L[4] * 0.4 + 150; cB = A.L[5] * 0.4 + 156;
  for (let k = 0; k < 280 * (1 - A.S[3]); k++) { const c = (g.hash(s, k) * C) | 0, m = A.rcol[c]; if (m < 0.1 || g.hash(s + 7, k + 900) > m) continue; const o = 270 * g.hash(s + 3, k + 500) ** 1.4, q = Math.floor((A.cr[c] + o - 4 - Y0) / (ay / 2)); dot(g, A, c, q, 0.28 + 0.3 * g.hash(k, s), 127); }
}
// a veil over the near hill: rain going across it in sheets, or steam and mist lying on it
// (worked out every fourth place along each row, and mixed in as the grass itself is painted)
const VC = new Float32Array(6), VQ = new Float32Array(2400), VK = new Int32Array(2400);
function veil(A, T) {
  const { D, L } = A, rain = A.raining; if (!rain && D.mist < 0.03) return 0;
  VC[0] = L[oHZ] * 0.9 + 8; VC[1] = L[oHZ + 1] * 0.92 + 10; VC[2] = L[oHZ + 2] * 0.96 + 12; VC[3] = L[0] * 0.62 + L[oGL] * 0.18 + 16; VC[4] = L[1] * 0.68 + L[oGL + 1] * 0.12 + 18; VC[5] = L[2] * 0.8 + 24; return rain ? 2 : 1;
}
function veilRow(A, T, r, rain, mi) {
  const { C, ax, cr, rcol } = A, y = A.Y0 + (r + 0.5) * A.ay, low = 0.18 + 0.62 * clamp((y - A.dY - 262) / 60), dn = T * 34, dm = T * 3.2; let any = 0;
  for (let c = 0, k = 0; c < C + 4; c += 4, k++) {
    const e = c < C ? c : C - 1, off = y - cr[e], X = A.X0 + e * ax; let q = 0, m_ = 0; VQ[k] = 0; if (off < -26) continue;
    if (rain) { const m = rcol[e]; if (m > 0.01) q = m * 0.5 * smooth(0.4, 0.85, tq(X * 0.32 + 4000 - dn + off * 0.3 + 30, off * 0.12 + 300)) * (1 - 0.45 * clamp(off / 250)); }
    if (mi > 0.02 && off < 90) { const f = mi * (off < 0 ? 1 : 1 - off / 90) * low * smooth(0.3, 0.8, tq(X * 0.42 + 4000 - dm, off * 0.9 + 230 + T * 0.5)); m_ = f / (f + q + 0.001); if (f > q) q = f; }
    if (q > 0.015) { any = 1; VQ[k] = q * 256; VK[k] = ((VC[0] + (VC[3] - VC[0]) * m_) << 16) | ((VC[1] + (VC[4] - VC[1]) * m_) << 8) | (VC[2] + (VC[5] - VC[2]) * m_); } else VK[k] = (VC[0] << 16) | (VC[1] << 8) | VC[2];
  }
  return any;
}
// what the wind carries: dandelion seed in a gust, leaves off the oak, drops shaken from it after the rain
function carried(g, A, T, dt) {
  const { D, seed, fall, drip, tree: Q, cr, X0, ax, C } = A, h = (e) => g.hash((T * 20) | 0, e), G = (x) => cr[clamp(((x - X0) / ax) | 0, 0, C - 1)];
  const ds = 1 - clamp(D.wet * 1.4); let born = 0;
  seed.forEach((s, k) => { if (s.l <= 0) { if (born < 2 && ds > 0.3 && h(k + 300) < 0.05) { const x = X0 + h(k + 100) * (A.X1 - X0) * 0.8, o = 10 + 130 * h(k + 200), w = windAt(A, x, 60, T); if (w > 0.55) { s.l = 1; s.x = x; s.y = G(x) + o - 14; s.u = 20; s.v = -14; s.p = h(k + 400) * 9; born++; } } return; } const w = windAt(A, s.x, 30, T) + A.breeze; s.u += (w * 130 + 7 - s.u) * dt * 1.6; s.v += ((w > 0.3 ? -16 : 5) + 13 * sn(T * 0.9 + s.p + 9) - s.v) * dt * 1.5; s.x += s.u * dt; s.y += s.v * dt; s.l -= dt * 0.055; if (s.x > A.X1 || s.y > G(s.x) + 170) s.l = 0; const a = Math.min(1, s.l * 6, (1 - s.l) * 12) * 0.85; lit(A, [214, 212, 198], 0.9); const c = Math.floor((s.x - X0) / ax), q = Math.floor((s.y - A.Y0) / (A.ay / 2)); dot(g, A, c, q, a, 127); });
  const gw = windAt(A, Q.bx, 20, T); let lb = 0, hue = HUES; for (let e = 0; e < 9; e++) HUES[(e / 3) | 0][e % 3] = BNOW[e];
  if (A.S[3] > 0.9) ; else if (A.small) leavesAway(g, A, T, dt, gw, hue, h, G); else fall.forEach((s, k) => { if (s.l <= 0) { const p = A.au > 0.5 ? 0.02 + gw * 0.1 : gw > 0.75 ? (gw - 0.7) * 0.12 : 0.0004; if (lb < 2 && h(k + 500) < p) { const m = Q.M[(h(k + 600) * 28) | 0]; s.l = 1; s.x = Q.bx + (m.x + 40 * (h(k + 1) - 0.5)) * A.tk; s.y = Q.by - (m.y - 10) * A.tk; s.u = 0; s.v = 5; s.p = h(k + 700) * 9; s.c = (h(k + 800) * 3) | 0; s.g = (6 + 80 * h(k + 900)) * A.v.ok; s.r = 0; lb++; } return; } if (s.r) s.l -= dt * 0.25; else { const w = windAt(A, s.x, 20, T) + A.breeze; s.u += (w * 120 + 16 * sn(T * 2.6 + s.p + 9) - s.u) * dt * 2; s.v += (20 + 13 * sn(T * 5.2 + s.p + 4) - w * 14 - s.v) * dt * 2.4; s.x += s.u * dt; s.y += s.v * dt; if (s.y > G(s.x) + s.g) s.r = 1; if (s.x > A.X1) s.l = 0; } const f = sn(T * 5.2 + s.p + 6), c = Math.floor((s.x - X0) / ax), q = Math.floor((s.y - A.Y0) / (A.ay / 2)); lit(A, hue[s.c], (0.55 + 0.5 * f) * A.shadeAt); dot(g, A, c, q, Math.min(1, s.l * 2), 127); if (f > -0.3) dot(g, A, c + 1, q, Math.min(1, s.l * 2) * 0.8, 127); });
  const dw = (1 - A.S[3]) * D.wet * (rainAt(A, 0.6) > 0.3 ? 0.3 : 1); let db = 0; drip.forEach((s, k) => { if (s.l <= 0) { if (db < 2 && h(k + 950) < dw * (0.012 + 0.08 * gw)) { const m = Q.M[(12 + h(k + 960) * 16) | 0]; s.l = 1; s.x = Q.bx + (m.x + 60 * (h(k + 970) - 0.5)) * A.tk; s.y = Q.by - (m.y - 16) * A.tk; s.v = 0; if (k % 6 === 0) { s.x = A.sw.px + (h(k) - 0.5) * 20 * A.v.sk; s.y = A.sw.py + 4; } db++; } return; } s.v += 260 * dt; s.y += s.v * dt; if (s.y > G(s.x) + 4) { s.l = 0; if (Math.abs(s.x - A.sw.x) < 24) A.ring = { x: s.x, t: 0 }; return; } lit(A, [210, 214, 220], 1.1); line(g, A, s.x, s.y - Math.min(5, s.v * 0.05), s.x, s.y, 0.7, 0.75, A.jt); });
}
function leavesAway(g, A, T, dt, gw, hue, h, G) { // seen whole, the oak lets go of a few leaves in every gust, and you can follow them down the wind
  const { fall, tree: Q, C } = A, au = A.au, hy = A.ay / 2, sp = A.S[0] > 0.5, p = au > 0.5 || sp ? 0.004 + (sp ? 0.09 : 0.11) * smooth(0.25, 0.9, gw) + (sp ? 0 : 0.1 * rainAt(A, 0.6)) : gw > 0.75 ? (gw - 0.7) * 0.05 : 0.0002; let lb = 0;
  for (let k = 0; k < fall.length; k++) { const s = fall[k];
    if (s.l <= 0) { if (lb < 2 && h(k + 500) < p) { const m = Q.M[(h(k + 600) * 28) | 0]; s.l = 1; s.x = Q.bx + (m.x + 60 * (h(k + 1) - 0.4)) * A.tk; s.y = Q.by - (m.y - 30 * h(k + 2)) * A.tk; s.u = 30 * gw; s.v = 2; s.p = h(k + 700) * 9; s.c = sp && h(k + 801) < 0.8 ? 1 : (h(k + 800) * 3) | 0; s.g = 3 + 90 * h(k + 900) ** 1.5; s.r = 0; s.z = 0.7 + 0.6 * h(k + 40); lb++; } continue; }
    const w = windAt(A, s.x, 20, T) + A.breeze;
    if (s.r) { s.l -= dt * 0.12; if (w > 0.75 && h(k + 77) < 0.05) { s.r = 0; s.v = -26 - 20 * h(k + 78); s.u = 60; s.g = Math.min(s.g + 20 * h(k + 79), 130); } }
    else { s.u += (w * 165 + 12 * sn(T * 2.6 + s.p + 9) - s.u) * dt * 1.8; s.v += (17 / s.z + 15 * sn(T * 4.6 * s.z + s.p + 4) - w * 24 - s.v) * dt * 2.2; s.x += s.u * dt; s.y += s.v * dt; if (s.x > A.X1) { s.l = 0; continue; } if (s.y > G(s.x) + s.g) s.r = 1; }
    const f = s.r ? 0 : sn(T * 5.2 * s.z + s.p + 6), c = Math.floor((s.x - A.X0) / A.ax), q = Math.floor((s.y - A.Y0) / hy), a = Math.min(1, s.l * 2); lit(A, hue[s.c], (0.75 + 0.55 * f) * (0.35 + 0.65 * A.shadeAt)); dot(g, A, c, q, a, 127); if (f > -0.2) dot(g, A, c + 1, q, a * 0.9, 127); if (f > 0.75) dot(g, A, c, q - 1, a * 0.7, 127); }
}

const HUES = [[0, 0, 0], [0, 0, 0], [0, 0, 0]];
// snow: three depths of it. far away a fine slow curtain, then flakes, then a few that are large and soft and close
const FL = 6600;
function snowDraw(g, A, T, dt) {
  const w = A.S[3] * A.D.flk; if (w < 0.02) return; const { X0, Y0, X1, Y1, ax, ay, L, W, C, R } = A, F = A.flk || (A.flk = Float32Array.from({ length: FL * 4 }, (_, k) => g.hash(k, 4711))), H = Y1 - Y0 + 20, D9 = X1 - X0 + 20, hy = ay / 2, wd = (A.sww = (A.sww || 0.3) + (windAt(A, 420, 60, T) + A.breeze - (A.sww || 0.3)) * Math.min(1, dt * 0.8)), wet = A.raining, mask = g.mask;
  const r0 = Math.min(255, L[oCL] * 0.62 + L[oAM] * 0.55 + 26), g0 = Math.min(255, L[oCL + 1] * 0.62 + L[oAM + 1] * 0.55 + 26), b0 = Math.min(255, L[oCL + 2] * 0.62 + L[oAM + 2] * 0.55 + 28), sway = 12 * wd * sn(T * 0.8 + 3);
  for (let k = 0; k < FL; k++) { const o = k * 4, z = F[o + 2], ph = F[o + 3], d = z < 0.75 ? 0 : z < 0.984 ? 1 : 2, v = d === 0 ? 11 + 12 * z : d === 1 ? 29 + 14 * ph : 56 + 16 * ph; F[o] += ((5 + 66 * wd) * (0.4 + 0.5 * d) + (3 + 7 * d) * sn(T * (0.6 + 0.6 * ph) + ph * 40 + 9)) * dt / D9; F[o + 1] += v * dt / H; if (F[o] > 1) F[o] -= 1; else if (F[o] < 0) F[o] += 1; if (F[o + 1] > 1) F[o + 1] -= 1;
    const x = X0 - 10 + F[o] * D9, y = Y0 - 10 + F[o + 1] * H, c = Math.floor((x - X0) / ax), fq = (y - Y0) / hy, q = Math.floor(fq), rr_ = q >> 1; if (c < 1 || rr_ < 1 || c >= C - 2 || rr_ >= R - 2 || mask[rr_ * C + c] === 0) continue; const thick = wet ? Math.max(0.12, A.rcol[c]) : 0.35, m = thick * w; if ((ph * 7.13) % 1 > m * 1.5) continue; const e = fq - q; cR = r0; cG = g0; cB = b0;
    if (d === 0) { if (y > A.cr[c] + 60 + 80 * ph) continue; dot(g, A, c, q, 0.3 + 0.3 * z, 127); } else if (d === 1) { dot(g, A, c, q, 0.74 * (1 - 0.6 * e), 127); dot(g, A, c, q + 1, 0.74 * (0.25 + 0.6 * e), 127); if (ph > 0.55) { dot(g, A, c + 1, q, 0.3 * (1 - e), 127); dot(g, A, c + 1, q + 1, 0.3, 127); } }
    else flake(g, A, x, y, 3.2 + 2.6 * ph, 0.66); }
}
function flake(g, A, x, y, rad, a) { const hy = A.ay / 2; for (let q = Math.floor((y - rad - A.Y0) / hy); q <= (y + rad - A.Y0) / hy; q++) for (let c = Math.floor((x - rad - A.X0) / A.ax); c <= (x + rad - A.X0) / A.ax; c++) { const dx = (A.X0 + (c + 0.5) * A.ax - x) / rad, dy = (A.Y0 + (q + 0.5) * hy - y) / rad, d = 1 - dx * dx - dy * dy; if (d > 0) dot(g, A, c, q, a * d * (1.7 - 0.7 * d), 127); } } // out of focus, so close

const SKYN = 55; // frames for each picture of the sky
function weather(g, A, P, dt, q) { // everything the weather is doing now, easing after the hour
  const D = A.D, k = A.fr === 0 ? 1 : Math.min(1, dt * 0.85); const to = {}; for (const e of DK) to[e] = dayKey(e, q, A.S);
  for (const [i, o] of [["in", "out"], ["rin", "rout"]]) { // a front only ever comes from the left and leaves to the right
    const tCov = to[i] > to[o] + 0.05 && to[i] > -0.9, cov = D[i] > D[o] && D[i] > -0.9 && D[o] < 1.55; if (!cov && !(tCov && D[i] < 1.5)) { if (tCov) { D[i] = -0.85; D[o] = -1.2; } else { D[i] = to[i]; D[o] = to[o]; } } else if (cov && !tCov) { to[i] = 1.55; to[o] = 1.65; } else if (cov && to[o] < D[o] - 0.3) { to[o] = D[o]; to[i] = 1.55; } }
  if (D.sunx * to.sunx < 0) to.suny = -0.2;
  for (const e of DK) D[e] += (to[e] - D[e]) * k;
}
function mixRow(A, pics, r, m) { // one picture of the sky melting into the next
  const { C, kind, mask, now } = A, a = pics[0], b = pics[1], m0 = 128 - m; for (let i = r * C, e = i + C; i < e; i++) { if (mask[i] === 0 || kind[i] === 3) continue; const p = a[i], q = b[i]; now[i] = p === q ? p : (BLACK | ((((p & 0xff00ff) * m0 + (q & 0xff00ff) * m) >>> 7) & 0xff00ff) | ((((p & 0xff00) * m0 + (q & 0xff00) * m) >>> 7) & 0xff00)) >>> 0; }
}
// A moment that is picked: its sky is painted whole, out of sight, and only then does everything (sky, land, light, rain, moon)
// melt into it together. A.pre counts the frames of painting, A.ft runs 0..1 through the melting, A.r is how much of what is
// still missing goes over this frame (1: nothing is melting)
const SPL = 9, PNT = 20, MELT = 3.6, TURNS = ["in", "out", "rin", "rout", "sunx", "suny", "suny2", "moon", "grow"];
// The year. S: how much of each season there is. Picked, a season is made out of sight and melted to like a moment; left to
// itself the year turns a little every frame, through the night and the dawn that end a season
const oneOf = (s) => { const S = new Float32Array(4); S[s] = 1; return S; };
function yearAt(yd, Y, stay) { const y = ((yd % (4 * Y)) + 4 * Y) % (4 * Y), s = (y / Y) | 0, f = y - s * Y, w = stay ? 0.6 : 0.26, u = smooth(Y - w - 0.02, Y - 0.02, f), S = new Float32Array(4); S[s] = 1 - u; S[(s + 1) & 3] += u; return S; }
function seasonOf(P, A) { const s = SEASONS.indexOf(P.season); return s >= 0 ? oneOf(s) : yearAt(A.yd, P.year || 1, P.stay && MOMENTS[P.moment] !== undefined); }
function lands(A, S, ms) { // the far fields of every season there is some of, made when they are needed. true once they are there
  for (let s = 0; s < 4; s++) if (S[s] > 0 && !A.land[s]) { const it = A.li && A.li.s === s ? A.li : (A.li = { s, g: landOf(A, s) }), t0 = performance.now(); let e; do e = it.g.next(); while (!e.done && performance.now() - t0 < ms); if (!e.done) return false; A.land[s] = e.value; A.li = null; return false; } return true;
}
const MILKY = [[-60, 0.1, 80, 0.45], [330, 0.42, 105, 1], [420, -0.62, 118, 0.95], [350, -0.3, 92, 0.7]]; // how high, how it leans, how wide, how bright
const skyX = (A, c, T) => { const span = A.X1 - A.X0 + 500; return A.X0 - 250 + ((c.x + T * c.v) % span); };
function placeSky(A, D, q, S = A.S) { D.hr = q; D.wi = S[3]; D.se = S.slice(); D.tsk = 0; // where things in the sky are, held still while a picture of them is painted
  A.towX = -10 + 60 * smooth(0.05, 0.4, q) + A.v.towx; A.farX = 700 + 90 * smooth(0.58, 0.7, q) + 620 * smooth(0.69, 0.82, q);
  { const a = A.anvil, gr = smooth(0.7, 1, D.grow), t1 = A.v.tows / 1.08, f1 = A.v.fars / 0.66; a[0] = A.towX + 20; a[1] = -322 - 458 * (A.v.tows - 1.08) + A.v.anv; a[2] = 150 + 230 * gr; a[3] = 170 + 800 * gr; a[4] = 74 * t1 * (1 + A.v.anv / 90); a[5] = D.tow * gr * (D.out < D.in ? smooth(0.35, -0.5, D.in) : 1); a[6] = A.farX + 14; a[7] = -88 - 458 * (A.v.fars - 0.66); a[8] = 230 * f1; a[9] = 460 * f1; a[10] = 40 * f1; a[11] = D.far; }
  { const u = A.under || (A.under = new Float32Array(12)), gr = smooth(0.12, 0.8, D.grow), t1 = A.v.tows / 1.08, f1 = A.v.fars / 0.66; u[0] = A.towX + 6; u[1] = 200; u[2] = (150 + 230 * D.grow) * t1; u[3] = 0.72; u[4] = D.tow * gr; u[6] = A.farX + 6; u[7] = 224; u[8] = 236 * f1; u[9] = 0.8; u[10] = D.far; }
  { const f = A.v.moonk / 650, mk = f * (650 * (S[0] + S[1]) + (A.small ? 262 : 300) * S[2] + 770 * S[3]); A.moon = [(900 * S[1] + 1010 * S[0] + 905 * S[2] + 800 * S[3] - 60 * D.moon) * A.ux, 270 - mk * D.moon, 14.5 + 3 * S[2]]; }
  { let b = 0; for (let e = 1; e < 4; e++) if (S[e] > S[b]) b = e; const w = MILKY[b]; D.sk9 = [170, 0, 330, 520][b]; D.mw = [w[0], w[1], w[2], w[3] * smooth(0.55, 0.95, S[b])]; } // the Milky Way lies differently in every season
  { const o = A.shf || (A.shf = new Float32Array(20)); let k = 0; o.fill(0); if (D.shaft > 0.01) for (const c of A.cum) if (c.sh && k < 20) { o[k] = skyX(A, c, A.skT || 0); o[k + 1] = c.y; o[k + 2] = c.w * 0.36; o[k + 3] = c.sh; o[k + 4] = D.shaft * S[0] * (1 - D.tow * smooth(0.25, 0.8, D.grow)); k += 5; } }
}
function prepare(A, T) { // one frame of painting the sky that was asked for, into the spare picture
  if (A.pre === 0 && !lands(A, A.wantS, 7)) return; const k = A.pre++, F = A.cf[2]; if (k === 0) { A.nS = A.wantS.slice(); A.nD = dayAt(A.want, A.nS); A.nL = lightAt(A.want, new Float32Array(LNN), A.nS); placeSky(A, A.nD, A.want, A.nS); A.nD.land = landNow(A, A.nS, A.Ld); A.nT = T; F.H.fill(-1e3); F.E.fill(0); gather(A, T + 4, A.nD); }
  if (k < SPL) splat(A, F, ((A.np * k) / SPL) | 0, ((A.np * (k + 1)) / SPL) | 0); else if (k < SPL + PNT) paint(A, A.sky[3], F, (k - SPL) * 7 % PNT, PNT, A.nL, A.nD, A.nT + 4);
  else { const S = A.sky, x = S[3]; S[0].set(A.now); S[3] = S[1]; S[1] = x; A.cf[2] = A.cf[0]; A.cf[0] = F; A.q = A.want; A.pre = -1; A.ft = 0; A.mf = 0; A.r = 0; for (const e of TURNS) A.D[e] = A.nD[e]; A.low = 0.8 * (A.nD.out < A.nD.in ? 0.6 : 1); const l = A.Lc; A.Lc = A.Ld; A.Ld = l; }
}

// ---- one framing and the other ---------------------------------------------------------------------------
// The other framing is made while this one is on show: its ground and tree a few milliseconds at a time (kept afterwards),
// then its sky, while its grass already moves in the wind there is. Then the two melt into each other, both alive.
const CROSS = 3.2, finish = (it) => { let s = it.next(); while (!s.done) s = it.next(); return s.value; }, viewOf = (P) => (P.small ? "small" : "big");
function takeOver(A, B, q, D, L, S) { B.S.set(S); B.au = S[2]; // B goes on from where A is
  for (const e of ["au", "gt0", "gt1", "gtf", "breeze", "windy", "pin", "was", "rf", "smw", "kw", "rw", "lw", "shadeAt", "lightL", "lightH", "vw", "yd", "wasS"]) B[e] = A[e];
  B.q = q; B.D = D; B.L.set(L); B.smoke = A.smoke.slice(); B.gusts = A.gusts; B.drop.set(A.drop); B.vis = { ...A.vis }; B.bird = A.bird.map((b) => ({ ...b }));
  for (const e of ["a", "v", "tilt", "tv", "tw", "w", "w1", "bow", "load", "drive"]) B.sw[e] = A.sw[e]; for (const e of ["k", "t", "up"]) B.horse[e] = A.horse[e];
  B.fr = 0; B.pre = -1; B.ft = 1; B.mf = 1; B.r = 1; B.lag = 0; B.tr12.fill(1); B.tree.px = null; B.fl = { t: 4, l: 0, x: 0, y: 0, r: 1, s: 0 }; B.fk = 0; B.chg = B.chg2 = 0; B.ready = 1; B.late = 0; for (const s of B.star) s[6] = undefined;
  B.raining = D.rin > D.rout ? 1 : 0; for (let c = 0; c < B.C; c++) B.rcol[c] = B.raining ? rainOf(D, (B.X0 + c * B.ax) / B.W) : 0; B.sx = D.sunx < 0 ? -1 : 1; B.low = 0.8 * (D.out < D.in ? 0.6 : 1);
}
function flipStep(g, H, P, T, stp) { // one frame of making the other framing. true once it is ready to be shown
  const A = H.A, F = H.F; if (!F.B) { const B = H.made[F.to]; if (B) F.B = B; else { const it = H.its[F.to] || (H.its[F.to] = build(g, VIEWS[F.to], A)), t0 = performance.now(); let s; do s = it.next(); while (!s.done && performance.now() - t0 < 13); if (!s.done) return false; F.B = H.made[F.to] = s.value; } return false; }
  const B = F.B, wants = A.pre >= 0 ? A.want + 10 * A.picks : -1, C2 = B.cf[2], S = A.pre >= 0 ? A.wantS : A.ft < 1 ? A.nS : A.S; if (!lands(B, S, 7)) return false; if (F.k > 0 && F.wants !== wants) F.k = 0; // another moment was picked meanwhile
  if (F.k === 0) { const done = wants >= 0 || A.ft < 1, q = wants >= 0 ? A.want : A.q; F.wants = wants; takeOver(A, B, q, done ? dayAt(q, S) : { ...A.D }, done ? lightAt(q, new Float32Array(LNN), S) : A.L, S); placeSky(B, B.D, q); B.D.land = landNow(B, S, B.Lc); C2.H.fill(-1e3); C2.E.fill(0); gather(B, T + 3, B.D); B.pT = T + 3; }
  const k = F.k++; B.mask = g.mask; B.gusts = A.gusts; field(g, B, stp, T, B.D); treeMotion(B, stp, T); { const e = k - (SPL + PNT - 11); if (e >= 0 && e < 10) fillLut(B, e << 11, (e + 1) << 11); }
  if (k < SPL) splat(B, C2, ((B.np * k) / SPL) | 0, ((B.np * (k + 1)) / SPL) | 0); else if (k < SPL + PNT) paint(B, B.sky[3], C2, (k - SPL) * 7 % PNT, PNT, B.L, B.D, B.pT); return k >= SPL + PNT - 1;
}
function layer(g) { const h = Object.create(g); h.chars = g.chars.slice(); h.fg = g.fg.slice(); h.bg = g.bg.slice(); h.bgUsed = true; return h; }
const mixc = (a, b, m) => (((((a & 0xff00ff) * (128 - m) + (b & 0xff00ff) * m) >>> 7) & 0xff00ff) | ((((a & 0xff00) * (128 - m) + (b & 0xff00) * m) >>> 7) & 0xff00));
const flat = (ch, f, b) => (ch >= 0x2580 && ch <= 0x2590 ? ((f >>> 1) & 0x7f7f7f) + ((b >>> 1) & 0x7f7f7f) : b & 0xffffff);
function crossRow(g, a, b, r, C, m) { // one row of two whole pictures, m of 128 of the way from a to b. each cell keeps the finer marks of whichever is stronger
  const mask = g.mask, { chars, fg, bg } = g, ac = a.chars, af = a.fg, ab = a.bg, bc = b.chars, bf = b.fg, bb = b.bg, dr = (r & 63) << 6;
  for (let i = r * C, c = 0; c < C; c++, i++) { if (mask[i] === 0) continue; const p = ac[i], q = bc[i]; if (p === q) { chars[i] = p; bg[i] = (BLACK | mixc(ab[i], bb[i], m)) >>> 0; if (p !== 32) fg[i] = mixc(af[i], bf[i], m); }
    else if (m < 34 + 60 * DITHER[dr | (c & 63)]) { const o = flat(q, bf[i], bb[i]); chars[i] = p; bg[i] = (BLACK | mixc(ab[i], o, m)) >>> 0; if (p !== 32) fg[i] = mixc(af[i], o, m); } else { const o = flat(p, af[i], ab[i]); chars[i] = q; bg[i] = (BLACK | mixc(o, bb[i], m)) >>> 0; if (q !== 32) fg[i] = mixc(o, bf[i], m); } }
}
function scene(g, A, P, T, stp, dt, mode) { // one frame of one framing. mode 0: as usual, 1: the new one while they melt, 2: the old one, only living on
    const { C, R, n } = A, bg = g.bg, fg = g.fg, chars = g.chars, mask = (A.mask = g.mask), fr = A.fr, pick = MOMENTS[P.moment];
    const first = fr === 0 && !A.ready, fresh = mode !== 2 && P.moment !== A.was, stay = pick !== undefined && P.stay;
    if (mode !== 2) { const Y = P.year || 1; if (P.season !== A.wasS) { const s = SEASONS.indexOf(P.season); if (s < 0) { let b = 0; /* it starts in the season it is outside */ for (let e = 1; e < 4; e++) if (A.S[e] > A.S[b]) b = e; A.yd = first ? b * Y + Math.min(A.q, Y * 0.3) : b * Y + Math.min(A.q, Math.max(0, Y - 0.62)); } if (!first) { A.picks = (A.picks || 0) + 1; A.want = A.pre >= 0 ? A.want : A.q; A.pre = 0; } else A.S.set(seasonOf(P, A)); A.wasS = P.season; }
      A.yd = (A.yd || 0) + stp / (P.day * 60); A.wantS = seasonOf(P, A); if (A.pre < 0 && A.ft >= 1) { A.S.set(A.wantS); if (P.season === "all year" && mode === 0) lands(A, A.S, 2) && lands(A, oneOf((((A.yd / Y) | 0) + 1) & 3), 2); } } if (fresh) { A.was = P.moment; if (pick !== undefined) { if (first) A.q = pick; else { A.pre = 0; A.want = pick; A.picks = (A.picks || 0) + 1; } } else if (P.season === A.wasP) A.pre = -1; } A.wasP = P.season;
    if (mode === 2) ; else if (A.pin >= 0) A.q = A.pin; else if (A.pre < 0) A.q = stay ? pick : (A.q + stp / (P.day * 60)) % 1;
    const melting = A.ft < 1 && mode === 0, q = A.q, D = A.D, wall = Math.min(0.1, dt); lightAt(q, A.Lt, A.ft < 1 && A.nS ? A.nS : A.S);
    if (mode === 2) A.r = 1; else if (A.ft < 1) { // melting
      const f0 = smooth(0, 1, A.ft); A.ft = Math.min(1, A.ft + wall / MELT); const f1 = smooth(0, 1, A.ft), r = (A.r = A.ft >= 1 ? 1 : (f1 - f0) / (1 - f0)), to = dayAt(q, A.nS || A.S); if (A.nS) for (let e = 0; e < 4; e++) A.S[e] += (A.nS[e] - A.S[e]) * r; for (const e of DK) if (!TURNS.includes(e)) D[e] += (to[e] - D[e]) * r; else if (A.pre < 0) D[e] = to[e]; for (let k = 0; k < LNN; k++) A.L[k] += (A.Lt[k] - A.L[k]) * r; A.mf = f1;
    } else { A.r = 1; if (A.pre < 0) { weather(g, A, P, stp, q); A.low += (0.8 * (D.out < D.in ? 0.6 : 1) - A.low) * Math.min(1, stp * 0.5); if (first) A.L.set(A.Lt); else for (let k = 0, e = Math.min(1, stp * 0.7); k < LNN; k++) A.L[k] += (A.Lt[k] - A.L[k]) * e; } }
    gustsStep(g, A, P, stp, T, fresh);
    // sky and far land: whole pictures painted out of sight, each melting into the next
    A.skT = T; const pics = A.sky; if (first) { placeSky(A, D, q); gather(A, T, D); splat(A, A.cf[0], 0, A.np); A.pD = { ...D }; A.pD.land = landNow(A, A.S, A.Lc); A.pL = A.L.slice(); paint(A, pics[0], A.cf[0], 0, 1, A.pL, A.pD, T); pics[1].set(pics[0]); for (let r = 0; r < R; r++) mixRow(A, pics, r, 0); A.sf = -1; }
    if (mode === 0 && !A.held && A.pre >= 0) prepare(A, T);
    if (melting) { const m = Math.round(A.mf * 128); for (let r = 0; r < R; r++) mixRow(A, pics, r, m); if (A.ft >= 1) { A.mf = 1; pics[0].set(pics[1]); A.sf = -1; } }
    else if (mode === 0 && !A.held && A.pre < 0 && A.ft >= 1) {
      if (A.sf < 0) A.sf = 0; else if (++A.sf >= SKYN) { A.sf = 0; pics.splice(2, 0, pics.shift()); const c = A.cf[0]; A.cf[0] = A.cf[1]; A.cf[1] = c; }
      const fS = A.sf; if (fS === 0) { placeSky(A, D, q); let ch = 0; for (const e of DK) ch += Math.abs(D[e] - A.pD[e]); for (let k = 0; k < LK; k++) ch += Math.abs(A.L[k] - A.pL[k]) / 900; A.chg = A.chg2 || 0; A.chg2 = ch; A.pD = { ...D }; A.pD.land = landNow(A, A.S, A.Lc); A.pL = A.L.slice(); A.pT = T; const F = A.cf[1]; F.H.fill(-1e3); F.E.fill(0); gather(A, T + 2 * SKYN * stp, D); } else splat(A, A.cf[1], ((A.np * (fS - 1)) / (SKYN - 1)) | 0, ((A.np * fS) / (SKYN - 1)) | 0);
      paint(A, pics[2], A.cf[0], (fS * 7) % SKYN, SKYN, A.pL, A.pD, A.pT);
      const m = Math.round((fS / SKYN) * 128); if (A.chg > 0.12 || A.chg2 > 0.12) for (let r = 0; r < R; r++) mixRow(A, pics, r, m); else for (let r = fr & 3; r < R; r += 4) mixRow(A, pics, r, m);
    }
    bg.set(A.now);
    chars.fill(32);
    field(g, A, stp, T, D); if (first) { for (let k = 0; k < 40; k++) field(g, A, 0.05, T, D); fillLut(A, 0, A.LUT.length); } else { const n4 = A.ft < 1 || A.lag > 0 ? 4 : 1; A.lag = A.ft < 1 ? 20 : A.lag - 1; for (let e = 0; e < n4; e++) { const o = ((fr * n4 + e) % 20) << 10; fillLut(A, o, o + 1024); } }
    A.au = A.S[2]; treeMotion(A, stp, T); someone(g, A, P, stp, T); swingStep(A, stp, T); A.half = fr > 1 ? 1 : 0; A.lightL = A.shd[5 * A.K + ((60 - A.X0) / A.ax >> 2)]; A.lightH = A.shd[2 * A.K + ((A.horse.x - A.X0) / A.ax >> 2)]; A.shadeAt += (A.shd[A.jt * A.K + ((TREE * A.ux + (D.sunx < 0 ? -70 : 70) - A.X0) / A.ax >> 2)] - A.shadeAt) * 0.1;
    { const on = D.rin > D.rout, r = A.r; let any = 0; if (on || A.raining || first) for (let c = 0; c < C; c++) { const v = (A.rcol[c] += ((on ? rainOf(D, (A.X0 + c * A.ax) / A.W) : 0) - A.rcol[c]) * r); if (v > 0.004) any = 1; } A.raining = any; A.sx += ((D.sunx < 0 ? -1 : 1) - A.sx) * (first ? 1 : r); }
    starsDraw(g, A, T, stp); flashDraw(g, A, T, stp); villageDraw(g, A, T); farmDraw(g, A, T, stp); yardDraw(g, A, T); grass(g, A, T); stemsDraw(g, A, T, stp); fenceDraw(g, A); horseDraw(g, A, T, stp); beastsDraw(g, A, T, stp); treeDraw(g, A, T, stp); marksDraw(g, A); litterDraw(g, A); propsDraw(g, A, T); kiteDraw(g, A, T, stp); puddleDraw(g, A, T, stp); swingDraw(g, A, T); tuftsDraw(g, A, T, stp); driftDraw(g, A, T, stp); snowOn(g, A, T); scarfDraw(g, A, T); robinDraw(g, A, T, stp); geeseDraw(g, A, T, stp); flowerDraw(g, A, T, stp);
    if (A.raining) splashes(g, A, T); carried(g, A, T, stp); birdsDraw(g, A, T, stp); rainDraw(g, A, T, stp); snowDraw(g, A, T, stp);
    A.fr++;
}
export default {
  name: "The Hill",
  description: "One old oak, an empty swing, a hill of tall grass. You never see the wind, only what it moves. Weather passes; the place keeps waiting.",
  fps: 20,
  cell: { h: 2.7, aspect: 0.55 },
  maxCells: 640000,
  background: "#101a26",
  params: {
    moment: { label: "Moment", type: "select", options: ["whole day", ...Object.keys(MOMENTS)], default: "whole day" },
    stay: { label: "Stay in that moment", type: "toggle", default: true },
    small: { label: "Small tree", type: "toggle", default: false },
    speed: { label: "Speed", type: "range", min: 0.3, max: 2, step: 0.05, default: 1 },
    day: { label: "A day lasts (min)", type: "range", min: 4, max: 60, step: 1, default: 12 },
    wind: { label: "Wind", type: "range", min: 0, max: 2, step: 0.05, default: 1 },
    season: { label: "Season", type: "select", options: ["all year", ...SEASONS], default: "all year" },
    year: { label: "A season lasts (days)", type: "range", min: 1, max: 5, step: 1, default: 1 },
    someone: { label: "Someone, rarely", type: "toggle", default: true },
  },
  setup(g) { const P0 = g.params || {}, to = viewOf(P0); g._s0 = SEASONS.includes(P0.season) ? oneOf(SEASONS.indexOf(P0.season)) : oneOf((((new Date().getMonth() + 10) % 12) / 3) | 0); const A = finish(build(g, VIEWS[to], null)); g._a = A; g._hill = { A, made: { [to]: A }, its: {}, F: null, X: null }; },
  paramsChanged(g) { },
  draw(g, t, dt) {
    const H = g._hill, P = g.params, stp = Math.min(0.1, dt) * P.speed, T = g.phase("t", P.speed) + 31, to = viewOf(P); g.bgUsed = true; const X = H.X;
    if (X) {
      if ((to === "small") !== H.A.small) { // turned back halfway: the same way back
        const B = H.A, A = X.old, o = X.a, c = A.cf[0]; X.f = 1 - X.f; X.old = B; X.a = X.b; X.b = o; H.A = g._a = A; A.cf[0] = A.cf[2]; A.cf[2] = c; A.was = B.was; A.wasS = B.wasS; A.yd = B.yd; A.pre = -1; if (B.pre >= 0) { A.pre = 0; A.want = B.want; } else if (A.ft < 1 || Math.abs(A.q - B.q) > 0.004 || Math.abs(A.S[0] - B.S[0]) + Math.abs(A.S[1] - B.S[1]) + Math.abs(A.S[2] - B.S[2]) > 0.02) { A.pre = 0; A.want = B.q; } A.ft = 1; A.mf = 1;
      }
      X.f = Math.min(1, X.f + Math.min(0.1, dt) / CROSS); X.n++; const A = H.A, B = X.old, m = Math.round(128 * smooth(0, 1, X.f)); A.late += stp; B.late += stp;
      if (m > 104 || X.n & 1) { scene(X.b, A, P, T, Math.min(0.2, A.late), dt, 1); A.late = 0; } else { scene(X.a, B, P, T, Math.min(0.2, B.late), dt, 2); B.late = 0; }
      for (let r = 0; r < A.R; r++) crossRow(g, X.a, X.b, r, A.C, m);
      if (X.f >= 1) { H.X = null; H.spare = X; X.old = null; A.sky[0].set(A.now); A.sky[1].set(A.now); A.sf = -1; A.pD = { ...A.D }; A.pL = A.L.slice(); A.chg = A.chg2 = 0; A.held = 0; }
      return;
    }
    const A = H.A; if ((to === "small") !== A.small) { if (!H.F) H.F = { to, k: 0, B: null, wants: -1 }; } else if (H.F) { if (H.F.B && A.ft >= 1) { A.sky[0].set(A.now); A.sf = -1; } H.F = null; }
    A.held = H.F && H.F.B ? 1 : 0; scene(g, A, P, T, stp, dt, 0);
    if (H.F && flipStep(g, H, P, T, stp)) { // show it
      const B = H.F.B, c = B.cf[0]; B.cf[0] = B.cf[2]; B.cf[2] = c; B.now.set(B.sky[3]); B.gusts = A.gusts.map((G) => ({ ...G })); H.F = null; A.held = B.held = 0; A.late = B.late = 0;
      let s = H.spare; if (s) { s.a.chars.set(g.chars); s.a.fg.set(g.fg); s.a.bg.set(g.bg); s.f = 0; s.n = 0; } else s = { a: layer(g), b: layer(g), f: 0, n: 0 }; s.old = A; H.X = s; H.A = g._a = B;
    }
  },
};

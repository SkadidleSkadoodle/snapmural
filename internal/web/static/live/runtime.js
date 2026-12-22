// Snapmural live runtime. A scene fills a character grid laid out in desk mm;
// this page draws it on the GPU through each monitor's measured shape, so
// characters line up across bezels. One page covers every monitor.
//   /live/            the wallpaper (inside Snapmural's window behind the icons)
//   /live/?preview=1  the whole desk, flat, for the editor
//   /live/?editor=1   the scene's whole canvas animated behind the layout editor
//                     (framing and settings come from the editor by postMessage)
//   &scene=name       another scene than the active one
// A scene that came from a file somebody shared doesn't run here: this page puts a sealed frame
// (/live/x/..., this same script, "BOXED") over the screens, which has no access to Snapmural or
// the internet, and passes messages. See internal/server/share_windows.go.

const Q = new URLSearchParams(location.search);
const SNAP = Q.has("snapshot");
const WORLD = SNAP && Q.has("world"); // snapshot of the scene's whole canvas
const EDITOR = Q.has("editor"); // behind the layout editor
const PREVIEW = Q.has("preview") || SNAP || EDITOR; // not the wallpaper: no reports
const BOXED = location.pathname.startsWith("/live/x/");
let box = null; // the sealed frame showing an imported scene: { el, ready }
let PAUSED = false, pausedAt = 0; // the user's pause rules: the last frame stays
let stopped = false;
const host = document.getElementById("views");

const SW = 40, SH = 72, PAD = 4, AW = 2048, AH = 2048; // atlas: slot size, padding, size
const PER_ROW = Math.floor(AW / SW), SLOTS = PER_ROW * Math.floor(AH / SH);
const MAX_CELLS = 400000, MAX_CELLS_DETAIL = 1600000; // a scene's Detail setting may use up to 4x the cells
const DEFAULT_FONT = "'Cascadia Mono', Consolas, 'Courier New', monospace";

let st = null, scene = null, g = null, FR = null, views = [], raf = 0, timer = 0, failed = null;
let coveredRects = [], live = [], t0 = performance.now(), next = 0, step = 1000 / 30;
let stats = { frames: 0, ms: 0 }, readySent = false, loading = null, again = false; // again: asked to load once more while loading
let busy = false; // a scene is being loaded: the one before holds its last picture and draws nothing
let EV = { vb: null }; // editor mode: the editor's viewBox (desk mm shown)

// ---- grid: what scenes see ---------------------------------------------------

const RAMP = " .:-=+*#%@";

function hash(x, y) { // integer hash -> [0,1)
  let h = (Math.imul(x | 0, 374761393) + Math.imul(y | 0, 668265263)) | 0;
  h = Math.imul(h ^ (h >>> 13), 1274126177);
  return ((h ^ (h >>> 16)) >>> 0) / 4294967296;
}
function rand(seed) { // mulberry32
  let a = seed >>> 0;
  return () => { a = (a + 0x6d2b79f5) | 0; let t = Math.imul(a ^ (a >>> 15), 1 | a); t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t; return ((t ^ (t >>> 14)) >>> 0) / 4294967296; };
}
function noise(x, y, z = 0) { // smooth value noise in [0,1)
  const xi = Math.floor(x), yi = Math.floor(y), zi = Math.floor(z);
  const xf = x - xi, yf = y - yi, zf = z - zi;
  const u = xf * xf * (3 - 2 * xf), v = yf * yf * (3 - 2 * yf), w = zf * zf * (3 - 2 * zf);
  const h = (a, b, c) => hash(a + Math.imul(c, 1013), b - Math.imul(c, 7919));
  const l = (a, b, t) => a + (b - a) * t;
  return l(l(l(h(xi, yi, zi), h(xi + 1, yi, zi), u), l(h(xi, yi + 1, zi), h(xi + 1, yi + 1, zi), u), v),
    l(l(h(xi, yi, zi + 1), h(xi + 1, yi, zi + 1), u), l(h(xi, yi + 1, zi + 1), h(xi + 1, yi + 1, zi + 1), u), v), w);
}
const clamp8 = (v) => (v < 0 ? 0 : v > 255 ? 255 : v | 0);
function rgb(r, g, b) { return (clamp8(r) << 16) | (clamp8(g) << 8) | clamp8(b); }
function hsl(h, s, l) { // h in turns (0..1), s and l 0..1
  h = ((h % 1) + 1) % 1;
  const a = s * Math.min(l, 1 - l), f = (n) => { const k = (n + h * 12) % 12; return l - a * Math.max(-1, Math.min(k - 3, 9 - k, 1)); };
  return rgb(f(0) * 255, f(8) * 255, f(4) * 255);
}
function mix(a, b, t) {
  return rgb(((a >> 16) & 255) * (1 - t) + ((b >> 16) & 255) * t, ((a >> 8) & 255) * (1 - t) + ((b >> 8) & 255) * t, (a & 255) * (1 - t) + (b & 255) * t);
}
function scale(c, k) { return rgb(((c >> 16) & 255) * k, ((c >> 8) & 255) * k, (c & 255) * k); }
const cp = (ch) => (typeof ch === "number" ? ch : ch ? ch.codePointAt(0) : 32);

// makeFrame places the scene's canvas (world, mm) behind the monitors the
// way the editor places an image: cover the monitors' box, zoom, move by
// dx/dy (fractions of the canvas), mirror, turn clockwise about its centre.
function makeFrame(desk, f) {
  f = f || {};
  const [bx, by, bw, bh] = desk.box, [W, H] = desk.world;
  const z = f.zoom > 0 ? f.zoom : 1.5;
  const m = Math.max(bw / W, bh / H) * z, rw = W * m, rh = H * m; // m: desk mm per canvas mm
  const cx = bx + bw / 2 + (f.dx || 0) * rw, cy = by + bh / 2 + (f.dy || 0) * rh;
  const a = ((f.rotate || 0) * Math.PI) / 180, c = Math.cos(a), sn = Math.sin(a), fx = f.flipX ? -1 : 1, fy = f.flipY ? -1 : 1;
  // canvas = A * desk + T
  const A = [(fx * c) / m, (fx * sn) / m, (-fy * sn) / m, (fy * c) / m]; // row-major
  const T = [W / 2 - (A[0] * cx + A[1] * cy), H / 2 - (A[2] * cx + A[3] * cy)];
  return {
    m, W, H, A, T,
    toWorld: (x, y) => [A[0] * x + A[1] * y + T[0], A[2] * x + A[3] * y + T[1]],
    toDesk(wx, wy) { const ex = (wx - W / 2) * m * fx, ey = (wy - H / 2) * m * fy; return [cx + c * ex - sn * ey, cy + sn * ex + c * ey]; },
  };
}

function makeGrid(desk, def, F) {
  // the character size: the scene's own, the user's global setting, or this scene's Detail setting
  // (_cellMM), which may go finer than the usual cell budget allows
  const detail = +((st.params || {})._cellMM) || 0;
  let ch = detail || st.charMM || (def.cell && def.cell.h) || 4.2;
  const cap = detail ? MAX_CELLS_DETAIL : def.maxCells || MAX_CELLS;
  const aspect = (def.cell && def.cell.aspect) || 0.55;
  // ch is in canvas mm: at the default framing (1:1) that is its size on the
  // monitors, and zooming the canvas zooms the characters with it.
  const w = F.W, h = F.H, x0 = 0, y0 = 0;
  while (Math.ceil(w / (ch * aspect)) * Math.ceil(h / ch) > cap) ch *= 1.1;
  const cw = ch * aspect, cols = Math.ceil(w / cw), rows = Math.ceil(h / ch), n = cols * rows;
  const G = {
    cols, rows, n, cw, ch, x0, y0, width: w, height: h,
    chars: new Uint32Array(n).fill(32), fg: new Uint32Array(n).fill(0xffffff), bg: new Uint32Array(n), mask: new Uint8Array(n),
    bgUsed: false, ov: null, cellMM: detail, monitors: [], main: null, preview: PREVIEW, params: {}, paramsVersion: 0, location: st.location || null,
    idx: (c, r) => r * cols + c,
    dt: 0, frameNo: 0, _ph: {},
    // phase(name, rate): time scaled by a rate that may change (a speed setting).
    // It advances by rate x frame time once per frame, so changing the rate
    // changes how fast things move from now on instead of jumping them.
    phase(name, rate) {
      const p = G._ph[name] || (G._ph[name] = { v: 0, f: -1 });
      if (p.f !== G.frameNo) { p.v += rate * G.dt; p.f = G.frameNo; }
      return p.v;
    },
    put(c, r, chr, fg, bg) {
      if (c < 0 || r < 0 || c >= cols || r >= rows) return;
      const i = r * cols + c; G.chars[i] = cp(chr);
      if (fg !== undefined) G.fg[i] = fg;
      if (bg !== undefined && bg !== null) { G.bg[i] = bg < 0 ? 0 : (0xff000000 | bg) >>> 0; G.bgUsed = true; }
    },
    text(c, r, s, fg, bg) { let k = 0; for (const chr of String(s)) G.put(c + k++, r, chr, fg, bg); },
    // overlay(opts): a small second grid pinned to a monitor's corner, in its own character size,
    // that the framing doesn't move (readouts, labels). opts: cols, rows, size (character height in
    // mm), aspect, corner ("br", "bl", "tr", "tl"), monitor ("primary" or an index), margin (mm).
    // bg values are 0xAARRGGBB: the alpha byte is the opacity over the scene (0 = see through).
    // Returns {cols, rows, chars, fg, bg, put, text, clear}; overlay(null) removes it.
    overlay(o) {
      if (!o) { G.ov = null; return null; }
      const cols = Math.max(1, o.cols | 0), rows = Math.max(1, o.rows | 0), size = Math.max(0.5, +o.size || ch), aspect = +o.aspect || (def.cell && def.cell.aspect) || 0.55;
      const key = [cols, rows, size, aspect, o.corner || "br", o.monitor == null ? "primary" : o.monitor, +o.margin || 0].join();
      if (G.ov && G.ov.key === key) return G.ov;
      const n2 = cols * rows, ov = { key, cols, rows, size, aspect, corner: o.corner || "br", monitor: o.monitor == null ? "primary" : o.monitor, margin: o.margin == null ? size : +o.margin,
        chars: new Uint32Array(n2).fill(32), fg: new Uint32Array(n2).fill(0xffffff), bg: new Uint32Array(n2), glyphs: new Uint16Array(n2) };
      ov.put = (c, r, chr, fg, bg) => { if (c < 0 || r < 0 || c >= cols || r >= rows) return; const i = r * cols + c; ov.chars[i] = cp(chr); if (fg !== undefined) ov.fg[i] = fg; if (bg !== undefined) ov.bg[i] = bg >>> 0; };
      ov.text = (c, r, str, fg, bg) => { let k = 0; for (const chr of String(str)) ov.put(c + k++, r, chr, fg, bg); };
      ov.clear = (bg = 0) => { ov.chars.fill(32); ov.bg.fill(bg >>> 0); };
      G.ov = ov;
      return ov;
    },
    clear(chr = 32, fg = 0xffffff, bg) {
      G.chars.fill(cp(chr)); G.fg.fill(fg);
      if (bg !== undefined && bg !== null) { G.bg.fill(bg < 0 ? 0 : (0xff000000 | bg) >>> 0); G.bgUsed = true; } else if (G.bgUsed) G.bg.fill(0);
    },
    ramp: (v, chars = RAMP) => chars.codePointAt(Math.max(0, Math.min(chars.length - 1, (v * chars.length) | 0))),
    mm: (c, r) => [x0 + (c + 0.5) * cw, y0 + (r + 0.5) * ch],
    cell: (xmm, ymm) => [Math.floor((xmm - x0) / cw), Math.floor((ymm - y0) / ch)],
    rgb, hsl, mix, scale, hash, rand, noise,
  };
  placeMonitors(G, desk, F);
  return G;
}

// placeMonitors works out which cells land on a monitor (the mask: scenes
// can skip the rest) and each monitor's cell box, for the current framing.
function placeMonitors(G, desk, F) {
  const { cols, rows, cw, ch } = G;
  G.mask.fill(WORLD || EDITOR ? 1 : 0); // the canvas view and the editor show the whole canvas
  const on = WORLD || EDITOR ? null : new Uint8Array(cols * rows); // cells whose middle is on a monitor
  G.monitors = [];
  for (const m of desk.monitors) {
    const poly = outline(m).map(([x, y]) => F.toWorld(x, y));
    let bx0 = Infinity, by0 = Infinity, bx1 = -Infinity, by1 = -Infinity;
    for (const [x, y] of poly) { bx0 = Math.min(bx0, x); by0 = Math.min(by0, y); bx1 = Math.max(bx1, x); by1 = Math.max(by1, y); }
    const c0 = Math.max(0, Math.floor(bx0 / cw)), r0 = Math.max(0, Math.floor(by0 / ch));
    const c1 = Math.min(cols - 1, Math.floor(bx1 / cw)), r1 = Math.min(rows - 1, Math.floor(by1 / ch));
    if (on) for (let r = r0; r <= r1; r++) for (let c = c0; c <= c1; c++) {
      if (inside(poly, (c + 0.5) * cw, (r + 0.5) * ch)) on[r * cols + c] = 1;
    }
    G.monitors.push({ id: m.id, name: m.name, primary: !!m.primary, x: bx0, y: by0, w: bx1 - bx0, h: by1 - by0, c0, r0, c1, r1, cc: ((c0 + c1) / 2) | 0, cr: ((r0 + r1) / 2) | 0 });
  }
  // Slanted and curved edges cut through cells whose middle is off the monitor, and
  // those show too: mark the cells around as well, or a scene leaves the last few
  // pixels along the edge unpainted.
  if (on) for (let r = 0, i = 0; r < rows; r++) for (let c = 0; c < cols; c++, i++) {
    if (!on[i] || (c > 0 && c < cols - 1 && r > 0 && r < rows - 1 && on[i - 1] && on[i + 1] && on[i - cols] && on[i + cols])) { if (on[i]) G.mask[i] = 1; continue; }
    for (let y = Math.max(0, r - 2); y <= Math.min(rows - 1, r + 2); y++) for (let x = Math.max(0, c - 3); x <= Math.min(cols - 1, c + 3); x++) G.mask[y * cols + x] = 1;
  }
  G.main = G.monitors.find((m) => m.primary) || G.monitors.reduce((a, b) => (!a || b.w * b.h > a.w * a.h ? b : a), null) || { c0: 0, r0: 0, c1: cols - 1, r1: rows - 1, cc: cols >> 1, cr: rows >> 1 };
  // g.home / g.anchor: the same boxes under the default framing. Scenes lay
  // their content out from these, so the user's framing (and rebuilding on a
  // settings change) moves the whole canvas consistently instead of
  // re-centring the content on wherever the monitor now sits.
  const D = makeFrame(desk, null);
  G.home = desk.monitors.map((m) => {
    const poly = outline(m).map(([x, y]) => D.toWorld(x, y));
    let bx0 = Infinity, by0 = Infinity, bx1 = -Infinity, by1 = -Infinity;
    for (const [x, y] of poly) { bx0 = Math.min(bx0, x); by0 = Math.min(by0, y); bx1 = Math.max(bx1, x); by1 = Math.max(by1, y); }
    const c0 = Math.max(0, Math.floor(bx0 / cw)), r0 = Math.max(0, Math.floor(by0 / ch)), c1 = Math.min(cols - 1, Math.floor(bx1 / cw)), r1 = Math.min(rows - 1, Math.floor(by1 / ch));
    return { id: m.id, name: m.name, primary: !!m.primary, x: bx0, y: by0, w: bx1 - bx0, h: by1 - by0, c0, r0, c1, r1, cc: ((c0 + c1) / 2) | 0, cr: ((r0 + r1) / 2) | 0 };
  });
  G.anchor = G.home.find((m) => m.primary) || G.home.reduce((a, b) => (!a || b.w * b.h > a.w * a.h ? b : a), null) || G.main;
}

// overlayRect: where the overlay sits, in desk mm (the monitor's corner, inside its margin)
function overlayRect(o) {
  const ms = st.desk.monitors, m = typeof o.monitor === "number" ? ms[o.monitor] : ms.find((x) => x.primary) || ms[0];
  if (!m) return null;
  let x0 = Infinity, y0 = Infinity, x1 = -Infinity, y1 = -Infinity;
  for (let k = 0; k < m.mm.length; k += 2) { x0 = Math.min(x0, m.mm[k]); x1 = Math.max(x1, m.mm[k]); y0 = Math.min(y0, m.mm[k + 1]); y1 = Math.max(y1, m.mm[k + 1]); }
  const w = o.cols * o.size * o.aspect, h = o.rows * o.size, M = o.margin;
  return [o.corner[1] === "r" ? x1 - M - w : x0 + M, o.corner[0] === "b" ? y1 - M - h : y0 + M, o.size * o.aspect, o.size];
}

// overlayPx: the same, in a monitor view's own pixels, so the readout sits square on the screen
// (a calibrated monitor's desk-mm shape can be a little skewed); null on the other monitors
function overlayPx(o, v) {
  const ms = st.desk.monitors, mi = typeof o.monitor === "number" ? o.monitor : Math.max(0, ms.findIndex((x) => x.primary));
  if (v.i !== mi || !ms[mi]) return null;
  const m = ms[mi], P = m.px, M = m.mm, a = 0, b = 2 * (m.nx - 1), c = 2 * (m.nx * (m.ny - 1));
  const kx = Math.hypot(P[b] - P[a], P[b + 1] - P[a + 1]) / Math.max(1e-6, Math.hypot(M[b] - M[a], M[b + 1] - M[a + 1]));
  const ky = Math.hypot(P[c] - P[a], P[c + 1] - P[a + 1]) / Math.max(1e-6, Math.hypot(M[c] - M[a], M[c + 1] - M[a + 1]));
  const k = (kx + ky) / 2, cw = Math.max(3, Math.round(o.size * o.aspect * k)), ch = Math.max(5, Math.round(o.size * k)), mg = Math.round(o.margin * k);
  const w = o.cols * cw, h = o.rows * ch;
  return [o.corner[1] === "r" ? v.w - mg - w : mg, o.corner[0] === "b" ? v.h - mg - h : mg, cw, ch];
}

function outline(m) { // boundary of a monitor's mesh, in mm
  const p = [], at = (i, j) => [m.mm[2 * (j * m.nx + i)], m.mm[2 * (j * m.nx + i) + 1]];
  for (let i = 0; i < m.nx; i++) p.push(at(i, 0));
  for (let j = 1; j < m.ny; j++) p.push(at(m.nx - 1, j));
  for (let i = m.nx - 2; i >= 0; i--) p.push(at(i, m.ny - 1));
  for (let j = m.ny - 2; j > 0; j--) p.push(at(0, j));
  return p;
}
function inside(poly, x, y) {
  let a = false;
  for (let i = 0, j = poly.length - 1; i < poly.length; j = i++) {
    const [xi, yi] = poly[i], [xj, yj] = poly[j];
    if ((yi > y) !== (yj > y) && x < ((xj - xi) * (y - yi)) / (yj - yi) + xi) a = !a;
  }
  return a;
}

// ---- glyph atlas: one 2D canvas shared by every view --------------------------------

const A = { canvas: document.createElement("canvas"), ctx: null, ascii: new Int16Array(128), map: new Map(), next: 1, version: 0, font: "" };
A.canvas.width = AW; A.canvas.height = AH;
A.ctx = A.canvas.getContext("2d", { alpha: false });
let glyphs = new Uint16Array(0); // atlas slot per cell, for the current frame

function setFont(font) {
  if (A.font === font) return;
  A.font = font; A.ascii.fill(-1); A.map.clear(); A.next = 1; A.version++;
  A.ctx.fillStyle = "#000"; A.ctx.fillRect(0, 0, AW, AH);
}

function addGlyph(code) {
  if (A.next >= SLOTS) return 0;
  const s = A.next++, x = (s % PER_ROW) * SW, y = Math.floor(s / PER_ROW) * SH, ac = A.ctx;
  const iw = SW - 2 * PAD, ih = SH - 2 * PAD;
  ac.save(); ac.beginPath(); ac.rect(x, y, SW, SH); ac.clip();
  const block = { 0x2588: [0, 0, 1, 1], 0x2580: [0, 0, 1, 0.5], 0x2584: [0, 0.5, 1, 0.5], 0x258c: [0, 0, 0.5, 1], 0x2590: [0.5, 0, 0.5, 1] }[code];
  const shade = { 0x2591: 0.25, 0x2592: 0.5, 0x2593: 0.75 }[code];
  if (block || shade) { // cell-filling blocks reach into the padding so neighbours join without seams
    const [bx, by, bw, bh] = block || [0, 0, 1, 1];
    ac.fillStyle = `rgba(255,255,255,${shade || 1})`;
    const X = (v, full) => (v === 0 ? 0 : v === 1 ? full : PAD + v * (full - 2 * PAD));
    ac.fillRect(x + X(bx, SW), y + X(by, SH), X(bx + bw, SW) - X(bx, SW), X(by + bh, SH) - X(by, SH));
  } else {
    ac.fillStyle = "#fff"; ac.textAlign = "center"; ac.textBaseline = "middle";
    ac.font = `${Math.round(ih * 0.8)}px ${A.font}`;
    const chr = String.fromCodePoint(code), mw = ac.measureText(chr).width;
    if (mw > iw) { ac.translate(x + SW / 2, 0); ac.scale(iw / mw, 1); ac.fillText(chr, 0, y + PAD + ih * 0.54); }
    else ac.fillText(chr, x + SW / 2, y + PAD + ih * 0.54);
  }
  ac.restore();
  if (code < 128) A.ascii[code] = s; else A.map.set(code, s);
  A.version++;
  return s;
}

function slotOf(c) {
  if (c === 32 || c === 0) return 0;
  if (c < 128) { const s = A.ascii[c]; return s < 0 ? addGlyph(c) : s; }
  const s = A.map.get(c); return s === undefined ? addGlyph(c) : s;
}

function mapGlyphs(G) {
  if (G.ov) { const o = G.ov; for (let i = 0; i < o.chars.length; i++) o.glyphs[i] = slotOf(o.chars[i]); } // the overlay keeps its own characters

  if (glyphs.length !== G.n) glyphs = new Uint16Array(G.n);
  const ch = G.chars, out = glyphs, ascii = A.ascii;
  let lastC = -1, lastS = 0;
  for (let i = 0; i < G.n; i++) {
    let c = ch[i];
    if (c !== lastC) {
      lastC = c;
      if (CS) c = remap(c);
      if (c === 32 || c === 0) lastS = 0;
      else if (c < 128) { lastS = ascii[c]; if (lastS < 0) lastS = addGlyph(c); }
      else { lastS = A.map.get(c); if (lastS === undefined) lastS = addGlyph(c); }
    }
    out[i] = lastS;
  }
}

// ---- character sets: draw any scene with other characters of the same density --------

const CHARSETS = {
  ascii: " .'`^\",:;Il!i><~+_-?][}{1)(|/tfjrxnuvczXYUJCLQ0OZmwqpdbkhao*#MW&8%B@$",
  blocks: " ░▒▓█",
  braille: "⠀⠁⠃⠇⡇⡏⡟⡿⣿⠂⠆⠖⠶⠷⠿",
  katakana: " ･ｰｧｨｩｪｫｬｭｮｯｱｲｳｴｵｶｷｸｹｺｻｼｽｾｿﾀﾁﾂﾃﾄﾅﾆﾇﾈﾉﾊﾋﾌﾍﾎﾏﾐﾑﾒﾓﾔﾕﾖﾗﾘﾙﾚﾛﾜﾝ",
  binary: " 01",
  dots: " .·•●",
  lines: " ·-─=═┼╬█",
};
let CS = null; // the active set: { cps, dens } sorted by density, plus a cache
const densCache = new Map();
function density(code) { // share of the cell the glyph inks
  if (densCache.has(code)) return densCache.get(code);
  const c = density.c || (density.c = Object.assign(document.createElement("canvas"), { width: 24, height: 40 }).getContext("2d", { willReadFrequently: true }));
  c.fillStyle = "#000"; c.fillRect(0, 0, 24, 40);
  c.fillStyle = "#fff"; c.textAlign = "center"; c.textBaseline = "middle"; c.font = `32px ${A.font}`;
  c.fillText(String.fromCodePoint(code), 12, 21);
  const d = c.getImageData(0, 0, 24, 40).data;
  let sum = 0;
  for (let k = 0; k < d.length; k += 4) sum += d[k];
  const v = sum / (255 * 24 * 40);
  densCache.set(code, v);
  return v;
}
function setCharset(name) {
  const chars = CHARSETS[name];
  if (!chars) { CS = null; return; }
  const cps = [...new Set(Array.from(chars, (c) => c.codePointAt(0)))].map((c) => [c, c === 32 || c === 0x2800 ? 0 : density(c)]).sort((a, b) => a[1] - b[1]);
  const max = cps[cps.length - 1][1] || 1;
  CS = { cps: cps.map((x) => x[0]), dens: cps.map((x) => x[1] / max), ref: density(64) || 0.3, map: new Map() };
}
function remap(code) {
  if (code === 32 || code === 0) return code;
  let m = CS.map.get(code);
  if (m === undefined) {
    const v = Math.min(1, density(code) / CS.ref); // how dark this glyph is, '@' = 1
    let best = 0;
    for (let k = 1; k < CS.dens.length; k++) if (Math.abs(CS.dens[k] - v) < Math.abs(CS.dens[best] - v)) best = k;
    m = v > 0.02 && CS.cps[best] === 32 ? CS.cps[Math.min(1, CS.cps.length - 1)] : CS.cps[best];
    CS.map.set(code, m);
  }
  return m;
}

// ---- colour themes: tint any scene on the GPU -----------------------------------------

const THEMES = { // dark and bright ends of the tint
  phosphor: ["#03260f", "#b8ffcb"], amber: ["#2a1200", "#ffd27a"], ice: ["#061a2e", "#e0f6ff"],
  mono: ["#151515", "#ffffff"], synthwave: ["#2b1055", "#ff7ad9"], ocean: ["#021d2e", "#5ef2d6"], blood: ["#1e0000", "#ff5a4a"],
};
let theme = null; // [[r,g,b],[r,g,b]] 0..1, or null for the scene's own colours
const hex3 = (h) => { const v = parseColor(h, 0); return [((v >> 16) & 255) / 255, ((v >> 8) & 255) / 255, (v & 255) / 255]; };

// ---- per-scene settings ------------------------------------------------------------------

// applyParams sets the scene's settings (declared defaults, overridden by
// saved values) and the ones every scene takes: _theme, _tintA, _tintB, _charset.
function applyParams(values) {
  values = values || {};
  const out = {}, decl = (scene && scene.params) || {};
  for (const [k, d] of Object.entries(decl)) out[k] = d && "default" in d ? d.default : undefined;
  Object.assign(out, values);
  if (g) { g.params = out; g.paramsVersion++; if ((+values._cellMM || 0) !== (g.cellMM || 0)) setTimeout(() => window.snapmural.reload(), 0); } // a new character size needs a new grid
  const t = values._theme;
  theme = t === "custom" ? [hex3(values._tintA || "#0a3d2a"), hex3(values._tintB || "#c8ffe0")] : THEMES[t] ? THEMES[t].map(hex3) : null;
  const before = CS;
  setCharset(values._charset);
  if (before !== CS) glyphs = new Uint16Array(0); // map every cell again
  for (const v of views) { v.dirty = true; v.stale = true; }
  return out;
}

// ---- views: one WebGL canvas each ------------------------------------------------------
// The wallpaper has one per monitor, so only real screen area is drawn and
// composited, and a monitor hidden behind a window costs nothing. The
// preview has one for the whole desk.

const VS = `#version 300 es
in vec2 aPx; in vec2 aMM; uniform vec2 uWin; out vec2 vMM; out vec2 vPx;
void main(){ vMM = aMM; vPx = aPx; gl_Position = vec4(aPx.x / uWin.x * 2.0 - 1.0, 1.0 - aPx.y / uWin.y * 2.0, 0.0, 1.0); }`;
const FS = `#version 300 es
precision highp float; precision highp int; precision highp usampler2D;
in vec2 vMM; in vec2 vPx; out vec4 o;
uniform vec2 uOrigin, uCell, uT; uniform mat2 uA; uniform ivec2 uGrid; uniform vec3 uBack, uTintA, uTintB; uniform float uDim; uniform int uTheme;
uniform usampler2D uGlyph; uniform sampler2D uFg, uBg, uAtlas;
uniform vec2 uAtlasSize, uSlot; uniform float uPad; uniform int uPerRow;
uniform int uVid; uniform sampler2D uVideo; uniform vec2 uWorld, uVidAdj;
uniform int uOv, uOvPx; uniform vec4 uOvRect; uniform ivec2 uOvGrid; uniform usampler2D uOGlyph; uniform sampler2D uOFg, uOBg;
float glyph(int s, vec2 g, vec2 dx, vec2 dy) {
  vec2 inner = uSlot - 2.0 * uPad, k = inner / uAtlasSize;
  vec2 base = vec2(float(s % uPerRow), float(s / uPerRow)) * uSlot + uPad;
  return s == 0 ? 0.0 : textureGrad(uAtlas, (base + fract(g) * inner) / uAtlasSize, dx * k, dy * k).r;
}
// video enlarges with Catmull-Rom, which keeps edges crisp where plain filtering blurs them
// (five filtered reads; the corners hardly count)
vec3 video(vec2 q, vec2 dx, vec2 dy) {
  vec2 n = vec2(textureSize(uVideo, 0));
  if (max(length(dx * n), length(dy * n)) >= 1.0) return textureGrad(uVideo, q, dx, dy).rgb;
  vec2 p = q * n, c = floor(p - 0.5) + 0.5, f = p - c;
  vec2 w0 = f * (-0.5 + f * (1.0 - 0.5 * f)), w1 = 1.0 + f * f * (-2.5 + 1.5 * f), w2 = f * (0.5 + f * (2.0 - 1.5 * f)), w3 = f * f * (-0.5 + 0.5 * f);
  vec2 w = w1 + w2, a = (c - 1.0) / n, b = (c + w2 / w) / n, d = (c + 2.0) / n;
  vec4 k = vec4(w.x * w0.y, w0.x * w.y, w3.x * w.y, w.x * w3.y); float m = w.x * w.y;
  vec3 o = textureLod(uVideo, b, 0.0).rgb * m + textureLod(uVideo, vec2(b.x, a.y), 0.0).rgb * k.x + textureLod(uVideo, vec2(a.x, b.y), 0.0).rgb * k.y
    + textureLod(uVideo, vec2(d.x, b.y), 0.0).rgb * k.z + textureLod(uVideo, vec2(b.x, d.y), 0.0).rgb * k.w;
  return clamp(o / (m + k.x + k.y + k.z + k.w), 0.0, 1.0);
}
void main(){
  vec2 g = (uA * vMM + uT - uOrigin) / uCell; // desk mm -> the scene's canvas -> cells
  vec2 gx = dFdx(g), gy = dFdy(g);
  vec2 h = ((uOvPx == 1 ? vPx : vMM) - uOvRect.xy) / uOvRect.zw; // the overlay's cells: screen pixels on its monitor (square to the screen), desk mm in the editor
  vec2 hx = dFdx(h), hy = dFdy(h);
  ivec2 c = ivec2(floor(g));
  vec3 col = uBack;
  if (uVid == 1) { // a video fills the canvas
    vec2 q = (uA * vMM + uT) / uWorld;
    if (q.x >= 0.0 && q.y >= 0.0 && q.x <= 1.0 && q.y <= 1.0) {
      col = video(q, dFdx(q), dFdy(q));
      float l = dot(col, vec3(0.299, 0.587, 0.114));
      col = uTheme == 1 ? mix(uTintA, uTintB, l) : mix(vec3(l), col, uVidAdj.y);
      col = clamp(col * uVidAdj.x, 0.0, 1.0);
    }
  } else if (c.x >= 0 && c.y >= 0 && c.x < uGrid.x && c.y < uGrid.y) {
    int s = int(texelFetch(uGlyph, c, 0).r);
    vec4 fg = texelFetch(uFg, c, 0), bg = texelFetch(uBg, c, 0);
    vec3 ink = fg.bgr;
    if (uTheme == 1) ink = mix(uTintA, uTintB, clamp(dot(ink, vec3(0.299, 0.587, 0.114)) * 1.3, 0.0, 1.0));
    col = mix(bg.a > 0.5 ? bg.bgr : uBack, ink, glyph(s, g, gx, gy));
  }
  ivec2 hc = ivec2(floor(h));
  if (uOv == 1 && hc.x >= 0 && hc.y >= 0 && hc.x < uOvGrid.x && hc.y < uOvGrid.y) {
    vec4 ofg = texelFetch(uOFg, hc, 0), obg = texelFetch(uOBg, hc, 0);
    col = mix(col, obg.bgr, obg.a);
    col = mix(col, ofg.bgr, glyph(int(texelFetch(uOGlyph, hc, 0).r), h, hx, hy));
  }
  o = vec4(col * uDim, 1.0);
}`;

// makeView puts a canvas at x, y (window pixels), w x h, drawing meshes
// [{nx, ny, px, mm, dim}] whose px are relative to the canvas. i is the
// monitor it shows (-1 for the preview).
function makeView(x, y, w, h, meshes, i) {
  const dpr = devicePixelRatio || 1, cv = document.createElement("canvas");
  cv.width = Math.round(w); cv.height = Math.round(h);
  Object.assign(cv.style, { position: "absolute", left: x / dpr + "px", top: y / dpr + "px", width: w / dpr + "px", height: h / dpr + "px" });
  host.appendChild(cv);
  const gl = cv.getContext("webgl2", { antialias: false, alpha: false, depth: false, stencil: false, powerPreference: "low-power", preserveDrawingBuffer: SNAP });
  if (!gl) throw new Error("WebGL2 is not available");
  const sh = (type, src) => { const s = gl.createShader(type); gl.shaderSource(s, src); gl.compileShader(s); if (!gl.getShaderParameter(s, gl.COMPILE_STATUS)) throw new Error(gl.getShaderInfoLog(s)); return s; };
  const p = gl.createProgram();
  gl.attachShader(p, sh(gl.VERTEX_SHADER, VS)); gl.attachShader(p, sh(gl.FRAGMENT_SHADER, FS)); gl.linkProgram(p);
  if (!gl.getProgramParameter(p, gl.LINK_STATUS)) throw new Error(gl.getProgramInfoLog(p));
  const u = {}; for (const n of ["uWin", "uOrigin", "uCell", "uA", "uT", "uGrid", "uBack", "uTintA", "uTintB", "uTheme", "uDim", "uGlyph", "uFg", "uBg", "uAtlas", "uAtlasSize", "uSlot", "uPad", "uPerRow", "uOv", "uOvPx", "uOvRect", "uOvGrid", "uOGlyph", "uOFg", "uOBg", "uVid", "uVideo", "uWorld", "uVidAdj"]) u[n] = gl.getUniformLocation(p, n);
  const tex = (filter) => {
    const t = gl.createTexture(); gl.bindTexture(gl.TEXTURE_2D, t);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, filter); gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, filter === gl.NEAREST ? gl.NEAREST : gl.LINEAR);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE); gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
    return t;
  };
  const v = { cv, gl, p, u, w: cv.width, h: cv.height, i, tAtlas: tex(gl.LINEAR_MIPMAP_LINEAR), tGlyph: tex(gl.NEAREST), tFg: tex(gl.NEAREST), tBg: tex(gl.NEAREST), tOG: tex(gl.NEAREST), tOF: tex(gl.NEAREST), tOB: tex(gl.NEAREST), tVid: tex(gl.LINEAR), ovKey: "",
    atlasVersion: -1, stale: true, dirty: true, meshes: [] };
  gl.bindTexture(gl.TEXTURE_2D, v.tAtlas); gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAX_LEVEL, 2);
  for (const [t, f, ty, d] of [[v.tOG, gl.R16UI, gl.RED_INTEGER, new Uint16Array(1)], [v.tOF, gl.RGBA8, gl.RGBA, new Uint8Array(4)], [v.tOB, gl.RGBA8, gl.RGBA, new Uint8Array(4)], [v.tVid, gl.RGBA8, gl.RGBA, new Uint8Array(4)]]) { // complete until a scene adds an overlay
    gl.bindTexture(gl.TEXTURE_2D, t); gl.texImage2D(gl.TEXTURE_2D, 0, f, 1, 1, 0, ty, f === gl.R16UI ? gl.UNSIGNED_SHORT : gl.UNSIGNED_BYTE, d);
  }
  gl.pixelStorei(gl.UNPACK_ALIGNMENT, 1); // grid rows are any width
  setMeshes(v, meshes);
  return v;
}

// meshData: corner points as x, y (view pixels), x, y (desk mm), and the triangles between them.
function meshData(m) {
  const n = m.nx * m.ny, data = new Float32Array(n * 4), idx = [];
  for (let k = 0; k < n; k++) data.set([m.px[2 * k], m.px[2 * k + 1], m.mm[2 * k], m.mm[2 * k + 1]], 4 * k);
  for (let j = 0; j < m.ny - 1; j++) for (let q = 0; q < m.nx - 1; q++) { const a = j * m.nx + q; idx.push(a, a + 1, a + m.nx, a + 1, a + m.nx + 1, a + m.nx); }
  return { data, idx: new Uint16Array(idx) };
}

// setMeshes (re)loads a view's meshes [{nx, ny, px, mm, dim}].
function setMeshes(v, meshes) {
  const gl = v.gl, p = v.p;
  for (const m of v.meshes) { gl.deleteVertexArray(m.vao); gl.deleteBuffer(m.vb); gl.deleteBuffer(m.ib); }
  v.meshes = [];
  const aPx = gl.getAttribLocation(p, "aPx"), aMM = gl.getAttribLocation(p, "aMM");
  for (const m of meshes) {
    const { data, idx } = meshData(m);
    const vao = gl.createVertexArray(); gl.bindVertexArray(vao);
    const vb = gl.createBuffer(); gl.bindBuffer(gl.ARRAY_BUFFER, vb); gl.bufferData(gl.ARRAY_BUFFER, data, gl.STATIC_DRAW);
    const ib = gl.createBuffer(); gl.bindBuffer(gl.ELEMENT_ARRAY_BUFFER, ib); gl.bufferData(gl.ELEMENT_ARRAY_BUFFER, idx, gl.STATIC_DRAW);
    gl.enableVertexAttribArray(aPx); gl.vertexAttribPointer(aPx, 2, gl.FLOAT, false, 16, 0);
    gl.enableVertexAttribArray(aMM); gl.vertexAttribPointer(aMM, 2, gl.FLOAT, false, 16, 8);
    gl.bindVertexArray(null);
    v.meshes.push({ vao, vb, ib, count: idx.length, dim: m.dim || 1, i: m.i });
  }
  v.dirty = true;
}

// editorMeshes: the whole canvas dimmed, the monitors bright, placed by the
// editor's viewBox (desk mm) in this frame's pixels. The editor sends the shapes
// it outlines, so both always match, also while a monitor is being dragged.
function editorMeshes(v) {
  if (!EV.vb) return [];
  const { x, y, w, h } = EV.vb, k = Math.min(v.w / w, v.h / h), ox = (v.w - w * k) / 2, oy = (v.h - h * k) / 2;
  const px = (mm) => mm.map((val, j) => (j % 2 ? oy + (val - y) * k : ox + (val - x) * k));
  const world = [[0, 0], [FR.W, 0], [0, FR.H], [FR.W, FR.H]].flatMap(([a, b]) => FR.toDesk(a, b));
  return [{ nx: 2, ny: 2, px: px(world), mm: world, dim: 0.4 }, ...(EV.shapes || []).map((mm) => ({ nx: 2, ny: 2, px: px(mm), mm }))];
}

// The editor's pane changed size (its side panel was dragged): the scene keeps running.
function resizeEditor() {
  const v = views[0], w = Math.round(innerWidth * devicePixelRatio), h = Math.round(innerHeight * devicePixelRatio);
  if (!v || !g || !w || !h || (w === v.w && h === v.h)) return;
  v.cv.width = v.w = w; v.cv.height = v.h = h;
  v.cv.style.width = innerWidth + "px"; v.cv.style.height = innerHeight + "px";
  setMeshes(v, editorMeshes(v)); render(false); schedule();
}

function dropViews() {
  for (const v of views) {
    const x = v.gl.getExtension("WEBGL_lose_context"); if (x) x.loseContext(); v.cv.remove();
  }
  views = [];
}

function buildViews(desk) {
  dropViews();
  if (WORLD) { // the canvas, flat: corners mapped back to desk mm so the same shader draws it
    const w = 2048, h = Math.round((2048 * FR.H) / FR.W);
    const mm = [[0, 0], [FR.W, 0], [0, FR.H], [FR.W, FR.H]].flatMap(([x, y]) => FR.toDesk(x, y));
    views.push(makeView(0, 0, w, h, [{ nx: 2, ny: 2, px: [0, 0, w, 0, 0, h, w, h], mm }], -1));
    return;
  }
  if (EDITOR) {
    const v = makeView(0, 0, Math.round(innerWidth * devicePixelRatio), Math.round(innerHeight * devicePixelRatio), [], -1);
    views.push(v); setMeshes(v, editorMeshes(v));
    return;
  }
  if (PREVIEW) { // the whole desk, flat: dimmed behind, the monitors at full brightness
    const w = Math.round(innerWidth * devicePixelRatio), h = Math.round(innerHeight * devicePixelRatio);
    const [x, y, dw, dh] = desk.mm, k = Math.min(w / dw, h / dh), ox = (w - dw * k) / 2, oy = (h - dh * k) / 2;
    const flat = (mm) => mm.map((v, j) => (j % 2 ? oy + (v - y) * k : ox + (v - x) * k));
    const back = [x, y, x + dw, y, x, y + dh, x + dw, y + dh];
    views.push(makeView(0, 0, w, h, [{ nx: 2, ny: 2, px: flat(back), mm: back, dim: 0.28 }, ...desk.monitors.map((m) => ({ nx: m.nx, ny: m.ny, px: flat(m.mm), mm: m.mm }))], -1));
    return;
  }
  if (VID) { // one canvas for all monitors: copying the picture to the GPU is what a video costs, so do it once
    const v = makeView(0, 0, desk.window[2], desk.window[3], desk.monitors.map((m, i) => ({ nx: m.nx, ny: m.ny, px: m.px, mm: m.mm, i })), ALL);
    views.push(v); fitVideo(v);
    return;
  }
  desk.monitors.forEach((m, i) => {
    const x = m.screen[0] - desk.window[0], y = m.screen[1] - desk.window[1];
    views.push(makeView(x, y, m.screen[2], m.screen[3], [{ nx: m.nx, ny: m.ny, px: m.px.map((v, j) => v - (j % 2 ? y : x)), mm: m.mm }], i));
  });
}

// fitVideo puts a video's canvas around the monitors that can be seen, and no further.
function fitVideo(v) {
  const on = st.desk.monitors.filter((m, i) => live[i]), dpr = devicePixelRatio || 1;
  if (!on.length) return;
  const x0 = Math.min(...on.map((m) => m.screen[0])), y0 = Math.min(...on.map((m) => m.screen[1]));
  const w = Math.max(...on.map((m) => m.screen[0] + m.screen[2])) - x0, h = Math.max(...on.map((m) => m.screen[1] + m.screen[3])) - y0;
  v.ox = x0 - st.desk.window[0]; v.oy = y0 - st.desk.window[1];
  if (v.cv.width !== w || v.cv.height !== h) { v.cv.width = w; v.cv.height = h; }
  Object.assign(v.cv.style, { left: v.ox / dpr + "px", top: v.oy / dpr + "px", width: w / dpr + "px", height: h / dpr + "px" });
  v.dirty = true;
}

function sizeView(v, G) {
  const gl = v.gl;
  gl.bindTexture(gl.TEXTURE_2D, v.tGlyph); gl.texImage2D(gl.TEXTURE_2D, 0, gl.R16UI, G.cols, G.rows, 0, gl.RED_INTEGER, gl.UNSIGNED_SHORT, null);
  gl.bindTexture(gl.TEXTURE_2D, v.tFg); gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA8, G.cols, G.rows, 0, gl.RGBA, gl.UNSIGNED_BYTE, null);
  gl.bindTexture(gl.TEXTURE_2D, v.tBg); gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA8, G.cols, G.rows, 0, gl.RGBA, gl.UNSIGNED_BYTE, new Uint8Array(G.n * 4));
  v.stale = true; v.dirty = true;
}

function uploadView(v, G) {
  const gl = v.gl;
  if (VID) {
    if (VID.el.readyState >= 2) { gl.bindTexture(gl.TEXTURE_2D, v.tVid); gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, gl.RGBA, gl.UNSIGNED_BYTE, VID.el); }
    v.stale = false;
    return;
  }
  gl.bindTexture(gl.TEXTURE_2D, v.tGlyph); gl.texSubImage2D(gl.TEXTURE_2D, 0, 0, 0, G.cols, G.rows, gl.RED_INTEGER, gl.UNSIGNED_SHORT, glyphs);
  gl.bindTexture(gl.TEXTURE_2D, v.tFg); gl.texSubImage2D(gl.TEXTURE_2D, 0, 0, 0, G.cols, G.rows, gl.RGBA, gl.UNSIGNED_BYTE, new Uint8Array(G.fg.buffer));
  if (G.bgUsed) { gl.bindTexture(gl.TEXTURE_2D, v.tBg); gl.texSubImage2D(gl.TEXTURE_2D, 0, 0, 0, G.cols, G.rows, gl.RGBA, gl.UNSIGNED_BYTE, new Uint8Array(G.bg.buffer)); }
  const ov = WORLD ? null : G.ov;
  if (ov) {
    const k = ov.cols + "x" + ov.rows;
    if (v.ovKey !== k) { // (re)size the overlay's textures
      gl.bindTexture(gl.TEXTURE_2D, v.tOG); gl.texImage2D(gl.TEXTURE_2D, 0, gl.R16UI, ov.cols, ov.rows, 0, gl.RED_INTEGER, gl.UNSIGNED_SHORT, null);
      gl.bindTexture(gl.TEXTURE_2D, v.tOF); gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA8, ov.cols, ov.rows, 0, gl.RGBA, gl.UNSIGNED_BYTE, null);
      gl.bindTexture(gl.TEXTURE_2D, v.tOB); gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA8, ov.cols, ov.rows, 0, gl.RGBA, gl.UNSIGNED_BYTE, null);
      v.ovKey = k;
    }
    gl.bindTexture(gl.TEXTURE_2D, v.tOG); gl.texSubImage2D(gl.TEXTURE_2D, 0, 0, 0, ov.cols, ov.rows, gl.RED_INTEGER, gl.UNSIGNED_SHORT, ov.glyphs);
    gl.bindTexture(gl.TEXTURE_2D, v.tOF); gl.texSubImage2D(gl.TEXTURE_2D, 0, 0, 0, ov.cols, ov.rows, gl.RGBA, gl.UNSIGNED_BYTE, new Uint8Array(ov.fg.buffer));
    gl.bindTexture(gl.TEXTURE_2D, v.tOB); gl.texSubImage2D(gl.TEXTURE_2D, 0, 0, 0, ov.cols, ov.rows, gl.RGBA, gl.UNSIGNED_BYTE, new Uint8Array(ov.bg.buffer));
  }
  if (v.atlasVersion !== A.version) {
    gl.bindTexture(gl.TEXTURE_2D, v.tAtlas); gl.texImage2D(gl.TEXTURE_2D, 0, gl.R8, gl.RED, gl.UNSIGNED_BYTE, A.canvas);
    gl.generateMipmap(gl.TEXTURE_2D); v.atlasVersion = A.version;
  }
  v.stale = false;
}

function parseColor(c, dflt) {
  if (typeof c === "number") return c;
  const m = /^#?([0-9a-f]{6})$/i.exec(c || "");
  return m ? parseInt(m[1], 16) : dflt;
}

function drawView(v, G) {
  const gl = v.gl, u = v.u, back = parseColor(scene && scene.background, 0x05070a);
  if (v.i === ALL) gl.viewport(-v.ox, v.cv.height + v.oy - v.h, v.w, v.h); // the canvas is a part of the desktop
  else gl.viewport(0, 0, gl.drawingBufferWidth, gl.drawingBufferHeight);
  if (v.i < 0) { gl.clearColor(0, 0, 0, 1); gl.clear(gl.COLOR_BUFFER_BIT); } // a monitor's mesh covers its whole canvas
  gl.useProgram(v.p);
  gl.uniform2f(u.uWin, v.w, v.h); gl.uniform2f(u.uOrigin, G.x0, G.y0); gl.uniform2f(u.uCell, G.cw, G.ch);
  const A = FR.A; gl.uniformMatrix2fv(u.uA, false, [A[0], A[2], A[1], A[3]]); gl.uniform2f(u.uT, FR.T[0], FR.T[1]); // column-major
  gl.uniform2i(u.uGrid, G.cols, G.rows); gl.uniform3f(u.uBack, ((back >> 16) & 255) / 255, ((back >> 8) & 255) / 255, (back & 255) / 255);
  gl.uniform1i(u.uTheme, theme ? 1 : 0);
  if (theme) { gl.uniform3fv(u.uTintA, theme[0]); gl.uniform3fv(u.uTintB, theme[1]); }
  gl.uniform2f(u.uAtlasSize, AW, AH); gl.uniform2f(u.uSlot, SW, SH); gl.uniform1f(u.uPad, PAD); gl.uniform1i(u.uPerRow, PER_ROW);
  [v.tGlyph, v.tFg, v.tBg, v.tAtlas, v.tOG, v.tOF, v.tOB, v.tVid].forEach((t, k) => { gl.activeTexture(gl.TEXTURE0 + k); gl.bindTexture(gl.TEXTURE_2D, t); });
  gl.uniform1i(u.uGlyph, 0); gl.uniform1i(u.uFg, 1); gl.uniform1i(u.uBg, 2); gl.uniform1i(u.uAtlas, 3); gl.uniform1i(u.uOGlyph, 4); gl.uniform1i(u.uOFg, 5); gl.uniform1i(u.uOBg, 6);
  gl.uniform1i(u.uVideo, 7); gl.uniform1i(u.uVid, VID ? 1 : 0); gl.uniform2f(u.uWorld, FR.W, FR.H);
  if (VID) { const n = (x) => (x === undefined || !isFinite(+x) ? 1 : +x); gl.uniform2f(u.uVidAdj, n(G.params.brightness), n(G.params.saturation)); }
  const ov = WORLD ? null : G.ov, rect = ov && v.ovKey === ov.cols + "x" + ov.rows && (v.i >= 0 ? overlayPx(ov, v) : overlayRect(ov));
  gl.uniform1i(u.uOv, rect ? 1 : 0); gl.uniform1i(u.uOvPx, v.i >= 0 ? 1 : 0);
  if (rect) { gl.uniform4f(u.uOvRect, rect[0], rect[1], rect[2], rect[3]); gl.uniform2i(u.uOvGrid, ov.cols, ov.rows); }
  for (const m of v.meshes) { if (v.i === ALL && !live[m.i]) continue; gl.uniform1f(u.uDim, m.dim); gl.bindVertexArray(m.vao); gl.drawElements(gl.TRIANGLES, m.count, gl.UNSIGNED_SHORT, 0); }
  gl.bindVertexArray(null);
  v.dirty = false;
}

const ALL = -2; // the view with every monitor in it
const seen = (v) => (v.i === ALL ? live.some(Boolean) : v.i < 0 || live[v.i]); // not covered by a window
const anySeen = () => views.some(seen);

// render pushes the grid to every view that can be seen. Views behind
// windows are skipped entirely (no upload, no draw, nothing to composite)
// and catch up when they show again.
function render(changed) {
  if (changed || glyphs.length !== g.n) { mapGlyphs(g); for (const v of views) v.stale = true; }
  for (const v of views) {
    if (!seen(v)) continue;
    if (v.stale) { uploadView(v, g); v.dirty = true; }
    if (v.dirty) drawView(v, g);
  }
}

// ---- video wallpapers: a scene with video: "file" (in the scenes' media folder) ------------

let VID = null; // { el, last, asked, spare }
let dropVideo = null; // gives up on a video that is still opening

// openVideo turns a video scene into one that draws: the video element plays muted and in a
// loop, and each view copies its current picture to the GPU and shows it through its mesh.
function openVideo(sc) {
  const url = new URL("media/" + encodeURIComponent(sc.video), location.href).href, el = videoEl();
  const v = { el, url, last: -1 };
  const opened = new Promise((ok, bad) => {
    let secs = 0; // a hidden page (every screen covered) opens no video, so that time doesn't count
    const end = (f, x) => { clearInterval(t); dropVideo = null; f(x); };
    const no = (msg) => { end(bad, new Error(msg)); el.onerror = null; el.removeAttribute("src"); el.load(); };
    const t = setInterval(() => { if (!document.hidden && ++secs >= 15) no("the video took too long to open"); }, 1000);
    dropVideo = () => no("another wallpaper was chosen");
    el.onloadeddata = () => end(ok);
    el.onerror = () => no("this PC can't play this video. MP4 (H.264) and WebM always work");
  });
  if (!PREVIEW) ready(); // the window starts hidden, and a hidden page opens no video
  el.src = url;
  return opened.then(async () => {
    if (SNAP && el.duration > 2) await new Promise((ok) => { el.onseeked = ok; el.currentTime = Math.min(el.duration / 4, 20); setTimeout(ok, 3000); });
    VID = v;
    return Object.assign({}, sc, {
      cell: { h: 12 }, maxCells: 6000,
      draw(G) {
        const rate = Math.max(0.1, Math.min(4, +G.params.speed || 1));
        if (v.el.playbackRate !== rate) v.el.playbackRate = rate;
        if (v.el.currentTime === v.last) return false;
        v.last = v.el.currentTime;
        return true;
      },
    });
  });
}

function videoEl() {
  const el = document.createElement("video");
  el.muted = true; el.loop = true; el.playsInline = true; el.preload = "auto"; el.crossOrigin = "anonymous";
  return el;
}

function dropEl(el) { el.onended = el.onerror = null; el.pause(); el.removeAttribute("src"); el.load(); }

function closeVideo() {
  if (!VID) return;
  const v = VID; VID = null;
  clearTimeout(v.cue); dropEl(v.el); if (v.spare) dropEl(v.spare);
}

// loopVideo joins the end of a video to its start. A browser's own loop seeks back, which holds the
// last picture and then skips a few. So shortly before the end a second player opens the same file,
// waits on the first picture and takes over when the last one has been shown. If it isn't ready in time
// the browser's loop does it. mt is the time of the picture just shown.
const LOOP_AHEAD = 3; // seconds
function loopVideo(v, mt) {
  const el = v.el, rate = el.playbackRate, left = (el.duration - mt) / rate;
  if (SNAP || !isFinite(left) || el.duration < 2) return;
  if (!v.spare) {
    if (left > LOOP_AHEAD || left < 0.5) return;
    const s = v.spare = videoEl();
    s.onerror = () => { if (v.spare === s) { v.spare = null; dropEl(s); } };
    s.src = v.url;
    return;
  }
  if (v.cue || left > 0.3) { if (!v.cue && left > LOOP_AHEAD + 1) { dropEl(v.spare); v.spare = null; } return; } // missed it: the browser looped
  if (v.spare.readyState < 4) return;
  v.cue = setTimeout(() => {
    v.cue = 0;
    const s = v.spare;
    if (v !== VID || !s || el.paused) return; // held or covered just now: next time
    el.loop = false; s.playbackRate = rate;
    s.requestVideoFrameCallback((now, m) => { // its first picture is up
      if (v !== VID || v.spare !== s) return;
      v.el = s; v.spare = null; v.last = -1; dropEl(el);
      v.asked = false; frame(now); syncVideo(); loopVideo(v, m.mediaTime);
    });
    s.play().catch(() => { v.spare = null; dropEl(s); el.loop = true; el.play().catch(() => {}); });
  }, Math.max(0, left * 1000 - LOOP_LEAD));
}
const LOOP_LEAD = 25; // ms from play() to the first picture

// The video only runs while somebody can see it.
function syncVideo() {
  if (!VID) return;
  const go = !stopped && !PAUSED && !failed && anySeen() && (SNAP || !document.hidden);
  if (go && VID.el.paused) VID.el.play().catch(() => {});
  else if (!go && !VID.el.paused) VID.el.pause();
}

// ---- the sealed frame for imported scenes ----------------------------------------------------

function closeBox() { if (box) { box.el.remove(); box = null; } }

function openBox() {
  closeBox(); dropViews(); closeVideo(); g = null; scene = null; failed = null;
  const el = document.createElement("iframe");
  el.setAttribute("sandbox", "allow-scripts"); el.setAttribute("allow", "autoplay");
  Object.assign(el.style, { position: "fixed", inset: "0", width: "100%", height: "100%", border: "0" });
  el.src = st.box + location.search;
  box = { el, ready: false };
  host.appendChild(el);
}

const toBox = (m) => { if (box && box.ready) box.el.contentWindow.postMessage(m, "*"); };

// The settings an imported scene declares end up in the editor's controls: plain values only.
function cleanParams(decl) {
  const out = {}, val = (v) => (typeof v === "number" || typeof v === "boolean" ? v : v == null ? undefined : String(v).slice(0, 200));
  for (const [k, d] of Object.entries(decl && typeof decl === "object" ? decl : {}).slice(0, 60)) {
    if (!/^[A-Za-z0-9_]{1,40}$/.test(k) || !d || typeof d !== "object") continue;
    const o = { label: String(d.label || k).slice(0, 80), type: String(d.type || "").slice(0, 20), default: val(d.default) };
    for (const n of ["min", "max", "step"]) if (d[n] != null && isFinite(+d[n])) o[n] = +d[n];
    if (Array.isArray(d.options)) o.options = d.options.slice(0, 60).map(val);
    out[k] = o;
  }
  return out;
}

// What the frame may ask for: nothing but showing that it works, its settings for the editor,
// and handing over the snapshot this page asked for.
function fromBox(d) {
  if (d.type === "boxready") {
    box.ready = true;
    toBox({ type: "load", st, ev: EV, covered: coveredRects, paused: PAUSED });
  } else if (d.type === "report" && d.body) {
    const b = d.body, out = {};
    for (const k of ["cols", "rows", "glyphs", "fps", "ms", "line", "monitors", "visible", "views"]) if (isFinite(b[k])) out[k] = +b[k];
    if (b.error) out.error = String(b.error).slice(0, 300);
    if (b.loaded) out.loaded = true;
    report(out);
  } else if (d.type === "drawn") ready();
  else if (d.type === "scene") tell({ type: "scene", scene: st.scene, params: cleanParams(d.params), values: st.params || {}, cols: +d.cols, rows: +d.rows });
  else if (d.type === "error") tell({ type: "error", scene: st.scene, message: String(d.message).slice(0, 300), line: +d.line || 0 });
  else if (d.type === "thumb" && SNAP && !stopped) saveThumb(d.blob instanceof Blob ? d.blob : null);
}

function ready() {
  if (readySent) return;
  readySent = true;
  if (BOXED) tell({ type: "drawn" });
  else try { window.chrome.webview.postMessage("ready"); } catch (e) { /* preview */ }
}

// ---- loading and the frame loop ---------------------------------------------------

async function load() {
  busy = true;
  if (!BOXED) { // the sealed page gets st from the page around it
    const qs = Q.get("scene") ? "?scene=" + encodeURIComponent(Q.get("scene")) : "";
    st = await (await fetch("/api/live/runtime" + qs, { cache: "no-store" })).json();
    if (st.error) throw new Error(st.error);
    if (st.box) { openBox(); return; }
    closeBox();
  }
  failed = null; closeVideo();
  // connections the page's policy doesn't cover (the browser flag in the Go code is the second lock)
  if (BOXED) for (const k of ["RTCPeerConnection", "webkitRTCPeerConnection", "RTCDataChannel", "WebTransport"]) { try { delete window[k]; } catch (e) { /* not there */ } }
  let sc; // becomes the scene only once it is complete: nothing may draw half of it
  try {
    const mod = await import(`./scenes/${encodeURIComponent(st.scene)}.js?v=${st.version}`);
    sc = mod.default || mod;
    if (sc.video && typeof sc.draw !== "function") sc = await openVideo(sc);
    if (typeof sc.draw !== "function") throw new Error("the scene has no draw(g, t, dt) function");
  } catch (e) { sc = { draw() { return false; } }; failed = e; failed.line = await syntaxLine(st.scene, st.version); }
  if (again) return; // something else was chosen meanwhile: that is loaded next
  const font = st.font || sc.font || DEFAULT_FONT;
  try { await document.fonts.load(`48px ${font}`); } catch (e) { /* fall back */ }
  scene = sc;
  setFont(font);
  if (EDITOR && EV.frame) st.frame = EV.frame;
  if (EDITOR && EV.params) st.params = EV.params;
  FR = makeFrame(st.desk, st.frame);
  g = makeGrid(st.desk, scene, FR);
  applyParams(st.params);
  live = st.desk.monitors.map(() => true);
  buildViews(st.desk);
  for (const v of views) sizeView(v, g);
  applyCovered();
  setStep();
  if (!failed && scene.setup) { try { await scene.setup(g); } catch (e) { failed = e; } }
  if (EDITOR) tell({ type: "scene", scene: st.scene, params: (scene && scene.params) || {}, values: st.params || {}, cols: g.cols, rows: g.rows });
  if (failed) showError(failed);
  else report({ loaded: true, monitors: live.length, visible: live.filter(Boolean).length, views: views.length });
  // Draw the first frame now: the window stays hidden (and gets no animation
  // frames) until the page says it is ready.
  if (raf) { cancelAnimationFrame(raf); raf = 0; }
  if (timer) { clearTimeout(timer); timer = 0; }
  t0 = performance.now(); next = t0; busy = false;
  frame(t0, true);
  ready();
  if (SNAP) setTimeout(snapshot, 1500);
}

function setStep() { step = 1000 / Math.max(1, Math.min(60, st.fps || (VID && g.params.smooth ? 60 : scene.fps) || 30)); }

function snapshot() {
  views[0].cv.toBlob((b) => { if (BOXED) { stopped = true; syncVideo(); tell({ type: "thumb", blob: b }); } else saveThumb(b); }, "image/png");
}

function saveThumb(b) {
  const name = st.scene, ver = WORLD ? `${st.version}@${st.charMM || 0}` : st.version; // matches the server's worldVersion
  const done = (ok) => { stopped = true; syncVideo(); try { parent.postMessage({ snapshot: name, world: WORLD, ok }, location.origin); } catch (e) { /* not in a frame */ } };
  if (!b) return done(false);
  fetch(`/api/live/thumb?name=${encodeURIComponent(name)}&ver=${encodeURIComponent(ver)}${WORLD ? "&kind=world" : ""}`, { method: "POST", body: b })
    .then((r) => done(r.ok)).catch(() => done(false));
}

// errorLine finds the scene's line in an error's stack.
function errorLine(e) {
  if (e && e.line) return e.line;
  const m = new RegExp(`/scenes/${st.scene}\\.js[^:\\s]*:(\\d+):(\\d+)`).exec((e && e.stack) || "");
  return m ? +m[1] : 0;
}

// syntaxLine finds where a scene that doesn't even load breaks: a module
// script with a syntax error reports its line to window.onerror.
function syntaxLine(name, ver) {
  return new Promise((resolve) => {
    const el = document.createElement("script"), done = (n) => { removeEventListener("error", onErr); el.remove(); resolve(n); };
    const onErr = (ev) => { if (ev.filename && ev.filename.includes(`/scenes/${name}.js`)) { ev.preventDefault(); done(ev.lineno || 0); } };
    addEventListener("error", onErr);
    el.type = "module"; el.src = `./scenes/${encodeURIComponent(name)}.js?v=${ver}&check=${Date.now()}`;
    el.onload = () => done(0);
    document.head.appendChild(el);
    setTimeout(() => done(0), 3000);
  });
}

function tell(msg) { try { if (parent !== window) parent.postMessage(msg, BOXED ? "*" : location.origin); } catch (e) { /* no editor */ } }

function showError(e) {
  const msg = String((e && e.message) || e).slice(0, 300), line = errorLine(e);
  g.clear(32, 0xffffff);
  const m = g.main;
  g.text(m.c0 + 2, m.r0 + 2, `Scene "${st.scene}" failed${line ? " at line " + line : ""}:`, 0xff6b6b);
  msg.split("\n").forEach((l, k) => g.text(m.c0 + 2, m.r0 + 4 + k, l, 0xffd0d0));
  render(true);
  report({ error: msg, line });
  tell({ type: "error", scene: st.scene, message: msg, line });
}

// Frames are paced by a timer, then drawn in the next animation frame, so a
// 240 Hz monitor doesn't wake the page 240 times a second.
function schedule() {
  syncVideo();
  if (stopped || busy || PAUSED || timer || raf || !anySeen()) return;
  if (VID && !SNAP && VID.el.requestVideoFrameCallback) { // once per picture of the video, no more
    if (VID.asked) return;
    const v = VID; v.asked = true;
    const el = v.el;
    el.requestVideoFrameCallback((now, m) => { if (v !== VID || el !== v.el) return; v.asked = false; frame(now); loopVideo(v, m.mediaTime); });
    return;
  }
  if (SNAP) { timer = setTimeout(() => { timer = 0; frame(performance.now()); }, Math.max(0, next - performance.now())); return; } // hidden frames get no rAF
  timer = setTimeout(() => { timer = 0; raf = requestAnimationFrame(frame); }, Math.max(0, next - performance.now() - 3));
}

function frame(now, first) {
  raf = 0;
  if (busy) return;
  if (!first && (PAUSED || !anySeen())) return; // every monitor covered: stop until one shows again
  // a video's pictures come unevenly: skip only what is over the limit
  if (!first && now < next - (VID ? step * 0.4 : 1.5)) { schedule(); return; }
  next = Math.max(next + step, now + step * 0.5);
  const w0 = performance.now();
  let changed = false;
  if (!failed) {
    g.dt = step / 1000; g.frameNo++;
    try { changed = scene.draw(g, ((PAUSED ? pausedAt : now) - t0) / 1000, step / 1000) !== false; }
    catch (e) { failed = e; showError(e); }
  }
  render(changed);
  stats.frames++; stats.ms += performance.now() - w0;
  schedule();
}

function report(extra) {
  if (PREVIEW) return;
  const body = Object.assign({ scene: st && st.scene, cols: g && g.cols, rows: g && g.rows, glyphs: A.next - 1 }, extra);
  if (BOXED) { tell({ type: "report", body }); return; }
  fetch("/api/live/report", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) }).catch(() => {});
}
setInterval(() => {
  if (!st || (!stats.frames && !failed)) return;
  report(Object.assign({ fps: +(stats.frames / 10).toFixed(1), ms: stats.frames ? +(stats.ms / stats.frames).toFixed(2) : 0 }, VID ? { video: VID.el.paused ? "paused" : +VID.el.currentTime.toFixed(1) } : {}));
  stats = { frames: 0, ms: 0 };
}, 10000);

function applyCovered() {
  if (!st) return;
  live = st.desk.monitors.map((m) => !coveredRects.some((c) => Math.abs(c[0] - m.screen[0]) < 4 && Math.abs(c[1] - m.screen[1]) < 4 && Math.abs(c[2] - m.screen[2]) < 8));
  for (const v of views) { v.dirty = true; if (v.i === ALL) fitVideo(v); }
  if (g) render(false);
  schedule();
}

// called by Snapmural's window
window.snapmural = {
  reload() {
    if (loading) { again = true; if (dropVideo) dropVideo(); return; }
    loading = load().catch((e) => { console.error(e); report({ error: String(e) }); }).finally(() => { loading = null; busy = false; if (again) { again = false; window.snapmural.reload(); } else if (g) schedule(); });
  },
  covered(rects) { coveredRects = rects || []; if (box) return toBox({ type: "covered", rects: coveredRects }); applyCovered(); },
  // the pause rules (battery, chosen apps): hold the last frame, then go on where it stopped
  pause(on) {
    if (box) { PAUSED = !!on; return toBox({ type: "pause", on: PAUSED }); }
    if (PAUSED === !!on) return;
    PAUSED = !!on;
    if (PAUSED) pausedAt = performance.now(); else { t0 += performance.now() - pausedAt; next = performance.now(); }
    schedule();
  },
  // framing changed (dragged in the editor, or saved): no reload, the scene keeps running
  setFrame(m) {
    if (box) { if (!m.scene || m.scene === st.scene) st.frame = m.frame; return toBox({ type: "frame", m }); }
    if (!st || !g || (m.scene && m.scene !== st.scene)) return;
    st.frame = m.frame; FR = makeFrame(st.desk, m.frame); placeMonitors(g, st.desk, FR);
    if (EDITOR) for (const v of views) setMeshes(v, editorMeshes(v));
    for (const v of views) v.dirty = true;
    render(false); schedule();
  },
  setParams(m) {
    if (box) { if (!m.scene || m.scene === st.scene) st.params = m.params; return toBox({ type: "params", params: m.params, m }); }
    if (!st || !g || (m.scene && m.scene !== st.scene)) return;
    st.params = m.params;
    if (busy) return; // the scene being loaded starts with these
    applyParams(m.params);
    if (!failed && scene.paramsChanged) { try { scene.paramsChanged(g); } catch (e) { failed = e; showError(e); } }
    setStep();
    if (PAUSED) frame(performance.now(), true); // show the change on the frozen picture
    else render(true);
    schedule();
  },
};
// the layout editor drives the editor mode: its view, the framing being dragged, settings
addEventListener("message", (e) => {
  const d = e.data;
  if (!d) return;
  if (box && e.source === box.el.contentWindow) { fromBox(d); return; }
  if (e.source !== parent) return;
  if (BOXED) { // orders from the page around this one
    if (d.type === "load") {
      st = d.st; if (d.ev) EV = d.ev; coveredRects = d.covered || [];
      if (d.paused) { PAUSED = true; pausedAt = performance.now(); }
      return window.snapmural.reload();
    }
    if (d.type === "covered") return window.snapmural.covered(d.rects);
    if (d.type === "pause") return window.snapmural.pause(d.on);
    if (d.type === "frame") return window.snapmural.setFrame(d.m);
    if (d.type === "params" && d.m) return window.snapmural.setParams(d.m);
  } else if (e.origin !== location.origin) return;
  if (!EDITOR) return;
  if (box && (d.type === "view" || d.type === "params")) toBox(d);
  if (d.type === "view") {
    EV.vb = d.vb; EV.shapes = d.shapes;
    if (d.frame) { EV.frame = d.frame; if (st && !box) window.snapmural.setFrame({ frame: d.frame }); }
    for (const v of views) setMeshes(v, editorMeshes(v));
    if (g) { render(false); schedule(); }
  } else if (d.type === "params") {
    EV.params = d.params;
    if (!box) window.snapmural.setParams({ params: d.params });
  }
});
document.addEventListener("visibilitychange", () => { for (const v of views) v.dirty = true; schedule(); });
if (EDITOR) addEventListener("resize", resizeEditor);
else if (PREVIEW && !BOXED) addEventListener("resize", () => window.snapmural.reload());
if (BOXED) tell({ type: "boxready" });
else {
  if (EDITOR) tell({ type: "hello" });
  window.snapmural.reload();
}

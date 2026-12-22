"use strict";
// Spanwall UI. Plain JS, no build step. Talks to the background app's API.
// Layout units are mm on the desk: x grows right, y grows down, and each
// position is the top-left corner of a monitor's visible area.

const $ = (s, r = document) => r.querySelector(s);
const $$ = (s, r = document) => [...r.querySelectorAll(s)];
// put sets an element's content only when it differs: replacing a button while it is being pressed loses the click.
const put = (el, html) => { if (el._html !== html) { el._html = html; el.innerHTML = html; } };
const NS = "http://www.w3.org/2000/svg";

const S = {
  status: null,
  displays: [],          // from /api/displays
  view: "",              // layout shown in the editor
  saved: {},             // id -> {xMM, yMM} as stored
  cur: {},               // id -> {xMM, yMM} being edited
  sel: null,
  img: null,             // wallpaper drawn in the editor (path); null = last applied
  calibrating: false,
  dragging: null,
  guides: [],
  vb: null,              // current viewBox {x, y, w, h}
  frame: null,           // framing being edited (the active view's), see act()
  frames: {},            // key -> {img, ids, w, h, zoom, dx, dy, flipX, flipY}; key = image, or image|group IDs
  framesSaved: {},       // key -> {zoom, dx, dy, flipX, flipY} as stored
  framesLoading: {},
  activeKey: "",
  edit: null,            // what the editor lets you change: null (locked), "image" or "monitors"; see setEdit
  moveImg: false,        // S.edit === "image"
  undo: [], undoKind: "", undoAt: 0,
  imgDrag: null,
  imgResize: null,
  lib: [],
  folders: [],           // [{name, count, builtin}]
  libTab: "all",         // all, fav, ban, or a folder name
};

// ---- API ------------------------------------------------------------------------
async function api(path, body) {
  const opt = body === undefined ? {} : { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) };
  const r = await fetch(path, opt);
  const t = await r.text();
  let j = null;
  try { j = t ? JSON.parse(t) : null; } catch { /* not json */ }
  if (!r.ok) throw new Error((j && j.error) || t || r.statusText);
  return j;
}

let toastTimer;
// toast shows a message; action {label, run} adds a button to it, such as Undo.
function toast(msg, err = false, action = null) {
  const t = $("#toast");
  t.textContent = msg;
  if (action) {
    const b = document.createElement("button");
    b.textContent = action.label;
    b.addEventListener("click", () => { t.classList.add("hidden"); action.run(); });
    t.append(b);
  }
  t.className = "toast" + (err ? " err" : "");
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => t.classList.add("hidden"), err ? 7000 : action ? 6000 : 3000);
}
const fail = (e) => toast(e.message || String(e), true);

// ---- loading --------------------------------------------------------------------
async function loadStatus() {
  S.status = await api("/api/status");
  const st = S.status;
  $("#status").innerHTML = `<b>${st.monitors}</b> monitors · layout <b>${esc(st.activeLayout)}</b> · desktops <b>${esc(st.desktopMode)}</b>` +
    (st.overlay ? ` · <b style="color:var(--accent2)">${{ calibrate: "calibrating", identify: "identifying", photo: "dots up", check: "checking" }[st.overlay] || st.overlay}</b>` : "");
  $("#btnIdentify").classList.toggle("on", st.overlay === "identify");
  $("#btnIdentify").textContent = st.overlay === "identify" ? "Hide numbers" : "Show numbers";
  S.calibrating = st.overlay === "calibrate" && Date.now() - (S.calStopped || 0) > 1500; // an answer from before it stopped may still come in
  if (S.calibrating && S.edit !== "monitors" && S.vb) setEdit("monitors"); // the page was reloaded, or Claude started it
  showSlideshow();
  renderPhoto();
}

async function loadLayout(keepEdits = false) {
  S.displays = await api("/api/displays");
  if (!S.view) S.view = S.status.activeLayout;
  const lay = await api("/api/layout?name=" + encodeURIComponent(S.view));
  const sel = $("#layoutSelect");
  const names = [...new Set([...lay.saved, S.view])];
  sel.innerHTML = names.map((n) => `<option ${n === S.view ? "selected" : ""}>${esc(n)}</option>`).join("");
  const saved = {};
  let right = 0;
  for (const m of lay.monitors) if (m.placed) right = Math.max(right, m.xMM + m.widthMM);
  for (const m of lay.monitors) {
    if (m.placed) saved[m.id] = { xMM: m.xMM, yMM: m.yMM, scale: m.scale || 1, quad: m.quad || null, mesh: m.mesh || null, meshNX: m.meshNX, meshNY: m.meshNY, qb: m.quad ? { xMM: m.xMM, yMM: m.yMM, scale: m.scale || 1 } : null };
    else { saved[m.id] = { xMM: right + 40, yMM: 0, scale: 1, unplaced: true }; right += m.widthMM + 40; }
  }
  S.saved = saved;
  if (!keepEdits || !Object.keys(S.cur).length || !isDirty()) S.cur = clone(saved);
  if (!S.displays.find((d) => d.id === S.sel)) S.sel = null;
  fit();
  render();
}

// ---- geometry helpers -----------------------------------------------------------
const clone = (o) => JSON.parse(JSON.stringify(o));
const esc = (s) => String(s ?? "").replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
const r1 = (v) => Math.round(v * 10) / 10;
const disp = (id) => S.displays.find((d) => d.id === id);
const sc = (id) => (S.cur[id] && S.cur[id].scale) || 1;
const W = (d) => d.widthMM * sc(d.id);   // apparent size (photo calibration may scale it)
const Hh = (d) => d.heightMM * sc(d.id);

function isDirty() {
  return frameDirty() || monitorsDirty();
}

function monitorsDirty() {
  if (!Object.keys(S.cur).length) return false;
  for (const d of S.displays) {
    const a = S.cur[d.id], b = S.saved[d.id];
    if (!a || !b || b.unplaced || !!a.resetShape !== !!b.resetShape || Math.abs(a.xMM - b.xMM) > 0.05 || Math.abs(a.yMM - b.yMM) > 0.05 || Math.abs((a.scale || 1) - (b.scale || 1)) > 1e-4) return true;
  }
  return false;
}

// The editable part of a frame, and whether two of them differ.
const frameVals = (f) => ({ zoom: f.zoom, dx: f.dx, dy: f.dy, flipX: !!f.flipX, flipY: !!f.flipY, rotate: f.rotate || 0 });
const frameDiff = (f, g) => Math.abs(f.zoom - g.zoom) > 1e-4 || Math.abs(f.dx - g.dx) > 1e-4 || Math.abs(f.dy - g.dy) > 1e-4 || !!f.flipX !== !!g.flipX || !!f.flipY !== !!g.flipY ||
  Math.abs((f.rotate || 0) - (g.rotate || 0)) > 1e-3;

function frameDirty() {
  return Object.keys(S.frames).some((k) => S.framesSaved[k] && frameDiff(S.frames[k], S.framesSaved[k]));
}

// What the editor shows behind the monitors: one view for a spanned image,
// or one per span group when the last wallpaper was applied as groups.
function views() {
  if (LV.on) return liveViews();
  const img = $("#chkWallpaper").checked && wallpaperPath();
  if (!img) return [];
  const la = S.status && S.status.lastApplied;
  if (!S.img && la && la.mode === "groups" && S.status.groups && la.images && la.images.length) {
    return S.status.groups.map((g, gi) => {
      const ids = g.map((n) => S.displays[n - 1]).filter(Boolean).map((d) => d.id);
      const im = la.images[Math.min(gi, la.images.length - 1)];
      return { key: im + "|" + ids.join(","), img: im, ids, b: bboxOf(ids) };
    });
  }
  return [{ key: img, img, ids: null, b: bbox() }];
}

// The view being moved (the last one clicked), with S.frame set to its frame.
function act() {
  const vs = views();
  const v = vs.find((x) => x.key === S.activeKey) || vs[0];
  S.activeKey = v ? v.key : "";
  S.frame = v ? S.frames[v.key] || null : null;
  return v;
}
const activeB = () => { const v = act(); return v ? v.b : bbox(); };

async function loadFrame(v) {
  if (v.live) return liveLoadFrame(v);
  if (S.framesLoading[v.key]) return;
  S.framesLoading[v.key] = true;
  try {
    const q = "image=" + encodeURIComponent(v.img) + (v.ids ? "&group=" + encodeURIComponent(v.ids.join(",")) : "");
    const r = await api("/api/framing?" + q);
    S.frames[v.key] = { img: v.img, ids: v.ids, w: r.width, h: r.height, zoom: r.frame.zoom || 1, dx: r.frame.dx || 0, dy: r.frame.dy || 0, flipX: !!r.frame.flipX, flipY: !!r.frame.flipY, rotate: r.frame.rotate || 0 };
    S.framesSaved[v.key] = frameVals(S.frames[v.key]);
  } catch (e) { /* drawn with the default fill */ }
  render();
}

// turnPt turns (x, y) clockwise by deg degrees about (cx, cy).
function turnPt(x, y, cx, cy, deg) {
  if (!deg) return [x, y];
  const a = deg * Math.PI / 180, c = Math.cos(a), s = Math.sin(a), dx = x - cx, dy = y - cy;
  return [cx + c * dx - s * dy, cy + s * dx + c * dy];
}
const normDeg = (d) => { d = ((d % 360) + 360) % 360; return d > 180 ? d - 360 : d; };
function setRotate(deg) {
  act();
  if (!S.frame) return;
  S.frame.rotate = Math.round(normDeg(deg) * 10) / 10;
  render();
}

// Where an image sits (mm), exactly as the renderer places it: cover the
// bounding box b, then zoom and move.
function imgRect(b, f = S.frame) {
  const m = Math.max(b.w / f.w, b.h / f.h) * f.zoom;
  const w = f.w * m, h = f.h * m;
  return { x: b.x0 + b.w / 2 - w / 2 + f.dx * w, y: b.y0 + b.h / 2 - h / 2 + f.dy * h, w, h, base: m / f.zoom };
}

function bboxOf(ids) {
  let x0 = Infinity, y0 = Infinity, x1 = -Infinity, y1 = -Infinity;
  for (const d of S.displays) {
    const p = S.cur[d.id];
    if (!p || (ids && !ids.includes(d.id))) continue;
    x0 = Math.min(x0, p.xMM); y0 = Math.min(y0, p.yMM);
    x1 = Math.max(x1, p.xMM + W(d)); y1 = Math.max(y1, p.yMM + Hh(d));
  }
  return { x0, y0, x1, y1, w: x1 - x0, h: y1 - y0 };
}

function bbox() { return bboxOf(null); }

function fit() {
  let b = bbox();
  if (!isFinite(b.w)) return;
  if (LV.on) b = liveFitBox(b); // show the scene's whole canvas
  const wrap = $("#canvasWrap");
  const aspect = wrap.clientWidth > 0 && wrap.clientHeight > 0 ? wrap.clientWidth / wrap.clientHeight : 1.6;
  const m = Math.max(b.w, b.h) * 0.08 + 10; // room for the turn handles
  let w = b.w + 2 * m, h = b.h + 2 * m;
  if (w / h < aspect) w = h * aspect; else h = w / aspect;
  S.vb = { x: b.x0 + b.w / 2 - w / 2, y: b.y0 + b.h / 2 - h / 2, w, h };
}

// ---- canvas ---------------------------------------------------------------------
function wallpaperPath() {
  if (S.img) return S.img;
  const la = S.status && S.status.lastApplied;
  return la && (la.mode === "span" || la.mode === "groups") && la.images && la.images[0];
}

function render() {
  const svg = $("#canvas");
  if (!S.vb) return;
  const { x, y, w, h } = S.vb;
  svg.setAttribute("viewBox", `${x} ${y} ${w} ${h}`);
  const b = bbox();
  const img = LV.on || ($("#chkWallpaper").checked && wallpaperPath());
  let out = `<defs><pattern id="g100" width="100" height="100" patternUnits="userSpaceOnUse"><path d="M100 0H0V100" fill="none" class="gridline"/></pattern>`;
  out += `<clipPath id="mons">`;
  for (const d of S.displays) {
    const p = S.cur[d.id]; if (!p) continue;
    const q = viewQuad(p);
    out += q ? `<polygon points="${quadPts(q)}"/>` : `<rect x="${p.xMM}" y="${p.yMM}" width="${W(d)}" height="${Hh(d)}"/>`;
  }
  out += `</clipPath></defs>`;
  if (!LV.on) out += `<rect x="${x}" y="${y}" width="${w}" height="${h}" fill="url(#g100)"/>`; // live: the scene runs behind, in #liveBg
  if (img && isFinite(b.w)) {
    act();
    views().forEach((v, vi) => {
      const href = v.live ? liveHref(v) : "/api/thumb?w=1800&image=" + encodeURIComponent(v.img);
      // Clip to this view's monitors.
      out += `<clipPath id="mv${vi}">`;
      for (const d of S.displays) {
        const p = S.cur[d.id];
        if (!p || (v.ids && !v.ids.includes(d.id))) continue;
        const q = viewQuad(p);
        out += q ? `<polygon points="${quadPts(q)}"/>` : `<rect x="${p.xMM}" y="${p.yMM}" width="${W(d)}" height="${Hh(d)}"/>`;
      }
      out += `</clipPath>`;
      const f = S.frames[v.key];
      if (!f) {
        loadFrame(v);
        if (v.live) return;
        out += `<image href="${href}" x="${v.b.x0}" y="${v.b.y0}" width="${v.b.w}" height="${v.b.h}" preserveAspectRatio="xMidYMid slice" opacity="0.16"/>`;
        out += `<image href="${href}" x="${v.b.x0}" y="${v.b.y0}" width="${v.b.w}" height="${v.b.h}" preserveAspectRatio="xMidYMid slice" clip-path="url(#mv${vi})"/>`;
        return;
      }
      const r = imgRect(v.b, f);
      const active = v.key === S.activeKey;
      // Flips mirror the image in place, then it turns about its own centre.
      const cx = r.x + r.w / 2, cy = r.y + r.h / 2, rot = f.rotate || 0;
      const tf = f.flipX || f.flipY || rot ? ` transform="translate(${cx} ${cy}) rotate(${rot}) scale(${f.flipX ? -1 : 1} ${f.flipY ? -1 : 1}) translate(${-cx} ${-cy})"` : "";
      const a = `href="${href}" x="${r.x}" y="${r.y}" width="${r.w}" height="${r.h}" preserveAspectRatio="none"${tf}`;
      if (!v.live) {
        out += `<image ${a} opacity="${S.moveImg && active ? 0.4 : 0.16}"/>`;
        out += `<g clip-path="url(#mv${vi})"><image ${a}/></g>`;
      }
      if (S.moveImg && active) {
        // Outline and handles turn with the image.
        const turn = (x, y) => turnPt(x, y, cx, cy, rot);
        const corners = [["nw", r.x, r.y], ["ne", r.x + r.w, r.y], ["se", r.x + r.w, r.y + r.h], ["sw", r.x, r.y + r.h]].map(([c, x, y]) => [c, ...turn(x, y)]);
        out += `<polygon class="imgframe" points="${corners.map((c) => c[1] + "," + c[2]).join(" ")}"/>`;
        // Corner handles: drag to resize.
        const hs = S.vb.w / 70;
        corners.forEach(([c, x, y]) => {
          out += `<rect class="imghandle ${c}" data-corner="${c}" x="${x - hs / 2}" y="${y - hs / 2}" width="${hs}" height="${hs}"/>`;
        });
        // Curved arrows just outside the left and right edges: drag to rotate.
        // Drawn in screen pixels, so they stay slim at any zoom and window size.
        const cv = $("#canvas"), px = Math.max(S.vb.w / (cv.clientWidth || 1), S.vb.h / (cv.clientHeight || 1));
        const R = 46, A = 0.6, HL = 0.36, HW = 7.5; // arc radius, half angle to the heads, head length (radians), half width
        [[-1, r.x - 30 * px], [1, r.x + r.w + 30 * px]].forEach(([side, x]) => {
          const [hx, hy] = turn(x, cy);
          const at = (q, rad = R) => `${(side * (rad * Math.cos(q) - R)).toFixed(2)} ${(rad * Math.sin(q)).toFixed(2)}`;
          const head = (e) => `M ${at(e * (A + HL))} L ${at(e * A, R + HW)} Q ${at(e * (A + HL * 0.3))} ${at(e * A, R - HW)} Z`;
          const arc = `M ${at(-A - HL * 0.3)} A ${R} ${R} 0 0 ${side > 0 ? 1 : 0} ${at(A + HL * 0.3)}`, heads = head(-1) + " " + head(1);
          out += `<g class="rotarrow${S.imgRotate ? " on" : ""}" data-rot="1" transform="translate(${hx} ${hy}) rotate(${rot}) scale(${px})">` +
            `<title>Drag to turn (Shift: 15° steps)</title><rect class="rothit" x="-26" y="-50" width="52" height="100" rx="20"/>` +
            `<path class="edge" d="${arc} ${heads}"/><path class="arc" d="${arc}"/><path class="heads" d="${heads}"/></g>`;
        });
      }
    });
  }
  const fs = S.vb.w / 70; // label size in mm, so labels stay readable at any zoom
  S.displays.forEach((d, i) => {
    const p = S.cur[d.id];
    if (!p) return;
    const cls = "mon" + (S.sel === d.id ? " selected" : "") + (S.dragging && S.dragging.id === d.id ? " dragging" : "");
    out += `<g class="${cls}" data-id="${esc(d.id)}" transform="translate(${p.xMM} ${p.yMM})">`;
    const q = viewQuad(p);
    if (q) {
      // Photo-measured shape inside its bounding box (which is what you drag).
      if (S.edit === "monitors") out += `<rect class="frame bbox" width="${W(d)}" height="${Hh(d)}" rx="3"/>`;
      out += `<polygon class="quad" transform="translate(${-p.xMM} ${-p.yMM})" points="${quadPts(q)}"/>`;
    } else out += `<rect class="frame" width="${W(d)}" height="${Hh(d)}" rx="3"/>`;
    out += `<text x="${fs * 0.6}" y="${fs * 1.6}" font-size="${fs * 1.3}" font-weight="700">${i + 1}</text>`;
    out += `<text x="${fs * 0.6 + fs * 1.2}" y="${fs * 1.5}" font-size="${fs * 0.85}" font-weight="600">${esc(d.name)}</text>`;
    if (S.edit === "monitors") out += `<text class="sub" x="${fs * 0.6}" y="${Hh(d) - fs * 0.6}" font-size="${fs * 0.7}">${r1(p.xMM)}, ${r1(p.yMM)} mm${(p.scale || 1) !== 1 ? " · ×" + (p.scale).toFixed(3) : ""}${p.unplaced ? " · not placed yet" : ""}</text>`;
    out += `</g>`;
  });
  for (const g of S.guides) {
    out += g.axis === "x" ? `<line class="guide" x1="${g.v}" x2="${g.v}" y1="${y}" y2="${y + h}"/>` : `<line class="guide" y1="${g.v}" y2="${g.v}" x1="${x}" x2="${x + w}"/>`;
  }
  svg.innerHTML = out;
  showBars();
  renderSide();
  if (LV.on) liveAfterRender();
}

function svgPoint(evt) {
  const svg = $("#canvas");
  const pt = svg.createSVGPoint();
  pt.x = evt.clientX; pt.y = evt.clientY;
  return pt.matrixTransform(svg.getScreenCTM().inverse());
}

// Snap the dragged monitor's edges and centre to other monitors' edges and
// centres, within ~10 screen pixels.
function snap(id, x, y, noSnap) {
  S.guides = [];
  if (noSnap || !$("#chkSnap").checked) return { x, y };
  const d = disp(id);
  const thr = (10 * S.vb.w) / $("#canvas").clientWidth;
  let bx = null, by = null;
  for (const o of S.displays) {
    if (o.id === id) continue;
    const p = S.cur[o.id];
    for (const mo of [0, W(d) / 2, W(d)]) for (const t of [p.xMM, p.xMM + W(o) / 2, p.xMM + W(o)]) {
      const dist = Math.abs(x + mo - t);
      if (dist < thr && (!bx || dist < bx.dist)) bx = { dist, x: t - mo, v: t };
    }
    for (const mo of [0, Hh(d) / 2, Hh(d)]) for (const t of [p.yMM, p.yMM + Hh(o) / 2, p.yMM + Hh(o)]) {
      const dist = Math.abs(y + mo - t);
      if (dist < thr && (!by || dist < by.dist)) by = { dist, y: t - mo, v: t };
    }
  }
  if (bx) { x = bx.x; S.guides.push({ axis: "x", v: bx.v }); }
  if (by) { y = by.y; S.guides.push({ axis: "y", v: by.v }); }
  return { x, y };
}

function initCanvas() {
  const svg = $("#canvas");
  svg.addEventListener("pointerdown", (e) => {
    if (S.moveImg && !(e.target.dataset && e.target.dataset.corner) && !e.target.closest("[data-rot]")) {
      // Pick the group under the pointer (span groups).
      const p0 = svgPoint(e), vs = views();
      const v = vs.find((x) => p0.x >= x.b.x0 && p0.x <= x.b.x1 && p0.y >= x.b.y0 && p0.y <= x.b.y1);
      if (v && v.key !== S.activeKey) { S.activeKey = v.key; }
    }
    act();
    if (!S.edit) { // locked: a click picks a monitor to look at, a drag does nothing
      const g = e.target.closest(".mon");
      S.lockDrag = { x: e.clientX, y: e.clientY };
      S.sel = g && !LV.on ? g.dataset.id : null; $("#side").dataset.for = ""; render();
      return;
    }
    if (S.moveImg) editMark();
    if (S.moveImg && S.frame && e.target.closest("[data-rot]")) {
      const r = imgRect(activeB()), p = svgPoint(e);
      const cx = r.x + r.w / 2, cy = r.y + r.h / 2;
      S.imgRotate = { cx, cy, a0: Math.atan2(p.y - cy, p.x - cx), rot0: S.frame.rotate || 0 };
      svg.setPointerCapture(e.pointerId);
      return;
    }
    if (S.moveImg && S.frame && e.target.dataset && e.target.dataset.corner && S.frame.rotate) {
      // Turned image: resize about its centre.
      const r = imgRect(activeB()), p = svgPoint(e);
      const cx = r.x + r.w / 2, cy = r.y + r.h / 2;
      S.imgResize = { centre: true, cx, cy, d0: Math.hypot(p.x - cx, p.y - cy), z0: S.frame.zoom, r };
      svg.setPointerCapture(e.pointerId);
      return;
    }
    if (S.moveImg && S.frame && e.target.dataset && e.target.dataset.corner) {
      const r = imgRect(activeB()), c = e.target.dataset.corner;
      // The opposite corner stays where it is.
      const ax = c.includes("w") ? r.x + r.w : r.x, ay = c.includes("n") ? r.y + r.h : r.y;
      S.imgResize = { ax, ay, cx: c.includes("w") ? r.x : r.x + r.w, cy: c.includes("n") ? r.y : r.y + r.h, r };
      svg.setPointerCapture(e.pointerId);
      return;
    }
    if (S.moveImg && S.frame) {
      const p0 = svgPoint(e);
      S.imgDrag = { px: p0.x, py: p0.y, dx0: S.frame.dx, dy0: S.frame.dy, r: imgRect(activeB()) };
      svg.setPointerCapture(e.pointerId);
      return;
    }
    const g = e.target.closest(".mon");
    if (S.edit !== "monitors") return;
    if (!g) return;
    editMark();
    const id = g.dataset.id;
    S.sel = id;
    if (document.activeElement && $("#side").contains(document.activeElement)) document.activeElement.blur();
    const p0 = svgPoint(e);
    S.dragging = { id, ox: S.cur[id].xMM, oy: S.cur[id].yMM, px: p0.x, py: p0.y };
    svg.setPointerCapture(e.pointerId);
    render();
  });
  svg.addEventListener("pointermove", (e) => {
    if (S.lockDrag) { if (Math.hypot(e.clientX - S.lockDrag.x, e.clientY - S.lockDrag.y) > 8) { S.lockDrag = null; lockedNag(); } return; }
    if (S.imgRotate) {
      const d = S.imgRotate, p = svgPoint(e);
      let deg = d.rot0 + (Math.atan2(p.y - d.cy, p.x - d.cx) - d.a0) * 180 / Math.PI;
      if (e.shiftKey) deg = Math.round(deg / 15) * 15;
      setRotate(deg);
      return;
    }
    if (S.imgResize && S.imgResize.centre) {
      const d = S.imgResize, p = svgPoint(e), b = activeB();
      const z = Math.min(10, Math.max(0.25, d.z0 * Math.hypot(p.x - d.cx, p.y - d.cy) / Math.max(d.d0, 1e-6)));
      const w = S.frame.w * d.r.base * z, h = S.frame.h * d.r.base * z;
      S.frame.zoom = z;
      S.frame.dx = (d.cx - w / 2 - (b.x0 + b.w / 2 - w / 2)) / w;
      S.frame.dy = (d.cy - h / 2 - (b.y0 + b.h / 2 - h / 2)) / h;
      render();
      return;
    }
    if (S.imgResize) {
      const d = S.imgResize, p = svgPoint(e), b = activeB();
      // Scale by how far the pointer is along the anchor-to-corner diagonal.
      const vx = d.cx - d.ax, vy = d.cy - d.ay;
      let k = ((p.x - d.ax) * vx + (p.y - d.ay) * vy) / (vx * vx + vy * vy);
      const z0 = d.z0 || (d.z0 = S.frame.zoom);
      k = Math.min(10 / z0, Math.max(0.25 / z0, k));
      const w = d.r.w * k, h = d.r.h * k;
      const x = vx < 0 ? d.ax - w : d.ax, y = vy < 0 ? d.ay - h : d.ay;
      S.frame.zoom = z0 * k;
      S.frame.dx = (x - (b.x0 + b.w / 2 - w / 2)) / w;
      S.frame.dy = (y - (b.y0 + b.h / 2 - h / 2)) / h;
      render();
      return;
    }
    if (S.imgDrag) {
      const d = S.imgDrag, p = svgPoint(e);
      S.frame.dx = d.dx0 + (p.x - d.px) / d.r.w;
      S.frame.dy = d.dy0 + (p.y - d.py) / d.r.h;
      render();
      return;
    }
    if (!S.dragging) return;
    const dr = S.dragging, p = svgPoint(e);
    const s = snap(dr.id, dr.ox + p.x - dr.px, dr.oy + p.y - dr.py, e.altKey);
    S.cur[dr.id] = { ...S.cur[dr.id], xMM: r1(s.x), yMM: r1(s.y) };
    render();
    calibrateSoon();
  });
  const end = () => {
    S.lockDrag = null;
    if (S.imgDrag || S.imgResize || S.imgRotate) { S.imgDrag = null; S.imgResize = null; S.imgRotate = null; render(); return; }
    if (!S.dragging) return;
    S.dragging = null; S.guides = [];
    fit(); render(); calibrateSoon();
  };
  svg.addEventListener("pointerup", end);
  svg.addEventListener("pointercancel", end);
  // Scroll zooms the wallpaper around the cursor in Move image mode.
  svg.addEventListener("wheel", (e) => {
    if (!S.edit) { lockedNag(); return; }
    act();
    if (!S.moveImg || !S.frame) return;
    e.preventDefault();
    editMark("zoom");
    setZoom(S.frame.zoom * (e.deltaY < 0 ? 1.08 : 1 / 1.08), svgPoint(e));
  }, { passive: false });
  window.addEventListener("resize", () => { fit(); render(); });
  document.addEventListener("keydown", (e) => {
    if (!$("#tab-layout").classList.contains("active") || !S.edit) return; // locked: keys do nothing
    if (["INPUT", "SELECT", "TEXTAREA"].includes(document.activeElement.tagName)) return;
    if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === "z") { e.preventDefault(); editUndo(); return; }
    if (e.key === "Escape") { if (isDirty()) toast("Save or Cancel to stop editing"); else $("#btnRevert").click(); return; }
    // Move image mode: arrows move the wallpaper (1 mm, Shift 10 mm, Alt 0.2 mm);
    // + and - zoom by 1% (Shift 5%).
    if (S.moveImg) act();
    if (S.moveImg && S.frame) {
      const step = e.shiftKey ? 10 : e.altKey ? 0.2 : 1;
      const d = { ArrowLeft: [-step, 0], ArrowRight: [step, 0], ArrowUp: [0, -step], ArrowDown: [0, step] }[e.key];
      const r = imgRect(activeB());
      if (d) {
        e.preventDefault(); editMark("nudge");
        S.frame.dx += d[0] / r.w;
        S.frame.dy += d[1] / r.h;
        render();
        return;
      }
      if ((e.key === "[" || e.key === "]" || e.key === "{" || e.key === "}") && !e.ctrlKey && !e.metaKey) {
        e.preventDefault();
        const step = e.shiftKey ? 15 : e.altKey ? 0.1 : 1; editMark("turn");
        setRotate((S.frame.rotate || 0) + (e.key === "]" || e.key === "}" ? step : -step));
        return;
      }
      if ((e.key === "h" || e.key === "v") && !e.ctrlKey && !e.metaKey && !e.altKey) {
        e.preventDefault();
        flipImg(e.key === "h" ? "flipX" : "flipY");
        return;
      }
      if (["+", "=", "-", "_"].includes(e.key)) {
        e.preventDefault();
        editMark("zoom");
        setZoom(S.frame.zoom * (1 + (e.key === "+" || e.key === "=" ? 1 : -1) * (e.shiftKey ? 0.05 : 0.01))); // about the picture's centre
        return;
      }
    }
    if (!S.sel || S.edit !== "monitors") return;
    const step = e.shiftKey ? 10 : e.altKey ? 0.2 : 1;
    const d = { ArrowLeft: [-step, 0], ArrowRight: [step, 0], ArrowUp: [0, -step], ArrowDown: [0, step] }[e.key];
    if (d) { e.preventDefault(); nudge(d[0], d[1]); }
    if (e.key === "Tab" && (document.activeElement === document.body)) { // cycles the monitors, unless the keyboard is in the page's controls
      e.preventDefault();
      const i = S.displays.findIndex((x) => x.id === S.sel);
      S.sel = S.displays[(i + (e.shiftKey ? S.displays.length - 1 : 1)) % S.displays.length].id;
      render();
    }
  });
}

function nudge(dx, dy) {
  if (S.edit !== "monitors" || !S.sel) return;
  editMark("nudge");
  const p = S.cur[S.sel];
  S.cur[S.sel] = { ...p, xMM: r1(p.xMM + dx), yMM: r1(p.yMM + dy) };
  render();
  calibrateSoon();
}

// ---- side panel -----------------------------------------------------------------
// The smallest image that covers the whole layout with no monitor upscaled:
// the layout's size in mm at the highest monitor density.
function neededSize() {
  const b = bbox();
  if (!isFinite(b.w) || b.w <= 0) return null;
  let ppi = 0, who = null;
  for (const d of S.displays) {
    if (!S.cur[d.id]) continue;
    const v = d.resW / (W(d) / 25.4);
    if (v > ppi) { ppi = v; who = d; }
  }
  if (!who) return null;
  return { w: Math.ceil(b.w / 25.4 * ppi), h: Math.ceil(b.h / 25.4 * ppi), ratio: b.w / b.h, ppi, who, mm: [Math.round(b.w), Math.round(b.h)] };
}

function needHTML() {
  const n = neededSize();
  if (!n) return "";
  let cur = "";
  const v = act(), f = v && S.frames[v.key];
  if (f && f.w && f.h && !v.ids && !f.live) {
    const k = Math.max(n.w / (f.w * (f.zoom || 1)), n.h / (f.h * (f.zoom || 1)));
    cur = k <= 1.001 ? `<div class="ok">Current wallpaper ${f.w} × ${f.h}: sharp on every monitor</div>`
      : `<div class="warn">Current wallpaper ${f.w} × ${f.h}: ${n.who.name} is upscaled ${k.toFixed(2)}×</div>`;
  }
  return `<div class="need"><label>Wallpaper size to cover all monitors</label>
    <div class="big">${n.w} × ${n.h}</div>
    <div class="muted">ratio ${n.ratio.toFixed(2)} : 1 · layout ${n.mm[0]} × ${n.mm[1]} mm · set by ${esc(n.who.name)} (${n.ppi.toFixed(0)} PPI)</div>${cur}
    <div class="note">Anything at least this big covers every monitor with no upscaling. A different shape still works: the extra is cropped.</div></div>`;
}

// The panel beside the editor: the live scene's settings (live-ui.js), or for an
// image where it sits and how big it is, with the monitors listed below. A
// monitor's own numbers can only be changed while moving monitors.
function renderSide() {
  const side = $("#side");
  if (LV.on && S.edit !== "monitors") { liveRenderSide(); return; }
  if (side.dataset.mode === "live") { side.dataset.mode = ""; side.classList.remove("live-side"); side._html = null; side.dataset.for = ""; }
  const d = S.sel && disp(S.sel);
  const list = `<h4>Monitors</h4><div class="monlist">${S.displays.map((m, i) => `<button data-pick="${esc(m.id)}" class="${m.id === S.sel ? "on" : ""}" aria-pressed="${m.id === S.sel}"><b>${i + 1}</b>${esc(m.name)}<span class="muted">${m.resW} × ${m.resH}</span></button>`).join("")}</div>`;
  if (!d) {
    side.dataset.for = "";
    const img = wallpaperPath(), v = act(), f = S.frame;
    const on = !S.img && !(LV.st && LV.st.enabled);
    const where = f ? `${Math.round(f.zoom * 100)}% size` + (Math.abs(f.dx) + Math.abs(f.dy) > 1e-4 ? ", moved" : ", centred") + (f.rotate ? `, turned ${r1(f.rotate)}°` : "") + (f.flipX || f.flipY ? ", mirrored" : "") : "";
    put(side, img ? `<h3 class="fname">${esc(img.split(/[\\/]/).pop())}</h3><div class="placestate ${on ? "" : "moved"}"><b>${on ? "On your desktop" : "Preview, not on your desktop"}</b><span>${esc(where)}</span></div>
        <div class="row">${S.edit === "image" ? "" : `<button data-sideact="edit">Edit position</button>`}<button data-sideact="library">Choose another</button></div>${needHTML()}${list}`
      : `<h3>No wallpaper to show</h3><p class="muted">Pick one in the Library, or move your monitors to match your desk first.</p><div class="row"><button class="primary" data-sideact="library">Open the Library</button></div>${needHTML()}${list}`);
    return;
  }
  const edit = S.edit === "monitors", key = d.id + (edit ? "+edit" : ""), p = S.cur[d.id];
  if (side.dataset.for === key && side.contains(document.activeElement)) { // typing or nudging here: only the numbers follow
    if ($("#needBox")) put($("#needBox"), needHTML());
    for (const [id, v] of [["sx", p.xMM], ["sy", p.yMM], ["ss", (p.scale || 1).toFixed(4)]]) if ($("#" + id) && document.activeElement.id !== id) $("#" + id).value = v;
    return;
  }
  side.dataset.for = key;
  const off = edit ? "" : "disabled";
  put(side, `${edit ? "" : `<button class="linkback" data-pick="">‹ Wallpaper</button>`}
    <h3>${esc(d.name)}</h3><div class="id">${esc(d.id)}</div>
    <div class="kv"><span>Resolution</span><span>${d.resW} × ${d.resH}</span>
      <span>Size</span><span>${r1(d.widthMM)} × ${r1(d.heightMM)} mm</span>
      <span>Density</span><span>${d.ppi.toFixed(1)} PPI</span>
      <span>Windows puts it at</span><span>${d.windowsX}, ${d.windowsY}</span></div>
    ${edit ? "" : `<div class="callout">Where it sits is locked.<button data-sideact="monitors">Move monitors</button></div>`}
    <label for="sx">Position on your desk, mm (left, top)</label>
    <div class="pair"><input id="sx" type="number" step="0.5" value="${p.xMM}" aria-label="Left, mm" ${off}><input id="sy" type="number" step="0.5" value="${p.yMM}" aria-label="Top, mm" ${off}></div>
    ${edit ? `<div class="nudge"><span></span><button data-n="0,-1" aria-label="Up 1 mm">↑</button><span></span>
      <button data-n="-1,0" aria-label="Left 1 mm">←</button><button data-n="0,1" aria-label="Down 1 mm">↓</button><button data-n="1,0" aria-label="Right 1 mm">→</button></div>
      <div class="note">Moving a monitor <b>up</b> here moves the image on it <b>down</b>.</div>` : ""}
    <label for="ss">Apparent size (1 = its real size, set by photo calibration)</label>
    <input id="ss" type="number" step="0.005" min="0.5" max="2" value="${(p.scale || 1).toFixed(4)}" ${off}>
    ${p.quad ? `<div class="row"><span class="muted">Shape measured from your photo</span>${edit ? `<button data-sideact="shape" title="Use a plain rectangle again">Reset shape</button>` : ""}</div>` : ""}
    ${edit ? `<label for="sw">Lit area measured with a ruler, mm (width, height)</label>
    <div class="pair"><input id="sw" type="number" step="0.5" value="${r1(d.widthMM)}" aria-label="Width, mm"><input id="sh" type="number" step="0.5" value="${r1(d.heightMM)}" aria-label="Height, mm"></div>
    <div class="row"><button data-sideact="size">Save size</button><button data-sideact="sizereset">Use detected</button></div>
    <div class="note">The monitor reports its own size, usually right to about 1 mm. Leave out the bezel if you measure.</div>` : ""}
    ${list}<div id="needBox">${needHTML()}</div>`);
}

function initSide() {
  const side = $("#side"), mine = () => side.dataset.mode !== "live";
  side.addEventListener("input", (e) => {
    if (!mine() || !["sx", "sy", "ss"].includes(e.target.id) || S.edit !== "monitors") return;
    const x = parseFloat($("#sx").value), y = parseFloat($("#sy").value), k = parseFloat($("#ss").value);
    if (isFinite(x) && isFinite(y)) { editMark(e.target.id); S.cur[S.sel] = { ...S.cur[S.sel], xMM: r1(x), yMM: r1(y), scale: isFinite(k) && k > 0 ? k : 1 }; render(); calibrateSoon(); }
  });
  side.addEventListener("click", async (e) => {
    if (!mine()) return;
    const n = e.target.closest("[data-n]"), pick = e.target.closest("[data-pick]"), a = e.target.closest("[data-sideact]");
    if (n) { const [dx, dy] = n.dataset.n.split(",").map(Number); nudge(dx, dy); return; }
    if (pick) { S.sel = pick.dataset.pick || null; side.dataset.for = ""; pick.blur(); render(); return; }
    if (!a) return;
    try {
      switch (a.dataset.sideact) {
        case "edit": setEdit("image"); break;
        case "monitors": setEdit("monitors"); break;
        case "library": switchTab("library"); break;
        case "shape": editMark(); S.cur[S.sel] = { ...S.cur[S.sel], quad: null, mesh: null, qb: null, resetShape: true }; side.dataset.for = ""; a.blur(); render(); toast("Plain rectangle again. Save to keep it."); break;
        case "size": await api("/api/config", { monitor: S.sel, widthMM: parseFloat($("#sw").value), heightMM: parseFloat($("#sh").value) }); toast("Size saved"); await loadLayout(true); break;
        case "sizereset": await api("/api/config", { monitor: S.sel, clearSize: true }); toast("Using the detected size"); await loadLayout(true); break;
      }
    } catch (err) { fail(err); }
  });
}

// ---- live calibration -------------------------------------------------------------
// While on, every edit re-renders the physical test pattern on the real
// screens. At most one request is in flight; the latest positions win.
let calInFlight = false, calPending = false, calTimer = null;
function calibrateSoon() {
  if (!S.calibrating) return;
  calPending = true;
  if (calTimer || calInFlight) return;
  calTimer = setTimeout(sendCalibration, 120);
}
async function sendCalibration() {
  calTimer = null;
  if (!calPending || !S.calibrating) return;
  calPending = false; calInFlight = true;
  try { await api("/api/calibrate", { layout: S.view, placements: plain(S.cur) }); }
  catch (e) { fail(e); }
  calInFlight = false;
  if (calPending) calTimer = setTimeout(sendCalibration, 60);
}
const plain = (cur) => Object.fromEntries(Object.entries(cur).map(([k, v]) => [k, { xMM: v.xMM, yMM: v.yMM, scale: v.scale || 1, ...(v.resetShape ? { resetShape: true } : {}), ...(curQuad(v) ? { quad: curQuad(v).map(r1) } : {}), ...(carried(v, v.mesh) ? { mesh: carried(v, v.mesh), meshNX: v.meshNX, meshNY: v.meshNY } : {}) }]));

// A photo-measured shape (x,y list), following any move or rescale in the editor.
function carried(p, pts) {
  if (!p || !pts || !p.qb) return null;
  const k = (p.scale || 1) / (p.qb.scale || 1);
  const q = [];
  for (let i = 0; i + 1 < pts.length; i += 2) q.push(Math.round((p.xMM + k * (pts[i] - p.qb.xMM)) * 100) / 100, Math.round((p.yMM + k * (pts[i + 1] - p.qb.yMM)) * 100) / 100);
  return q;
}
const curQuad = (p) => (p && p.quad ? carried(p, p.quad) : null);
// The shape the editor draws: the photo-measured (angled) one, or with the
// perspective view off, the plain upright rectangle. Rendering is unaffected.
const viewQuad = (p) => ($("#chkPersp").checked ? curQuad(p) : null);
const quadPts = (q) => [0, 2, 4, 6].map((i) => `${q[i]},${q[i + 1]}`).join(" ");

// ---- edit modes ------------------------------------------------------------------
// The editor opens locked: looking, clicking and scrolling change nothing. "Edit
// position" (S.edit "image") lets the picture or live scene be moved, "Move
// monitors" ("monitors") the monitors. Cancel puts everything back, saving ends it.
function setEdit(mode) {
  if (mode === "image" && !LV.on && (!$("#chkWallpaper").checked || !wallpaperPath())) { toast("Show a wallpaper first: pick one in the Library", true); return; }
  if (S.edit !== mode) { S.undo = []; S.undoKind = ""; $("#side").dataset.for = ""; }
  S.edit = mode;
  S.moveImg = mode === "image";
  if (mode === "monitors" && !S.sel && S.displays.length) S.sel = S.displays[0].id;
  if (mode === "image" || LV.on && mode !== "monitors") S.sel = null;
  render();
}

// Undo inside an edit: how things stood before each drag, scroll or key press.
const editState = () => ({ cur: clone(S.cur), frames: Object.fromEntries(Object.entries(S.frames).map(([k, f]) => [k, frameVals(f)])) });
function editMark(kind) {
  const now = Date.now();
  if (kind && kind === S.undoKind && now - S.undoAt < 700) { S.undoAt = now; return; }
  S.undo.push(editState()); if (S.undo.length > 100) S.undo.shift();
  S.undoKind = kind; S.undoAt = now;
}
function editUndo() {
  const here = JSON.stringify(editState());
  let was = S.undo.pop();
  while (was && JSON.stringify(was) === here) was = S.undo.pop(); // clicks that moved nothing
  S.undoKind = "";
  if (was) { S.cur = was.cur; for (const k in was.frames) if (S.frames[k]) Object.assign(S.frames[k], was.frames[k]); $("#side").dataset.for = ""; }
  render(); calibrateSoon();
}

function revertEdits() {
  S.cur = clone(S.saved);
  for (const k in S.frames) if (S.framesSaved[k]) Object.assign(S.frames[k], S.framesSaved[k]);
  if (LV.on) livePushFrame();
  $("#side").dataset.for = "";
}

async function stopCalibration() {
  if (!S.calibrating) return;
  S.calibrating = false; S.calStopped = Date.now();
  await api("/api/calibrate", { stop: true });
  S.calStopped = Date.now();
}

// The bars: which one shows, and what its fields say.
function showBars() {
  const tab = $("#tab-layout"), v = act(), f = S.frame, dirty = isDirty();
  tab.dataset.edit = S.edit || "";
  $("#canvas").classList.toggle("moving-img", S.moveImg);
  const scene = LV.on && liveCur(), img = !LV.on && wallpaperPath(), name = scene ? scene.title : img ? img.split(/[\\/]/).pop() : "";
  $("#editWhat").textContent = S.edit === "monitors" ? `Moving monitors in "${S.view}"` : `Positioning ${name}`;
  $("#editWhat").title = $("#editWhat").textContent;
  $("#btnEditImg").disabled = !LV.on && !img;
  $("#dirty").classList.toggle("hidden", !dirty);
  $("#btnSave").disabled = !dirty; $("#btnSave").classList.toggle("hidden", LV.on);
  $("#btnApply").disabled = LV.on && !dirty; $("#btnApply").textContent = LV.on ? "Save" : "Save & apply";
  $("#btnRevert").textContent = dirty ? "Cancel" : "Done";
  $("#btnEditUndo").disabled = !S.undo.length;
  if (f) {
    const full = f.live ? f.def || 1.5 : 1, a = document.activeElement;
    if (a !== $("#inpZoom")) $("#inpZoom").value = Math.round(f.zoom / full * 100) + "%";
    if (a !== $("#inpRot")) $("#inpRot").value = r1(f.rotate || 0) + "°";
    $("#btnFlipX").classList.toggle("on", !!f.flipX); $("#btnFlipY").classList.toggle("on", !!f.flipY);
  }
  $("#btnCalibrate").classList.toggle("hidden", !S.calibrating);
  $("#btnPhoto").classList.toggle("on", S.calibrating || photoOpen());
  // Looking at something that isn't on the desktop?
  const preview = LV.on ? LV.st && !LV.st.enabled : !!S.img || !!(LV.st && LV.st.enabled);
  $("#btnUse").classList.toggle("hidden", !preview || !name); $("#btnStopPreview").classList.toggle("hidden", !preview);
  $("#hint").textContent = S.edit === "image" ? "Drag to move. Scroll or drag a corner to resize, a curved arrow to turn. Arrow keys nudge 1 mm (Shift 10, Alt 0.2). Ctrl+Z undoes."
    : S.edit === "monitors" ? (S.calibrating ? "Drag the monitors until the lines on your real screens run straight across the bezels." : "Drag the monitors to match your desk. Arrow keys nudge 1 mm (Shift 10, Alt 0.2). Alt while dragging turns snapping off. Ctrl+Z undoes.") : Date.now() - nagAt < 4000 ? $("#hint").textContent.replace(/^(?!Locked).*/, "") : "";
  return v;
}

let nagAt = 0;
function lockedNag() { // someone tried to drag while it is locked
  if (Date.now() - nagAt < 2500) return;
  nagAt = Date.now();
  $("#hint").textContent = `Locked so nothing moves by accident. Press Edit position${LV.on ? "" : " or Move monitors"} to change it.`;
  for (const b of [$("#btnEditImg"), $("#btnEditMon")]) { b.classList.remove("nudge-me"); void b.offsetWidth; b.classList.add("nudge-me"); }
  setTimeout(() => { if (!S.edit) $("#hint").textContent = ""; }, 4000);
}

function setZoom(z, about) { // about: a point in mm that stays put (default: the picture's centre)
  act(); if (!S.frame) return;
  const b = activeB(), r = imgRect(b), p = about || { x: r.x + r.w / 2, y: r.y + r.h / 2 }, u = (p.x - r.x) / r.w, v = (p.y - r.y) / r.h;
  z = Math.min(10, Math.max(0.25, z));
  const w = S.frame.w * r.base * z, h = S.frame.h * r.base * z;
  S.frame.zoom = z;
  S.frame.dx = (p.x - u * w - (b.x0 + b.w / 2 - w / 2)) / w;
  S.frame.dy = (p.y - v * h - (b.y0 + b.h / 2 - h / 2)) / h;
  render();
}

function flipImg(axis) { act(); if (S.frame) { editMark(); S.frame[axis] = !S.frame[axis]; render(); } }
const plainFrame = (f) => Object.assign(f, { zoom: f.def || 1, dx: 0, dy: 0, flipX: false, flipY: false, rotate: 0 });

async function startCalibration() {
  if (photoOpen()) await closePhoto();
  setEdit("monitors"); S.calibrating = true; S.calStopped = 0; render();
  try { await api("/api/calibrate", { layout: S.view, placements: plain(S.cur) }); toast("The lines are on your screens. Drag the monitors here until they run straight across the bezels."); }
  catch (e) { S.calibrating = false; render(); fail(e); }
}

// ---- toolbar ------------------------------------------------------------------------
function initToolbar() {
  $("#layoutSelect").addEventListener("change", async (e) => {
    const v = e.target.value;
    if (isDirty() && !confirm("Discard unsaved changes?")) { e.target.value = S.view; return; }
    if (LV.on) {
      // the animation always runs on the active layout, so picking one here makes it active
      try { await api("/api/layout/action", { action: "activate", name: v }); } catch (err) { fail(err); e.target.value = S.view; return; }
      liveForgetFrames();
      toast(`The animation uses layout ${v} now`);
    }
    S.view = v; S.cur = {};
    await loadLayout();
    if (LV.on) { await loadStatus(); liveRefresh(); }
  });
  $("#chkWallpaper").addEventListener("change", render);
  $("#btnIdentify").addEventListener("click", () => api("/api/identify", { toggle: true })
    .then((r) => { toast(r.on ? "Each monitor shows its number. Click again to hide them." : "Numbers hidden, wallpaper back"); return loadStatus(); })
    .catch(fail));
  $("#btnEditImg").addEventListener("click", () => setEdit("image"));
  $("#btnEditMon").addEventListener("click", () => setEdit("monitors"));
  $("#btnEditUndo").addEventListener("click", editUndo);
  $("#btnCalibrate").addEventListener("click", () => stopCalibration().then(() => { render(); toast("Lines down, wallpaper back"); }).catch(fail));
  $("#btnRevert").addEventListener("click", async () => {
    revertEdits(); setEdit(null); fit(); render();
    try { await stopCalibration(); render(); } catch (e) { fail(e); }
  });
  const zoomBy = (k) => { act(); if (S.frame) { editMark("zoom"); setZoom(S.frame.zoom * k); } };
  $("#btnZoomIn").addEventListener("click", () => zoomBy(1.05)); $("#btnZoomOut").addEventListener("click", () => zoomBy(1 / 1.05));
  $("#inpZoom").addEventListener("change", (e) => { const v = parseFloat(e.target.value.replace(",", ".")); act(); if (S.frame && v > 0) { editMark(); setZoom(v / 100 * (S.frame.live ? S.frame.def || 1.5 : 1)); } });
  const turn = (d) => { act(); if (S.frame) { editMark("turn"); setRotate(d); } };
  $("#btnRotL").addEventListener("click", () => turn(((S.frame || {}).rotate || 0) - 90));
  $("#btnRotR").addEventListener("click", () => turn(((S.frame || {}).rotate || 0) + 90));
  $("#inpRot").addEventListener("change", (e) => { const v = parseFloat(e.target.value.replace(",", ".")); if (isFinite(v)) turn(v); });
  for (const id of ["#inpZoom", "#inpRot"]) {
    $(id).addEventListener("focus", (e) => e.target.select());
    $(id).addEventListener("blur", render);
    $(id).addEventListener("keydown", (e) => { if (e.key === "Enter" || e.key === "Escape") e.target.blur(); });
  }
  $("#btnFlipX").addEventListener("click", () => flipImg("flipX")); $("#btnFlipY").addEventListener("click", () => flipImg("flipY"));
  $("#btnResetImg").addEventListener("click", () => { act(); if (S.frame) { editMark(); plainFrame(S.frame); render(); } });
  $("#btnAutoImg").addEventListener("click", async () => {
    const v = act();
    if (!v) return;
    try {
      await api("/api/framing", { image: v.img, group: v.ids ? v.ids.join(",") : "", auto: true });
      delete S.frames[v.key]; delete S.framesSaved[v.key]; S.framesLoading[v.key] = false; S.undo = [];
      await loadFrame(v);
      toast(S.status && S.status.smartFrame ? "Smart framing places this image again. Save & apply to use it." : "Back to the plain fill (smart framing is off in Settings)");
    } catch (e) { fail(e); }
  });
  $("#btnSave").addEventListener("click", async () => {
    try { await save(); await stopCalibration(); setEdit(null); toast("Saved. It's used the next time this is applied."); } catch (e) { fail(e); }
  });
  const applyNow = async () => {
    await save(); await stopCalibration();
    if (LV.on) {
      setEdit(null);
      if (LV.st && !LV.st.enabled) await liveSet({ enabled: true }, "Showing on your desktop"); // a previewed scene
      else toast("Saved, and on your desktop");
      return;
    }
    if (S.view !== S.status.activeLayout) await api("/api/layout/action", { action: "activate", name: S.view });
    const la = S.status.lastApplied, images = S.img ? [S.img] : la && la.images;
    if (!images) { setEdit(null); toast("Saved. Pick a wallpaper in the Library to apply."); return; }
    const res = await api("/api/apply", { images, mode: S.img ? "span" : la.mode, layout: S.view });
    S.img = null; LV.preview = null; setEdit(null);
    toast("It's on your desktop" + (res.notes && res.notes.length ? ". " + res.notes[res.notes.length - 1] : ""));
    await refresh(); await liveChanged();
  };
  for (const id of ["#btnApply", "#btnUse", "#btnReapply"]) $(id).addEventListener("click", async (e) => {
    e.target.disabled = true; closePops();
    try { await applyNow(); } catch (err) { fail(err); }
    e.target.disabled = false; render();
  });
  $("#btnStopPreview").addEventListener("click", async () => { S.img = null; LV.preview = null; if (isDirty()) revertEdits(); await liveSyncMode(); render(); });
  // small menus: one open at a time, closed by Esc or a click elsewhere
  document.addEventListener("click", (e) => {
    const b = e.target.closest("[data-pop]"), m = b && $("#" + b.dataset.pop), open = m && m.classList.contains("hidden");
    if (!b && e.target.closest(".popmenu")) return;
    closePops();
    if (open) { m.classList.remove("hidden"); b.setAttribute("aria-expanded", "true"); }
  });
  document.addEventListener("keydown", (e) => { if (e.key === "Escape") closePops(); });
}
function closePops() { for (const b of $$("[data-pop]")) { $("#" + b.dataset.pop).classList.add("hidden"); b.setAttribute("aria-expanded", "false"); } }

// ---- panel width -----------------------------------------------------------------------
function initSideGrip() {
  const grip = $("#sideGrip"), ed = $(".editor"), usual = 340, KEY = "spanwall.sideWidth";
  let w = usual, raf = 0;
  const set = (v, keep) => {
    if (!ed.clientWidth) return; // the tab is hidden
    const max = Math.max(280, Math.min(820, ed.clientWidth - 320));
    const was = $("#side").offsetWidth;
    w = Math.round(Math.max(280, Math.min(max, v)));
    ed.style.setProperty("--side-w", w + "px");
    grip.setAttribute("aria-valuenow", w); grip.setAttribute("aria-valuemin", 280); grip.setAttribute("aria-valuemax", max);
    if (keep) try { localStorage.setItem(KEY, w); } catch (e) { /* ignore */ }
    if (was !== w && !raf) raf = requestAnimationFrame(() => { raf = 0; fit(); render(); });
  };
  try { set(+localStorage.getItem(KEY) || usual); } catch (e) { set(usual); }
  grip.addEventListener("pointerdown", (e) => {
    e.preventDefault(); grip.focus(); grip.setPointerCapture(e.pointerId); grip.classList.add("on");
    const x0 = e.clientX, w0 = w, move = (m) => set(w0 + x0 - m.clientX);
    const end = () => { grip.removeEventListener("pointermove", move); grip.removeEventListener("pointerup", end); grip.removeEventListener("pointercancel", end); grip.classList.remove("on"); set(w, true); };
    grip.addEventListener("pointermove", move); grip.addEventListener("pointerup", end); grip.addEventListener("pointercancel", end);
  });
  grip.addEventListener("dblclick", () => set(usual, true));
  grip.addEventListener("keydown", (e) => {
    const d = { ArrowLeft: 20, ArrowRight: -20 }[e.key];
    if (d) { e.preventDefault(); e.stopPropagation(); set(w + d, true); }
  });
  let saved = 0; try { saved = +localStorage.getItem(KEY) || usual; } catch (e) { saved = usual; }
  addEventListener("resize", () => { try { saved = +localStorage.getItem(KEY) || usual; } catch (e) { /* ignore */ } set(saved); });
}

async function save() {
  for (const k in S.frames) {
    const f = S.frames[k], g = S.framesSaved[k];
    if (!g || !frameDiff(f, g)) continue;
    if (f.live) await api("/api/live/frame", Object.assign({ scene: f.scene }, frameVals(f)));
    else await api("/api/framing", Object.assign({ image: f.img, group: f.ids ? f.ids.join(",") : "" }, frameVals(f)));
    S.framesSaved[k] = frameVals(f);
  }
  if (!monitorsDirty() && (LV.on || S.edit !== "monitors")) { render(); return; } // only the picture's position changed
  await api("/api/layout/save", { layout: S.view, placements: plain(S.cur) });
  S.saved = clone(S.cur);
  for (const k in S.saved) delete S.saved[k].unplaced;
  for (const k in S.cur) delete S.cur[k].unplaced;
  render();
}

// ---- first run ---------------------------------------------------------------------
function welcomeSeen() { try { return localStorage.getItem("spanwall.welcome") === "1"; } catch (e) { return false; } }
function showWelcomeIfNeeded() {
  const unplaced = S.displays.length && S.displays.every((d) => !S.saved[d.id] || S.saved[d.id].unplaced);
  const asked = new URLSearchParams(location.search).has("welcome");
  if ((asked || unplaced) && !welcomeSeen()) {
    $("#wDir").textContent = (S.status && S.status.wallpaperDir) || "";
    const ext = S.status && S.status.extension;
    $("#wExt").innerHTML = ext ? `open <code>${esc(ext)}</code> and Claude Desktop installs the Spanwall extension.` : "install Claude Desktop, then run spanwall install again.";
    $("#welcome").classList.remove("hidden");
  }
}

function initWelcome() {
  const close = () => { $("#welcome").classList.add("hidden"); try { localStorage.setItem("spanwall.welcome", "1"); } catch (e) {} };
  $("#btnWelcomeClose").addEventListener("click", close);
  $("#btnWelcomeDone").addEventListener("click", close);
  $$("#welcome [data-goto]").forEach((a) => a.addEventListener("click", (e) => { e.preventDefault(); switchTab(a.dataset.goto); }));
  $("#wIdentify").addEventListener("click", () => $("#btnIdentify").click());
  $("#wPhoto").addEventListener("click", () => { openPhoto(); });
  // Windows' arrangement in pixels, converted with each monitor's density,
  // as a starting point (unsaved until Save).
  $("#wWindows").addEventListener("click", () => {
    for (const d of S.displays) S.cur[d.id] = { xMM: r1(d.windowsX / d.ppi * 25.4), yMM: r1(d.windowsY / d.ppi * 25.4), scale: 1 };
    setEdit("monitors"); fit(); render();
    toast("Placed from Windows' arrangement. Drag them to where they really are, then Save & apply.");
  });
}

// ---- desktops -----------------------------------------------------------------------
async function loadDesktops() {
  try {
    if (!S.lib.length) { const r = await api("/api/wallpapers"); S.lib = r.images || []; }
    const d = await api("/api/desktops");
    $$("input[name=dmode]").forEach((r) => (r.checked = r.value === d.mode));
    const opts = (sel) => `<option value="">(last applied wallpaper)</option>` + S.lib.map((im) => `<option value="${esc(im.path)}" ${im.path === sel ? "selected" : ""}>${esc(im.name)}</option>`).join("");
    $("#desktopList").innerHTML = `<div class="dlist">` + d.desktops.map((dk) => `
      <div class="d"><span>Desktop ${dk.number}${dk.name ? " · " + esc(dk.name) : ""} ${dk.current ? '<span class="cur">current</span>' : ""}</span>
      <select data-id="${esc(dk.id)}">${opts((d.assign || {})[dk.id])}</select></div>`).join("") + `</div>`;
    $("#panoramaSelect").innerHTML = S.lib.map((im) => `<option value="${esc(im.path)}" ${im.path === d.panorama ? "selected" : ""}>${esc(im.name)} (${im.width}×${im.height})</option>`).join("");
    showDesktopMode(d.mode);
  } catch (e) { fail(e); }
}

function showDesktopMode(mode) {
  $("#desktopList").classList.toggle("hidden", mode !== "individual");
  $("#panoramaPick").classList.toggle("hidden", mode !== "panorama");
}

function initDesktops() {
  $$("input[name=dmode]").forEach((r) => r.addEventListener("change", () => showDesktopMode(r.value)));
  $("#btnDesktopsSave").addEventListener("click", async () => {
    const mode = ($("input[name=dmode]:checked") || {}).value || "same";
    const assign = {};
    $$("#desktopList select").forEach((s) => { if (s.value) assign[s.dataset.id] = s.value; });
    const body = { mode, assign };
    if (mode === "panorama") body.panorama = $("#panoramaSelect").value;
    try {
      $("#desktopsMsg").textContent = "Rendering…";
      await api("/api/desktops", body);
      $("#desktopsMsg").textContent = mode === "same" ? "Saved." : "Saved. Other desktops are being pre-rendered in the background.";
      await refresh();
    } catch (e) { $("#desktopsMsg").textContent = ""; fail(e); }
  });
}

// ---- wallhaven ----------------------------------------------------------------------
const WH = { page: 1, last: 1, seed: "", results: [], fit: null };

async function whSearch(more = false) {
  WH.page = more ? WH.page + 1 : 1;
  const p = new URLSearchParams({ q: $("#whQ").value.trim(), sorting: $("#whSort").value, categories: $("#whCat").value, page: WH.page });
  if ($("#whSort").value === "toplist") p.set("topRange", $("#whRange").value);
  if ($("#whSort").value === "random" && more && WH.seed) p.set("seed", WH.seed);
  if ($("#whRatio").value) p.set("ratios", $("#whRatio").value);
  if ($("#whMin").value.trim()) p.set("atleast", $("#whMin").value.trim());
  $("#whInfo").textContent = "Searching…";
  try {
    const r = await api("/api/wallhaven/search?" + p);
    WH.last = r.lastPage; WH.seed = r.seed || "";
    WH.results = more ? WH.results.concat(r.results || []) : r.results || [];
    whFit(r.layout);
    $("#whInfo").textContent = `${r.total} results` + (r.total ? ` · page ${r.page} of ${r.lastPage}` : "") + " · safe for work only";
    whRender();
    $("#whMore").classList.toggle("hidden", WH.page >= WH.last);
  } catch (e) { $("#whInfo").textContent = e.message; }
}

function whRender() {
  $("#whGrid").innerHTML = WH.results.map((w, i) => `
      <div class="card wh">
        <img loading="lazy" referrerpolicy="no-referrer" src="${esc(w.thumbs.small)}" title="${esc(w.url)}">
        <div class="meta"><b>${esc(w.resolution)}</b><span class="badge">${esc(w.ratio)} · ${(w.file_size / 1048576).toFixed(1)} MB · ${esc(w.file_type.replace("image/", ""))} · ♥ ${w.favorites}</span></div>
        <div class="acts"><a href="${esc(w.url)}" target="_blank" rel="noreferrer"><button>Open</button></a><button data-wh="${i}">Download</button><button data-wh="${i}" data-apply="1" class="primary">Download &amp; apply</button></div>
      </div>`).join("") || `<p class="muted pad">Nothing found. Try fewer filters.</p>`;
}

// Suggest filters that fit the layout (once, without overwriting the user's choices).
function whFit(fit) {
  if (!fit || WH.fit) return;
  WH.fit = fit;
  const ratios = ["", "16x9", "16x10", "21x9", "32x9", "48x9", "4x3", "3x2"];
  if (!ratios.includes(fit.nearest)) ratios.push(fit.nearest);
  $("#whRatio").innerHTML = ratios.map((r) => `<option value="${r}" ${r === fit.nearest ? "selected" : ""}>${r ? r + (r === fit.nearest ? " (fits layout)" : "") : "any ratio"}</option>`).join("");
  if (!$("#whMin").value) $("#whMin").value = fit.atleast;
  $("#whMin").title = `Your layout is ${fit.widthMM} × ${fit.heightMM} mm (ratio ${fit.ratio}). ${fit.atleast} keeps the lowest density monitor sharp.`;
}

function whInit() {
  whFit(S.status && S.status.layoutFit);
  if (!$("#whRatio").options.length) $("#whRatio").innerHTML = `<option value="">any ratio</option>`;
}

let WHC = null; // collection being shown {id, page, last}

async function whCollections() {
  try {
    const r = await api("/api/wallhaven/collections");
    $("#whColl").innerHTML = `<option value="">My collections…</option>` +
      (r.collections || []).map((c) => `<option value="${c.id}">${esc(c.label)} (${c.count})${c.public ? "" : " · private"}</option>`).join("");
  } catch (e) { $("#whColl").innerHTML = `<option value="">${esc(e.message.includes("Settings") ? "Set your account in Settings" : "Collections unavailable")}</option>`; }
}

async function whShowCollection(id, more = false) {
  WHC = { id, page: more && WHC ? WHC.page + 1 : 1 };
  $("#whInfo").textContent = "Loading collection…";
  try {
    const r = await api(`/api/wallhaven/collection?id=${id}&page=${WHC.page}`);
    WHC.last = r.lastPage;
    WH.results = more ? WH.results.concat(r.results || []) : r.results || [];
    $("#whInfo").textContent = `${r.total} wallpapers in this collection` + (r.total ? ` · page ${r.page} of ${r.lastPage}` : "") + " · safe for work only";
    whRender();
    $("#whMore").classList.toggle("hidden", WHC.page >= WHC.last);
  } catch (e) { $("#whInfo").textContent = e.message; }
}

function initWallhaven() {
  $("#whColl").addEventListener("change", (e) => { if (e.target.value) whShowCollection(+e.target.value); });
  $("#whForm").addEventListener("submit", (e) => { e.preventDefault(); WHC = null; whSearch(false); });
  $("#whMore").addEventListener("click", () => (WHC ? whShowCollection(WHC.id, true) : whSearch(true)));
  $("#whGrid").addEventListener("click", async (e) => {
    const b = e.target.closest("[data-wh]");
    if (!b) return;
    const w = WH.results[+b.dataset.wh];
    const apply = !!b.dataset.apply;
    b.disabled = true; const t = b.textContent; b.textContent = apply ? "Applying…" : "Downloading…";
    try {
      const r = await api("/api/wallhaven/download", { id: w.id, apply });
      toast(`Saved ${r.path.split(/[\\/]/).pop()} (${r.resolution})` + (apply ? " and applied" : ""));
      b.textContent = apply ? "Applied" : "Saved";
      if (apply) refresh();
    } catch (e2) { fail(e2); b.textContent = t; b.disabled = false; }
  });
}

// ---- tabs, events, start ------------------------------------------------------------
function switchTab(name) {
  $$("nav button").forEach((b) => b.classList.toggle("active", b.dataset.tab === name));
  $$(".tab").forEach((t) => t.classList.toggle("active", t.id === "tab-" + name));
  if (name === "layout") { fit(); render(); }
  if (name === "library") loadLibrary();
  if (name === "desktops") loadDesktops();
  if (name === "wallhaven") { whInit(); whCollections(); if (!WH.results.length) whSearch(false); }
  if (name === "settings") loadSettings();
  liveTab(name === "layout");
}

async function refresh() {
  await loadStatus();
  if (!S.dragging) await loadLayout(true);
}

function listen() {
  const es = new EventSource("/api/events");
  es.addEventListener("changed", async (e) => {
    const what = JSON.parse(e.data);
    try {
      await loadStatus();
      if (what === "proposal") { const r = await api("/api/align"); if (r.proposal) { switchTab("layout"); showProposal(r.proposal); } }
      if (["layout", "config", "monitors", "wallpaper"].includes(what) && !S.dragging && !isDirty()) await loadLayout();
      if (["library", "wallpaper"].includes(what) && $("#tab-library").classList.contains("active")) loadLibrary();
      if (what === "live" || what === "wallpaper") await liveChanged(); // an applied image turns the animation off
      if (what === "config" && $("#tab-settings").classList.contains("active")) loadSettings();
      else render();
    } catch { /* app restarting */ }
  });
  es.onerror = () => { $("#status").textContent = "reconnecting…"; };
  es.addEventListener("hello", () => refresh().catch(() => {}));
}

window.addEventListener("beforeunload", (e) => {
  if (S.calibrating) navigator.sendBeacon && fetch("/api/calibrate", { method: "POST", body: JSON.stringify({ stop: true }), headers: { "Content-Type": "application/json" }, keepalive: true });
  if (isDirty()) { e.preventDefault(); e.returnValue = ""; }
});

$$("nav button").forEach((b) => b.addEventListener("click", () => switchTab(b.dataset.tab)));
try { $("#chkPersp").checked = localStorage.getItem("spanwall.persp") !== "0"; } catch (e) { /* default on */ }
$("#chkPersp").addEventListener("change", (e) => { try { localStorage.setItem("spanwall.persp", e.target.checked ? "1" : "0"); } catch (err) { /* ignore */ } render(); });
initCanvas(); initToolbar(); initSide(); initSideGrip(); initWelcome(); initPhoto(); initLibrary(); initWallhaven(); initDesktops(); initSettings();
refresh().then(showWelcomeIfNeeded).then(() => liveChanged()).catch(fail); // live-ui.js loads after this file
listen();

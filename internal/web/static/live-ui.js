// Live (animated ASCII) wallpaper in the editor. The Layout tab follows what
// is on the desktop: with a live wallpaper on, it is the layout editor with
// the scene's whole canvas running behind the monitors (#liveBg, the page in
// editor mode), positioned with the image tools (Edit position); that shows on
// the desktop as you drag. The side
// panel has the scene's settings and look (colour theme, character set), which
// save by themselves with undo and earlier versions, its position, its
// details, and a snapshot picker. The Library shows scenes next to images.
const LV = { st: null, scenes: [], on: false, code: null, snapQ: [], snapping: null,
  schema: {}, vals: {}, err: {}, bgKey: "", deskOf: null, deskKey: "", viewPending: false, pushTimer: 0, lastPush: "",
  saves: {}, hist: {}, seq: 0, got: 0, // saving and undo of settings, per scene; order of status requests
  preview: null, wasEnabled: null }; // preview: "live" or "image" shown in the editor instead of what is on the desktop

const THEME_NAMES = [["", "Scene's own colours"], ["phosphor", "Green phosphor"], ["amber", "Amber"], ["ice", "Ice"], ["mono", "Mono"],
  ["synthwave", "Synthwave"], ["ocean", "Ocean"], ["blood", "Blood"], ["custom", "Custom…"]];
const CHARSET_NAMES = [["", "Scene's own characters"], ["ascii", "ASCII"], ["blocks", "Blocks ░▒▓█"], ["braille", "Braille ⣿"],
  ["katakana", "Katakana ｱ"], ["binary", "Binary 01"], ["dots", "Dots ·•●"], ["lines", "Lines ─┼╬"]];

const liveScene = (name) => LV.scenes.find((s) => s.name === name) || null;
const liveCur = () => (LV.st ? liveScene(LV.st.scene) : null);
const bgFrame = () => $("#liveBg");
const tellBg = (msg) => { const f = bgFrame(); if (f && f.contentWindow) f.contentWindow.postMessage(msg, location.origin); };

async function liveLoadScenes() {
  const seq = ++LV.seq, revs = liveRevs();
  try {
    const st = await api("/api/live");
    if (seq < LV.got) return LV.st; // a newer answer is already in
    LV.got = seq; LV.st = st; LV.scenes = st.scenes || [];
    liveAdopt(revs);
  } catch (e) { if (!LV.st) LV.scenes = []; }
  // the desktop switched between a live and a still wallpaper: drop any preview
  if (LV.st && LV.st.enabled !== LV.wasEnabled) { LV.wasEnabled = LV.st.enabled; LV.preview = null; }
  return LV.st;
}

// The Layout tab shows what is on the desktop (a live scene or an image),
// unless the Library asked to preview the other kind.
async function liveSyncMode() {
  if (!LV.st) return;
  const want = LV.preview ? LV.preview === "live" : !!LV.st.enabled;
  if (want === LV.on) return;
  if (want) await liveEnter(); else liveLeave();
}

// ---- the Live view ---------------------------------------------------------------------

function liveViews() {
  const name = LV.st && LV.st.scene;
  return name ? [{ key: "live:" + name, live: true, scene: name, img: null, ids: null, b: bbox() }] : [];
}
const liveHref = () => "";

async function liveLoadFrame(v) {
  if (S.framesLoading[v.key]) return;
  S.framesLoading[v.key] = true;
  try {
    const r = await api("/api/live/frame?scene=" + encodeURIComponent(v.scene));
    const f = r.frame;
    S.frames[v.key] = { live: true, scene: v.scene, w: r.width, h: r.height, def: r.default.zoom,
      zoom: f.zoom, dx: f.dx || 0, dy: f.dy || 0, flipX: !!f.flipX, flipY: !!f.flipY, rotate: f.rotate || 0 };
    S.framesSaved[v.key] = frameVals(S.frames[v.key]);
    LV.lastPush = JSON.stringify(S.framesSaved[v.key]);
  } catch (e) { S.framesLoading[v.key] = false; return; }
  fit(); render();
}

// liveFitBox grows the monitors' box to the scene's canvas, turned as framed.
function liveFitBox(b) {
  const v = liveViews()[0], f = v && S.frames[v.key];
  if (!f) return b;
  const r = imgRect(b, f), cx = r.x + r.w / 2, cy = r.y + r.h / 2;
  let x0 = b.x0, y0 = b.y0, x1 = b.x1, y1 = b.y1;
  for (const [x, y] of [[r.x, r.y], [r.x + r.w, r.y], [r.x, r.y + r.h], [r.x + r.w, r.y + r.h]]) {
    const [px, py] = turnPt(x, y, cx, cy, f.rotate || 0);
    x0 = Math.min(x0, px); y0 = Math.min(y0, py); x1 = Math.max(x1, px); y1 = Math.max(y1, py);
  }
  return { x0, y0, x1, y1, w: x1 - x0, h: y1 - y0 };
}

function liveForgetFrames() {
  for (const k of Object.keys(S.frames)) if (k.startsWith("live:")) { delete S.frames[k]; delete S.framesSaved[k]; S.framesLoading[k] = false; }
}

// liveDeskKey changes when the saved layout does: the page lays the scene out on
// the layout it loaded with, so it has to load again then.
function liveDeskKey() {
  if (LV.deskOf !== S.saved) { LV.deskOf = S.saved; LV.deskKey = JSON.stringify(S.saved || null); }
  return (S.status ? S.status.activeLayout : "") + LV.deskKey;
}

// liveShapes: each monitor as the editor outlines it (corners in desk mm: top
// left, top right, bottom left, bottom right).
function liveShapes() {
  return (S.displays || []).filter((d) => S.cur[d.id]).map((d) => {
    const p = S.cur[d.id], q = viewQuad(p), x = p.xMM, y = p.yMM, r = x + W(d), b = y + Hh(d);
    return q ? [q[0], q[1], q[2], q[3], q[6], q[7], q[4], q[5]] : [x, y, r, y, x, b, r, b];
  });
}

// The background frame: the page in editor mode, for the current scene.
function liveSetBg(scene) {
  const wrap = $("#canvasWrap");
  let f = bgFrame();
  if (!scene || !$("#tab-layout").classList.contains("active")) { if (f) f.remove(); LV.bgKey = ""; return; }
  const s = liveScene(scene), key = scene + "@" + (s ? s.version : "") + "@" + liveDeskKey();
  if (f && key === LV.bgKey) return;
  LV.bgKey = key;
  if (!f) { f = document.createElement("iframe"); f.id = "liveBg"; f.title = "Live scene"; wrap.insertBefore(f, wrap.firstChild); }
  f.src = `/live/?editor=1&scene=${encodeURIComponent(scene)}`;
}

// After each editor render: the background follows the view and the framing
// (next animation frame), and the desktop follows the framing (throttled).
function liveAfterRender() {
  if (LV.st && bgFrame()) liveSetBg(LV.st.scene); // loads again if the layout was saved or recalibrated
  if (!LV.viewPending) {
    LV.viewPending = true;
    requestAnimationFrame(() => { LV.viewPending = false; liveSendView(); });
  }
  const f = S.frames["live:" + (LV.st && LV.st.scene)];
  if (f && JSON.stringify(frameVals(f)) !== LV.lastPush && !LV.pushTimer) LV.pushTimer = setTimeout(() => { LV.pushTimer = 0; livePushFrame(); }, 120);
}

function liveSendView() {
  const f = S.frames["live:" + (LV.st && LV.st.scene)];
  tellBg({ type: "view", vb: S.vb, shapes: liveShapes(), frame: f ? frameVals(f) : null });
}

function livePushFrame() {
  const f = S.frames["live:" + (LV.st && LV.st.scene)];
  if (!f) return;
  const vals = frameVals(f), key = JSON.stringify(vals);
  if (key === LV.lastPush) return;
  LV.lastPush = key;
  api("/api/live/frame", Object.assign({ scene: f.scene, preview: true }, vals)).catch(() => {});
}

async function liveEnter() {
  LV.on = true;
  $("#tab-layout").classList.add("live-mode");
  setEdit(null); // locked, like an image
  // The animation follows the active layout, so frame against that one.
  if (S.status && S.view !== S.status.activeLayout && !isDirty()) { S.view = S.status.activeLayout; S.cur = {}; await loadLayout(); }
  liveRefresh();
}

function liveLeave() {
  // unsaved framing: put the desktop back as saved
  const f = S.frames["live:" + (LV.st && LV.st.scene)], saved = f && S.framesSaved["live:" + f.scene];
  if (f && saved && frameDiff(f, saved)) { Object.assign(f, saved); livePushFrame(); }
  LV.on = false;
  S.edit = null; S.moveImg = false; S.undo = [];
  $("#tab-layout").classList.remove("live-mode");
  $("#liveCode").classList.add("hidden");
  liveForgetFrames();
  liveSetBg("");
  LV.fitFor = null;
  fit(); render();
}

function liveTab(active) {
  if (!LV.on) return;
  if (active) liveRefresh();
  else liveSetBg("");
}

function liveRefresh() {
  const st = LV.st;
  if (!st) return;
  if (!LV.on) return;
  liveSetBg(st.scene);
  // refit only when the scene changes; a settings save must not move the view
  if (S.displays && S.displays.length) { if (LV.fitFor !== st.scene) { LV.fitFor = st.scene; fit(); } render(); }
}

async function liveSet(body, msg) {
  await api("/api/live", body);
  if (msg) toast(msg);
  await liveLoadScenes();
  await liveSyncMode();
  liveRefresh();
  liveRefreshLib();
}

async function livePick(name) {
  if (LV.st && name === LV.st.scene) return;
  if (frameDirty() && !confirm("Discard unsaved changes to this scene's framing?")) return;
  liveForgetFrames();
  await liveSet({ scene: name });
}

// ---- settings ---------------------------------------------------------------------------
//
// Every change shows in the editor at once, is saved by itself a moment later
// and goes to the desktop with that save. The bar at the top of the panel says
// which of those has happened, and has undo, redo and earlier versions.

const LOOK = { _theme: { label: "Colours", default: "" }, _tintA: { label: "Dark", default: "#0a3d2a" }, _tintB: { label: "Bright", default: "#c8ffe0" },
  _charset: { label: "Characters", default: "" }, _cellMM: { label: "Detail", default: 0 } };
const CELL_NAMES = [["0", "Scene's own"], ["3", "3 mm"], ["2.5", "2.5 mm (more detail)"], ["2", "2 mm (high, more GPU)"], ["1.6", "1.6 mm (very high)"], ["1.3", "1.3 mm (maximum, heavy)"]];

const canon = (o) => JSON.stringify(Object.keys(o || {}).sort().map((k) => [k, o[k]]));
const store = {
  get(k, d) { try { const v = JSON.parse(localStorage.getItem("snapmural." + k)); return v === null ? d : v; } catch (e) { return d; } },
  set(k, v) { try { localStorage.setItem("snapmural." + k, JSON.stringify(v)); } catch (e) { /* private window */ } },
};

// The scene's settings that were changed from its own (the rest use its defaults).
function liveValues(name) {
  if (!LV.vals[name]) LV.vals[name] = Object.assign({}, (LV.st && LV.st.params && LV.st.params[name]) || {});
  return LV.vals[name];
}
const liveDecl = (name, k) => LOOK[k] || ((LV.schema[name] || {}).params || {})[k];
const liveValIn = (name, vals, k) => { const v = k in vals ? vals[k] : (liveDecl(name, k) || {}).default; return k === "_cellMM" ? +v || 0 : v; };
const liveVal = (name, k) => liveValIn(name, liveValues(name), k);
const sameVal = (a, b) => a === b || (typeof a === "number" && typeof b === "number" ? Math.abs(a - b) < 1e-9 : String(a ?? "") === String(b ?? ""));

// What a value is called in the panel.
function liveSay(name, k, v) {
  const d = liveDecl(name, k) || {}, pick = (list) => (list.find(([x]) => x === String(v || (k === "_cellMM" ? 0 : ""))) || [0, String(v)])[1];
  if (k === "_theme") return pick(THEME_NAMES);
  if (k === "_charset") return pick(CHARSET_NAMES);
  if (k === "_cellMM") return pick(CELL_NAMES);
  if (d.type === "toggle") return v ? "on" : "off";
  return typeof v === "number" ? num(v) : String(v ?? "") || "empty";
}
const num = (v) => String(+(+v).toFixed(4));

// Which settings differ between two sets of values (settings the scene no longer has don't count).
function liveDiff(name, a, b) {
  const keys = [...Object.keys((LV.schema[name] || {}).params || {}), ...Object.keys(LOOK)];
  const custom = [a, b].some((x) => liveValIn(name, x, "_theme") === "custom");
  return keys.filter((k) => (custom || !k.startsWith("_tint")) && !sameVal(liveValIn(name, a, k), liveValIn(name, b, k)));
}
const liveEdited = (name) => liveDiff(name, liveValues(name), {});
const liveLabel = (name, k) => (liveDecl(name, k) || {}).label || k;
function liveSayAll(name, keys, vals, max = 3) {
  const said = keys.slice(0, max).map((k) => `${liveLabel(name, k)}: ${liveSay(name, k, liveValIn(name, vals, k))}`);
  return said.join(", ") + (keys.length > max ? ` and ${keys.length - max} more` : "");
}

// Saving. One request at a time for each scene, always with the newest values;
// a failed save keeps the values and tries again.
const liveSaver = (name) => LV.saves[name] || (LV.saves[name] = { timer: 0, busy: false, want: false, err: "", at: 0, rev: 0 });
const livePending = (name) => { const s = LV.saves[name]; return !!s && (s.busy || s.want); };

function liveCommit(name) { // after LV.vals[name] changed
  const s = liveSaver(name);
  s.rev++; s.want = true; s.err = "";
  if (LV.st && LV.st.scene === name) tellBg({ type: "params", params: liveValues(name) }); // the editor's view at once
  clearTimeout(s.timer);
  s.timer = setTimeout(() => liveSend(name), 300);
  liveSyncControls();
}

async function liveSend(name) {
  const s = liveSaver(name);
  clearTimeout(s.timer);
  if (s.busy || !s.want) return;
  s.want = false; s.busy = true; liveShowSaved();
  try { await api("/api/live/params", { scene: name, params: liveValues(name) }); s.err = ""; s.at = Date.now(); }
  catch (e) { s.err = e.message || "Snapmural isn't answering"; s.want = true; s.timer = setTimeout(() => liveSend(name), 4000); }
  s.busy = false;
  if (s.want && !s.err) liveSend(name);
  liveShowSaved();
  if (!s.err && !s.want) setTimeout(liveShowSaved, 3600); // "just saved" settles down
}
addEventListener("pagehide", () => { // closing the tab right after a change still saves it
  for (const [name, s] of Object.entries(LV.saves)) if (s.want) fetch("/api/live/params", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ scene: name, params: liveValues(name) }), keepalive: true });
});

// Settings changed somewhere else (Claude, another tab): take them over, unless
// something was edited here since the request for them went out.
const liveRevs = () => Object.fromEntries(Object.keys(LV.vals).map((n) => [n, livePending(n) ? -1 : liveSaver(n).rev]));
function liveAdopt(revs) {
  for (const name of Object.keys(LV.vals)) {
    if (!(name in revs) || livePending(name) || liveSaver(name).rev !== revs[name]) continue;
    const theirs = (LV.st.params && LV.st.params[name]) || {};
    if (canon(theirs) === canon(LV.vals[name])) continue;
    liveRemember(name, null);
    LV.vals[name] = Object.assign({}, theirs); liveSaver(name).rev++;
    if (LV.st.scene === name) { tellBg({ type: "params", params: theirs }); liveSyncControls(); }
  }
}

// Undo. Dragging one slider is one step.
const liveHist = (name) => LV.hist[name] || (LV.hist[name] = { undo: [], redo: [], key: null, at: 0, edited: 0 });

function liveRemember(name, key) {
  const h = liveHist(name), now = Date.now(), vals = Object.assign({}, liveValues(name));
  if (key !== null && h.key === key && now - h.at < 900) { h.at = now; return; }
  h.undo.push(vals); if (h.undo.length > 100) h.undo.shift();
  h.redo = []; h.key = key; h.at = now;
  // Earlier versions, kept in this browser: how it was before each sitting.
  if (now - h.edited > 10 * 60e3 && liveDiff(name, vals, {}).length) {
    const all = store.get("versions", {}), list = (all[name] || []).filter((v) => canon(v.vals) !== canon(vals));
    all[name] = [{ at: now, vals }, ...list].slice(0, 6);
    store.set("versions", all);
  }
  h.edited = now;
}

function liveStep(from, to, word) {
  const name = LV.st && LV.st.scene, h = name && liveHist(name);
  if (!h || !h[from].length) return;
  const was = Object.assign({}, liveValues(name)), next = h[from].pop();
  h[to].push(was); h.key = null; h.edited = Date.now();
  LV.vals[name] = next; liveCommit(name);
  const d = liveDiff(name, was, next);
  toast(d.length ? `${word} ${liveSayAll(name, d, next)}` : `${word} the last change`);
  liveFlash(d);
}
const liveUndo = () => liveStep("undo", "redo", "Undone.");
const liveRedo = () => liveStep("redo", "undo", "Redone.");

// Replace all values: an earlier version, or {} for the original.
function liveUse(name, vals, msg) {
  const d = liveDiff(name, liveValues(name), vals);
  liveRemember(name, null);
  LV.vals[name] = Object.assign({}, vals); liveCommit(name);
  toast(msg, false, { label: "Undo", run: liveUndo });
  liveFlash(d);
}

function liveChange(name, k, v) {
  if (sameVal(liveVal(name, k), v)) return;
  liveRemember(name, k);
  liveValues(name)[k] = v; liveCommit(name);
}

function liveResetOne(name, k) {
  liveRemember(name, null);
  delete liveValues(name)[k]; liveCommit(name);
  liveFlash([k]);
}

function liveFlash(keys) { // where the change happened
  for (const k of keys) {
    const el = $(`#side [data-set="${CSS.escape(k)}"]`);
    if (!el) continue;
    el.classList.remove("flash"); void el.offsetWidth; el.classList.add("flash");
  }
}

function liveSetRow(k, d) {
  const id = `lp-${esc(k)}`, key = esc(k), label = esc(d.label || k);
  const head = `<label for="${id}">${label}</label><button class="back" data-lback="${key}" aria-label="Reset ${label}">↺</button>`;
  const row = (kind, control, attrs = "") => `<div class="set ${kind}" data-set="${key}" ${attrs}>${head}${control}</div>`;
  const options = (list) => list.map(([v, l]) => `<option value="${esc(v)}">${esc(l)}</option>`).join("");
  switch (d.type) {
    case "range": {
      const nr = (v, or) => (v != null && isFinite(+v) ? +v : or), min = nr(d.min, 0), max = nr(d.max, 1), p = Math.max(0, Math.min(1, (d.default - min) / (max - min || 1)));
      return row("range", `<input class="num" type="text" inputmode="decimal" data-num="${key}" aria-label="${label}, type a value" title="Type any value, even outside the slider's range">
        <span class="track" style="--def:${p}"><input id="${id}" type="range" data-lp="${key}" min="${min}" max="${max}" step="${nr(d.step, 0.01)}"></span>`);
    }
    case "color": return row("", `<input id="${id}" type="color" data-lp="${key}">`);
    case "toggle": return row("", `<input id="${id}" type="checkbox" role="switch" data-lp="${key}">`);
    case "select": return row("list", `<select id="${id}" data-lp="${key}">${options((d.options || []).map((o) => [o, o]))}</select>`);
    case "list": return row("list", `<select id="${id}" data-lp="${key}">${options(d.list)}</select>`, d.title ? `title="${esc(d.title)}"` : "");
    default: return row("list", `<input id="${id}" type="text" data-lp="${key}" spellcheck="false">`);
  }
}

// Values into the controls, reset buttons, counts. The rows themselves are only
// built again when the scene or its list of settings changes.
function liveSyncControls() {
  const name = LV.st && LV.st.scene, side = $("#side");
  if (!LV.on || !name || side.dataset.mode !== "live") return;
  for (const row of $$("[data-set]", side)) {
    const k = row.dataset.set, d = liveDecl(name, k);
    if (!d) continue;
    const v = liveVal(name, k), el = $("[data-lp]", row), n = $("[data-num]", row), edited = !sameVal(v, liveValIn(name, {}, k));
    if (el.type === "checkbox") el.checked = !!v;
    else if (el.value !== String(v ?? "") && !(el.type === "text" && el === document.activeElement)) {
      if (el.tagName === "SELECT" && ![...el.options].some((o) => o.value === String(v ?? ""))) el.add(new Option(`${v} (custom)`, String(v))); // set from outside the panel
      el.value = String(v ?? "");
    }
    if (n && n !== document.activeElement) n.value = num(v);
    if (el.type === "range") $(".track", row).style.setProperty("--at", Math.max(0, Math.min(1, (v - el.min) / (el.max - el.min || 1))));
    row.classList.toggle("edited", edited);
    const b = $("[data-lback]", row);
    b.title = `Back to the original: ${liveSay(name, k, liveValIn(name, {}, k))}`; b.disabled = !edited;
    if (k === "_charset" || k === "_cellMM") row.classList.toggle("hidden", !!(liveScene(name) || {}).video); // a video has no characters
    if (k === "_tintA" || k === "_tintB") row.classList.toggle("hidden", liveVal(name, "_theme") !== "custom");
  }
  const edited = liveEdited(name);
  for (const s of $$("[data-count]", side)) {
    const c = edited.filter((k) => (s.dataset.count === "look") === (k in LOOK)).length;
    s.textContent = c ? `${c} changed` : "";
  }
  liveShowSaved();
}

// The bar: is it saved, is it on the desktop, and the ways back.
function liveShowSaved() {
  const bar = $("#liveBar"), st = LV.st;
  if (!bar || !st || !LV.on) return;
  const name = st.scene, s = liveSaver(name), h = liveHist(name), edited = liveEdited(name);
  const on = st.enabled && st.running, fresh = s.at && Date.now() - s.at < 3500;
  const [state, text] = s.err ? ["error", "Not saved yet"] : s.busy || s.want ? ["saving", "Saving…"] :
    [fresh ? "fresh" : "saved", on ? (fresh ? "Saved and on your desktop" : st.paused ? `On your desktop, paused: ${st.paused}` : "Saved, on your desktop") : st.enabled ? "Saved, the desktop is starting" : "Saved, not on your desktop"];
  bar.dataset.state = state;
  const say = (el, v) => { if (el.textContent !== v) el.textContent = v; };
  say($("#liveSaved"), text);
  say($("#liveSavedMore"), s.err ? `${s.err}. Your change is kept here and tried again.` : edited.length ? `${edited.length} setting${edited.length > 1 ? "s" : ""} changed from the original` : "Everything is at its original setting");
  $("#liveRetry").classList.toggle("hidden", !s.err);
  const next = (list, word) => { const v = list[list.length - 1], d = v && liveDiff(name, liveValues(name), v); return !v ? `Nothing to ${word}` : `${word[0].toUpperCase() + word.slice(1)}: ${d.length ? liveSayAll(name, d, v) : "last change"}`; };
  $("#liveUndo").disabled = !h.undo.length; $("#liveUndo").title = next(h.undo, "undo") + " (Ctrl+Z)";
  $("#liveRedo").disabled = !h.redo.length; $("#liveRedo").title = next(h.redo, "redo") + " (Ctrl+Y)";
  $("#liveOriginal").disabled = !edited.length;
  if (!$("#liveVersions").classList.contains("hidden")) liveShowVersions();
}

const liveWhen = (at) => { const d = new Date(at), today = new Date().toDateString() === d.toDateString(); return (today ? "Today" : d.toLocaleDateString(undefined, { month: "short", day: "numeric" })) + " " + d.toLocaleTimeString(undefined, { hour: "2-digit", minute: "2-digit" }); };

function liveShowVersions() {
  const name = LV.st.scene, now = liveValues(name), list = store.get("versions", {})[name] || [];
  const row = (id, title, vals) => {
    const same = !liveDiff(name, now, vals).length, d = liveDiff(name, vals, {});
    return `<button data-lver="${id}" ${same ? "disabled" : ""}><b>${esc(title)}${same ? " (in use)" : ""}</b><span>${d.length ? esc(liveSayAll(name, d, vals, 4)) : "As the scene was made"}</span></button>`;
  };
  put($("#liveVersions"), list.map((v, i) => row(i, `Before your changes, ${liveWhen(v.at)}`, v.vals)).join("") + row("original", "Original", {}) +
    (list.length ? "" : `<div class="note">When you change something, how it was before is kept here.</div>`));
}
function liveToggleVersions(show) {
  const box = $("#liveVersions"); if (!box) return;
  box.classList.toggle("hidden", !show); $("#liveHistory").setAttribute("aria-expanded", String(!!show));
  if (show) liveShowVersions();
}

function liveSettingsHTML(name) {
  const sc = LV.schema[name];
  return !sc ? `<div class="muted">Loading…</div>` : Object.entries(sc.params || {}).map(([k, d]) => liveSetRow(k, d)).join("") || `<div class="muted">This scene has no settings of its own.</div>`;
}
const liveLookHTML = () => liveSetRow("_theme", { ...LOOK._theme, type: "list", list: THEME_NAMES }) + liveSetRow("_tintA", { ...LOOK._tintA, type: "color" }) + liveSetRow("_tintB", { ...LOOK._tintB, type: "color" }) +
  liveSetRow("_charset", { ...LOOK._charset, type: "list", list: CHARSET_NAMES }) +
  liveSetRow("_cellMM", { ...LOOK._cellMM, type: "list", list: CELL_NAMES, title: "Smaller characters show more detail and cost more to draw" });

function liveAllHTML() {
  const st = LV.st;
  return `<div class="set list"><label for="liveFps">Frame rate</label><select id="liveFps" data-lall="fps">${[[0, "Each scene's own"], ...[10, 15, 20, 24, 30, 60].map((n) => [n, n + " fps"])].map(([v, l]) => `<option value="${v}" ${v === (st.fps || 0) ? "selected" : ""}>${l}</option>`).join("")}</select></div>
    <div class="set"><label for="liveChar">Character height, mm</label><input id="liveChar" class="num" type="text" inputmode="decimal" data-lall="charMM" placeholder="auto" value="${st.charMM || ""}"></div>
    <div class="note">Used by every live wallpaper. Empty means each scene's own.</div>`;
}

// ---- side panel ---------------------------------------------------------------------------

function liveSection(id, title, body, open = true) {
  const o = store.get("sections", {});
  return `<details class="sec" data-sec="${id}" ${(id in o ? o[id] : open) ? "open" : ""}><summary>${title}</summary><div class="secbody">${body}</div></details>`;
}

function liveRenderSide() {
  const side = $("#side"), st = LV.st;
  if (!st) { side.innerHTML = `<div class="empty">Loading…</div>`; return; }
  if (side.dataset.mode !== "live") {
    side.dataset.mode = "live"; side.dataset.for = ""; side.classList.add("live-side");
    side.innerHTML = `<div class="sidehead">
        <div class="sidetabs"><button data-ltab="settings">Settings</button><button data-ltab="scenes">Scenes</button></div>
        <div id="liveBar" class="livebar">
          <div class="savestate" role="status" aria-live="polite"><i class="dot"></i><div><b id="liveSaved"></b><span id="liveSavedMore"></span></div><button id="liveRetry" class="hidden">Try now</button></div>
          <div class="barbtns"><button id="liveUndo" aria-label="Undo">↶ Undo</button><button id="liveRedo" aria-label="Redo">↷ Redo</button><span class="grow"></span>
            <button id="liveHistory" aria-expanded="false" aria-controls="liveVersions" title="How this scene was set before">Versions</button><button id="liveOriginal" title="Every setting of this scene back to how it was made. You can undo it.">Reset all</button></div>
          <div id="liveVersions" class="versions hidden"></div>
        </div></div>
      <div data-lpane="settings"><div id="liveInfo"></div>
        ${liveSection("scene", `This scene <span data-count="scene"></span>`, `<div id="liveSettings"></div>`)}
        ${liveSection("look", `Colours and characters <span data-count="look"></span>`, liveLookHTML())}
        ${liveSection("place", "Position on your desk", `<div id="livePlace"></div>`)}
        ${liveSection("all", "All live wallpapers", `<div id="liveAll"></div>`, false)}
        ${liveSection("about", "Scene details and code", `<div id="liveAbout"></div>`, false)}</div>
      <div data-lpane="scenes"><input id="liveFind" type="search" placeholder="Find a scene" aria-label="Find a scene" spellcheck="false"><div id="livePicks" class="picks"></div>
      <div class="note">Scenes are files in <span id="liveDirNote"></span>: edit them there, here, or ask Claude to write one. The slideshow is in the Library.</div></div>`;
  }
  liveShowTab();
  const s = liveCur() || { name: st.scene, title: st.scene };
  $("#liveDirNote").textContent = st.scenesDir;
  const f = S.frames["live:" + st.scene];
  const on = st.enabled && st.running;
  const fps = st.fps || s.fps || 30, ch = st.charMM || s.charMM || 4.2;
  const rel = f ? f.zoom / (f.def || 1.5) : 1; // 1 = the canvas at 1:1 on the monitors
  const fr = f ? imgRect(bbox(), f) : null;
  const p = st.page, err = LV.err[st.scene] || (on && p && p.error ? { message: p.error, line: p.line } : null);
  put($("#liveInfo"), `<div class="scenehead"><h3>${esc(s.title)}</h3><button data-lrate="fav" data-n="${esc(s.name)}" class="star ${s.rating === "fav" ? "on" : ""}" aria-pressed="${s.rating === "fav"}" aria-label="Favourite" title="Favourite: comes up more often in the slideshow">★</button></div>
    <div class="id">${esc(s.description || "")}</div>
    ${err ? `<div class="err">Error${err.line ? ` at line ${err.line}` : ""}: ${esc(err.message)}</div>` : ""}
    ${st.enabled ? "" : `<div class="callout">Your desktop shows an image. Changes here only show in this preview.<button data-lside="show" class="primary">Show on desktop</button></div>`}`);
  const moved = f && S.framesSaved["live:" + st.scene] && frameDiff(f, S.framesSaved["live:" + st.scene]);
  const where = f ? `${rel.toFixed(2)}× zoom` + (fr ? `, moved ${Math.round(f.dx * fr.w)}, ${Math.round(f.dy * fr.h)} mm` : "") + (f.rotate ? `, turned ${r1(f.rotate)}°` : "") + (f.flipX || f.flipY ? ", mirrored" : "") : "Loading…";
  const plain = f && !frameDiff(f, { zoom: f.def || 1.5, dx: 0, dy: 0 });
  put($("#livePlace"), `<div class="placestate ${moved ? "moved" : ""}"><b>${moved ? "Changed, not saved yet" : "Saved"}</b><span>${esc(where)}</span></div>
    ${S.edit === "image" ? `<div class="note">Editing now. Your desktop follows along, and goes back if you press Cancel.</div>` :
    `<div class="row"><button data-lplace="edit" ${f ? "" : "disabled"}>Edit position</button><button data-lplace="reset" ${plain || !f ? "disabled" : ""} title="The original size, centred. You can look first: nothing is kept until you press Save.">Back to original</button></div>`}`);
  const kv = [
    ["Desktop", on ? "showing this scene" : st.enabled ? "starting…" : "showing an image"],
    ["Frame rate", `${fps} fps` + (st.fps ? ` (scene's own ${s.fps || 30})` : " (scene's own)")],
    ["Characters", `${(ch * rel).toFixed(1)} mm tall on screen` + (Math.abs(rel - 1) > 0.005 ? ` (${ch} mm at 1:1)` : "")],
    f ? ["Canvas", `${Math.round(f.w)} × ${Math.round(f.h)} mm, ${(f.w / Math.max(1, bbox().w)).toFixed(1)}× your monitors`] : null,
    on && p && p.fps !== undefined ? ["Running", `${p.fps} fps, ${p.ms} ms a frame, ${p.cols}×${p.rows} characters`] : null,
    ["File", `${s.file || s.name + ".js"} (${s.user ? (s.builtin ? "edited built-in" : "yours") : "built in"})`],
  ].filter(Boolean);
  put($("#liveAbout"), `<div class="kv">${kv.map(([k, v]) => `<span>${esc(k)}</span><span>${esc(v)}</span>`).join("")}</div>
    <div class="row"><button data-lside="edit">Edit code</button><button data-lside="dup" title="Copy this scene under a new name to make it your own">Duplicate</button>
      <button data-lrate="ban" data-n="${esc(s.name)}" class="${s.rating === "ban" ? "on" : ""}" aria-pressed="${s.rating === "ban"}" title="Never shown by the slideshow">${s.rating === "ban" ? "Skipped in slideshow" : "Skip in slideshow"}</button>
      ${s.user ? `<button data-lside="del" class="danger" title="${s.builtin ? "Remove your edit and go back to the built-in scene" : "Delete this scene"}">${s.builtin ? "Revert to built-in" : "Delete"}</button>` : ""}</div>`);
  const sets = $("#liveSettings"), setKey = st.scene + JSON.stringify(LV.schema[st.scene] || null);
  if (sets.dataset.key !== setKey) {
    if (sets.dataset.scene !== st.scene) { sets.dataset.scene = st.scene; side.scrollTop = 0; liveToggleVersions(false); }
    sets.dataset.key = setKey; sets.innerHTML = liveSettingsHTML(st.scene);
  }
  liveSyncControls();
  for (const [id, html] of [["liveAll", liveAllHTML()]]) { const el = $("#" + id); if (!el.contains(document.activeElement) || document.activeElement.type === "checkbox") put(el, html); }
  const q = $("#liveFind").value.trim().toLowerCase(), found = LV.scenes.filter((x) => !q || (x.title + " " + x.name + " " + (x.description || "")).toLowerCase().includes(q));
  put($("#livePicks"), found.map((x) => `<button class="pick ${x.name === st.scene ? "sel" : ""} ${x.rating === "ban" ? "banned" : ""}" data-lpick="${esc(x.name)}" title="${esc(x.description || "")}">` +
    (x.thumb ? `<img loading="lazy" alt="" src="/api/live/thumb?name=${encodeURIComponent(x.name)}&v=${encodeURIComponent(x.version)}">` : `<div class="pending">snapshot…</div>`) +
    `<span>${x.rating === "fav" ? "★ " : ""}${esc(x.title)}</span></button>`).join("") || `<div class="muted">No scene matches.</div>`);
  for (const x of LV.scenes) if (!x.thumb) liveSnap(x.name);
}

function liveShowTab() {
  let t = "settings";
  try { t = localStorage.getItem("snapmural.liveTab") || t; } catch (e) { /* ignore */ }
  for (const b of $$("[data-ltab]")) { b.classList.toggle("active", b.dataset.ltab === t); b.setAttribute("aria-pressed", String(b.dataset.ltab === t)); }
  for (const p of $$("[data-lpane]")) p.classList.toggle("hidden", p.dataset.lpane !== t);
  $("#liveBar").classList.toggle("hidden", t !== "settings");
}

$("#side").addEventListener("click", async (e) => {
  if (!LV.on) return;
  const on = (sel) => e.target.closest(sel), name = LV.st.scene;
  const tb = on("[data-ltab]");
  if (tb) { try { localStorage.setItem("snapmural.liveTab", tb.dataset.ltab); } catch (err) { /* ignore */ } liveShowTab(); $("#side").scrollTop = 0; return; }
  if (on("#liveUndo")) return liveUndo();
  if (on("#liveRedo")) return liveRedo();
  if (on("#liveRetry")) return void liveSend(name);
  if (on("#liveHistory")) return liveToggleVersions($("#liveVersions").classList.contains("hidden"));
  if (on("#liveOriginal")) return liveUse(name, {}, "Every setting is back to the original.");
  const back = on("[data-lback]"), ver = on("[data-lver]"), place = on("[data-lplace]");
  if (back) return liveResetOne(name, back.dataset.lback);
  if (ver) {
    const v = ver.dataset.lver === "original" ? { vals: {} } : (store.get("versions", {})[name] || [])[+ver.dataset.lver];
    if (v) liveUse(name, v.vals, ver.dataset.lver === "original" ? "Every setting is back to the original." : `Back to how it was, ${liveWhen(v.at)}.`);
    return liveToggleVersions(false);
  }
  if (place) { setEdit("image"); if (place.dataset.lplace === "reset") $("#btnResetImg").click(); return; }
  const pk = on("[data-lpick]"), sd = on("[data-lside]"), rt = on("[data-lrate]");
  try {
    if (pk) { await livePick(pk.dataset.lpick); try { localStorage.setItem("snapmural.liveTab", "settings"); } catch (err) { /* ignore */ } liveShowTab(); }
    else if (sd && sd.dataset.lside === "edit") await liveOpenCode(name);
    else if (sd && sd.dataset.lside === "dup") await liveDuplicate(name);
    else if (sd && sd.dataset.lside === "del") await liveDelete(name);
    else if (sd && sd.dataset.lside === "show") await liveSet({ enabled: true }, "Showing on the desktop");
    else if (rt) await liveRate(rt.dataset.n, rt.dataset.lrate);
  } catch (err) { fail(err); }
});

$("#side").addEventListener("toggle", (e) => { // remember which sections are open
  const d = e.target.closest && e.target.closest("[data-sec]");
  if (d) { const o = store.get("sections", {}); o[d.dataset.sec] = d.open; store.set("sections", o); }
}, true);

$("#side").addEventListener("input", (e) => {
  if (!LV.on) return;
  if (e.target.id === "liveFind") { liveRenderSide(); return; }
  const el = e.target.closest("[data-lp]");
  if (!el) return;
  const name = LV.st.scene, k = el.dataset.lp, d = liveDecl(name, k) || {};
  liveChange(name, k, el.type === "checkbox" ? el.checked : el.type === "range" || k === "_cellMM" ? +el.value : d.type === "select" ? (d.options || []).find((o) => String(o) === el.value) ?? el.value : el.value);
});

// The number beside a slider takes any value; the slider only covers the usual range.
$("#side").addEventListener("focusin", (e) => { if (e.target.matches("input.num")) e.target.select(); });
$("#side").addEventListener("keydown", (e) => {
  const el = e.target;
  if (!LV.on || !el.matches("input.num")) return;
  if (e.key === "Enter") { el.blur(); return; }
  if (e.key === "Escape") { el.value = el.dataset.num ? num(liveVal(LV.st.scene, el.dataset.num)) : LV.st.charMM || ""; el.blur(); return; }
  const k = el.dataset.num, up = e.key === "ArrowUp", d = k && liveDecl(LV.st.scene, k);
  if (d && (up || e.key === "ArrowDown")) {
    e.preventDefault();
    liveChange(LV.st.scene, k, +num(+liveVal(LV.st.scene, k) + (up ? 1 : -1) * (d.step ?? 0.01) * (e.shiftKey ? 10 : 1)));
    el.value = num(liveVal(LV.st.scene, k));
  }
});

$("#side").addEventListener("change", async (e) => {
  if (!LV.on) return;
  const el = e.target;
  if (el.dataset.num) { // typed
    const v = parseFloat(el.value.replace(",", "."));
    if (isFinite(v)) liveChange(LV.st.scene, el.dataset.num, v); else toast("That isn't a number, so nothing changed", true);
    el.value = num(liveVal(LV.st.scene, el.dataset.num));
    return;
  }
  try {
    if (el.dataset.lall) {
      const k = el.dataset.lall, was = LV.st[k] || 0, v = el.value.trim() === "" ? 0 : parseFloat(el.value.replace(",", "."));
      if (!isFinite(v) || v < 0 || (k === "charMM" && v > 40)) { el.value = was || ""; toast("Pick a height from 0 to 40 mm", true); return; }
      if (v === was) return;
      const set = async (x, msg, undo) => { if (k === "charMM" && !frameDirty()) liveForgetFrames(); await liveSet({ [k]: x }); toast(msg, false, undo); };
      await set(v, `Saved for all live wallpapers: ${k === "fps" ? (v ? v + " fps" : "each scene's own frame rate") : v ? v + " mm characters" : "each scene's own characters"}`,
        { label: "Undo", run: () => set(was, "Put back").catch(fail) });
    }
  } catch (err) { fail(err); liveRenderSide(); }
});

addEventListener("keydown", (e) => { // Ctrl+Z and Ctrl+Y for settings, except while typing or positioning
  if (!LV.on || S.edit || !(e.ctrlKey || e.metaKey) || e.altKey || !$("#tab-layout").classList.contains("active")) return;
  const a = document.activeElement, k = e.key.toLowerCase();
  if (a && (a.tagName === "TEXTAREA" || (a.tagName === "INPUT" && !["range", "checkbox", "color"].includes(a.type)))) return;
  if (k === "z" && !e.shiftKey) { e.preventDefault(); liveUndo(); }
  else if (k === "y" || (k === "z" && e.shiftKey)) { e.preventDefault(); liveRedo(); }
});

async function liveRate(name, r) {
  const s = liveScene(name) || { title: name };
  const rating = s.rating === r ? "none" : r;
  await api("/api/live/rate", { name, rating });
  toast(rating === "fav" ? `${s.title} is a favourite` : rating === "ban" ? `${s.title} won't show in the slideshow` : `${s.title}: rating cleared`);
  await liveLoadScenes();
  if (LV.on) render();
  liveRefreshLib();
}

async function liveDuplicate(name) {
  const to = (prompt(`Copy ${name} as (lower-case letters, digits, - and _)`, name + "-copy") || "").trim();
  if (!to) return;
  const r = await api("/api/live/duplicate", { from: name, name: to, activate: LV.on });
  toast(`Made ${r.scene}: it's yours to edit`);
  liveForgetFrames();
  await liveLoadScenes(); liveRefresh();
  liveRefreshLib();
  return r.scene;
}

async function liveDelete(name) {
  const s = liveScene(name) || { title: name };
  const q = s.builtin ? `Remove your edit of ${s.title} and go back to the built-in version?` : `Delete ${s.title} (${name}.js) with its snapshots and settings? This can't be undone.`;
  if (!confirm(q)) return;
  await api("/api/live/delete", { name });
  toast(s.builtin ? `${s.title} is back to the built-in version` : `Deleted ${s.title}`);
  delete LV.vals[name]; delete LV.saves[name]; delete LV.hist[name]; delete LV.schema[name]; delete LV.err[name];
  liveForgetFrames();
  await liveLoadScenes(); liveRefresh();
  liveRefreshLib();
}

// ---- code editor --------------------------------------------------------------------------

async function liveOpenCode(name) {
  const r = await api("/api/live/scene?name=" + encodeURIComponent(name));
  LV.code = r.name;
  $("#liveCodeName").textContent = r.name + ".js" + (r.user ? "" : " (built-in: saving makes your own copy of the same name; Duplicate keeps the original too)");
  $("#liveCodeText").value = r.code;
  $("#liveCode").classList.remove("hidden");
  liveShowCodeError();
}

function liveShowCodeError() {
  const bar = $("#liveCodeErr"), e = LV.code && LV.err[LV.code];
  bar.classList.toggle("hidden", !e);
  if (!e) return;
  bar.textContent = (e.line ? `Line ${e.line}: ` : "") + e.message;
  bar.dataset.line = e.line || "";
}

function liveGotoLine(n) {
  const t = $("#liveCodeText"), lines = t.value.split("\n");
  if (!n || n > lines.length) return;
  let a = 0;
  for (let i = 0; i < n - 1; i++) a += lines[i].length + 1;
  t.focus();
  t.setSelectionRange(a, a + lines[n - 1].length);
  const lh = parseFloat(getComputedStyle(t).lineHeight) || 19;
  t.scrollTop = Math.max(0, (n - 4) * lh);
}

$("#liveCodeErr").addEventListener("click", () => liveGotoLine(+$("#liveCodeErr").dataset.line));
$("#liveCodeClose").addEventListener("click", () => $("#liveCode").classList.add("hidden"));
$("#liveCodeSave").addEventListener("click", async () => {
  try {
    delete LV.err[LV.code]; liveShowCodeError();
    await api("/api/live/scene", { name: LV.code, code: $("#liveCodeText").value, activate: true });
    toast("Saved"); await liveLoadScenes(); liveRefresh();
  } catch (e) { fail(e); }
});
$("#liveCodeText").addEventListener("keydown", (e) => {
  if (e.key === "Tab") { e.preventDefault(); const t = e.target, a = t.selectionStart; t.setRangeText("  ", a, t.selectionEnd, "end"); }
  if (e.key === "s" && (e.ctrlKey || e.metaKey)) { e.preventDefault(); $("#liveCodeSave").click(); }
});

// ---- messages from the background frame and snapshots --------------------------------------

addEventListener("message", (e) => {
  if (e.origin !== location.origin || !e.data) return;
  const d = e.data;
  if (d.snapshot) return liveSnapDone(d.snapshot, d.ok);
  if (d.type === "hello") { liveSendView(); const v = LV.st && LV.vals[LV.st.scene]; if (v) tellBg({ type: "params", params: v }); }
  else if (d.type === "scene") { LV.schema[d.scene] = { params: d.params }; delete LV.err[d.scene]; if (LV.on) render(); liveShowCodeError(); }
  else if (d.type === "error") { LV.err[d.scene] = { message: d.message, line: d.line }; if (LV.on) render(); liveShowCodeError(); }
});

// Server-sent "live" event: something about the animation changed.
async function liveChanged() {
  await liveLoadScenes();
  await liveSyncMode();
  if (LV.on) liveRefresh();
  liveRefreshLib();
}

// ---- live wallpapers in the Library ----------------------------------------

function liveRefreshLib() {
  if ($("#tab-library").classList.contains("active")) { renderLibrary(); showSlideshow(); }
}

// Snapshots: a scene is drawn for a moment in a hidden frame, which saves a
// picture of the desk; one at a time, and again whenever the scene changes.
function liveSnap(name) {
  if (LV.snapping === name || LV.snapQ.includes(name)) return;
  LV.snapQ.push(name);
  liveSnapNext();
}

function liveSnapNext() {
  if (LV.snapping || !LV.snapQ.length) return;
  const name = LV.snapQ.shift();
  LV.snapping = name;
  let f = $("#snapFrame");
  if (!f) { f = document.createElement("iframe"); f.id = "snapFrame"; f.title = "snapshot"; document.body.appendChild(f); }
  f.src = `/live/?snapshot=1&scene=${encodeURIComponent(name)}`;
  clearTimeout(LV.snapTimer);
  LV.snapTimer = setTimeout(() => liveSnapDone(name, false), 12000);
}

async function liveSnapDone(name, ok) {
  if (LV.snapping !== name) return;
  clearTimeout(LV.snapTimer);
  LV.snapping = null;
  $("#snapFrame").src = "about:blank";
  if (ok) {
    await liveLoadScenes();
    if (LV.on) render();
    liveRefreshLib();
    if (SU.on) setupRender();
  }
  liveSnapNext();
}

// What a live wallpaper's card and its menu do in the Library.
async function liveCardAct(name, act) {
  const s = liveScene(name) || { title: name };
  if (act === "fav" || act === "ban") await liveRate(name, act);
  else if (act === "apply") {
    const was = LV.st && LV.st.enabled ? LV.st.scene : "";
    LV.preview = null;
    await liveSet({ scene: name, enabled: true });
    toast(`${s.title} is on your desktop`, false, was && was !== name ? { label: "Undo", run: () => liveSet({ scene: was }, "The one from before is back").catch(fail) } : null);
  } else if (act === "dup") await liveDuplicate(name);
  else if (act === "del") await liveDelete(name);
  else if (act === "share") await liveShare(name);
  else { // open or edit
    if (isDirty() && !confirm("Discard unsaved changes in the Layout tab?")) return;
    if (isDirty()) revertEdits();
    setEdit(null);
    if (name !== (LV.st && LV.st.scene)) { liveForgetFrames(); await api("/api/live", { scene: name }); }
    await liveLoadScenes();
    LV.preview = LV.st.enabled ? null : "live"; // an image is on the desktop: preview the scene
    switchTab("layout");
    await liveSyncMode();
    liveRefresh();
    if (act === "edit") await liveOpenCode(name);
  }
}

// ---- adding videos, GIFs, pictures and shared scenes ------------------------------------------

function liveMake() { $("#fileMake").click(); }
$("#fileMake").addEventListener("change", (e) => { const f = e.target.files[0]; e.target.value = ""; if (f) liveAdd(f); });

// busy shows a long job in the corner; at is 0..1, null hides it.
function busy(text, at) {
  const b = $("#busyBar");
  b.classList.toggle("hidden", at == null);
  if (at != null) { $("span", b).textContent = text; $("i", b).style.setProperty("--at", Math.round(at * 100) + "%"); }
}

// upload sends a file as it is and reports how far it got (fetch can't).
function upload(url, file, text) {
  return new Promise((ok, bad) => {
    const x = new XMLHttpRequest();
    x.open("POST", url);
    x.upload.onprogress = (e) => busy(text, e.lengthComputable ? e.loaded / e.total : 0.5);
    x.onload = () => { busy("", null); let j = null; try { j = JSON.parse(x.responseText); } catch (e) { /* not json */ } if (x.status === 200) ok(j); else bad(new Error((j && j.error) || x.statusText || "That didn't work")); };
    x.onerror = () => { busy("", null); bad(new Error("The file didn't arrive. Is Snapmural still running?")); };
    busy(text, 0); x.send(file);
  });
}

// videoSize opens a video the way the wallpaper will, so one that can't play is refused before it is copied.
function videoSize(file) {
  return new Promise((ok, bad) => {
    const v = document.createElement("video"), url = URL.createObjectURL(file);
    const end = (f, x) => { clearTimeout(t); URL.revokeObjectURL(url); v.removeAttribute("src"); f(x); };
    const no = () => end(bad, new Error(`This PC can't play ${file.name}. MP4 (H.264) and WebM always work; HandBrake is a free app that converts other videos.`));
    const t = setTimeout(no, 15000);
    v.muted = true; v.preload = "auto"; v.onerror = no;
    v.onloadeddata = () => (v.videoWidth ? end(ok, { width: v.videoWidth, height: v.videoHeight }) : no());
    v.src = url;
  });
}

async function liveAdd(file) {
  const ext = (/\.[^.]+$/.exec(file.name) || [""])[0].toLowerCase(), q = (o) => new URLSearchParams(o).toString();
  try {
    let r;
    if (ext === ".snapmural") {
      if (!confirm(`Add the scene in ${file.name}?\n\nScenes are small programs. This one runs sealed off: it can't reach the internet, your files or your settings.`)) return;
      r = await upload("/api/live/import", file, `Adding ${file.name}`);
    } else if (/^\.(mp4|m4v|mov|webm|mkv|ogv)$/.test(ext)) {
      if (file.size > 2 ** 30) throw new Error("That video is over 1 GB. Use a shorter or smaller one.");
      const s = await videoSize(file);
      r = await upload("/api/live/video?" + q({ file: file.name, width: s.width, height: s.height }), file, `Adding ${file.name}`);
      if (s.width < 1920) toast(`Added. At ${s.width}×${s.height} it will look soft across big screens.`);
    } else if (/^\.(gif|jpe?g|png|webp|bmp)$/.test(ext)) {
      r = await upload("/api/live/convert-upload?" + q({ file: file.name }), file, `Turning ${file.name} into text art`);
    } else throw new Error("Snapmural can add videos (MP4, WebM), GIFs, pictures and .snapmural scene files");
    S.libTab = "all"; $("#libFind").value = "";
    if (!$("#tab-library").classList.contains("active")) switchTab("library"); else await loadLibrary();
    const s = liveScene(r.scene) || { title: r.title || r.scene };
    toast(`${s.title} is in your Library`, false, { label: "Put it on my desktop", run: () => liveCardAct(r.scene, "apply").catch(fail) });
  } catch (e) { busy("", null); fail(e); }
}

async function liveShare(name) {
  const s = liveScene(name) || {};
  if (s.user && !s.video && !confirm(`Save ${s.title} as a file to share?\n\nIt holds the scene's code and its settings, nothing else of yours.`)) return;
  const r = await fetch("/api/live/export?name=" + encodeURIComponent(name));
  if (!r.ok) throw new Error((await r.json()).error);
  const a = document.createElement("a");
  a.href = URL.createObjectURL(await r.blob()); a.download = name + ".snapmural"; a.click();
  setTimeout(() => URL.revokeObjectURL(a.href), 60000);
  toast(`Saved ${name}.snapmural in your downloads. Anyone with Snapmural can open it.`);
}

{ // drop files on the Library
  const lib = $("#tab-library"), files = (e) => e.dataTransfer && [...e.dataTransfer.types].includes("Files");
  lib.addEventListener("dragover", (e) => { if (files(e)) { e.preventDefault(); lib.classList.add("over"); } });
  lib.addEventListener("dragleave", (e) => { if (!lib.contains(e.relatedTarget)) lib.classList.remove("over"); });
  lib.addEventListener("drop", (e) => { if (files(e)) { e.preventDefault(); lib.classList.remove("over"); if (e.dataTransfer.files[0]) liveAdd(e.dataTransfer.files[0]); } });
}

try { localStorage.removeItem("snapmural.liveView"); } catch (e) { /* ignore */ } // the old "Live" dropdown entry

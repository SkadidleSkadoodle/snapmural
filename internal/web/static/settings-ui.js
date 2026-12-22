// Settings tab. Switches save at once and can be undone from the message that
// confirms them. Text fields sit in groups (.fields) that show Save and Put
// back while they hold something unsaved; status updates never overwrite those.

const FG = {}; // name -> {el, base, save}

const fieldVals = (el) => $$("input, select", el).map((i) => i.value);
const fieldsDirty = (n) => { const g = FG[n]; return !!g.base && JSON.stringify(fieldVals(g.el)) !== JSON.stringify(g.base); };

function fieldsShow(n) {
  const g = FG[n], d = fieldsDirty(n);
  g.el.classList.toggle("unsaved", d);
  g.bar.classList.toggle("hidden", !d);
}
// fieldsLoad fills a group from the app, unless something in it is being changed.
function fieldsLoad(n, fill) {
  const g = FG[n];
  if (fieldsDirty(n) || (g.base && g.el.contains(document.activeElement) && document.activeElement.tagName !== "BUTTON")) return;
  fill(); g.base = fieldVals(g.el); fieldsShow(n);
}
function fieldGroup(n, save) {
  const el = $(`[data-group="${n}"]`), bar = document.createElement("div");
  bar.className = "row fieldbar hidden";
  bar.innerHTML = `<span class="dirty">Not saved yet</span><button class="primary">Save</button><button>Put back</button>`;
  el.after(bar);
  const g = FG[n] = { el, bar, base: null };
  const run = async () => { if (await save()) { g.base = fieldVals(el); fieldsShow(n); loadSettings(); } };
  const [ok, back] = $$("button", bar);
  ok.addEventListener("click", run);
  back.addEventListener("click", () => { $$("input, select", el).forEach((i, k) => (i.value = g.base[k])); fieldsShow(n); loadSettings(); });
  el.addEventListener("input", () => fieldsShow(n));
  el.addEventListener("change", () => fieldsShow(n));
  el.addEventListener("keydown", (e) => { if (e.key === "Enter" && e.target.tagName === "INPUT") { e.preventDefault(); if (fieldsDirty(n)) run(); } });
}

function cardState(el, state, text) {
  const card = el.closest(".setcard"), s = card && $(".cardstate", card);
  if (!s) return;
  s.dataset.state = state; s.textContent = text;
  clearTimeout(s._t);
  if (state === "saved") s._t = setTimeout(() => { s.textContent = ""; s.dataset.state = ""; }, 3500);
}

// setConfig saves something, says so on its card, and offers the way back.
async function setConfig(el, body, msg, undo) {
  cardState(el, "saving", "Saving…");
  try {
    await api("/api/config", body);
    cardState(el, "saved", "Saved");
    if (msg) toast(msg, false, undo && { label: "Undo", run: () => setConfig(el, undo, "Put back") });
    await loadStatus(); loadSettings();
    return true;
  } catch (e) {
    cardState(el, "error", "Not saved");
    fail(e); loadSettings(); // switches go back to what is really set
    return false;
  }
}

function openSettings(section) {
  switchTab("settings");
  const el = $("#set-" + section);
  if (el) el.scrollIntoView({ block: "start" });
}

function loadSettings() {
  const st = S.status;
  if (!st) return;
  $("#setList").dispatchEvent(new Event("scroll")); // marks the section in view
  const on = (id, v) => ($(id).checked = !!v);
  on("#chkAuto", st.autoSwitch); on("#chkSmart", st.smartFrame); on("#chkAutostart", st.autostart); on("#chkTray", st.tray);
  fieldsLoad("dir", () => { $("#inpDir").value = st.wallpaperDir || ""; });
  $("#about").textContent = `Spanwall ${st.version}. Running for ${st.uptime} (process ${st.pid}). Settings are in ${st.configDir}.`;
  $("#layoutNow").textContent = S.view || st.activeLayout;

  const sy = st.sync || {};
  on("#chkAccent", sy.accent); on("#chkLock", sy.lockScreen);
  $("#lookInfo").textContent = sy.last ? "Last: " + sy.last : sy.accent || sy.lockScreen ? "Takes effect with the next wallpaper." : "";

  const sc = st.schedule || {};
  on("#chkSched", sc.enabled);
  fieldsLoad("sched", () => { $("#schedMode").value = sc.mode || "sun"; if (sc.lat || sc.lon) { $("#inpLat").value = sc.lat; $("#inpLon").value = sc.lon; } });
  $("#sunPick").classList.toggle("hidden", $("#schedMode").value !== "sun");
  $("#schedInfo").textContent = `It's ${sc.period || "?"} now` + (sc.sunrise ? `, sunrise ${sc.sunrise}, sunset ${sc.sunset}` : "") + (sc.mode === "theme" ? ` (Windows is in ${sc.period === "day" ? "light" : "dark"} mode)` : "") +
    `. The Day folder has ${sc.dayCount || 0} wallpapers, the Night folder ${sc.nightCount || 0}.`;

  const so = st.sources || {};
  $$("[data-src]").forEach((c) => (c.checked = !!so[c.dataset.src]));
  fieldsLoad("sources", () => {
    $("#inpSubs").value = so.subreddits || ""; $("#inpQuery").value = so.query || ""; $("#inpMinW").value = so.minWidth || 2560;
    $("#inpNasaKey").value = ""; $("#inpUnsplashKey").value = "";
  });
  $("#inpNasaKey").placeholder = so.nasaKey ? "saved (paste to replace)" : "optional";
  $("#inpUnsplashKey").placeholder = so.unsplashKey ? "saved (paste to replace)" : "none yet";
  $("#srcInfo").textContent = so.lastRun ? `Last check ${new Date(so.lastRun).toLocaleString()}: ${so.lastResult}` : "Not checked yet";

  const ws = st.wallhavenSync || {};
  fieldsLoad("wh", () => { $("#inpWhUser").value = st.wallhavenUser || ""; $("#inpWhKey").value = ""; });
  $("#inpWhKey").placeholder = st.wallhavenKey ? "saved (paste to replace)" : "none yet";
  $("#btnWhKeyRemove").classList.toggle("hidden", !st.wallhavenKey);
  on("#chkWhSync", ws.enabled);
  fieldsLoad("whsync", () => { $("#inpWhSync").value = ws.collection || "Spanwall"; });
  $("#whSyncInfo").textContent = ws.lastRun ? `Last sync ${new Date(ws.lastRun).toLocaleString()}: ${ws.lastResult}` : "Not synced yet";

  const ps = (st.profiles || []).slice().sort((a, b) => (b.current - a.current) || b.count - a.count);
  put($("#profileList"), ps.length ? `<div class="plist">` + ps.map((p) => `<div><b>${esc((p.monitors || []).join(" + ") || p.count + " monitors")}</b>${p.current ? ' <span class="cur">connected now</span>' : ""}
    <small>layout ${esc(p.layout)}, ${esc((p.images || []).join(", "))}</small></div><button data-forget="${esc(p.key)}">Forget</button>`).join("") + `</div>` : `<p class="muted">None yet. Apply a wallpaper and this setup is remembered.</p>`);

  // Groups: a select per monitor (group 1..n or own image).
  fieldsLoad("groups", () => {
    const groupOf = {}, n = S.displays.length;
    (st.groups || []).forEach((g, gi) => { if (g.length > 1) g.forEach((m) => (groupOf[m] = gi + 1)); });
    put($("#groupList"), S.displays.map((d, i) => `<label for="grp${i}">${i + 1}. ${esc(d.name)}</label>
      <select id="grp${i}" data-n="${i + 1}"><option value="0">Own image</option>${Array.from({ length: n }, (_, k) => `<option value="${k + 1}">Group ${k + 1}</option>`).join("")}</select>`).join(""));
    $$("#groupList select").forEach((s) => (s.value = String(groupOf[s.dataset.n] || 0)));
  });
  fieldsLoad("hotkeys", () => {
    const names = { next: "Next wallpaper", previous: "Previous wallpaper", pause: "Start or pause the slideshow", open: "Open this page", favorite: "Favourite this wallpaper", ban: "Never show this wallpaper" };
    put($("#hotkeyList"), Object.entries(names).map(([a, label]) => `<label for="hk-${a}">${label}</label><input id="hk-${a}" data-hk="${a}" placeholder="off" spellcheck="false" autocomplete="off">`).join(""));
    $$("#hotkeyList input").forEach((i) => (i.value = (st.hotkeys || {})[i.dataset.hk] || ""));
  });
}

const KEYNAMES = { PageUp: "pgup", PageDown: "pgdn", End: "end", Home: "home", ArrowLeft: "left", ArrowRight: "right", ArrowUp: "up", ArrowDown: "down", " ": "space", Insert: "insert", Delete: "delete", Pause: "pause", ScrollLock: "scrolllock" };

function initSettings() {
  for (const c of $$(".setcard")) $("h2", c).insertAdjacentHTML("beforeend", `<span class="cardstate" role="status"></span>`);
  $("#setNav").innerHTML = $$(".setcard").map((c) => `<button data-go="${c.id}">${esc(c.dataset.title)}</button>`).join("");
  $("#setNav").addEventListener("click", (e) => { const b = e.target.closest("[data-go]"); if (b) $("#" + b.dataset.go).scrollIntoView({ block: "start", behavior: matchMedia("(prefers-reduced-motion: reduce)").matches ? "auto" : "smooth" }); });
  const spy = () => { // the section being read
    const list = $("#setList"), top = list.getBoundingClientRect().top, cards = $$(".setcard");
    const at = list.scrollTop + list.clientHeight >= list.scrollHeight - 4 && list.scrollTop > 0 ? cards[cards.length - 1] : cards.filter((c) => c.getBoundingClientRect().top - top < 90).pop() || cards[0];
    $$("[data-go]").forEach((b) => b.classList.toggle("active", b.dataset.go === at.id));
  };
  $("#setList").addEventListener("scroll", spy);

  // switches
  const sw = (id, make, yes, no) => $(id).addEventListener("change", (e) => { const v = e.target.checked; setConfig(e.target, make(v), v ? yes : no, make(!v)); });
  sw("#chkSmart", (v) => ({ smartFrame: v }), "Smart framing is on from the next wallpaper", "Smart framing is off");
  sw("#chkAuto", (v) => ({ autoSwitch: v }), "Layouts switch with your monitors", "Layouts stay as they are when monitors change");
  sw("#chkAccent", (v) => ({ accent: v }), "The accent colour follows the wallpaper from the next change", "The accent colour is left alone");
  sw("#chkLock", (v) => ({ lockScreen: v }), "The lock screen follows the wallpaper from the next change", "The lock screen is left alone");
  sw("#chkSched", (v) => ({ schedule: { enabled: v } }), "Day and night is on", "Day and night is off");
  sw("#chkAutostart", (v) => ({ autostart: v }), "Spanwall starts when you sign in", "Spanwall won't start when you sign in");
  sw("#chkTray", (v) => ({ tray: v }), "The tray icon is on", "The tray icon is off");
  sw("#chkWhSync", (v) => ({ wallhavenSync: v }), "New wallpapers download by themselves. Syncing now.", "Your collection isn't downloaded by itself any more");
  $$("[data-src]").forEach((c) => c.addEventListener("change", () => {
    const k = c.dataset.src, v = c.checked, name = $(`label[for=${c.id}]`).firstChild.textContent;
    if (k === "unsplash" && v && !(S.status.sources || {}).unsplashKey) { c.checked = false; $("#inpUnsplashKey").focus(); toast("Paste your Unsplash access key and press Save. That turns it on.", true); return; }
    setConfig(c, { sources: { [k]: v } }, v ? `${name} is on. Looking for new images now.` : `${name} is off`, { sources: { [k]: !v } });
  }));

  // text fields
  fieldGroup("dir", () => setConfig($("#inpDir"), { wallpaperDir: $("#inpDir").value.trim() }, "Wallpaper folder saved", { wallpaperDir: S.status.wallpaperDir }).then((ok) => { if (ok) loadLibrary(); return ok; }));
  fieldGroup("sched", () => {
    const sc = { mode: $("#schedMode").value };
    if (sc.mode === "sun") { sc.lat = parseFloat($("#inpLat").value) || 0; sc.lon = parseFloat($("#inpLon").value) || 0; }
    return setConfig($("#schedMode"), { schedule: sc }, "Saved");
  });
  $("#schedMode").addEventListener("change", () => $("#sunPick").classList.toggle("hidden", $("#schedMode").value !== "sun"));
  $("#btnGeo").addEventListener("click", () => {
    if (!navigator.geolocation) { toast("This browser can't share a location, so type it in", true); return; }
    navigator.geolocation.getCurrentPosition((p) => {
      $("#inpLat").value = p.coords.latitude.toFixed(3); $("#inpLon").value = p.coords.longitude.toFixed(3); fieldsShow("sched");
      toast("Location filled in. Press Save to use it.");
    }, (err) => toast("Location unavailable: " + err.message, true), { timeout: 15000 });
  });
  fieldGroup("sources", () => {
    const body = { sources: { subreddits: $("#inpSubs").value, query: $("#inpQuery").value, minWidth: parseInt($("#inpMinW").value, 10) || 2560 } };
    if ($("#inpNasaKey").value.trim()) body.nasaKey = $("#inpNasaKey").value.trim();
    if ($("#inpUnsplashKey").value.trim()) { body.unsplashKey = $("#inpUnsplashKey").value.trim(); if (!(S.status.sources || {}).unsplashKey) body.sources.unsplash = true; }
    return setConfig($("#inpSubs"), body, "Sources saved").then((ok) => { if (ok) { $("#inpNasaKey").value = ""; $("#inpUnsplashKey").value = ""; } return ok; });
  });
  fieldGroup("wh", () => {
    const body = { wallhavenUser: $("#inpWhUser").value.trim() }, k = $("#inpWhKey").value.trim();
    if (k) body.wallhavenKey = k;
    return setConfig($("#inpWhUser"), body, "Wallhaven account saved").then((ok) => { if (ok) $("#inpWhKey").value = ""; return ok; });
  });
  fieldGroup("whsync", () => setConfig($("#inpWhSync"), { wallhavenSyncCollection: $("#inpWhSync").value.trim() }, "Collection saved", { wallhavenSyncCollection: (S.status.wallhavenSync || {}).collection || "" }));
  fieldGroup("groups", async () => {
    const groups = {};
    $$("#groupList select").forEach((sel) => { const g = +sel.value; if (g) (groups[g] = groups[g] || []).push(sel.dataset.n); });
    const list = Object.values(groups);
    if (list.some((g) => g.length < 2)) { toast("A group needs at least two monitors. Use Own image for one.", true); return false; }
    return setConfig($("#groupList"), { groups: list }, "Span groups saved");
  });
  fieldGroup("hotkeys", () => {
    const hk = {}; $$("#hotkeyList input").forEach((i) => (hk[i.dataset.hk] = i.value.trim().toLowerCase()));
    return setConfig($("#hotkeyList"), { hotkeys: hk }, "Hotkeys saved", { hotkeys: S.status.hotkeys });
  });
  $("#hotkeyList").addEventListener("keydown", (e) => { // press the keys instead of typing their names
    const i = e.target;
    if (!i.dataset.hk || ["Control", "Alt", "Shift", "Meta", "Tab", "Enter"].includes(e.key)) return;
    if (!e.ctrlKey && !e.altKey && !e.metaKey) { if (e.key === "Backspace" || e.key === "Delete") { e.preventDefault(); i.value = ""; fieldsShow("hotkeys"); } return; }
    e.preventDefault();
    const code = /^Key([A-Z])$|^Digit(\d)$/.exec(e.code), key = KEYNAMES[e.key] || (code ? (code[1] || code[2]).toLowerCase() : e.key.toLowerCase());
    i.value = [e.ctrlKey && "ctrl", e.altKey && "alt", e.shiftKey && "shift", e.metaKey && "win", key].filter(Boolean).join("+");
    fieldsShow("hotkeys");
  });
  $("#btnHotkeysReset").addEventListener("click", () => {
    const usual = { next: "ctrl+alt+pgdn", previous: "ctrl+alt+pgup", pause: "ctrl+alt+end" };
    $$("#hotkeyList input").forEach((i) => (i.value = usual[i.dataset.hk] || "")); fieldsShow("hotkeys");
  });

  // buttons
  $("#btnGroupsClear").addEventListener("click", (e) => setConfig(e.target, { groups: [] }, "One image spans every monitor"));
  $("#btnWhKeyRemove").addEventListener("click", (e) => { if (confirm("Remove the saved Wallhaven API key from this PC?")) setConfig(e.target, { wallhavenKey: "" }, "Key removed"); });
  const busy = (id, info, word, path, done) => $(id).addEventListener("click", async (e) => {
    e.target.disabled = true; $(info).textContent = word;
    try { done(await api(path, {})); } catch (err) { fail(err); }
    e.target.disabled = false; await loadStatus(); loadSettings();
  });
  busy("#btnWhSyncNow", "#whSyncInfo", "Syncing…", "/api/wallhaven/sync", (r) => toast(`${r.downloaded ? r.downloaded.length : 0} new from ${r.collection}`));
  busy("#btnSrcNow", "#srcInfo", "Checking…", "/api/sources/sync", (r) => { const n = (r.downloaded || []).length, bad = r.errors && r.errors.length; toast(`${n} new from ${r.checked} checked` + (bad ? ` · ${r.errors[0]}` : ""), !!(bad && !n)); });
  $("#profileList").addEventListener("click", async (e) => {
    const b = e.target.closest("[data-forget]");
    if (!b || !confirm("Forget this monitor setup? The layout and the wallpaper files stay.")) return;
    try { await api("/api/profiles", { forget: b.dataset.forget }); toast("Setup forgotten"); await loadStatus(); loadSettings(); } catch (err) { fail(err); }
  });

  // layouts
  const act = async (action) => {
    const name = $("#inpLayoutName").value.trim();
    try {
      if (action === "delete") {
        if (!confirm(`Delete layout "${S.view}"?`)) return;
        await api("/api/layout/action", { action, name: S.view });
        toast(`Layout ${S.view} deleted`); S.view = "";
      } else {
        if (!name) { $("#inpLayoutName").focus(); toast("Type the new name first", true); return; }
        await api("/api/layout/action", { action, name, from: S.view });
        toast(action === "copy" ? `Copied to ${name}` : `Renamed to ${name}`); S.view = name;
      }
      $("#inpLayoutName").value = "";
      await refresh(); loadSettings();
    } catch (e) { fail(e); }
  };
  $("#btnLayoutCopy").addEventListener("click", () => act("copy"));
  $("#btnLayoutRename").addEventListener("click", () => act("rename"));
  $("#btnLayoutDelete").addEventListener("click", () => act("delete"));
  $("#btnImportSP").addEventListener("click", () => { if (confirm(`Replace the monitor positions in layout "${S.view}" with Superpaper's?`)) api("/api/layout/import-superpaper", { layout: S.view }).then(() => { toast("Imported"); refresh(); }).catch(fail); });
}

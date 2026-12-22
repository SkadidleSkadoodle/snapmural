// Settings tab: one page at a time (.setpage). Every setting has a line that
// says what it does and an "i" button with the longer story (data-more).
// Switches save at once and can be undone from the message that confirms
// them. Text fields sit in groups (.fields) that show Save and Put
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
  const card = el.closest(".setpage"), s = card && $(".cardstate", card);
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
  setPage(section); switchTab("settings");
}

// setPage shows one page and remembers it for the next time.
function setPage(name) {
  if (!$(".setpage#set-" + name)) name = "general";
  $$(".setpage").forEach((p) => p.classList.toggle("active", p.id === "set-" + name));
  $$("[data-go]").forEach((b) => { const on = b.dataset.go === name; b.classList.toggle("active", on); if (on) b.setAttribute("aria-current", "page"); else b.removeAttribute("aria-current"); });
  $("#setList").scrollTop = 0;
  try { localStorage.setItem("snapmural.setPage", name); } catch (e) { /* ignore */ }
  if (name === "desktops") loadDesktops();
}

// The "i" buttons: each opens the explanation of its own setting.
function initMore() {
  $$("[data-more]").forEach((row, i) => {
    const t = $(".what > label, .what > .t", row), b = document.createElement("button"), p = document.createElement("p");
    b.type = "button"; b.className = "ibtn"; b.textContent = "i"; b.title = "What does this do?";
    b.setAttribute("aria-label", "More about this setting"); b.setAttribute("aria-expanded", "false"); b.setAttribute("aria-controls", "more" + i);
    p.className = "more hidden"; p.id = "more" + i; p.textContent = row.dataset.more;
    t.after(b); row.append(p);
    b.addEventListener("click", () => { const open = p.classList.toggle("hidden"); b.setAttribute("aria-expanded", String(!open)); });
  });
}

function loadSettings() {
  const st = S.status;
  if (!st) return;
  const on = (id, v) => ($(id).checked = !!v);
  on("#chkAuto", st.autoSwitch); on("#chkSmart", st.smartFrame); on("#chkAutostart", st.autostart); on("#chkTray", st.tray);
  fieldsLoad("dir", () => { $("#inpDir").value = st.wallpaperDir || ""; });
  const u = st.update || {}, t = st.trial || {}, pa = (LV.st && LV.st.pause) || {};
  on("#chkUpdates", u.checks); on("#chkPauseBat", pa.battery); on("#chkPauseSaver", !pa.noSaver);
  $("#updateInfo").textContent = u.error ? `Couldn't check: ${u.error}` : u.available ? `Version ${u.latest} is out` : u.checked ? `You have the newest version. Checked ${new Date(u.checked).toLocaleString()}` : "";
  put($("#pauseApps"), (pa.apps || []).map((a, i) => `<div><b>${esc(a.exe)}</b><select data-pwhen="${i}" aria-label="When to pause for ${esc(a.exe)}"><option value="front">while it's in front</option><option value="running">while it's running</option></select><button data-pdel="${i}" aria-label="Remove ${esc(a.exe)}">Remove</button></div>`).join("") || "");
  (pa.apps || []).forEach((a, i) => { $(`[data-pwhen="${i}"]`).value = a.when; });
  $("#pauseNow").textContent = LV.st && LV.st.paused ? `Paused now: ${LV.st.paused}.` : "";
  $("#set-newuser").classList.toggle("hidden", !!t.self);
  $("#btnTrial").disabled = !!t.running;
  put($("#trialMons"), `<option value="0">all my monitors (${S.displays.length})</option>` + Array.from({ length: Math.max(0, S.displays.length - 1) }, (_, i) => `<option value="${i + 1}">only ${i + 1} monitor${i ? "s" : ""}</option>`).join(""));
  $("#aboutVersion").textContent = `Snapmural ${st.version}`;
  $("#about").textContent = `Running for ${st.uptime} (process ${st.pid}). Your settings are in ${st.configDir}.`;
  $("#starterInfo").textContent = st.starter ? "A few wallpapers to try, in the Library" : "Not in your Library now";
  $("#btnStarter").textContent = st.starter ? "Delete folder" : "Show it"; $("#btnStarter").classList.toggle("danger", !!st.starter);
  const names = st.layouts || [];
  put($("#layoutList"), names.map((n) => `<div><b>${esc(n)}</b>${n === st.activeLayout ? '<span class="cur">in use</span>' : `<button data-lay="use" data-n="${esc(n)}">Use</button>`}<button data-lay="rename" data-n="${esc(n)}">Rename</button><button data-lay="copy" data-n="${esc(n)}">Copy</button><button data-lay="delete" data-n="${esc(n)}" class="danger" ${n === st.activeLayout ? 'disabled title="The layout in use can\'t be deleted"' : ""}>Delete</button></div>`).join("") || `<p class="muted">None saved yet. Move your monitors in the Layout tab and save.</p>`);

  const sy = st.sync || {};
  on("#chkAccent", sy.accent); on("#chkLock", sy.lockScreen);
  $("#lookInfo").textContent = sy.last ? "Last: " + sy.last : sy.accent || sy.lockScreen ? "Takes effect with the next wallpaper." : "";

  const so = st.sources || {};
  $$("[data-src]").forEach((c) => (c.checked = !!so[c.dataset.src]));
  fieldsLoad("minw", () => { $("#inpMinW").value = so.minWidth || 2560; });
  fieldsLoad("nasa", () => { $("#inpNasaKey").value = ""; });
  fieldsLoad("reddit", () => { $("#inpSubs").value = so.subreddits || ""; });
  fieldsLoad("unsplash", () => { $("#inpUnsplashKey").value = ""; $("#inpQuery").value = so.query || ""; });
  for (const k of ["apod", "reddit", "unsplash"]) showSub(k, so[k]);
  $("#inpNasaKey").placeholder = so.nasaKey ? "saved (paste to replace)" : "optional";
  $("#inpUnsplashKey").placeholder = so.unsplashKey ? "saved (paste to replace)" : "none yet";
  $("#srcInfo").textContent = so.lastRun ? `Last looked ${new Date(so.lastRun).toLocaleString()}: ${so.lastResult}` : "Not looked yet";

  const ws = st.wallhavenSync || {};
  fieldsLoad("wh", () => { $("#inpWhUser").value = st.wallhavenUser || ""; $("#inpWhKey").value = ""; });
  $("#inpWhKey").placeholder = st.wallhavenKey ? "saved (paste to replace)" : "none yet";
  $("#btnWhKeyRemove").classList.toggle("hidden", !st.wallhavenKey);
  on("#chkWhSync", ws.enabled);
  showSub("whsync", ws.enabled);
  fieldsLoad("whsync", () => { $("#inpWhSync").value = ws.collection || "Snapmural"; });
  $("#whSyncInfo").textContent = ws.lastRun ? `Last sync ${new Date(ws.lastRun).toLocaleString()}: ${ws.lastResult}` : "Not synced yet";

  const ps = (st.profiles || []).slice().sort((a, b) => (b.current - a.current) || b.count - a.count);
  put($("#profileList"), ps.length ? ps.map((p) => `<div><div class="grow"><b>${esc((p.monitors || []).join(" + ") || p.count + " monitors")}</b>${p.current ? ' <span class="cur">connected now</span>' : ""}
    <small>layout ${esc(p.layout)}, ${esc((p.images || []).join(", "))}</small></div><button data-forget="${esc(p.key)}">Forget</button></div>`).join("") : `<p class="muted">None yet. Apply a wallpaper and this setup is remembered.</p>`);

  // Groups: a select per monitor (group 1..n or own image).
  fieldsLoad("groups", () => {
    const groupOf = {}, n = S.displays.length;
    (st.groups || []).forEach((g, gi) => { if (g.length > 1) g.forEach((m) => (groupOf[m] = gi + 1)); });
    put($("#groupList"), S.displays.map((d, i) => `<label for="grp${i}">${i + 1}. ${esc(suName(d))}</label>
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
  for (const c of $$(".setpage")) $("h2", c).insertAdjacentHTML("beforeend", `<span class="cardstate" role="status"></span>`);
  $("#setNav").innerHTML = $$(".setpage").map((c) => `<button data-go="${c.id.slice(4)}">${esc(c.dataset.title)}</button>`).join("");
  $("#setNav").addEventListener("click", (e) => { const b = e.target.closest("[data-go]"); if (b) setPage(b.dataset.go); });
  initMore();
  let page = "general";
  try { page = localStorage.getItem("snapmural.setPage") || page; } catch (e) { /* private window */ }
  setPage(page); initDesktops();

  // switches
  const sw = (id, make, yes, no) => $(id).addEventListener("change", (e) => { const v = e.target.checked; setConfig(e.target, make(v), v ? yes : no, make(!v)); });
  sw("#chkSmart", (v) => ({ smartFrame: v }), "Smart framing is on from the next wallpaper", "Smart framing is off");
  sw("#chkAuto", (v) => ({ autoSwitch: v }), "Layouts switch with your monitors", "Layouts stay as they are when monitors change");
  sw("#chkAccent", (v) => ({ accent: v }), "The accent colour follows the wallpaper from the next change", "The accent colour is left alone");
  sw("#chkLock", (v) => ({ lockScreen: v }), "The lock screen follows the wallpaper from the next change", "The lock screen is left alone");
  sw("#chkAutostart", (v) => ({ autostart: v }), "Snapmural starts when you sign in", "Snapmural won't start when you sign in");
  sw("#chkUpdates", (v) => ({ updateCheck: v }), "Snapmural looks for new versions", "Snapmural doesn't look for new versions");
  // pause rules: always sent whole
  const rules = (change) => { const p = Object.assign({ battery: false, noSaver: false, apps: [] }, clone((LV.st && LV.st.pause) || {})); p.apps = p.apps || []; change(p); return p; };
  const pause = async (el, change, msg) => { const was = rules(() => {}), next = rules(change); await setPause(el, next, msg, was); };
  const setPause = async (el, p, msg, was) => {
    cardState(el, "saving", "Saving…");
    try {
      await api("/api/config", { livePause: p }); await liveLoadScenes(); cardState(el, "saved", "Saved");
      toast(msg, false, was && { label: "Undo", run: () => setPause(el, was, "Put back") });
    } catch (e) { cardState(el, "error", "Not saved"); fail(e); }
    loadSettings();
  };
  $("#chkPauseBat").addEventListener("change", (e) => { const v = e.target.checked; pause(e.target, (p) => { p.battery = v; }, v ? "Moving wallpapers pause on battery" : "Moving wallpapers keep going on battery"); });
  $("#chkPauseSaver").addEventListener("change", (e) => { const v = e.target.checked; pause(e.target, (p) => { p.noSaver = !v; }, v ? "Moving wallpapers pause in battery saver" : "Moving wallpapers keep going in battery saver"); });
  const loadApps = async () => {
    try {
      const r = await api("/api/live/apps"), have = new Set(((LV.st && LV.st.pause && LV.st.pause.apps) || []).map((a) => a.exe)), cur = $("#pausePick").value;
      put($("#pausePick"), `<option value="">Pick an open app…</option>` + r.apps.filter((a) => !have.has(a)).map((a) => `<option>${esc(a)}</option>`).join("") + `<option value="?">Type its file name…</option>`);
      $("#pausePick").value = cur; if (!$("#pausePick").value) $("#pausePick").value = "";
    } catch (e) { /* tried again on the next focus */ }
  };
  $("#pausePick").addEventListener("pointerenter", loadApps); $("#pausePick").addEventListener("focus", loadApps); setTimeout(loadApps, 1500);
  $("#btnPauseAdd").addEventListener("click", async (e) => {
    let exe = $("#pausePick").value;
    if (exe === "?") exe = (prompt("The app's file name, like game.exe") || "").trim();
    if (!exe) { $("#pausePick").focus(); return; }
    await pause(e.target, (p) => { p.apps.push({ exe, when: "front" }); }, `Moving wallpapers pause while ${exe} is in front`);
    $("#pausePick").value = ""; loadApps();
  });
  $("#pauseApps").addEventListener("change", (e) => { const i = +e.target.dataset.pwhen, v = e.target.value; pause(e.target, (p) => { p.apps[i].when = v; }, "Saved"); });
  $("#pauseApps").addEventListener("click", (e) => { const b = e.target.closest("[data-pdel]"); if (b) pause($("#pauseApps"), (p) => { p.apps.splice(+b.dataset.pdel, 1); }, "Removed").then(loadApps); });

  $("#btnUpdateCheck").addEventListener("click", async (e) => {
    e.target.disabled = true; $("#updateInfo").textContent = "Checking…";
    try { await api("/api/update", { action: "check" }); } catch (err) { /* shown below */ }
    try { await loadStatus(); loadSettings(); } catch (err) { fail(err); } finally { e.target.disabled = false; }
  });
  $("#btnTrial").addEventListener("click", async (e) => {
    if (isDirty() && !confirm("You have unsaved changes in the Layout tab. Start the test anyway?")) return;
    e.target.disabled = true; toast("Starting the test. A new window opens in a moment.");
    try { await api("/api/trial", { action: "start", monitors: +$("#trialMons").value }); await loadStatus(); } catch (err) { fail(err); }
    loadSettings();
  });
  $("#btnStarter").addEventListener("click", () => starterShow(!S.status.starter).then(loadSettings).catch(fail));
  $("#btnGuide").addEventListener("click", () => setupStart());
  $("#btnDirPick").addEventListener("click", async () => {
    try { const r = await api("/api/pick-folder", { start: $("#inpDir").value }); if (r.folder) { $("#inpDir").value = r.folder; $("#inpDir").dispatchEvent(new Event("input", { bubbles: true })); } } catch (err) { fail(err); }
  });
  sw("#chkTray", (v) => ({ tray: v }), "The tray icon is on", "The tray icon is off");
  sw("#chkWhSync", (v) => ({ wallhavenSync: v }), "New wallpapers download by themselves. Syncing now.", "Your collection isn't downloaded by itself any more");
  $$("[data-src]").forEach((c) => c.addEventListener("change", () => {
    const k = c.dataset.src, v = c.checked, name = $(`label[for=${c.id}]`).firstChild.textContent;
    if (k === "unsplash" && v && !(S.status.sources || {}).unsplashKey) { c.checked = false; showSub("unsplash", true); $("#inpUnsplashKey").focus(); toast("Paste your Unsplash access key and press Save. That turns it on.", true); return; }
    setConfig(c, { sources: { [k]: v } }, v ? `${name} is on. Looking for new images now.` : `${name} is off`, { sources: { [k]: !v } });
  }));

  // text fields
  fieldGroup("dir", () => setConfig($("#inpDir"), { wallpaperDir: $("#inpDir").value.trim() }, "Wallpaper folder saved", { wallpaperDir: S.status.wallpaperDir }).then((ok) => { if (ok) loadLibrary(); return ok; }));
  fieldGroup("minw", () => setConfig($("#inpMinW"), { sources: { minWidth: parseInt($("#inpMinW").value, 10) || 2560 } }, "Saved"));
  fieldGroup("nasa", () => setConfig($("#inpNasaKey"), { nasaKey: $("#inpNasaKey").value.trim() }, "NASA key saved").then((ok) => { if (ok) $("#inpNasaKey").value = ""; return ok; }));
  fieldGroup("reddit", () => setConfig($("#inpSubs"), { sources: { subreddits: $("#inpSubs").value } }, "Subreddits saved"));
  fieldGroup("unsplash", () => {
    const body = { sources: { query: $("#inpQuery").value } }, k = $("#inpUnsplashKey").value.trim();
    if (k) { body.unsplashKey = k; if (!(S.status.sources || {}).unsplashKey) body.sources.unsplash = true; }
    return setConfig($("#inpQuery"), body, "Unsplash saved").then((ok) => { if (ok) $("#inpUnsplashKey").value = ""; return ok; });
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
  $("#layoutList").addEventListener("click", async (e) => {
    const b = e.target.closest("[data-lay]"); if (!b) return;
    const act = b.dataset.lay, n = b.dataset.n;
    if (isDirty()) { toast("Save or cancel your changes in the Layout tab first", true); return; }
    try {
      if (act === "use") {
        await api("/api/layout/action", { action: "activate", name: n });
        const la = S.status.lastApplied;
        if (la && !(LV.st && LV.st.enabled)) await api("/api/apply", { images: la.images, mode: la.mode, layout: n });
        S.view = n; toast(`Layout ${n} is in use`);
      } else if (act === "delete") {
        if (!confirm(`Delete layout "${n}"?`)) return;
        await api("/api/layout/action", { action: "delete", name: n }); toast(`Layout ${n} deleted`);
        if (S.view === n) S.view = "";
      } else {
        const to = (prompt(act === "copy" ? `Name for the copy of ${n}` : `New name for ${n}`, act === "copy" ? n + " copy" : n) || "").trim();
        if (!to || to === n) return;
        if ((S.status.layouts || []).includes(to)) { toast(`There is already a layout ${to}`, true); return; }
        await api("/api/layout/action", { action: act, name: to, from: n }); toast(act === "copy" ? `${n} copied to ${to}` : `Renamed to ${to}`);
        if (act === "rename" && S.view === n) S.view = to;
      }
      S.cur = {}; liveForgetFrames(); await refresh(); loadSettings();
    } catch (err) { fail(err); }
  });
  $("#btnImportSP").addEventListener("click", () => { if (confirm(`Replace the monitor positions in layout "${S.view}" with Superpaper's?`)) api("/api/layout/import-superpaper", { layout: S.view }).then(() => { toast("Imported"); refresh(); }).catch(fail); });
}

// showSub shows the fields that belong to a switch only while it is on, or
// while something typed in them isn't saved yet.
function showSub(k, on) {
  const el = $(`.sub[data-for="${k}"]`), g = $("[data-group]", el);
  el.classList.toggle("hidden", !on && !(g && fieldsDirty(g.dataset.group)));
}

// ---- virtual desktops ---------------------------------------------------------------
// Everything here saves as it is picked.

const DESK = { d: null };
const DESK_TEXT = {
  same: ["One wallpaper on all desktops", "Nothing else to choose: apply a wallpaper and every desktop shows it."],
  individual: ["A picture for each desktop", "Desktops without their own picture show the last one you applied."],
  panorama: ["The picture to spread out", "It is cut into as many parts as you have desktops, from left to right. The wider the picture, the better."],
};

async function loadDesktops() {
  try {
    if (!S.lib.length) { const r = await api("/api/wallpapers"); S.lib = r.images || []; }
    DESK.d = await api("/api/desktops"); showDesktops();
  } catch (e) { fail(e); }
}

function showDesktops() {
  const d = DESK.d, mode = DESK.want || d.mode, img = (p) => (p ? `<img alt="" loading="lazy" src="/api/thumb?w=480&trim=0&image=${encodeURIComponent(p)}">` : "");
  $$("input[name=dmode]").forEach((r) => (r.checked = r.value === mode));
  $("#deskLive").classList.toggle("hidden", !(LV.st && LV.st.enabled));
  [$("#deskTitle").textContent, $("#deskText").textContent] = DESK_TEXT[mode];
  const opts = (sel, none) => `<option value="">${none}</option>` + S.lib.map((im) => `<option value="${esc(im.path)}" ${im.path === sel ? "selected" : ""}>${esc(im.name)}</option>`).join("");
  const last = ((S.status.lastApplied || {}).images || [])[0], assign = d.assign || {};
  put($("#deskList"), mode === "individual" ? d.desktops.map((k) => `<div class="desk ${assign[k.id] ? "" : "auto"}">${img(assign[k.id] || last)}<b>${esc(k.name || "Desktop " + k.number)}${k.current ? ' <span class="cur">you are here</span>' : ""}</b>
      <select data-desk="${esc(k.id)}" aria-label="Picture for desktop ${k.number}">${opts(assign[k.id], "Last one applied")}</select></div>`).join("")
    : mode === "panorama" ? `<div class="desk pano">${img(d.panorama)}<select data-desk="pano" aria-label="Panorama picture">${opts(d.panorama, "Pick a picture…")}</select></div>` : "");
}

async function saveDesktops(el, change, msg) {
  const d = DESK.d, body = { mode: d.mode, assign: Object.assign({}, d.assign), panorama: d.panorama || "" };
  change(body);
  if (body.mode === "panorama" && !body.panorama) { DESK.want = "panorama"; showDesktops(); return; } // saved once there is a picture
  cardState(el, "saving", "Saving…");
  try { await api("/api/desktops", body); DESK.want = null; cardState(el, "saved", "Saved"); toast(msg); await refresh(); }
  catch (e) { DESK.want = null; cardState(el, "error", "Not saved"); fail(e); }
  await loadDesktops();
}

function initDesktops() {
  $$("input[name=dmode]").forEach((r) => r.addEventListener("change", () => { DESK.want = null; saveDesktops(r, (b) => { b.mode = r.value; }, { same: "All desktops show the same wallpaper", individual: "Now pick a picture for each desktop", panorama: "The picture runs through your desktops" }[r.value]); }));
  $("#deskList").addEventListener("change", (e) => {
    const k = e.target.dataset.desk, v = e.target.value;
    if (k === "pano") { if (v) saveDesktops(e.target, (b) => { b.mode = "panorama"; b.panorama = v; }, "The picture runs through your desktops"); }
    else if (k) saveDesktops(e.target, (b) => { if (v) b.assign[k] = v; else delete b.assign[k]; }, "Saved. The other desktops are ready in a moment.");
  });
}

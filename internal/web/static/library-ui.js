// Library tab. Collections on the left: everything together, only images or
// only live wallpapers, favourites the same three ways, the user's folders and
// the removable starter folder. The slideshow is one line on top. Cards only
// show Apply, a star and a menu; everything else a wallpaper can do is in that
// menu (#cardMenu). A card's id is an image's path or "live:<scene>".

async function loadLibrary() {
  try {
    const [r] = await Promise.all([api("/api/wallpapers"), liveLoadScenes()]);
    S.lib = r.images || [];
    S.folders = r.folders || [];
    S.starter = r.starter || null; // null: the folder isn't shown
    $("#libDir").textContent = r.dir;
    renderLibrary();
    showSlideshow();
  } catch (e) { fail(e); }
}

const inFolder = (x, name) => (x.folders || []).some((f) => f.toLowerCase() === name.toLowerCase());
const libFolder = () => (S.libTab.startsWith("f:") ? S.folders.find((f) => f.name.toLowerCase() === S.libTab.slice(2).toLowerCase()) : null);

// The collections: key, name, and what is in them.
const LIB_TABS = [
  ["Wallpapers", [["all", "All wallpapers", () => true], ["images", "Images", (x) => !x.live], ["live", "Live wallpapers", (x) => x.live]]],
  ["Favourites", [["fav", "All favourites", (x) => x.rating === "fav"], ["favimages", "Image favourites", (x) => x.rating === "fav" && !x.live], ["favlive", "Live favourites", (x) => x.rating === "fav" && x.live]]],
];
const LIB_NAMES = Object.fromEntries(LIB_TABS.flatMap(([, l]) => l.map(([k, n]) => [k, n])).concat([["ban", "Never shown"], ["starter", "Starter folder"]]));

// What the library holds, images and scenes alike, newest first.
const sceneItem = (s) => ({ id: "live:" + s.name, live: true, name: s.title, rating: s.rating, folders: s.folders, modified: s.modified || "", library: s.library, starter: s.starter, scene: s });
const imageItem = (im, starter) => ({ id: im.path, live: false, name: im.name, rating: im.rating, folders: im.folders, modified: im.modified || "", library: starter ? im.library : true, starter, image: im });
const libItems = () => S.lib.map((im) => imageItem(im, false)).concat(LV.scenes.filter((s) => s.library).map(sceneItem)).sort((a, b) => (a.modified < b.modified ? 1 : a.modified > b.modified ? -1 : 0));
const starterItems = () => (S.starter ? LV.scenes.filter((s) => s.starter).sort((a, b) => a.starter - b.starter).map(sceneItem).concat(S.starter.map((im) => imageItem(im, true))) : []);

function renderLibTabs(items) {
  if (!LIB_NAMES[S.libTab] && !libFolder() || (S.libTab === "starter" && !S.starter)) S.libTab = "all";
  const n = (pred) => items.filter(pred).length, bans = n((x) => x.rating === "ban");
  const item = (k, label, c) => { const on = k.toLowerCase() === S.libTab.toLowerCase(); return `<button data-libtab="${esc(k)}" class="${on ? "active" : ""}" ${on ? 'aria-current="true"' : ""}><span>${esc(label)}</span><span class="n">${c}</span></button>`; };
  put($("#libTabs"), LIB_TABS.map(([h, l]) => `<div class="ph">${h}</div>` + l.map(([k, label, pred]) => item(k, label, n(pred))).join("")).join("") + (bans ? item("ban", LIB_NAMES.ban, bans) : "") +
    `<div class="ph">Folders</div>` + S.folders.map((f) => item("f:" + f.name, f.name, f.count)).join("") + `<button class="new" data-libnew="1" title="Your own collections. A wallpaper can be in several.">+ New folder</button>` +
    (S.starter ? `<div class="ph">To try</div>` + item("starter", LIB_NAMES.starter, starterItems().length) : ""));
  const cur = libFolder();
  $("#libTitle").textContent = LIB_NAMES[S.libTab] || cur.name;
  put($("#libFolderTools"), cur ? `<button data-libren="1">Rename</button> <button data-libdel="1" class="danger">Delete folder</button>` : S.libTab === "starter" ? `<button data-startdel="1" class="danger">Delete folder</button>` : "");
  put($("#libNote"), S.libTab === "starter" ? "A few wallpapers to try. They stay out of your library and slideshow until you add one. Don't want them? Delete the folder." : "");
  $("#btnLibPull").classList.toggle("hidden", ["live", "favlive", "starter"].includes(S.libTab));
}

// A card shows the picture, its name, a star and, on hover or focus, Apply and
// the menu. The picture itself opens the editor.
function cardHTML(x) {
  const s = x.scene, im = x.image, la = S.status && S.status.lastApplied, onLive = LV.st && LV.st.enabled;
  const current = x.live ? onLive && s.name === LV.st.scene : !onLive && ((la && la.images) || []).includes(x.id), fav = x.rating === "fav";
  const ar = x.live ? "1.714" : im.width && im.height ? Math.min(6, Math.max(0.4, im.width / im.height)).toFixed(4) : "1.7778";
  const sub = x.live ? (s.video ? "Your video" : s.imported ? "From a file" : s.user ? (s.builtin ? "Edited by you" : "Your scene") : "Built in") : `${im.width}×${im.height}`;
  const src = !x.live ? `/api/thumb?w=${im.width / im.height > 2.2 ? 1200 : 640}&trim=0&image=${encodeURIComponent(im.path)}` : s.thumb ? `/api/live/thumb?name=${encodeURIComponent(s.name)}&v=${encodeURIComponent(s.version)}` : s.starter ? `/live/previews/${encodeURIComponent(s.name)}.jpg` : ""; // until its snapshot is made
  const add = S.libTab === "starter" ? (x.library ? `<span class="inlib">✓ In your library</span>` : `<button data-cact="add" title="Adds it to your wallpapers and the slideshow">+ Add to library</button>`) : "";
  return `<div class="card ${current ? "current" : ""} ${x.rating === "ban" ? "banned" : ""} ${x.live ? "live" : ""}" style="--ar:${ar}" data-card="${esc(x.id)}">
      <button class="shot" data-cact="open" title="${x.live ? "Open its settings" : "See it on your layout, and position it"}">${src ? `<img loading="lazy" alt="" src="${src}">` : `<span class="pending">making a snapshot…</span>`}</button>
      <span class="tags">${current ? `<span class="oncard">On your desktop</span>` : ""}${x.live ? `<span class="kind">${s.video ? "Video" : "Live"}</span>` : ""}</span>
      <button class="star ${fav ? "on" : ""}" data-cact="fav" aria-pressed="${fav}" aria-label="Favourite" title="Favourite: comes up more often in the slideshow">★</button>
      <div class="cardbar"><div class="meta"><b title="${esc((s && s.description) || x.name)}">${esc(x.name)}</b><span class="muted">${esc(sub)}</span></div>${add}
        <button data-cact="apply" class="primary">${current ? "Apply again" : "Apply"}</button><button data-cact="menu" class="ico" aria-haspopup="true" aria-label="More for ${esc(x.name)}" title="More">⋯</button></div>
    </div>`;
}

function renderLibrary() {
  const items = libItems();
  renderLibTabs(items);
  const q = $("#libFind").value.trim().toLowerCase(), t = S.libTab, f = libFolder();
  const pred = f ? (x) => inFolder(x, f.name) : t === "ban" ? (x) => x.rating === "ban" : (LIB_TABS.flatMap(([, l]) => l).find((l) => l[0] === t) || [])[2];
  const all = t === "starter" ? starterItems() : items.filter(pred);
  const list = all.filter((x) => !q || (x.name + " " + (x.scene ? x.scene.name + " " + (x.scene.description || "") : "")).toLowerCase().includes(q));
  for (const x of all) if (x.live && !x.scene.thumb) liveSnap(x.scene.name);
  $("#libCount").textContent = q ? `${list.length} of ${all.length}` : String(all.length);
  const go = `<div class="row">${S.starter ? `<button data-libtab="starter" class="primary">Look in the starter folder</button>` : ""}<button data-libgo="wallhaven">Find pictures online</button><button data-libgo="add">Add a video or GIF</button><button data-libgo="dir">Choose my picture folder</button></div>`;
  const empty = q ? "Nothing here matches that search." : t.startsWith("fav") ? "No favourites here yet. Press the star on a wallpaper." : t === "live" ? "No live wallpapers yet." + go : f ? "Nothing here yet. Use ⋯ on a wallpaper to add it." : "Your library is empty." + go;
  put($("#libGrid"), list.length ? list.map(cardHTML).join("") + `<div class="fill"></div>` : `<div class="muted emptylib">${empty}</div>`);
}

// ---- what a card can do -----------------------------------------------------------------

async function rateImage(im, rate) {
  const rating = im.rating === rate ? "none" : rate;
  const r = await api("/api/rate", { image: im.path, rating });
  toast(rating === "fav" ? `${im.name} is a favourite` : rating === "ban" ? `${im.name} won't show in the slideshow` + (r.skipped ? "; moved on to the next one" : "") : rate === "fav" ? `${im.name} isn't a favourite any more` : `${im.name} can show in the slideshow again`);
  await loadLibrary(); if (r.skipped) loadStatus();
}

async function removeImage(im) {
  if (!confirm(`Remove ${im.name} from the library?\n\nThe file goes to the Recycle Bin (you can restore it from there), and Wallhaven sync and your sources won't download it again.`)) return;
  const r = await api("/api/remove", { image: im.name });
  toast(`${im.name} moved to the Recycle Bin` + (r.wasOnScreen ? ". It stays on screen until the next wallpaper." : ""));
  await loadLibrary();
}

async function openImage(im) {
  if (S.edit && isDirty() && !confirm("Discard unsaved changes in the Layout tab?")) return;
  if (isDirty()) revertEdits();
  setEdit(null);
  S.img = im.path; LV.preview = "image"; await liveSyncMode(); switchTab("layout"); render();
}

async function applyImage(im) {
  const mode = ($("input[name=libmode]:checked") || {}).value || "span", was = !(LV.st && LV.st.enabled) && S.status.lastApplied;
  await api("/api/apply", { images: [im.path], mode });
  S.img = null; LV.preview = null;
  toast(`${im.name} is on your desktop`, false, was && was.images && was.images[0] !== im.path ? { label: "Undo", run: async () => {
    try { await api("/api/apply", { images: was.images, mode: was.mode }); toast("The wallpaper from before is back"); await refresh(); await liveChanged(); loadLibrary(); } catch (e) { fail(e); } } } : null);
  await refresh(); await liveChanged(); loadLibrary();
}

const cardImage = (id) => S.lib.find((im) => im.path === id) || (S.starter || []).find((im) => im.path === id);

function openCardMenu(id, btn) {
  const m = $("#cardMenu"), sw = (label, small, attrs, on) => `<label class="opt"><span>${label}${small ? `<small>${small}</small>` : ""}</span><input type="checkbox" role="switch" ${attrs} ${on ? "checked" : ""}></label>`;
  const folders = (x) => `<div class="ph">Folders</div>` + S.folders.map((f) => sw(esc(f.name), "", `data-fold="${esc(f.name)}"`, inFolder(x, f.name))).join("") + `<button data-m="newfolder" class="add">+ New folder…</button>`;
  let html;
  if (id.startsWith("live:")) {
    const s = liveScene(id.slice(5)); if (!s) return;
    html = `<button data-m="open">Settings and position</button><button data-m="edit">Edit code</button><button data-m="dup">Duplicate<small>Your own copy to change</small></button><button data-m="share">Share…<small>Save it as one file</small></button>` +
      sw("Never in the slideshow", "", `data-m="ban"`, s.rating === "ban") + folders(s) + (s.user ? `<button data-m="del" class="danger">${s.builtin ? "Revert to the built-in scene" : "Delete…"}</button>` : "");
  } else {
    const im = cardImage(id); if (!im) return;
    html = `<button data-m="open">See it on my layout</button>` + sw("Never in the slideshow", "", `data-m="ban"`, im.rating === "ban") +
      folders(im) + (S.lib.includes(im) ? `<button data-m="remove" class="danger">Move to the Recycle Bin…</button>` : "");
  }
  m.innerHTML = html; m._html = null; m.dataset.id = id;
  closePops(); m.classList.remove("hidden");
  const r = btn.getBoundingClientRect(), h = m.offsetHeight, w = m.offsetWidth;
  m.style.left = Math.max(8, Math.min(innerWidth - w - 8, r.right - w)) + "px";
  m.style.top = Math.max(8, r.bottom + 4 + h > innerHeight ? r.top - h - 4 : r.bottom + 4) + "px";
  const first = $("button, input", m); if (first) first.focus({ preventScroll: true });
}
const closeCardMenu = () => $("#cardMenu").classList.add("hidden");

// setFolder puts a wallpaper of either kind in a folder, or takes it out.
const setFolder = (id, folder, on) => (id.startsWith("live:") ? api("/api/live/rate", { name: id.slice(5), folder, in: on }) : api("/api/rate", { image: id, folder, in: on }));

async function cardAct(id, act) {
  if (act === "add") { await api("/api/starter", { action: "add", id }); toast("Added to your library"); return loadLibrary(); }
  if (act === "newfolder") { if (await newFolder(id)) await loadLibrary(); return; }
  if (id.startsWith("live:")) return liveCardAct(id.slice(5), act);
  const im = cardImage(id);
  if (!im) return;
  if (act === "open") await openImage(im);
  else if (act === "apply") await applyImage(im);
  else if (act === "fav" || act === "ban") await rateImage(im, act);
  else if (act === "remove") await removeImage(im);
}

async function newFolder(id) {
  const name = (prompt("Folder name") || "").trim();
  if (!name) return null;
  try {
    await api("/api/folders", { action: "create", name });
    if (id) await setFolder(id, name, true);
    toast(`Folder ${name} made` + (id ? " with it inside" : ""));
    return name;
  } catch (e) { fail(e); return null; }
}

// ---- slideshow ----------------------------------------------------------------------------

// fmtMinutes writes a slideshow interval the short way: 45 min, 2 hours,
// 1 day 6 hours, 1 hour 30 min.
function fmtMinutes(m) {
  const d = Math.floor(m / 1440), h = Math.floor((m % 1440) / 60), mm = m % 60;
  const part = (n, one, many) => (n ? `${n} ${n === 1 ? one : many}` : "");
  return [part(d, "day", "days"), part(h, "hour", "hours"), part(mm, "min", "min")].filter(Boolean).join(" ") || "0 min";
}

const EVERY = [[1, "1 min"], [5, "5 min"], [10, "10 min"], [15, "15 min"], [30, "30 min"], [60, "1 hour"], [180, "3 hours"], [360, "6 hours"], [720, "12 hours"], [1440, "1 day"]];

function showSlideshow() {
  const ss = S.status && S.status.slideshow;
  if (!ss) return;
  const b = $("#btnSlideToggle");
  b.classList.toggle("on", ss.enabled);
  b.textContent = ss.enabled ? "❚❚ Pause" : "▶ Start slideshow";
  // The same collections as on the left (new folders appear here).
  const opts = [["any", "All wallpapers"], ["", "Images"], ["live", "Live wallpapers"], ["anyfav", "All favourites"], ["fav", "Image favourites"], ["livefav", "Live favourites"]].concat(S.folders.map((f) => [f.name, f.name]));
  if (ss.source && !opts.some((o) => o[0] === ss.source)) opts.push([ss.source, ss.source]);
  put($("#slideSource"), opts.map(([v, l]) => `<option value="${esc(v)}">${esc(l)}</option>`).join(""));
  $("#slideSource").value = ss.source || "";
  const ev = EVERY.some(([m]) => m === ss.intervalMin) ? EVERY : EVERY.concat([[ss.intervalMin, fmtMinutes(ss.intervalMin)]]).sort((a, c) => a[0] - c[0]);
  put($("#slideEvery"), ev.map(([m, l]) => `<option value="${m}">${l}</option>`).join("") + `<option value="custom">Custom…</option>`);
  $("#slideEvery").value = ss.intervalMin;
  $("#chkShuffle").checked = ss.order !== "name";
  $$("input[name=smode]").forEach((r) => (r.checked = r.value === ss.mode));
  const live = LV.st && LV.st.enabled && liveCur();
  $("#slideInfo").textContent = live ? live.title : (S.status.lastApplied && (S.status.lastApplied.images || []).map((p) => p.split(/[\\/]/).pop()).join(", ")) || "";
  $("#slideInfo").title = $("#slideInfo").textContent;
  const album = (opts.find((o) => o[0] === (ss.source || "")) || ["", ""])[1];
  const next = ss.enabled && ss.next ? `, next at ${new Date(ss.next).toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" })}` : "";
  $("#slideHow").textContent = (ss.enabled ? "Playing " : "Slideshow off. Plays ") + `${album}, every ${fmtMinutes(ss.intervalMin)}${ss.order !== "name" ? ", shuffled" : ""}${next}`;
  $("#btnSlidePrev").disabled = !ss.canGoBack;
}

// starterShow deletes the starter folder or brings it back. What was added to the library stays either way.
async function starterShow(on) {
  await api("/api/starter", { action: on ? "show" : "remove" });
  toast(on ? "The starter folder is in your Library" : "Starter folder deleted. What you added from it stays.", false, on ? null : { label: "Undo", run: () => starterShow(true).then(loadLibrary).catch(fail) });
  await loadStatus();
}

function initLibrary() {
  $("#btnLibRefresh").addEventListener("click", () => { closePops(); loadLibrary(); });
  $("#btnLiveMake").addEventListener("click", () => liveMake());
  $("#libFind").addEventListener("input", renderLibrary);
  $("#libFind").addEventListener("keydown", (e) => { if (e.key === "Escape") { e.target.value = ""; renderLibrary(); } });
  $("#btnLibPull").addEventListener("click", async (e) => {
    const b = e.target;
    b.disabled = true; b.textContent = "Getting…";
    const st = S.status || {}, msgs = [], errs = [];
    if (st.wallhavenUser || st.wallhavenKey) {
      try {
        const r = await api("/api/wallhaven/sync", {}), n = r.downloaded ? r.downloaded.length : 0;
        msgs.push(n ? `${n} new from ${r.collection}` : `${r.collection} up to date`);
        if (r.errors && r.errors.length) errs.push(r.errors[0]);
      } catch (err) { errs.push(err.message); }
    }
    const so = st.sources || {};
    if (so.bing || so.apod || so.wikimedia || so.reddit || so.unsplash) {
      try {
        const r = await api("/api/sources/sync", {}), n = r.downloaded ? r.downloaded.length : 0;
        msgs.push(n ? `${n} new from sources` : "sources up to date");
        if (r.errors && r.errors.length) errs.push(r.errors[0]);
      } catch (err) { errs.push(err.message); }
    }
    if (!msgs.length && !errs.length) toast("Nowhere to get wallpapers from yet", true, { label: "Set up sources", run: () => openSettings("sources") });
    else if (errs.length) toast((msgs.length ? msgs.join(" · ") + " · " : "") + errs[0], true);
    else toast(msgs.join(" · "));
    await loadLibrary();
    b.disabled = false; b.textContent = "Get new wallpapers";
  });
  $("#tab-library").addEventListener("click", async (e) => {
    const on = (sel) => e.target.closest(sel), t = on("[data-libtab]");
    try {
      if (t) { S.libTab = t.dataset.libtab; $("#libFind").value = ""; renderLibrary(); $("#libGrid").scrollTop = 0; }
      else if (on("[data-libnew]")) { const n = await newFolder(); if (n) { S.libTab = "f:" + n; await loadLibrary(); } }
      else if (on("[data-libren]")) {
        const was = libFolder().name, to = (prompt(`Rename folder ${was} to`, was) || "").trim();
        if (!to || to === was) return;
        await api("/api/folders", { action: "rename", name: was, to }); S.libTab = "f:" + to; toast("Folder renamed"); await loadLibrary();
      } else if (on("[data-libdel]")) {
        const name = libFolder().name;
        if (!confirm(`Delete the folder ${name}? Its wallpapers stay in the library.`)) return;
        await api("/api/folders", { action: "delete", name }); toast("Folder deleted"); S.libTab = "all"; await loadLibrary();
      } else if (on("[data-startdel]")) { await starterShow(false); await loadLibrary(); }
      else if (on("[data-libgo]")) { const to = on("[data-libgo]").dataset.libgo; if (to === "add") liveMake(); else if (to === "dir") openSettings("wallpapers"); else switchTab(to); }
    } catch (err) { fail(err); }
  });
  $("#libGrid").addEventListener("click", async (e) => {
    const b = e.target.closest("[data-cact]"), id = b && b.closest("[data-card]").dataset.card;
    if (!b) return;
    if (b.dataset.cact === "menu") { const m = $("#cardMenu"); if (!m.classList.contains("hidden") && m.dataset.id === id) closeCardMenu(); else openCardMenu(id, b); return; }
    b.disabled = true;
    try { await cardAct(id, b.dataset.cact); } catch (err) { fail(err); } finally { b.disabled = false; }
  });
  const menu = $("#cardMenu");
  menu.addEventListener("click", async (e) => {
    const b = e.target.closest("button[data-m]");
    if (!b) return;
    closeCardMenu();
    try { await cardAct(menu.dataset.id, b.dataset.m); } catch (err) { fail(err); }
  });
  menu.addEventListener("change", async (e) => {
    const c = e.target;
    try {
      if (c.dataset.m) { await cardAct(menu.dataset.id, c.dataset.m); return; }
      await setFolder(menu.dataset.id, c.dataset.fold, c.checked);
      toast(`${c.checked ? "Added to" : "Taken out of"} ${c.dataset.fold}`);
      await loadLibrary();
    } catch (err) { fail(err); c.checked = !c.checked; }
  });
  document.addEventListener("mousedown", (e) => { if (!e.target.closest("#cardMenu") && !e.target.closest("[data-cact=menu]")) closeCardMenu(); });
  document.addEventListener("keydown", (e) => { if (e.key === "Escape") closeCardMenu(); });
  $("#libGrid").addEventListener("scroll", closeCardMenu);

  const step = async (back) => {
    try { const r = await api("/api/slideshow/next", { back }); toast((back ? "Back to " : "Now showing ") + r.images.join(", ")); await loadStatus(); loadLibrary(); } catch (e) { fail(e); }
  };
  $("#btnSlideNext").addEventListener("click", () => step(false));
  $("#btnSlidePrev").addEventListener("click", () => step(true));
  $("#btnSlideToggle").addEventListener("click", async () => {
    try { await api("/api/slideshow", { enabled: !S.status.slideshow.enabled }); await loadStatus(); } catch (e) { fail(e); }
  });
  $("#chkShuffle").addEventListener("change", (e) => api("/api/slideshow", { order: e.target.checked ? "shuffle" : "name" }).then(loadStatus).catch((err) => { e.target.checked = !e.target.checked; fail(err); }));
  const showCustom = (on) => {
    $("#everyCustom").classList.toggle("hidden", !on);
    $("#slideEvery").classList.toggle("hidden", on);
    if (on) {
      // Start from the current interval in the biggest unit it divides into.
      const m = (S.status && S.status.slideshow.intervalMin) || 30, u = m % 1440 === 0 ? 1440 : m % 60 === 0 ? 60 : 1;
      $("#everyUnit").value = String(u); $("#everyNum").value = m / u;
      $("#everyNum").focus(); $("#everyNum").select();
    }
  };
  const setCustom = () => {
    const m = Math.round(parseFloat($("#everyNum").value) * parseInt($("#everyUnit").value, 10));
    if (!isFinite(m) || m < 1 || m > 30 * 1440) { toast("Pick 1 minute to 30 days", true); return; }
    api("/api/slideshow", { intervalMin: m }).then(async () => { showCustom(false); await loadStatus(); toast("Changes every " + fmtMinutes(m)); }).catch(fail);
  };
  $("#slideEvery").addEventListener("change", (e) => {
    if (e.target.value === "custom") { showCustom(true); return; }
    api("/api/slideshow", { intervalMin: parseInt(e.target.value, 10) }).then(loadStatus).catch(fail);
  });
  $("#everySet").addEventListener("click", setCustom);
  $("#everyNum").addEventListener("keydown", (e) => { if (e.key === "Enter") setCustom(); if (e.key === "Escape") { e.stopPropagation(); showCustom(false); showSlideshow(); } });
  $("#everyCancel").addEventListener("click", () => { showCustom(false); showSlideshow(); });
  $$("input[name=smode]").forEach((r) => r.addEventListener("change", () => api("/api/slideshow", { mode: r.value }).then(loadStatus).catch(fail)));
  $("#slideSource").addEventListener("change", (e) => api("/api/slideshow", { source: e.target.value }).then(loadStatus).catch(fail));
}

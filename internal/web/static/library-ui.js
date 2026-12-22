// Library tab. Collections on the left (images, live wallpapers, folders), the
// slideshow in one line on top, and cards that only show Apply, a star and a
// menu; everything else a wallpaper can do is in that menu (#cardMenu).

async function loadLibrary() {
  try {
    const [r] = await Promise.all([api("/api/wallpapers"), liveLoadScenes()]);
    S.lib = r.images || [];
    S.folders = r.folders || [];
    $("#libDir").textContent = r.dir;
    renderLibrary();
    showSlideshow();
  } catch (e) { fail(e); }
}

const inFolder = (im, name) => (im.folders || []).some((f) => f.toLowerCase() === name.toLowerCase());
const liveLib = () => S.libTab === "live" || S.libTab === "livefav";
const libFolder = () => S.folders.find((f) => f.name.toLowerCase() === S.libTab.toLowerCase());

function renderLibTabs() {
  const tab = S.libTab;
  if (!["all", "fav", "ban", "live", "livefav"].includes(tab) && !libFolder()) S.libTab = "all";
  const n = (pred) => S.lib.filter(pred).length, bans = n((im) => im.rating === "ban");
  const item = ([k, label, c]) => `<button data-libtab="${esc(k)}" class="${k.toLowerCase() === S.libTab.toLowerCase() ? "active" : ""}" ${k.toLowerCase() === S.libTab.toLowerCase() ? 'aria-current="true"' : ""}><span>${esc(label)}</span><span class="n">${c}</span></button>`;
  put($("#libTabs"), `<div class="ph">Images</div>` + [["all", "All images", S.lib.length], ["fav", "★ Favourites", n((im) => im.rating === "fav")]].map(item).join("") + (bans ? item(["ban", "Never shown", bans]) : "") +
    `<div class="ph">Live wallpapers</div>` + [["live", "All live", LV.scenes.length], ["livefav", "★ Live favourites", LV.scenes.filter((sc) => sc.rating === "fav").length]].map(item).join("") +
    `<div class="ph">Folders</div>` + S.folders.map((f) => item([f.name, f.name, f.count])).join("") + `<button class="new" data-libnew="1" title="A wallpaper can be in several folders">+ New folder</button>`);
  const cur = libFolder(), names = { all: "All images", fav: "Favourites", ban: "Never shown", live: "Live wallpapers", livefav: "Live favourites" };
  $("#libTitle").textContent = names[S.libTab] || (cur ? cur.name : S.libTab);
  put($("#libFolderTools"), cur && !cur.builtin ? `<button data-libren="1">Rename</button> <button data-libdel="1" class="danger">Delete folder</button>` : "");
  $("#btnLiveMake").classList.toggle("hidden", !liveLib());
  $("#btnLibPull").classList.toggle("hidden", liveLib());
}

// A card shows the picture, its name, a star and, on hover or focus, Apply and
// the menu. The picture itself opens the editor.
function cardHTML(c) {
  return `<div class="card ${c.current ? "current" : ""} ${c.ban ? "banned" : ""} ${c.live ? "live" : ""}" style="--ar:${c.ar}" data-card="${esc(c.id)}">
      <button class="shot" data-cact="open" title="${esc(c.hint)}">${c.img ? `<img loading="lazy" alt="" src="${c.img}">` : `<span class="pending">making a snapshot…</span>`}</button>
      ${c.current ? `<span class="oncard">On your desktop</span>` : ""}
      <button class="star ${c.fav ? "on" : ""}" data-cact="fav" aria-pressed="${c.fav}" aria-label="Favourite" title="Favourite: comes up more often in the slideshow">★</button>
      <div class="cardbar"><div class="meta"><b title="${esc(c.about || c.name)}">${esc(c.name)}</b><span class="muted">${esc(c.sub)}</span></div>
        <button data-cact="apply" class="primary">${c.current ? "Apply again" : "Apply"}</button><button data-cact="menu" class="ico" aria-haspopup="true" aria-label="More for ${esc(c.name)}" title="More">⋯</button></div>
    </div>`;
}

function renderLibrary() {
  renderLibTabs();
  const q = $("#libFind").value.trim().toLowerCase(), t = S.libTab;
  const onLive = LV.st && LV.st.enabled;
  let cards, total;
  if (liveLib()) {
    const all = LV.scenes.filter((s) => t === "live" || s.rating === "fav"), list = all.filter((s) => !q || (s.title + " " + s.name + " " + (s.description || "")).toLowerCase().includes(q));
    total = all.length;
    cards = list.map((s) => cardHTML({ id: "live:" + s.name, live: true, name: s.title, about: s.description, ar: "1.714", current: onLive && s.name === LV.st.scene, fav: s.rating === "fav", ban: s.rating === "ban",
      sub: s.user ? (s.builtin ? "edited" : "yours") : "built in", hint: "Open its settings", img: s.thumb ? `/api/live/thumb?name=${encodeURIComponent(s.name)}&v=${encodeURIComponent(s.version)}` : "" }));
    for (const s of all) if (!s.thumb) liveSnap(s.name);
  } else {
    const keep = (im) => t === "all" || (t === "fav" ? im.rating === "fav" : t === "ban" ? im.rating === "ban" : inFolder(im, t));
    const all = S.lib.filter(keep), list = all.filter((im) => !q || im.name.toLowerCase().includes(q));
    const la = !onLive && S.status && S.status.lastApplied, shown = (la && la.images) || [];
    total = all.length;
    cards = list.map((im) => cardHTML({ id: im.path, name: im.name, ar: im.width && im.height ? Math.min(6, Math.max(0.4, im.width / im.height)).toFixed(4) : "1.7778", current: shown.includes(im.path), fav: im.rating === "fav", ban: im.rating === "ban",
      sub: `${im.width}×${im.height}`, hint: "See it on your layout, and position it", img: `/api/thumb?w=${im.width / im.height > 2.2 ? 1200 : 640}&trim=0&image=${encodeURIComponent(im.path)}` }));
  }
  $("#libCount").textContent = q ? `${cards.length} of ${total}` : String(total);
  const empty = q ? "Nothing here matches that search." : t === "livefav" ? "No live favourites yet. Press the star on a live wallpaper." : t === "live" ? "No live wallpapers yet." :
    !S.lib.length ? "No images in this folder yet." : t === "fav" ? "No favourites yet. Press the star on a wallpaper." : "Nothing here yet. Use ⋯ on a wallpaper to add it.";
  put($("#libGrid"), cards.length ? cards.join("") + `<div class="fill"></div>` : `<p class="muted emptylib">${empty}</p>`);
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

const cardImage = (id) => S.lib.find((im) => im.path === id);

function openCardMenu(id, btn) {
  const m = $("#cardMenu"), sw = (label, small, attrs, on) => `<label class="opt"><span>${label}${small ? `<small>${small}</small>` : ""}</span><input type="checkbox" role="switch" ${attrs} ${on ? "checked" : ""}></label>`;
  let html;
  if (id.startsWith("live:")) {
    const s = liveScene(id.slice(5)); if (!s) return;
    html = `<button data-m="open">Settings and position</button><button data-m="edit">Edit code</button><button data-m="dup">Duplicate<small>Your own copy to change</small></button>` +
      sw("Never in the slideshow", "", `data-m="ban"`, s.rating === "ban") + (s.user ? `<button data-m="del" class="danger">${s.builtin ? "Revert to the built-in scene" : "Delete…"}</button>` : "");
  } else {
    const im = cardImage(id); if (!im) return;
    html = `<button data-m="open">See it on my layout</button>` + sw("Never in the slideshow", "", `data-m="ban"`, im.rating === "ban") +
      `<div class="ph">Folders</div>` + S.folders.map((f) => sw(esc(f.name), "", `data-fold="${esc(f.name)}"`, inFolder(im, f.name))).join("") +
      `<button data-m="newfolder" class="add">+ New folder…</button><button data-m="remove" class="danger">Move to the Recycle Bin…</button>`;
  }
  m.innerHTML = html; m._html = null; m.dataset.id = id;
  closePops(); m.classList.remove("hidden");
  const r = btn.getBoundingClientRect(), h = m.offsetHeight, w = m.offsetWidth;
  m.style.left = Math.max(8, Math.min(innerWidth - w - 8, r.right - w)) + "px";
  m.style.top = Math.max(8, r.bottom + 4 + h > innerHeight ? r.top - h - 4 : r.bottom + 4) + "px";
  const first = $("button, input", m); if (first) first.focus({ preventScroll: true });
}
const closeCardMenu = () => $("#cardMenu").classList.add("hidden");

async function cardAct(id, act) {
  if (id.startsWith("live:")) return liveCardAct(id.slice(5), act);
  const im = cardImage(id);
  if (!im) return;
  if (act === "open") await openImage(im);
  else if (act === "apply") await applyImage(im);
  else if (act === "fav" || act === "ban") await rateImage(im, act);
  else if (act === "remove") await removeImage(im);
  else if (act === "newfolder" && await newFolder(im)) await loadLibrary();
}

async function newFolder(im) {
  const name = (prompt("Folder name") || "").trim();
  if (!name) return null;
  try {
    await api("/api/folders", { action: "create", name });
    if (im) await api("/api/rate", { image: im.path, folder: name, in: true });
    toast(`Folder ${name} made` + (im ? ` with ${im.name} in it` : ""));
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
  const sc = S.status.schedule || {}, b = $("#btnSlideToggle");
  b.classList.toggle("on", ss.enabled);
  b.textContent = ss.enabled ? "❚❚ Pause" : "▶ Start slideshow";
  // Album: all, favourites, then every folder (new ones appear here).
  const opts = [["", "All images"], ["fav", "Favourites"], ["live", "Live wallpapers"], ["livefav", "Live favourites"]].concat(S.folders.map((f) => [f.name, f.name]));
  if (ss.source && !opts.some((o) => o[0] === ss.source)) opts.push([ss.source, ss.source]);
  put($("#slideSource"), opts.map(([v, l]) => `<option value="${esc(v)}">${esc(l)}</option>`).join(""));
  $("#slideSource").value = ss.source || "";
  $("#slideSource").disabled = !!sc.enabled;
  $("#slideSource").title = sc.enabled ? "Day and night is on, so the Day and Night folders are playing" : "Which album the slideshow plays";
  const ev = EVERY.some(([m]) => m === ss.intervalMin) ? EVERY : EVERY.concat([[ss.intervalMin, fmtMinutes(ss.intervalMin)]]).sort((a, c) => a[0] - c[0]);
  put($("#slideEvery"), ev.map(([m, l]) => `<option value="${m}">${l}</option>`).join("") + `<option value="custom">Custom…</option>`);
  $("#slideEvery").value = ss.intervalMin;
  $("#chkShuffle").checked = ss.order !== "name";
  $("#chkDayNight").checked = !!sc.enabled;
  $("#dayNightInfo").textContent = sc.enabled ? `Playing the ${sc.period === "night" ? "Night" : "Day"} folder now` : "Day folder by day, Night folder at night";
  $$("input[name=smode]").forEach((r) => (r.checked = r.value === ss.mode));
  const live = LV.st && LV.st.enabled && liveCur();
  $("#slideInfo").textContent = live ? live.title : (S.status.lastApplied && (S.status.lastApplied.images || []).map((p) => p.split(/[\\/]/).pop()).join(", ")) || "";
  $("#slideInfo").title = $("#slideInfo").textContent;
  const album = sc.enabled ? (sc.period === "night" ? "Night folder" : "Day folder") : (opts.find((o) => o[0] === (ss.source || "")) || ["", ""])[1];
  const next = ss.enabled && ss.next ? `, next at ${new Date(ss.next).toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" })}` : "";
  $("#slideHow").textContent = (ss.enabled ? "Playing " : "Slideshow off. Plays ") + `${album}, every ${fmtMinutes(ss.intervalMin)}${ss.order !== "name" ? ", shuffled" : ""}${next}`;
  $("#btnSlidePrev").disabled = !ss.canGoBack;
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
      else if (on("[data-libnew]")) { const n = await newFolder(); if (n) { S.libTab = n; await loadLibrary(); } }
      else if (on("[data-libren]")) {
        const to = (prompt(`Rename folder ${S.libTab} to`, S.libTab) || "").trim();
        if (!to || to === S.libTab) return;
        await api("/api/folders", { action: "rename", name: S.libTab, to }); S.libTab = to; toast("Folder renamed"); await loadLibrary();
      } else if (on("[data-libdel]")) {
        if (!confirm(`Delete the folder ${S.libTab}? Its wallpapers stay in the library.`)) return;
        await api("/api/folders", { action: "delete", name: S.libTab }); toast("Folder deleted"); S.libTab = "all"; await loadLibrary();
      }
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
      const im = cardImage(menu.dataset.id), r = await api("/api/rate", { image: im.path, folder: c.dataset.fold, in: c.checked });
      im.folders = r.folders || [];
      const f = S.folders.find((x) => x.name === c.dataset.fold);
      if (f) f.count += c.checked ? 1 : -1;
      renderLibrary();
      toast(`${im.name} ${c.checked ? "added to" : "taken out of"} ${c.dataset.fold}`);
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
  $("#chkDayNight").addEventListener("change", async (e) => {
    const sc = (S.status && S.status.schedule) || {}, on = e.target.checked;
    if (on && !sc.dayCount && !sc.nightCount) { e.target.checked = false; toast("Add wallpapers to the Day and Night folders first, with ⋯ on each wallpaper", true); return; }
    try {
      await api("/api/config", { schedule: { enabled: on } });
      await loadStatus();
      const s2 = S.status.schedule;
      toast(on ? `It's ${s2.period}, so the ${s2.period === "day" ? "Day" : "Night"} folder is playing` + (s2.sunrise ? ` (sunrise ${s2.sunrise}, sunset ${s2.sunset})` : "") : "Day and night is off");
    } catch (err) { e.target.checked = !on; fail(err); }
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

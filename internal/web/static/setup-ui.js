// The first-run guide (#setup): your monitors, line them up, pick a look, done.
// It covers the app until it is finished or skipped (config setupDone, so it
// is asked once per person, not per browser). Also here: the bar on top that
// says a new-user test is running or an update is out, and what the page does
// when it runs in Snapmural's own window.

const SU = { on: false, step: "hello", away: false, picked: "", busy: false, key: "" };

const suMany = () => S.displays.length > 1;
const suSteps = () => ["hello", "monitors", ...(suMany() ? ["place"] : []), "look", "done"];
const suInches = (d) => Math.round(Math.hypot(d.widthMM, d.heightMM) / 25.4 * 10) / 10;

function setupStart() {
  if (S.status.trial && S.status.trial.self) { try { const v = localStorage.getItem("snapmural.trial"); if (v !== String(S.status.pid)) { localStorage.clear(); localStorage.setItem("snapmural.trial", S.status.pid); } } catch (e) { /* private window */ } }
  SU.on = true; SU.step = "hello"; SU.away = false; SU.picked = ""; SU.key = "";
  setupRender();
}

// Where the monitors stand going by Windows' arrangement (mm; geometry.Arrange).
const windowsLayout = (ds) => Object.fromEntries(ds.map((d) => [d.id, { xMM: d.deskX, yMM: d.deskY, scale: 1 }]));
// Built-in laptop panels have no name, only a code like LGD0784.
const suName = (d) => (/^[A-Z]{3}[0-9A-F]{4}$/.test(d.name) ? "Laptop screen" : d.name);

function deskDrawing(pos) { // the monitors to scale, numbered
  const ds = S.displays.filter((d) => pos[d.id]);
  if (!ds.length) return "";
  const x0 = Math.min(...ds.map((d) => pos[d.id].xMM)), y0 = Math.min(...ds.map((d) => pos[d.id].yMM));
  const x1 = Math.max(...ds.map((d) => pos[d.id].xMM + d.widthMM)), y1 = Math.max(...ds.map((d) => pos[d.id].yMM + d.heightMM)), s = (x1 - x0) / 60;
  return `<svg class="deskpic" viewBox="${x0 - s} ${y0 - s} ${x1 - x0 + 2 * s} ${y1 - y0 + 2 * s}" role="img" aria-label="Your monitors, to scale">` + ds.map((d) => {
    const p = pos[d.id], cx = p.xMM + d.widthMM / 2, cy = p.yMM + d.heightMM / 2, f = Math.min(d.heightMM * 0.34, d.widthMM * 0.3);
    return `<g><rect x="${p.xMM}" y="${p.yMM}" width="${d.widthMM}" height="${d.heightMM}" rx="${s / 2}"/><text x="${cx}" y="${cy + f * 0.16}" font-size="${f}">${d.number}</text><text class="s" x="${cx}" y="${cy + f * 0.72}" font-size="${Math.max(f * 0.26, s * 0.9)}">${suInches(d)}″</text></g>`;
  }).join("") + `</svg>`;
}

const SETUP = {
  hello: () => `<img class="logo big" src="logo.svg" alt=""><h1>Welcome to Snapmural</h1>
    <p class="lead">One wallpaper across all your monitors, lined up the way they really stand on your desk. Still pictures, videos, and scenes that move.</p>
    <p class="muted">Setting up takes a minute or two.</p>
    <div class="go"><button class="primary big" data-su="next">Let's go</button><button class="quiet" data-su="skip">Skip, I'll look around myself</button></div>`,
  monitors: () => {
    const n = S.displays.length, up = S.status.overlay === "identify";
    return `<h1>${n === 1 ? "Your monitor" : `Your ${n} monitors`}</h1>${deskDrawing(windowsLayout(S.displays))}
    <ul class="mons">${S.displays.map((d) => `<li><b>${d.number}</b><span>${esc(suName(d))}</span><span class="muted">${suInches(d)}″, ${d.resW} × ${d.resH}</span></li>`).join("")}</ul>
    ${n > 1 ? `<p><button data-su="identify" class="toggle ${up ? "on" : ""}">${up ? "Hide the numbers" : "Show the numbers on my screens"}</button></p>` : ""}
    <p class="muted">${n > 1 ? "Is one missing? Turn it on and it shows up here." : "If you plug in more monitors later, Snapmural lines them up too."}</p>
    ${suNav(n > 1 ? "That's right" : "Next")}`;
  },
  place: () => `<h1>Where do they stand?</h1><p class="lead">Snapmural needs their real places, so a picture carries on from one screen to the next.</p>
    <button class="choice primary" data-su="photo"><b>Take one photo with your phone</b><span>The most exact. Your screens show dots, you take a picture from your chair, and Snapmural works out sizes, gaps, heights and angles.</span></button>
    <button class="choice" data-su="windows"><b>Use the arrangement from Windows</b><span>Quick and usually close. You can make it exact later.</span></button>
    <button class="choice" data-su="drag"><b>Move them into place myself</b><span>Drag the monitors on a drawing of your desk.</span></button>${suNav("")}`,
  look: () => {
    const can = S.status.webview !== false, list = LV.scenes.filter((s) => s.starter || (s.builtin && s.library)).sort((a, b) => (a.starter || 99) - (b.starter || 99)).slice(0, 8);
    return `<h1>Pick a look</h1><p class="lead">${can ? "Click one and it goes on your desktop right away. You can change it any time." : "Choose where your wallpapers come from."}</p>
    ${can ? `<div class="looks">${list.map((s) => `<button data-su="scene" data-n="${esc(s.name)}" class="${SU.picked === s.name ? "sel" : ""}" title="${esc(s.description || "")}"><img alt="" src="/live/previews/${encodeURIComponent(s.name)}.jpg"><span>${esc(s.title)}</span></button>`).join("")}</div>`
      : `<p class="photo-err">Moving wallpapers need Microsoft's WebView2, which this PC doesn't have. <a href="https://developer.microsoft.com/microsoft-edge/webview2/" target="_blank" rel="noreferrer">Get it from Microsoft</a> (free), or use pictures.</p>`}
    <div class="pair2"><button class="choice" data-su="folder"><b>My own pictures</b><span>${SU.folder ? `Using ${esc(SU.folder)}` : "Choose the folder they are in"}</span></button>
      <button class="choice" data-su="online"><b>Find pictures online</b><span>Search Wallhaven, free, no account needed</span></button></div>
    ${suNav(SU.picked || SU.folder ? "Next" : "Later")}`;
  },
  done: () => `<h1>All set</h1><p class="lead">Your wallpaper stays when you close this window.</p>
    <div class="opt"><label for="suAuto">Start Snapmural when I sign in<small>Keeps your wallpaper right when monitors come and go</small></label><input type="checkbox" role="switch" id="suAuto" ${S.status.autostart ? "checked" : ""}></div>
    <div class="opt"><label for="suUpd">Tell me about new versions<small>Asks GitHub once a day. Nothing about you or this PC is sent.</small></label><input type="checkbox" role="switch" id="suUpd" ${S.status.update && S.status.update.checks ? "checked" : ""}></div>
    <ul class="tips"><li>Find Snapmural again in the Start menu, or as the small icon next to the clock.</li><li><b>Library</b> has your wallpapers and the slideshow, and a starter folder with a few to try. <b>Layout</b> is where you move the picture or your monitors.</li></ul>
    <div class="go"><button class="primary big" data-su="finish">Open Snapmural</button><button class="quiet" data-su="back">Back</button></div>`,
};
const suNav = (next) => `<div class="go">${next ? `<button class="primary big" data-su="next">${next}</button>` : ""}<button class="quiet" data-su="back">Back</button></div>`;

function setupRender() {
  $("#setup").classList.toggle("hidden", !SU.on || SU.away);
  $("#setupBar").classList.toggle("hidden", !SU.on || !SU.away);
  if (!SU.on) return;
  if (!suSteps().includes(SU.step)) SU.step = "look"; // a monitor went away
  const steps = suSteps(), at = steps.indexOf(SU.step);
  put($("#setupDots"), steps.map((s, i) => `<i class="${i === at ? "on" : i < at ? "was" : ""}"></i>`).join(""));
  $("#setupDots").setAttribute("aria-label", `Step ${at + 1} of ${steps.length}`);
  const body = $("#setupBody"), fresh = SU.key !== SU.step;
  put(body, SETUP[SU.step]());
  if (fresh) { SU.key = SU.step; $("#setup").scrollTop = 0; const h = $("h1", body); h.tabIndex = -1; h.focus({ preventScroll: true }); }
}

function setupGo(d) { const s = suSteps(); SU.step = s[Math.max(0, Math.min(s.length - 1, s.indexOf(SU.step) + d))]; SU.away = false; setupRender(); }

// The guide steps aside while the app itself is used for a step; the bar leads back.
function setupAside(msg) { SU.away = true; $("#setupBarText").textContent = msg; setupRender(); }

async function setupFinish() {
  SU.on = false; setupRender();
  try { await api("/api/config", { setupDone: true }); await loadStatus(); } catch (e) { fail(e); }
}

async function setupAct(b) {
  switch (b.dataset.su) {
    case "next":
      if (SU.step === "monitors" && S.status.overlay === "identify") await api("/api/identify", { stop: true });
      return setupGo(1);
    case "back": return setupGo(-1);
    case "skip": return setupFinish();
    case "identify": await api("/api/identify", S.status.overlay === "identify" ? { stop: true } : {}); await loadStatus(); return setupRender();
    case "photo": setupAside("Line up your screens with a photo"); switchTab("layout"); return openPhoto();
    case "windows":
      await api("/api/layout/save", { layout: S.view, placements: windowsLayout(S.displays) });
      S.cur = {}; await refresh(); toast("Your screens are placed like in Windows");
      return setupGo(1);
    case "drag":
      setupAside("Drag the monitors to where they really stand, then press Save & apply"); switchTab("layout");
      S.cur = windowsLayout(S.displays); setEdit("monitors"); fit(); render();
      return;
    case "scene":
      SU.picked = b.dataset.n; setupRender();
      await liveSet({ scene: b.dataset.n, enabled: true });
      return setupRender();
    case "folder": {
      const r = await api("/api/pick-folder", { start: S.status.wallpaperDir });
      if (!r.folder) return;
      await api("/api/config", { wallpaperDir: r.folder });
      SU.folder = r.folder; await loadStatus();
      const n = (await api("/api/wallpapers")).images || [];
      if (!n.length) { toast("There are no pictures in that folder yet", true); return setupRender(); }
      setupAside("Pick a picture and press Apply"); S.libTab = "all"; return switchTab("library");
    }
    case "online": setupAside("Search, then press Download & apply on one you like"); return switchTab("wallhaven");
    case "finish": return setupFinish();
  }
}

// Something changed in the app: redraw, and move on when a step got done there.
function setupChanged(what) {
  if (!SU.on) return;
  if (SU.away && SU.step === "place" && what === "layout") { toast("Your screens are lined up"); return setTimeout(() => { if (SU.away && SU.step === "place") { setEdit(null); setupGo(1); } }, 1200); }
  if (SU.away && SU.step === "look" && what === "wallpaper") { SU.picked = "image"; $("#setupBarText").textContent = "It's on your desktop"; }
  setupRender();
}

function initSetup() {
  for (const el of [$("#setup"), $("#setupBar")]) el.addEventListener("click", async (e) => {
    const b = e.target.closest("[data-su]");
    if (!b || SU.busy) return;
    if (b.dataset.su === "return") { if (S.edit) { if (isDirty() && !confirm("Leave without saving the places?")) return; revertEdits(); setEdit(null); } if (photoOpen()) await closePhoto(); return SU.picked && SU.step === "look" ? setupGo(1) : setupGo(0); }
    SU.busy = true; b.disabled = true;
    try { await setupAct(b); } catch (err) { fail(err); } finally { SU.busy = false; b.disabled = false; }
  });
  $("#setup").addEventListener("change", (e) => {
    const v = e.target.checked;
    if (e.target.id === "suAuto") api("/api/config", { autostart: v }).then(loadStatus).catch(fail);
    if (e.target.id === "suUpd") api("/api/config", { updateCheck: v }).then(loadStatus).catch(fail);
  });
  $("#topBar").addEventListener("click", async (e) => {
    const b = e.target.closest("[data-tb]"); if (!b) return;
    b.disabled = true;
    try {
      const a = b.dataset.tb;
      if (a === "end") { await api("/api/trial", { action: "end" }); setupGone("The test is over", "Your own Snapmural and wallpaper are back. You can close this window."); }
      else if (a === "again") { await api("/api/trial", { action: "again" }); setupGone("Starting over…", "A fresh window opens in a moment."); if (!window.snapmuralApp) setTimeout(() => location.reload(), 4000); }
      else if (a === "stop") { await api("/api/trial", { action: "end" }); await loadStatus(); }
      else if (a === "update") { toast("Downloading the update. Snapmural restarts by itself."); await api("/api/update", { action: "install" }); }
      else if (a === "later") { try { sessionStorage.setItem("snapmural.later", S.status.update.latest); } catch (err) { /* ignore */ } topBar(); }
    } catch (err) { fail(err); } finally { b.disabled = false; }
  });
}

function setupGone(title, text) { document.body.innerHTML = `<div class="gone"><h1>${title}</h1><p>${text}</p></div>`; }

function topBar() {
  const st = S.status, t = st.trial || {}, u = st.update || {}, el = $("#topBar");
  let html = "", later = "";
  try { later = sessionStorage.getItem("snapmural.later") || ""; } catch (e) { /* ignore */ }
  if (t.self) html = `<b>New-user test</b><span>This is what somebody sees who just installed Snapmural${t.monitors ? `, with ${t.monitors} monitor${t.monitors > 1 ? "s" : ""}` : ""}. Your own setup is safe.</span><button data-tb="again">Start over</button><button data-tb="end" class="primary">End test</button>`;
  else if (t.running) html = `<b>A new-user test is running</b><span>Snapmural waits here until it ends.</span><button data-tb="stop" class="primary">End test</button>`;
  else if (u.available && later !== u.latest) html = `<b>Snapmural ${esc(u.latest)} is out</b><a href="${esc(u.page)}" target="_blank" rel="noreferrer">What's new</a>${u.canInstall ? `<button data-tb="update" class="primary" ${u.busy ? "disabled" : ""}>${u.busy ? "Updating…" : "Update now"}</button>` : ""}<button data-tb="later">Later</button>`;
  el.className = "topbar" + (html ? "" : " hidden") + (t.self || t.running ? " test" : "");
  put(el, html);
}

// ---- in Snapmural's own window -----------------------------------------------------------

// The window asks before it closes; unsaved positions deserve a question.
window.appClosing = () => {
  const send = (m) => window.chrome.webview.postMessage(JSON.stringify(m));
  if (isDirty() && !confirm("You moved something and didn't save it. Close anyway?")) return send({ stay: true });
  S.cur = clone(S.saved); S.frames = {}; // nothing left to warn about
  if (S.status && S.status.overlay) fetch(S.calibrating ? "/api/calibrate" : "/api/identify", { method: "POST", headers: { "Content-Type": "application/json" }, body: `{"stop":true}`, keepalive: true }).catch(() => {});
  send({ close: true });
};
// Links to other sites open in the person's own browser.
document.addEventListener("click", (e) => {
  const a = window.snapmuralApp && e.target.closest && e.target.closest('a[target="_blank"]');
  if (a) { e.preventDefault(); window.chrome.webview.postMessage(JSON.stringify({ open: a.href })); }
});

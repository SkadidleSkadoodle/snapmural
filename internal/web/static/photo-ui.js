// Calibration panel (Layout tab): with a photo, or by eye with lines on the real
// screens (startCalibration in app.js). One panel that always shows the step
// the app is really in (from /api/status and the pending result): start, scan
// the code, reading the photo, the result. The phone link and the dots run in
// the background app, so a reload or a photo sent from Claude lands here too.
const PH = { net: 0, firewall: "?", result: null, key: "" };

const photoOpen = () => !$("#photoPanel").classList.contains("hidden");

function initPhoto() {
  $("#btnPhoto").addEventListener("click", () => (photoOpen() ? closePhoto() : openPhoto()));
  $("#btnPhotoClose").addEventListener("click", closePhoto);
  $("#photoBody").addEventListener("click", (e) => {
    const b = e.target.closest("[data-photo]");
    if (b) photoAct(b.dataset.photo, b).catch(fail);
  });
  $("#photoBody").addEventListener("change", (e) => { if (e.target.type === "file" && e.target.files[0]) { uploadPhoto(e.target.files[0]); e.target.value = ""; } });
  // Drop or paste a photo anywhere while the panel is open.
  const panel = $("#photoPanel");
  panel.addEventListener("dragover", (e) => { e.preventDefault(); panel.classList.add("over"); });
  panel.addEventListener("dragleave", (e) => { if (!panel.contains(e.relatedTarget)) panel.classList.remove("over"); });
  panel.addEventListener("drop", (e) => { e.preventDefault(); panel.classList.remove("over"); if (e.dataTransfer.files[0]) uploadPhoto(e.dataTransfer.files[0]); });
  document.addEventListener("paste", (e) => {
    const f = photoOpen() && [...e.clipboardData.files].find((x) => x.type.startsWith("image/"));
    if (f) { e.preventDefault(); uploadPhoto(f); }
  });
}

async function openPhoto() {
  $("#welcome").classList.add("hidden");
  $("#photoPanel").classList.remove("hidden");
  PH.key = "";
  if (!PH.result && S.status && S.status.proposal) { try { PH.result = (await api("/api/align")).proposal; } catch { /* start fresh */ } }
  renderPhoto();
}

// Closing puts the network link away; a result stays until it is used or discarded.
async function closePhoto() {
  $("#photoPanel").classList.add("hidden");
  render();
  if (S.status && S.status.photo && S.status.photo.phone) { try { await api("/api/photo-phone", { stop: true }); await loadStatus(); } catch (e) { fail(e); } }
}

function photoStep() {
  const ph = (S.status && S.status.photo) || {};
  if (PH.uploading || ph.reading) return "reading";
  if (PH.result) return "result";
  if (ph.phone) return "scan";
  if (S.status && S.status.overlay === "photo") return "dots";
  return "start";
}

function renderPhoto() {
  if (!photoOpen()) return;
  const ph = (S.status && S.status.photo) || {}, step = photoStep(), err = PH.error || ph.error || "";
  const key = JSON.stringify([step, err, ph.phone, PH.net, PH.firewall, PH.result && PH.result.photo + PH.result.tookMs]);
  if (key === PH.key) return; // don't redraw under the person's mouse
  PH.key = key;
  const bad = err ? `<p class="photo-err" role="alert">${esc(err.charAt(0).toUpperCase() + err.slice(1))}.</p>` : "";
  const file = `<label class="drop"><input type="file" accept="image/jpeg,image/png,image/webp" hidden><span>Have a photo of the dots already? Drop or paste it here, or <u>choose a file</u></span></label>`;
  const body = {
    start: () => `<h3>With a photo</h3><p class="muted">The most accurate. One photo from where you sit lines up every screen, including curved and tilted ones.</p>${bad}
      <button class="choice primary" data-photo="phone"><b>Use my phone</b><span>Scan a code, take the photo, and it arrives here by itself</span></button>
      <button class="choice" data-photo="dots"><b>Show the dots only</b><span>Take the photo any way you like and drop it here afterwards. Click or press Esc to take the dots down</span></button>
      ${file}
      <h3 class="other">By eye</h3><p class="muted">Lines cross all your screens while you drag the monitors in the editor, until they run straight over the bezels.</p>
      <button class="choice" data-photo="live"><b>Live calibration</b><span>${S.calibrating ? "It's on now. Drag the monitors in the editor" : "Good for a small correction, or without a phone"}</span></button>`,
    scan: () => {
      if (ph.phone.seen) return `${bad}<h3 class="good">Your phone is connected</h3>
        <p>Take the photo with the page on your phone. It arrives here by itself.</p>
        <div class="row"><button data-photo="back">Use something else</button></div>`;
      const a = ph.phone.addrs, n = Math.min(PH.net, a.length - 1);
      return `${bad}<div class="scan"><img class="qr" src="/api/photo-phone/qr?n=${n}&t=${encodeURIComponent(a[n].url.slice(-8))}" alt="QR code for ${esc(a[n].url)}">
        <div><h3>Scan this with your phone's camera</h3>
          <p class="muted">Open the page it finds. The dots come up on all your screens, and the page takes the photo.</p>
          ${a.length > 1 ? `<div class="seg" role="group" aria-label="How the phone is connected">${a.map((x, i) => `<button data-photo="net" data-n="${i}" class="${i === n ? "on" : ""}" aria-pressed="${i === n}">${esc(x.label)}</button>`).join("")}</div>` : ""}
          ${PH.firewall === "block" ? `<p class="bad">Windows Firewall is set to block Spanwall, so the phone can't get through. Allow it under "Allow an app through firewall", or use the dots only.</p>`
            : PH.firewall === "" ? `<p class="bad">Windows may ask whether Spanwall can use the network. Choose Allow, or the phone can't get through.</p>` : ""}
        </div></div>
      <details><summary>The page doesn't open on my phone</summary>
        <p class="muted">The phone has to be on the same Wi-Fi as this computer. Guest and campus networks often keep devices apart: ${a.length > 1 ? "pick the other connection above" : "a Tailscale connection gets around that"}, or go back and show the dots only.</p>
        <p class="muted">Address: <code>${esc(a[n].url)}</code></p></details>
      <p class="muted small">This opens a private link on your network until you're done. It can only receive the photo.</p>
      <div class="row"><button data-photo="back">Back</button></div>`;
    },
    dots: () => `${bad}<p>The dots are on your screens. Take one photo from where you sit, with every screen fully in the frame.</p>
      <div class="row"><button data-photo="hide">Take the dots down</button></div>${file}`,
    reading: () => `<p class="reading" role="status"><span class="spin"></span>Reading the photo…</p>`,
    result: () => photoResultHTML(PH.result),
  }[step]();
  $("#photoBody").innerHTML = body;
}

function photoResultHTML(p) {
  const found = p.monitors.filter((m) => m.found), missed = p.monitors.filter((m) => !m.found);
  const cm = (mm) => `${Math.round(mm / 10)} cm away`;
  const moves = (m) => (m.movedMM < 1 ? "already in place" : `moves ${m.movedMM < 10 ? m.movedMM.toFixed(1) : Math.round(m.movedMM)} mm`);
  const facts = (m) => [m.distanceMM ? (m.radiusMM ? `curved, ${Math.round(m.radiusMM / 50) * 50} mm radius` : "flat") : "", m.distanceMM ? cm(m.distanceMM) : "",
    m.name === p.anchor ? "stays put, the others line up to it" : moves(m)].filter(Boolean).join(" · ");
  const rough = found.some((m) => m.errorPx > 1.5);
  const head = missed.length ? `${found.length} of ${p.monitors.length} screens found`
    : rough ? `All ${found.length} screens found, but the fit is rough` : `All ${found.length} screens found`;
  const sub = missed.length ? `${missed.map((m) => m.name).join(" and ")} will stay where ${missed.length > 1 ? "they are" : "it is"}. Take another photo with the whole screen in the frame to include ${missed.length > 1 ? "them" : "it"}.`
    : rough ? "Hold the phone still and keep reflections off the screens for a better one." : "Each outline should sit right on its screen's edge.";
  return `<h3 class="${missed.length || rough ? "bad" : "good"}">${esc(head)}</h3><p class="muted">${esc(sub)}</p>
    <img class="shot" src="data:image/jpeg;base64,${p.overlay}" alt="Your photo with the screens found outlined">
    <ul class="found">${p.monitors.map((m) => `<li><b>${m.number} ${esc(m.name)}</b><span class="${m.found ? "muted" : "bad"}">${m.found ? esc(facts(m)) : "not found"}</span></li>`).join("")}</ul>
    <div class="row"><button class="primary" data-photo="apply">Save &amp; apply</button>
      <button data-photo="check" title="Lines across all your screens, placed by this result. They should run straight over the bezels. Click or press Esc to come back.">Check on my screens</button>
      <button data-photo="edit" title="Load this into the editor and nudge the monitors yourself">Adjust by hand</button>
      <span class="grow"></span><button data-photo="again">Take another</button><button data-photo="discard">Discard</button></div>
    <details><summary>Details</summary>
      <table><tr><th>Monitor</th><th>Position (mm)</th><th>Scale</th><th>Match</th></tr>${p.monitors.map((m) => `<tr><td>${m.number} ${esc(m.name)}</td><td>${m.found ? `${m.xMM}, ${m.yMM}` : ""}</td><td>${m.found ? "×" + m.scale.toFixed(3) : ""}</td><td>${esc(m.quality)}</td></tr>`).join("")}</table>
      <div class="notes">${(p.notes || []).map(esc).join("<br>")}<br>Layout ${esc(p.layout)}, ${p.mode === "pattern" ? "from the dots" : "from the wallpaper"}, ${p.tookMs} ms</div></details>`;
}

async function photoAct(what, el) {
  PH.error = "";
  switch (what) {
    case "phone": {
      const r = await api("/api/photo-phone", {});
      PH.firewall = r.firewall; PH.net = 0;
      break;
    }
    case "net": PH.net = +el.dataset.n; renderPhoto(); return;
    case "back": await api("/api/photo-phone", { stop: true }); break;
    case "live": await startCalibration(); return;
    case "dots": await api("/api/photo-pattern", {}); break;
    case "hide": await api("/api/photo-pattern", { stop: true }); break;
    case "check": await api("/api/align/check", {}); break;
    case "again": PH.result = null; await api("/api/align/discard", { keepPhone: true }); break;
    case "discard": PH.result = null; await api("/api/align/discard", {}); closePhoto(); break;
    case "apply":
      el.disabled = true;
      try { await api("/api/align/apply", {}); } finally { el.disabled = false; }
      PH.result = null; closePhoto(); S.cur = {};
      toast("Layout saved. Your screens line up with the photo now");
      await refresh();
      return;
    case "edit": photoToEditor(PH.result); return;
  }
  await loadStatus(); // also redraws the panel
  renderPhoto();
}

function photoToEditor(p) {
  for (const m of p.monitors) if (m.found) S.cur[m.id] = { xMM: m.xMM, yMM: m.yMM, scale: m.scale, quad: m.quad || null, mesh: m.mesh || null, meshNX: m.mesh ? 17 : 0, meshNY: m.mesh ? 9 : 0, qb: m.quad ? { xMM: m.xMM, yMM: m.yMM, scale: m.scale } : null };
  for (const [id, r] of Object.entries(p.rest || {})) if (S.cur[id]) S.cur[id] = { xMM: r.xMM, yMM: r.yMM, scale: r.scale || 1, quad: r.quad || null, mesh: r.mesh || null, meshNX: r.meshNX, meshNY: r.meshNY, qb: r.quad ? { xMM: r.xMM, yMM: r.yMM, scale: r.scale || 1 } : null };
  if (S.view !== p.layout) S.view = p.layout;
  PH.result = null;
  api("/api/align/discard", {}).catch(() => {});
  closePhoto();
  setEdit("monitors");
  fit(); render(); calibrateSoon();
  toast("Loaded as unsaved changes. Drag to adjust, then Save & apply to keep them.");
}

async function uploadPhoto(file) {
  if (/\.hei[cf]$/i.test(file.name) || /hei[cf]/.test(file.type)) {
    PH.error = "That's an iPhone HEIC photo, which can't be read here. Use my phone sends it in the right format, or export it as JPEG";
    renderPhoto(); return;
  }
  const fd = new FormData();
  fd.append("photo", file);
  fd.append("mode", "auto");
  fd.append("layout", S.view);
  PH.error = ""; PH.result = null; PH.uploading = true;
  renderPhoto();
  try {
    const r = await fetch("/api/align", { method: "POST", body: fd });
    const j = await r.json();
    if (!r.ok) throw new Error(j.error || r.statusText);
    PH.result = j;
  } catch (e) { PH.error = e.message.replace(/\.$/, ""); }
  PH.uploading = false;
  await loadStatus();
  renderPhoto();
}

// A result arrived (from the phone, Claude or an upload here).
function showProposal(p) {
  PH.result = p; PH.error = "";
  if (!photoOpen()) openPhoto(); else renderPhoto();
}

# Notes for Claude

Snapmural: Go, Windows only at runtime (pure Go packages also build and test on
Linux).

## Layout

- `cmd/snapmural` CLI entry. Windows commands in `cmd_windows.go`, stubs in `cmd_other.go`.
- `internal/geometry` canvas math in "PPI normalized" pixels (densest display = 1:1).
  Matches Superpaper exactly, including Python's round-half-to-even (`pyRound`).
- `internal/render` one-pass Lanczos3 resample per display via an exact affine map,
  parallel over row bands. Golden-tested against Superpaper (mean diff < 0.5/255).
- `internal/display` EDID parsing (pure) + Windows enumeration via IDesktopWallpaper
  device paths and `HKLM\SYSTEM\CurrentControlSet\Enum\DISPLAY\<pnp>\<instance>\Device Parameters\EDID`.
- `internal/wallpaper` raw-vtable COM wrapper for IDesktopWallpaper (no go-ole).
- `internal/win` per-monitor DPI awareness + COM init (call first in main, locks the OS thread).
- `internal/pattern` test cards drawn with the 7x13 bitmap font.
- `internal/config` config.json (layouts in mm keyed by stable monitor ID, size overrides,
  last applied), plus a parser for Superpaper's display_systems.dat.
- `internal/imageio` decode JPEG/PNG/WebP/BMP, EXIF orientation, letterbox trimming.
- `internal/preview` draws the layout to scale with slices inside (used to check results).
- `internal/app` the core used by CLI, background app and MCP: Session (fresh monitors +
  config per operation), Apply/preview, layouts and presets, identify save/restore, library.
- `internal/server` background app: HTTP API on 127.0.0.1:47920; every Windows call runs on
  one locked COM thread (`Server.session`). Rejects cross-origin browser requests.
- `internal/launch` starts the background app via an on-demand Task Scheduler task
  ("Snapmural", `conhost --headless bin\snapmural-daemon.exe serve`) so it is never a child of
  Claude's MSIX package. `snapmural start|stop`.
- `internal/mcpserver` stdio MCP server (official Go SDK). Thin wrappers over the HTTP API,
  auto-starting the background app. `internal/client` is the HTTP client.
- `build.ps1` vet, test, build bin\snapmural.exe, copy to snapmural-mcp.exe, generate the
  extension manifest (absolute paths, not committed) and pack bin\Snapmural.mcpb.
- `internal/web/static` browser UI (vanilla JS + SVG editor). Served from disk when the exe
  runs from the repo's bin (edit + reload, no rebuild); embedded otherwise.
- `internal/pattern/calibration.go` live calibration pattern in desk mm; written as BMP
  (~0.27 s per update). Server overlays (identify, calibrate) keep the pre-overlay wallpaper.
- `internal/vdesk` virtual desktops via registry + RegNotifyChangeKeyValue watcher.
  Desktop modes same/individual/panorama; per-desktop slices cached in cache\desktops.
- Monitor watcher: polls GetSystemMetrics signature every 2 s; on change picks the saved
  layout matching the attached monitors (ChooseLayout) and re-applies.
- Startup check (`Server.checkShown`, `app/shown_windows.go`): the watcher only sees changes
  while it runs, so at startup `RepaintReason` reads each monitor's wallpaper and re-applies
  if a slice is deleted, blank or from another apply. Wallpapers set outside Snapmural are left
  alone. `cleanOld` keeps slices Windows still has assigned to a disconnected monitor
  (deleting them made the laptop screen come back black, Dec 12 2026).
- Stale Explorer (`server/explorer_windows.go`, `win/explorer_windows.go`): after a dock
  reconnect Explorer's IDesktopWallpaper table can stay stale (blank slots, old port paths,
  no RECT for live monitors), so it sees fewer monitors than SM_CMONITORS (`Session.Stale`).
  The watcher waits ~15 s for it to catch up, never spans onto the partial set, and restarts
  Explorer itself only if no File Explorer windows are open and not within the last hour;
  otherwise a tray warning points to "Fix monitors" (`POST /api/fix-explorer`, MCP
  `sw_fix_monitors`). The COM thread recreates the wallpaper object on RPC disconnect
  errors (`wallpaper.Disconnected`), so an Explorer restart doesn't break the app.
- Data: `%USERPROFILE%\.snapmural` (config.json, cache\, inbox\ for uploaded photos,
  snapmural.log). Not AppData: see below.
- `internal/vision` photo calibration, pure Go:
  - `dots.go` dot grid (outer dots 1.6 radii from the edges), blob detection (Otsu),
    colour from the background-subtracted glow ring (phone cameras clip dot centres to
    white), largest-cluster filter (drops status LEDs), grid match via extreme corners.
  - `align.go` wallpaper mode: global similarity search, then per screen a scale+shift
    brute-force search (`simSearch`) and LM refinement limited to 7% corner drift and
    25% area change. Low-detail images (fog) otherwise stretch onto wrong spots that
    score higher than the truth.
  - `rig.go` SolveRig: one pinhole camera (focal length, 3 radial terms, optical centre) and
    every screen as a flat or cylindrical panel of known mm size (6 DOF pose + bend), robust LM
    over all dots together. `Apply` gives photo px, `ApplyIdeal` the lens-free view that layouts
    use. `photo.go` ReadDots wraps it: re-finds missed dots, drops hidden ones, and falls back to
    the per-screen Curve fit when the rig's rms is > 1.5 units. On 5 real photos: 0.2-0.3 px rms
    (held-out dots 0.2-0.45), against 1.2-1.9 px for Curve. `rig_test.go` has a synthetic desk with
    known truth; `bench_test.go` runs on photos in `local\` when they exist.
  - `solve.go` maps every screen into the anchor's (Dell's) plane: similarity for
    position/scale/roll plus the perspective quad (corners in desk mm).
- `internal/curtain`: topmost full-screen windows, one per monitor, for the photo dots and the
  "Check on my screens" lines, so open windows and live wallpapers don't matter and the wallpaper
  isn't touched. Click or Esc closes. Live calibration still draws as wallpaper (live host hidden).
- `server/phone_windows.go` + `phone.html`: opt-in phone link on port 47921 (random token path,
  private and Tailscale peers only, QR from rsc.io/qr, closes on apply, discard or 15 idle min).
  `POST /api/photo-phone {"local":true}` listens on 127.0.0.1 only: use that for tests, since
  listening on the network makes Windows show its firewall prompt.
- Browser UI files: `app.js` (shell, layout editor, status), `live-ui.js` (scene settings panel),
  `library-ui.js`, `settings-ui.js`, `photo-ui.js` (Calibration panel; "By eye" is live calibration).
  - The editor is locked (`S.edit` null) until Edit position ("image") or Move monitors ("monitors"):
    wheel, drag and keys do nothing before that. `editMark`/`editUndo`, `revertEdits` for Cancel.
  - Scene settings: every change goes through `liveChange` -> `liveSend` (one save at a time per
    scene, last value wins, retried until it lands); `#liveBar` data-state says saving, fresh, saved
    or error. Undo history is per page; versions (6 per scene) and the panel width are in localStorage.
  - Settings tab: one `.setpage` at a time (`setPage`, `openSettings("sources")`). A setting is a `.srow`: title, one
    line, control, and `data-more` = the long explanation behind its "i" button (`initMore`); give every new one all of these.
    Virtual desktops is one of the pages (`loadDesktops`, saves by itself). Switches save at once (`setConfig`, flips back if it fails); text fields are in
    `fieldGroup`s with Save / Put back, and status updates never overwrite unsaved text.
  - Redraw with `put(el, html)`, which leaves unchanged HTML alone, so clicks and focus survive updates.
- Photo panel: `web/static/photo-ui.js`, one panel whose step comes from `/api/status`
  (`photo`, `overlay`) and the pending proposal. `/api/align/check`, `/api/align/discard`.
- `geometry.AnchorFrame`: a photo result keeps the anchor's centre and true size. It used to take
  the anchor's bounding box for its size, so the desk grew a few percent with every calibration.
  Monitors not in the photo are carried along at the new scale (`Proposal.Rest`, `Placement.Rebase`).
- `app/photo_windows.go` PhotoPattern, AlignPhoto (pattern/wallpaper/auto), saves the
  prior (per-monitor photo homography normalized by photo width) in config `photo`.
  Wallpaper mode re-predicts missed screens from how the matched ones moved.
- Phase 6:
  - `app/slideshow.go` PickSlides (shuffle avoids recent history, name order wraps,
    previous pops history); `server/slideshow_windows.go` 20 s ticker, `Slideshow.Next`
    RFC3339 in config, first step seeds history with the current wallpaper.
  - Span groups: `Config.Groups` (monitor IDs), `Session.SpanGroups` (ungrouped monitors
    get their own image), apply mode "groups", `spanSlices` renders any subset.
  - `internal/wallhaven` API client (SFW only, key as X-API-Key header, downloads only
    from *.wallhaven.cc, verifies size). Key file `.snapmural\wallhaven.key`, never in
    config or API output.
  - `internal/tray` raw Win32 tray (hidden window, TrackPopupMenu, TaskbarCreated re-add,
    BMP-format icon from `tray.Icon()`) and RegisterHotKey on the same UI thread.
    `server/tray_windows.go` wires menu/hotkeys; restarted when tray/hotkey config changes.
  - Autostart: `launch.SetAutostart` HKCU Run "Snapmural" = conhost --headless snapmural.exe start.
- Phase 7:
  - `vision/curve.go` Curve = homography + cubic correction, fitted jointly (alternating) to the
    matched dots (since Dec 2026 only the fallback, see `rig.go`); `SolveCurves` stores a 17x9 `Placement.Mesh` (desk mm) per monitor. Rendering
    uses `render.MeshWarp` (any `render.Mapper`), the live pattern `pattern.CalibrationMap`.
    Wallpaper-mode photos only give homographies, so they produce quads, not meshes.
  - Framing per image, or per image and span group (`app.FrameKey`).
  - `internal/install`: `snapmural install` (copies to %LOCALAPPDATA%\Programs\Snapmural, packs
    Snapmural.mcpb in Go, Run-key autostart, starts the app, opens the window); double-clicking the
    exe does the same. `snapmural uninstall [--purge]`. `build.ps1` packs via `pack-extension`.
  - Tray notifications (`Tray.Notify`): sync results, hotkey conflicts, slideshow errors;
    repeated warnings are suppressed.
  - `.github/workflows`: ci (vet/test on Linux and Windows), release (on v* tags: zip with exe).
- `geometry.Placement.Quad`: optional TL,TR,BR,BL desk mm. XMM/YMM/Scale are then its
  bounding box. `CarryQuad` keeps it through editor moves/rescales (editor sends the
  carried quad; `resetShape` drops it). `render.SlicesFramed` renders quad monitors with a
  projective bilinear sampler (supersampled up to 3x3); the live pattern uses
  `pattern.CalibrationMap`.
- Phase 8, live (animated ASCII) wallpaper:
  - `internal/live` (pure Go + `host_windows.go`). `geometry.go` Build: per monitor a grid of
    window px <-> desk mm points (17x9 for quads/meshes, 2x2 for rectangles) from the same shapes
    static wallpapers use (`PxToMM`). `convert.go` GIF/image frames -> ASCII clip (chars +
    base64 RGB per cell). `scenes.go` scene files: built-ins in `web/static/live/scenes`, the
    user's in `.snapmural\scenes` (win on a name clash, `_*.js` are helpers, `*.clip.json` clips).
  - The page `web/static/live/runtime.js`: one page over the whole virtual screen with one
    WebGL2 canvas per monitor (only screen area is drawn and composited; a covered monitor is
    skipped entirely and catches up when shown). The scene runs once and fills a desk-mm
    character grid (typed arrays); a fragment shader maps each pixel
    to mm through the monitor's mesh, looks up the cell's glyph/colour textures and samples a
    glyph atlas (40x72 slots, 4 px padding, mip level <= 2; block and shade characters fill
    their slot so neighbours join). Frames paced by setTimeout then rAF (no 240 Hz wakeups);
    draw() returning false skips the upload and redraw. `?preview=1` draws the desk flat for
    the editor; `?snapshot=1` renders 1.5 s in a hidden frame and POSTs a PNG (Library cards).
    Scene API: `mcpserver/live.go` SceneGuide (also docs/live-scenes.md).
  - The host is a child process, `snapmural live-host` (`host_windows.go`): WebView2 via
    github.com/jchv/go-webview2 (pure Go; its Embed log.Fatal()s on failure, hence the separate
    process). Window: on 24H2+ ("raised desktop", Progman has WS_EX_NOREDIRECTIONBITMAP) a
    WS_EX_LAYERED child of Progman placed after SHELLDLL_DefView with the shell's WorkerW kept
    at the bottom (Microsoft's guidance quoted in Lively's WinDesktopCore.cs); older builds:
    child of the WorkerW behind the icons. Created hidden; shown when the page posts "ready"
    (it draws its first frame without rAF, since a hidden WebView gets none), then IsVisible is
    toggled because WebView2 doesn't notice its parent being shown.
    Every 1 s: health (exit 3 if Explorer took the window away; the server restarts it),
    resize to Progman, coverage (a visible, uncloaked, opaque, non-tool window covering >= 90% of a
    monitor; a full-screen D3D game, SHQueryUserNotificationState 3, covers all) -> `snapmural.covered()`
    in the page; everything covered, locked (WTS) or displays off (GUID_CONSOLE_DISPLAY_STATE)
    -> controller IsVisible false, so the page stops completely. stdin commands: reload,
    hide, show, quit; stdin closing ends it.
  - `server/live_windows.go` supervises it (restart with backoff), serves `/live/scenes/{file}`
    and `/api/live*` (runtime: scene + desk geometry; report: page fps/errors; scene read and
    write; convert GIF/image/video via ffmpeg). Overlays hide it, layout and monitor changes
    reload it, applying a still wallpaper (apply, next/previous, Wallhaven apply) turns it
    off, a slideshow of images only pauses while it is on. Active scene files are
    polled every 2 s for hot reload. No on/off switch in the UI or tray: applying a scene turns
    it on, applying an image turns it off.
  - Scene canvas ("world"): `Desk.Box` is the union of the monitors' layout rectangles (as the
    editor draws them) and `Desk.World` = Box x `live.WorldScale` (1.5). Scenes fill a grid over
    the world in world mm; `Config.Live.Frames[scene]` places it exactly like an image's Frame
    (cover Box, zoom, dx/dy, flips, rotate), default zoom 1.5 = 1:1. The page's `makeFrame`
    turns that into an affine desk->world map (shader uniforms uA, uT); the mask and
    `g.monitors` boxes are computed in world terms. The mask covers every cell an edge touches
    plus a margin, not just cells whose centre is on a monitor: scenes skip unmasked cells, and
    centre-only left strips up to 7 px unpainted along curved and slanted edges (Dec 2026). After editing
    `runtime.js`, restart the host (`POST /api/live` enabled false, then true): `reload` only
    reloads the scene, so the desktop keeps the old code. `/api/live/frame` GET/POST.
  - Editor: the Layout tab follows the desktop (`liveSyncMode`): live mode while a scene is on,
    image mode otherwise; Library "See it on my layout" or opening a scene previews the other kind
    (`LV.preview`) until the desktop changes. Live mode (`live-ui.js`, `live-mode` class trims the
    toolbar) is the normal SVG layout editor with the scene's canvas as the image (a `?snapshot=1&world=1` PNG, `<name>.world.png`, version
    includes charMM), framed with the image tools and saved per scene; the side panel has
    the scene's settings and a snapshot picker (Scenes). Saved layouts are untouched. The Library mixes scenes with images (`libItems`, `LIB_TABS`): snapshot cards (made by the editor,
    `cache\live-thumbs\<name>.png` + `.ver` = scene version), fav/ban as `live:<name>` in
    `Config.Ratings`, Apply, Edit code; folders hold them under the same key. Slideshow sources (`app.SlideWeights`): `any` (images
    and scenes), empty (images), `live`, `anyfav`, `fav` (images), `livefav`, or a folder; one history for both kinds. MCP: sw_live,
    sw_live_scene, sw_live_convert.
  - `tools/livedev`: serves the page with a made-up desk (any OS) to work on scenes.
  - Measured on the owner's 3 monitors (22 threads), uncovered, whole grid redrawn each frame:
    plasma 20 fps 0.55% CPU / ~13% GPU 3D, starfield 30 fps 0.7% / ~17%, rain 20 fps 0.8% /
    ~14%, clock 0.03% / 0.5%; ~0.65% GPU per frame per second, independent of GPU preference.
    Covered, locked or displays off: 0% / 0%. RAM ~600-750 MB (WebView2), 0 when off.
    `SNAPMURAL_LIVE_IGNORE_COVER=1` makes a host draw under windows, for measuring.
  - Editor: `#liveBg` is the page in `?editor=1` mode behind the SVG; the editor posts `view`
    (viewBox + frame) and `params`, the page posts `hello`, `scene` (params schema) and `error`
    (message + line; syntax errors via a module-script onerror). `view` also carries the monitor shapes the
    editor outlines, so the bright areas always match; the page reloads when the saved layout changes (`liveDeskKey`). Dragging posts the frame as a
    preview (`/api/live/frame` preview:true -> host stdin `frame <json>`, no reload).
  - Settings: scene `params` declarations, saved in `Config.Live.Params[scene]` (`/api/live/params`,
    host stdin `params <json>`); `_theme`/`_tintA`/`_tintB` tint on the GPU, `_cellMM` (Detail) sets one scene's character height (grid cap 1.6M cells instead of 400k, the page reloads its grid), `_charset` remaps
    glyphs by measured density. Duplicate: `/api/live/duplicate` (copies code, frame, params).
    Data scenes: weather (Open-Meteo), system (`/api/live/stats`).
    Overlay: `g.overlay()` is a second small grid in desk mm pinned to a monitor corner (`overlayRect`),
    own textures (units 4-6) and cell size, drawn over the scene in the same shader; framing doesn't move it.
  - Chrome/Brave/Edge full-screen video reports QUNS_RUNNING_D3D_FULL_SCREEN like a game; only
    non-browser full-screen windows pause every monitor.

- Phase 9, a proper app (2.2):
  - `cmd/snapmural-app` SnapmuralApp.exe: the UI in its own WebView2 window (one per instance, found by
    `launch.WindowClass(port)`), browser when WebView2 is missing. Page contract: `window.snapmuralApp`,
    `window.appClosing()` may answer `{"stay":true}` or `{"close":true}`, links go out as `{"open":url}`.
  - `cmd/snapmural-setup` + `tools/release`: the installer (programs embedded as payload/*.gz), icon, version
    info, zip, SHA256SUMS. `internal/install`: Start menu, Installed apps, uninstall dialog, `/quiet` for updates.
    `internal/update` + `server/update_windows.go`: daily GitHub check, install only after the SHA256 digest matches.
  - Instances: `SNAPMURAL_PORT`, `SNAPMURAL_HOME` and `SNAPMURAL_INSTALL_DIR` (tests) give a separate copy with its own
    task, shortcut and registry names. Set all three for an install test, and run it from a real terminal:
    HKCU and AppData writes from inside Claude are private to it.
  - New-user test (`server/trial_windows.go`, `POST /api/trial`, `snapmural try-new --monitors N`): a second instance on 47940
    with an empty `.snapmural-trial`; the real app steps back (`s.away`) and puts the wallpaper back. It ends when the
    parent's stdin pipe closes; `recoverTrial` cleans up after a crash.
  - `setup-ui.js`: first-run guide (config `setupDone`), top bar (test, update). Previews for it:
    `web/static/live/previews/*.jpg` (snapshots of a one-monitor desk; make new ones when a built-in changes).
  - Monitors without a saved position are placed from Windows' arrangement (`geometry.Arrange`); there is no
    "no position" error any more. One monitor skips the guide's place step and relies on this.
  - Video scenes: `video: "file"` in a scene, file in `scenes\media`. `runtime.js` copies each new frame to texture unit 7,
    once per picture (`requestVideoFrameCallback`), into ONE canvas (`ALL`, `fitVideo`) around the monitors that can be seen: the copy is
    the cost. Measured on 3 monitors, 4K30: 41% GPU with a canvas each on a timer, 32% paced by the video, 25% with one canvas; about 23%
    is WebView2 putting the picture on screen. WebGPU external textures (35%), lower canvas resolution and `desynchronized` didn't help. The host window must be shown before a video opens (`ready()` first): a hidden
    WebView2 never loads media.
  - `loopVideo`: a second player opens the file 3 s before the end and takes over, because the browser's own loop holds the last picture ~100 ms
    and skips a few. `video()` in the shader enlarges with a 5-read Catmull-Rom (0-2 points of GPU; the 9-read one with clamping cost 9-14).
  - While a scene loads, `busy` stops the frame loop: `scene` is set only once complete. Without it the old loop drew the half-open
    video, set `failed`, and the video never played (seen only when switching while the desktop was visible: test with
    `SNAPMURAL_LIVE_IGNORE_COVER=1` and from a running scene, and check `page.video` moves; fps alone counts frames that show nothing new).
  - Usage in the top bar: `win/usage_windows.go` (Meter: process times, private working set, PDH "GPU Engine", busiest engine like Task
    Manager), `GET /api/usage`, `initUsage` in app.js polls every 3 s while the page is visible; nothing is measured otherwise.
  - Logo: `tray.IconSize` (exe, tray, Claude extension) and `web/static/logo.svg` (page, README) are the same drawing; change both.
  - Caches: `live.List` keeps what scene files say until they change, `thumbVers` the snapshot versions, `cache\thumbs` the Library's small
    pictures (600 files). `PruneCache` must get `inUse()` for anything Windows may be showing. `logfile.go`: snapmural.log turns over at 2 MB;
    reads are only logged when they take over a second.
  - Test hosts (`SNAPMURAL_LIVE_IGNORE_COVER=1`) stay under the user's own wallpaper window (`host.above`); two hosts used to fight for the
    place under the icons, which flickers.
  - Imported scenes (`<name>.import.json`) run in a sandboxed frame, `/live/x/<token>/<scene>/` (`server/share_windows.go`,
    "BOXED" in runtime.js), with a CSP that allows only its own files; the outer page relays whitelisted messages. The Claude
    browser pane blocks that frame: test in SnapmuralApp with
    `WEBVIEW2_ADDITIONAL_BROWSER_ARGUMENTS=--remote-debugging-port=N`.
  - Starter folder (`server/starter_windows.go`): `starterScenes` + `web/static/starter/*.jpg` for new users, outside library and
    slideshow until added; removable. `Config.Starter` nil = a config from before it: every built-in is in the library. Built-ins
    not in `starterScenes` are not listed for new users.
  - Day and night wallpapers were taken out in Dec 2026 (to come back in a better form); `dropDayNight` cleans old configs.
  - Pause rules: `Config.Live.Pause`, host stdin `rules <json>`, `win/apps_windows.go`; reason in `/api/live` `paused`.

- Called Spanwall until 2.1 (renamed Dec 22 2026: a Mac app has that name). `paths.rootIn` moves `.spanwall` to `.snapmural`, `launch.CarryOver` the
  sign-in entry, task and old install, `index.html` the localStorage keys. MCP tools keep their `sw_` prefix. The repo folder may still be `Documents\spanwall`.

## Rules

- Monitor identity = EDID maker + product + serial (`EDID.StableID`), never Windows numbering.
- Never depend on the Windows desktop arrangement for wallpaper placement. It is shown for information only.
- Anything that changes the user's wallpaper for a test must save and restore it (`saveWallpaper` / `restoreWallpaper`).
- No personal paths, keys, photos or setup notes in the repo. Runtime data lives in `%USERPROFILE%\.snapmural`; test photos go in `local\`, personal notes in CLAUDE.local.md (both ignored).
- Win32 callbacks (`syscall/windows.NewCallback`) are created once per process (package vars), never per call:
  slots are never freed and the 2000 cap crashes the process (`fatal error: too many callback functions`).
- Before committing: `go vet ./...`, `go test ./...`, and for Windows code `GOOS=windows go vet ./...`.

## Findings from the phase 1 spike (Nov 2026, Windows 11 25H2, build 26200)

- Processes launched from the Claude desktop app (MSIX packaged) get `%LOCALAPPDATA%`
  writes redirected to `%LOCALAPPDATA%\Packages\Claude_<id>\LocalCache\Local`. Explorer can't
  see those files, so IDesktopWallpaper.SetWallpaper fails with 0x80070002.
  Phase 3 moved all data to `%USERPROFILE%\.snapmural`, which is never redirected, so the
  background app (outside the package) and CLI/MCP (inside it) share one config. Early
  configs are migrated from AppData automatically.
- Per-monitor SetWallpaper works and needs a position other than Span (we use Fill while
  showing slices, then restore the saved position).
- Virtual desktops: `HKCU\...\Explorer\VirtualDesktops\Desktops\{guid}\Wallpaper` holds ONE
  path per desktop (no per-monitor value). Tested on 5 desktops (two runs,
  registry logged every 300 ms while he switched):
  - Desktops with an EMPTY value show the current per-monitor slices, no flash. Confirmed.
  - Visiting a desktop with a SAVED path makes Windows fade to that image on all monitors,
    replacing the slices everywhere; afterwards the empty desktops show that image too and
    Windows may stamp the path into other desktops' values.
  - SetWallpaper per monitor clears the CURRENT desktop's saved value.
  - Plan: "same on all" = keep every desktop's value empty, set slices once (stable, no
    flash). Individual and panorama = keep values empty and re-apply cached slices on each
    `CurrentVirtualDesktop` change (phase 4 must measure what that looks like).
  - Open: does writing "" to those registry values directly take effect, or must each
    desktop be visited? Test in phase 4.
- Device file sync: stage each sync under a fresh path (`/home/claude/bin/stage.sh` in the
  build session); re-committing the same staged path can deliver a stale copy.

Personal setup notes (the owner's desk, monitors, test results) live in CLAUDE.local.md, which is
not committed.

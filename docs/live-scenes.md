# Animated wallpaper scenes

Snapmural can show an animated ASCII scene behind the desktop icons instead of a still
wallpaper. It spans every monitor by their physical layout, using the same calibrated shapes
as still wallpapers, so characters are the same physical size everywhere and line up across
bezels. It pauses itself when windows cover the monitors, when the PC is locked and when the
displays are off.

Apply a scene from the **Library** and the Layout tab follows: the scene's canvas
(1.5 times the size of your monitors) sits behind the monitors like a spanned image. Press **Edit position** to drag,
zoom, turn or mirror it, then Save (**Move monitors** moves the monitors instead). The side panel
holds the scene's settings: each change is saved and shown on the desktop at once, with undo and
redo, a reset per setting, Reset all, and Versions to go back to earlier ones. Its Scenes tab
switches between scenes. Drag the panel's edge to resize it. The Library shows scenes next to your
images, or on their own under **Live wallpapers**, with a snapshot, favourites, folders and bans.
The slideshow plays them mixed with images, or alone (**Live wallpapers**, **Live favourites**). Claude (`sw_live`) can switch
scenes too. Choosing a still wallpaper turns the animation off; there is no separate switch.

## Making your own

Scenes are small JavaScript modules in `%USERPROFILE%\.snapmural\scenes\<name>.js`. Edit one
in the editor ("Edit code"), in any editor (the wallpaper reloads when the file changes), or
ask Claude to write one (`sw_live_scene`). The scenes in `internal/web/static/live/scenes` (plasma, matrix, starfield,
clock, donut, weather, system) are good starting points. **Duplicate** (side panel or
Library card) copies a scene under a new name so you can edit it as your own.

```js
export default {
  name: "Title", description: "One line.",
  fps: 30,                        // frame cap (the Live view can override)
  cell: { h: 4.2, aspect: 0.55 }, // character height in mm, width / height
  background: "#05070a",
  params: {                       // optional settings, shown as controls in the Live view
    speed: { label: "Speed", type: "range", min: 0.1, max: 3, step: 0.1, default: 1 },
    color: { label: "Colour", type: "color", default: "#33ff66" },
    trails: { label: "Trails", type: "toggle", default: true },
    style: { label: "Style", type: "select", options: ["a", "b"], default: "a" },
    city: { label: "City", type: "text", default: "" },
  },
  setup(g) {},                    // optional, once per grid (may be async)
  paramsChanged(g) {},            // optional, after the settings change
  draw(g, t, dt) {},              // fill the grid; t = seconds since start
                                  // return false when nothing changed
};
```

`g` is the whole desk as one character grid:

| | |
|---|---|
| `g.cols`, `g.rows`, `g.n` | grid size |
| `g.cw`, `g.ch` | cell size in mm; `g.x0`, `g.y0`, `g.width`, `g.height` the scene's canvas in mm (1.5 times the monitors; its middle is what the monitors show by default) |
| `g.chars`, `g.fg`, `g.bg` | `Uint32Array`s, index `r * cols + c`: code point, `0xRRGGBB`, background (`0` none, else `0xFF000000 \| colour`; set `g.bgUsed = true` if you write it directly) |
| `g.mask` | `1` where any part of the cell can be seen on a monitor, plus a small margin (skip the rest to save time) |
| `g.put(c, r, ch, fg, bg)`, `g.text(c, r, str, fg, bg)`, `g.clear(ch, fg, bg)` | drawing |
| `g.ramp(v)` | brightness 0..1 to a character of `" .:-=+*#%@"` (or your own ramp) |
| `g.rgb`, `g.hsl(h, s, l)` (h in turns), `g.mix`, `g.scale` | colours |
| `g.noise(x, y, z)`, `g.hash(x, y)`, `g.rand(seed)` | smooth noise, hashing, a seeded random function |
| `g.mm(c, r)`, `g.cell(x, y)` | cell centre in mm, cell at a point in mm |
| `g.phase(name, rate)` | time scaled by a rate that may change; use `g.phase("T", g.params.speed)` instead of `t * speed` so a speed slider doesn't jump the scene |
| `g.params`, `g.paramsVersion` | the settings (defaults merged with saved values); the version changes when they do |
| `g.overlay({cols, rows, size, corner, monitor, margin})` | a small second grid pinned to a monitor's corner (`"br"`, `"bl"`, `"tr"`, `"tl"`; the primary monitor unless `monitor` is an index) in its own character size (`size` mm), which the framing doesn't move: for readouts and labels. Returns `{chars, fg, bg, put, text, clear}`; bg is `0xAARRGGBB` with the alpha byte as opacity over the scene. Call it again with the same options each frame (cheap), or `g.overlay(null)` to remove it |
| `g.cellMM` | the character height chosen with the Detail setting (`_cellMM`), or 0 for the scene's own `cell.h`; Detail can go down to 1.3 mm (up to 1.6M cells), costing more GPU |
| `g.location` | `{lat, lon}` if Snapmural knows it (only from versions before 2.2) |
| `g.monitors`, `g.main` | each monitor's mm box and cell box (`c0, r0, c1, r1`, centre `cc, cr`); `g.main` is the Windows primary monitor |

Tips: precompute palettes into `Uint32Array`s in `setup`, avoid allocating per cell, and
work in mm (`c * g.cw`, `r * g.ch`) so a pattern is the same size on every monitor. Full
blocks (`█ ▀ ▄ ▌ ▐`) and shades (`░ ▒ ▓`) join without gaps. A scene that throws shows its
error on the wallpaper and in the Live view; the code editor shows the line and jumps to it.

Every scene also gets a **colour theme** (phosphor, amber, ice, mono, synthwave, ocean, blood
or two custom colours) and a **character set** (ASCII, blocks, Braille, katakana, binary, dots,
lines), applied on the GPU and by glyph density, so scenes don't implement them.

Data: `fetch("/api/live/stats")` gives `{cpu, memPercent, memUsed, memTotal, uptimeSec, battery}`;
scenes may also fetch public HTTPS APIs (the weather scene uses Open-Meteo). `./_font.js`
exports `big(g, text, c, r, px, py, color)` for 5x7 block lettering.

## Videos

**Library > + Add a video, GIF or scene file** (or drop the file on the Library) copies an MP4
or WebM to `media\` in the scenes folder and writes a scene for it:

```js
export default { name: "Rain", video: "rain.mp4", size: [3840, 2160], params: { /* speed, brightness, saturation, smooth */ } };
```

A scene with `video` needs no `draw`. The picture goes through each monitor's measured shape
like everything else, muted and looping; what plays depends on the codecs in Windows (H.264 and
WebM always do).

## From a GIF or picture

The same button (or `sw_live_convert`, which also takes videos if `ffmpeg` is on the PATH) turns
a GIF or picture into ASCII frames and a one-line scene that plays them.

## Sharing

**⋯ > Share** on a card saves `name.snapmural`: a zip with `scene.json`, the code and its media.
Opening one adds the scene as "from a file". Those scenes run in a sealed frame: they have no
access to `/api`, the internet, storage or the names and location Snapmural knows, so
`fetch` fails in them and `g.location` is empty. Editing the code of one yourself doesn't unseal it.

## Working on scenes without Windows

`go run ./tools/livedev -scenes <folder>` serves the page with a made-up three-monitor desk
at http://127.0.0.1:47930/live/?preview=1&scene=name.

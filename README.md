<p align="center"><img src="internal/web/static/logo.svg" width="112" alt=""></p>
<h1 align="center">Snapmural</h1>
<p align="center"><b>One wallpaper across all your monitors, lined up the way they really stand on your desk.</b><br>
Pictures, videos and animated scenes. Free and open source, for Windows.</p>
<p align="center"><a href="../../releases/latest"><b>Download</b></a> · <a href="#install">Install</a> · <a href="#what-it-does">What it does</a> · <a href="docs/live-scenes.md">Make your own scenes</a></p>

![One picture across a laptop and two ultrawides: the mountains and the sun carry on from one screen to the next](docs/preview.jpg)

Windows only knows a grid of pixels. Your desk has screens of different sizes, gaps, bezels, a laptop in
front, a curved ultrawide. Snapmural measures the real thing, from one phone photo if you like, and gives
every monitor exactly its part of the picture. It is just as happy with a single screen.

No account, no ads, no tracking: everything runs on your PC.

![The editor, with an animated scene on three monitors](docs/app.jpg)

## What it does

**Lines up your screens**
- Take one photo of your desk with your phone and Snapmural works out the position, apparent size, tilt
  and curve of every screen. Or drag the monitors yourself, with a test pattern on the real screens.
- Each set of monitors remembers its layout and wallpaper, so docking and undocking just works.

**Still wallpapers**
- Use your own folder, search [Wallhaven](https://wallhaven.cc), or let new pictures come in by
  themselves from Bing, NASA, Wikimedia Commons, Reddit or Unsplash.
- Move, zoom, rotate and mirror a picture behind your monitors. Pictures you haven't touched are placed so
  their subject lands on a screen, not on a bezel.
- One picture across everything, or some monitors together and others on their own.

**Live wallpapers**
- Videos (MP4 or WebM) and animated scenes, through the same measured layout.
- Scenes are drawn live and come with their own settings: The Hill, Murmuration, Blue Tide, Synchrony,
  Digital rain and Donut to start with. Write your own in a few lines of JavaScript, make one from a GIF,
  or [ask Claude to](docs/live-scenes.md).
- They stop completely while windows cover them, when the PC is locked and when the displays are off, and
  on battery or while chosen apps run if you like. The top bar shows the CPU, graphics and memory used.
- Share one as a `.snapmural` file. Scenes from others run sealed off, without access to the internet, your
  files or Snapmural itself.

**Keeps it fresh**
- A slideshow of everything, only pictures, only live wallpapers, your favourites or a folder, with hotkeys
  and a tray icon.
- The same wallpaper on every virtual desktop, one for each, or a panorama that slides as you switch.
- Optionally matches the Windows accent colour and lock screen.

## Install

1. Download `Snapmural-Setup.exe` from [Releases](../../releases) and open it.
   It installs for your user (no admin rights), adds Snapmural to the Start
   menu, starts at sign-in, and opens a short setup guide.
2. Follow the guide: check your monitors, line them up, pick a look.

The installer isn't signed yet, so Windows SmartScreen may warn about it:
choose More info, Run anyway. To check a download first, compare it with
`SHA256SUMS.txt` in the release, or run
`gh attestation verify Snapmural-Setup.exe --repo SkadidleSkadoodle/snapmural`.

Snapmural looks for new versions once a day (you can turn that off) and offers
to install them. The window and live wallpapers use Microsoft's WebView2,
which comes with Windows 11; without it Snapmural opens in your browser and
shows still wallpapers.

To remove it: Windows Settings, Apps, Snapmural. It asks whether to delete your
settings too.

## Quick start

The guide does this with you the first time. Later:

1. **Place the monitors.** Layout tab, Calibrate, Use my phone: scan the code and take one photo from your
   normal seat with every screen in frame. If the phone can't reach the computer, choose Show the dots only
   and drop the photo on the panel. Or press Move monitors and drag each one to where it really is.
2. **Pick a wallpaper** in the Library or the Wallhaven tab. The Starter folder in the Library has a few to
   try; delete it when you don't need it.
3. **Adjust it** in the Layout tab: Edit position to move it, and the panel on the right for a live
   wallpaper's settings.

Positions are in mm on the desk: x grows to the right, y grows downward, and
each position is the top-left corner of the monitor's lit area. Moving a
monitor up in the layout moves the image on it down.

## Tray and hotkeys

Left click the tray icon to open the editor; right click for next, previous,
slideshow, identify, favourite, never show again and quit. Default hotkeys
(change them, or add ones for favourite and ban, in Settings):

| Hotkey | Action |
|---|---|
| Ctrl+Alt+PgDn | Next wallpaper |
| Ctrl+Alt+PgUp | Previous wallpaper |
| Ctrl+Alt+End | Start or pause the slideshow |

## Claude Desktop (optional)

`snapmural install` also builds `Snapmural.mcpb` in the install folder. Open it
and Claude Desktop installs the extension; Claude can then list monitors,
edit layouts, preview and set wallpapers, run photo calibration from a photo
you send in chat, run the slideshow, and search and download from Wallhaven.

## Command line

```
snapmural apply [--mode span|groups|per-display] [--dry-run] <image> [images...]
snapmural next | prev
snapmural slideshow on|off|status [--every minutes]
snapmural wallhaven <id or link> [--apply]
snapmural displays [--json]
snapmural identify [--seconds N]
snapmural layout show | set <mon> <x> <y> | move <mon> <dx> <dy> | import-superpaper
snapmural start | stop          the background app (http://127.0.0.1:47920)
snapmural install | uninstall
snapmural try-new [--monitors N]  see Snapmural as somebody who just installed it
```

## Privacy

Everything stays on your PC. The background app listens on 127.0.0.1 only and
rejects requests from other web pages. Settings live in
`%USERPROFILE%\.snapmural`; a Wallhaven API key, if you add one, is stored
there in its own file, sent only to wallhaven.cc as a header, and never shown
again; NASA and Unsplash keys are kept the same way. The daily update check asks GitHub for the
latest release and sends nothing about you. The extra sources are
only contacted when you turn them on. Photos you calibrate with are read locally and kept in
`.snapmural\inbox` (delete them any time). "Use my phone" opens a temporary page on your
network (port 47921) at a random address that only devices on your own network can reach. It can
show the dots and receive the photo, nothing else, and closes when you finish or after 15 idle
minutes. Windows may ask to allow it the first time. It is plain http, so skip it on networks you
don't trust.

## Something wrong?

[Open an issue](../../issues) with your Windows version, your monitors and what you saw. The log is
`%USERPROFILE%\.snapmural\snapmural.log`; have a look before you attach it, since it can name your files.

## Build from source

Go 1.26 or newer.

```
go test ./...
.\build.ps1        # Windows: vet, test, build into bin\, pack bin\Snapmural.mcpb
go run ./tools/release -version 1.2.3 -dist dist   # the installer and the zip
```

The span geometry in `internal/geometry` and `internal/render` is checked
against golden output from Superpaper; `python tools/golden/superpaper_ref.py`
regenerates it. `CLAUDE.md` has architecture notes.

## How it works

Snapmural lays every monitor out on a canvas in physical units, scaled so the
densest monitor is 1:1, fits the image to that canvas, and renders each
monitor's part straight from the source image in one Lanczos pass (sharper
than resizing twice). Monitors with a measured shape are rendered through a
perspective or curved-surface warp instead. Each slice is set on its own
monitor through Windows' `IDesktopWallpaper` API, so Windows' own
arrangement never matters.

Photo calibration detects the coloured dots (by the colour of their glow,
since phone cameras clip the centres to white), then solves for the whole
desk at once: one camera with its lens distortion, and every screen as a
flat or curved panel of known size somewhere in front of it. The lens is then
taken out, so every screen is mapped into one monitor's plane the way it
looks from your seat, not the way the phone's lens drew it.

## Credits

The span geometry is ported from [Superpaper](https://github.com/hhannine/superpaper)
(MIT), which it matches exactly; its saved arrangement can be imported. See NOTICE.

## License

MIT

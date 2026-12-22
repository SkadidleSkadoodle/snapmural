//go:build windows

// Package app is Snapmural's core: everything the command line, the
// background app and the MCP server can do, in one place.
package app

import (
	"fmt"
	"image"
	"image/png"
	"os"
	"sort"
	"strconv"
	"strings"

	"github.com/SkadidleSkadoodle/snapmural/internal/config"
	"github.com/SkadidleSkadoodle/snapmural/internal/display"
	"github.com/SkadidleSkadoodle/snapmural/internal/geometry"
	"github.com/SkadidleSkadoodle/snapmural/internal/paths"
	"github.com/SkadidleSkadoodle/snapmural/internal/wallpaper"
	"github.com/SkadidleSkadoodle/snapmural/internal/win"
)

// Session is a fresh view of the monitors and config. Create one per
// operation: monitors can change at any time.
type Session struct {
	DW       *wallpaper.DesktopWallpaper
	Monitors []display.Monitor // attached, ordered by Windows position
	Cfg      *config.Config
	CfgDir   string

	// WindowsMonitors is how many monitors Windows itself is showing.
	// Monitors comes from Explorer, which can fall behind after a dock
	// reconnect; see Stale.
	WindowsMonitors int
}

// Stale reports whether Explorer's monitor table is behind Windows: it sees
// fewer attached monitors than Windows shows, so a span would only reach
// some of them.
func (s *Session) Stale() bool { return len(s.Monitors) < s.WindowsMonitors }

// OpenCOM initialises COM and DPI awareness on the calling thread (which
// stays locked to it) and creates the wallpaper object.
func OpenCOM() (*wallpaper.DesktopWallpaper, func(), error) {
	cleanup, err := win.Init()
	if err != nil {
		return nil, nil, fmt.Errorf("COM init: %w", err)
	}
	dw, err := wallpaper.New()
	if err != nil {
		cleanup()
		return nil, nil, err
	}
	return dw, func() { dw.Close(); cleanup() }, nil
}

// NewSession lists the monitors and loads the config.
func NewSession(dw *wallpaper.DesktopWallpaper) (*Session, error) {
	all, err := display.List(dw)
	if err != nil {
		return nil, err
	}
	dir, err := paths.ConfigDir()
	if err != nil {
		return nil, err
	}
	cfg, err := config.Load(dir)
	if err != nil {
		return nil, fmt.Errorf("load config: %w", err)
	}
	s := &Session{DW: dw, Monitors: AttachedSorted(all), Cfg: cfg, CfgDir: dir, WindowsMonitors: win.MonitorCount()}
	if n := paths.PretendMonitors(); n > 0 && n < len(s.Monitors) {
		s.Monitors = firstMonitors(s.Monitors, n)
		s.WindowsMonitors = n
	}
	return s, nil
}

// firstMonitors keeps n monitors, the main one (at 0, 0) first of all.
func firstMonitors(ms []display.Monitor, n int) []display.Monitor {
	by := append([]display.Monitor(nil), ms...)
	sort.SliceStable(by, func(i, j int) bool {
		return by[i].DesktopX == 0 && by[i].DesktopY == 0 && !(by[j].DesktopX == 0 && by[j].DesktopY == 0)
	})
	return AttachedSorted(by[:n])
}

// Save writes the config.
func (s *Session) Save() error { return s.Cfg.Save(s.CfgDir) }

// AttachedSorted keeps attached monitors, ordered by Windows position. This
// is the numbering `snapmural displays` shows and Superpaper uses.
func AttachedSorted(ms []display.Monitor) []display.Monitor {
	var out []display.Monitor
	for _, m := range ms {
		if m.Attached {
			out = append(out, m)
		}
	}
	sort.Slice(out, func(i, j int) bool {
		if out[i].DesktopX != out[j].DesktopX {
			return out[i].DesktopX < out[j].DesktopX
		}
		return out[i].DesktopY < out[j].DesktopY
	})
	return out
}

// Geometry returns the monitors' geometry with user size overrides applied.
func (s *Session) Geometry() []geometry.Display {
	out := make([]geometry.Display, len(s.Monitors))
	for i, m := range s.Monitors {
		out[i] = s.Cfg.ApplyOverride(m.Geometry())
	}
	return out
}

// Find resolves a monitor reference: its number, ID, or part of its name,
// ID or brand (case-insensitive).
func (s *Session) Find(ref string) (int, error) {
	ref = strings.TrimSpace(ref)
	if n, err := strconv.Atoi(ref); err == nil {
		if n >= 1 && n <= len(s.Monitors) {
			return n - 1, nil
		}
		return 0, fmt.Errorf("no monitor number %d (have %d)", n, len(s.Monitors))
	}
	match := -1
	for i, m := range s.Monitors {
		if m.ID == ref {
			return i, nil
		}
		hay := strings.ToLower(m.Name + " " + m.ID + " " + display.Brand(m.ID))
		if strings.Contains(hay, strings.ToLower(ref)) {
			if match >= 0 {
				return 0, fmt.Errorf("%q matches more than one monitor", ref)
			}
			match = i
		}
	}
	if match < 0 {
		return 0, fmt.Errorf("no monitor matches %q", ref)
	}
	return match, nil
}

// LayoutName returns name, or the active layout if name is empty.
func (s *Session) LayoutName(name string) string {
	if name == "" {
		return s.Cfg.ActiveLayout
	}
	return name
}

// Placements returns the layout's positions for the attached monitors. Ones
// it doesn't have yet are placed from Windows' arrangement.
func (s *Session) Placements(layout string) ([]geometry.Placement, error) {
	ps, _ := s.placements(s.Cfg.Layout(s.LayoutName(layout)).Placements)
	return ps, nil
}

// placements also reports which positions are known (not guessed).
func (s *Session) placements(have map[string]geometry.Placement) ([]geometry.Placement, []bool) {
	known, placed := make([]bool, len(s.Monitors)), map[int]geometry.Placement{}
	x, y := make([]int, len(s.Monitors)), make([]int, len(s.Monitors))
	for i, m := range s.Monitors {
		x[i], y[i] = m.DesktopX, m.DesktopY
		if p, ok := have[m.ID]; ok {
			placed[i], known[i] = p, true
		}
	}
	return geometry.Arrange(s.Geometry(), x, y, placed), known
}

// WindowsLayout places every monitor from Windows' arrangement.
func (s *Session) WindowsLayout() []geometry.Placement {
	ps, _ := s.placements(nil)
	return ps
}

// WritePNG saves an image quickly (fast compression).
func WritePNG(path string, img image.Image) error {
	f, err := os.Create(path)
	if err != nil {
		return err
	}
	enc := png.Encoder{CompressionLevel: png.BestSpeed}
	if err := enc.Encode(f, img); err != nil {
		f.Close()
		return err
	}
	return f.Close()
}

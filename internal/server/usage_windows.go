//go:build windows

package server

import (
	"net/http"
	"os"
	"sync"
	"time"

	"github.com/SkadidleSkadoodle/snapmural/internal/launch"
	"github.com/SkadidleSkadoodle/snapmural/internal/paths"
	"github.com/SkadidleSkadoodle/snapmural/internal/win"
)

// usageMeter measures only while a page asks (every few seconds, in view).
type usageMeter struct {
	mu    sync.Mutex
	meter win.Meter
	last  map[string]any
}

// usage tells what Snapmural takes of the PC: the wallpaper on the desktop
// (the host and its WebView2 processes), this background app, and Snapmural's
// own window if it is open.
func (s *Server) usage(w http.ResponseWriter, r *http.Request) {
	s.use.mu.Lock()
	defer s.use.mu.Unlock()
	w.Header().Set("Cache-Control", "no-store")
	m := &s.use.meter
	if s.use.last != nil && m.Age() < 1500*time.Millisecond { // a second page asking
		writeJSON(w, s.use.last, nil)
		return
	}
	s.live.mu.Lock()
	var host uint32
	if s.live.cmd != nil {
		host = uint32(s.live.cmd.Process.Pid)
	}
	rest := s.live.paused
	if rest == "" && s.live.resting {
		rest = "covered"
	}
	s.live.mu.Unlock()
	wall, me := win.Tree(host), []uint32{uint32(os.Getpid())}
	window := win.Tree(win.WindowPID(launch.WindowClass(paths.Port())))
	always := append(append([]uint32{}, wall...), me...)
	if m.Age() > 15*time.Second { // nobody looked for a while: start afresh
		m.Read(always, window)
		time.Sleep(600 * time.Millisecond)
	}
	u := m.Read(always, wall, me, window)
	out := map[string]any{"total": u[0], "app": u[2]}
	if host != 0 {
		out["wallpaper"], out["resting"] = u[1], rest
	}
	if len(window) > 0 {
		out["window"] = u[3]
	}
	s.use.last = out
	writeJSON(w, out, nil)
}

//go:build windows

package server

import (
	"context"
	"errors"
	"net/http"
	"os"
	"os/exec"
	"path/filepath"
	"sync"
	"syscall"
	"time"

	"github.com/SkadidleSkadoodle/snapmural/internal/app"
	"github.com/SkadidleSkadoodle/snapmural/internal/install"
	"github.com/SkadidleSkadoodle/snapmural/internal/paths"
	"github.com/SkadidleSkadoodle/snapmural/internal/update"
)

type updateState struct {
	mu      sync.Mutex
	rel     *update.Release
	checked time.Time
	err     string
	busy    bool
	told    string // version the tray already announced
}

func (s *Server) updateRoutes(mux *http.ServeMux) {
	mux.HandleFunc("POST /api/update", s.updateHandler)
}

// updateInfo is the status' "update".
func (s *Server) updateInfo(checks bool) map[string]any {
	u := &s.update
	u.mu.Lock()
	defer u.mu.Unlock()
	out := map[string]any{"checks": checks, "available": false, "busy": u.busy, "error": u.err, "page": "https://github.com/" + update.Repo + "/releases/latest"}
	if !u.checked.IsZero() {
		out["checked"] = u.checked.Format(time.RFC3339)
	}
	if u.rel != nil {
		out["latest"], out["page"] = u.rel.Version, u.rel.Page
		out["available"] = update.Newer(u.rel.Version, app.Version)
		// A build from source updates with git, not with the installer.
		out["canInstall"] = u.rel.CanInstall() && install.Installed()
	}
	return out
}

// updateLoop asks GitHub once a day, unless turned off in Settings.
func (s *Server) updateLoop() {
	if paths.Trial() {
		return
	}
	for wait := time.Minute; ; wait = 24 * time.Hour {
		time.Sleep(wait)
		v, _ := s.session(func(sess *app.Session) (any, error) { return !sess.Cfg.NoUpdateCheck, nil })
		if v != true || s.away.Load() {
			continue
		}
		s.checkUpdate()
		u := &s.update
		u.mu.Lock()
		tell := u.rel != nil && update.Newer(u.rel.Version, app.Version) && u.told != u.rel.Version
		if tell {
			u.told = u.rel.Version
		}
		u.mu.Unlock()
		if tell {
			s.notify("Snapmural "+u.rel.Version+" is out", "Open Snapmural to update.", false)
		}
	}
}

func (s *Server) checkUpdate() error {
	rel, err := update.Latest(context.Background())
	u := &s.update
	u.mu.Lock()
	u.checked, u.err = time.Now(), ""
	if err != nil {
		u.err = err.Error()
	} else {
		u.rel = rel
	}
	u.mu.Unlock()
	if err != nil {
		s.log.Printf("update check: %v", err)
	}
	s.events.publish("update")
	return err
}

func (s *Server) updateHandler(w http.ResponseWriter, r *http.Request) {
	var req struct {
		Action string `json:"action"` // check or install
	}
	if err := readJSON(r, &req); err != nil {
		writeJSON(w, nil, err)
		return
	}
	var err error
	switch {
	case paths.Trial():
		err = errors.New("updates are off during a new-user test")
	case req.Action == "check":
		err = s.checkUpdate()
	case req.Action == "install":
		err = s.installUpdate()
	default:
		err = errors.New("action is check or install")
	}
	writeJSON(w, map[string]any{"ok": err == nil}, err)
}

// installUpdate downloads the installer, checks it and runs it. The
// installer stops this app and starts the new one.
func (s *Server) installUpdate() error {
	u := &s.update
	u.mu.Lock()
	rel := u.rel
	if rel == nil || !update.Newer(rel.Version, app.Version) || u.busy {
		u.mu.Unlock()
		return errors.New("there is no update to install")
	}
	u.busy = true
	u.mu.Unlock()
	defer func() {
		u.mu.Lock()
		u.busy = false
		u.mu.Unlock()
	}()
	if !install.Installed() {
		return errors.New("this Snapmural runs from its source folder; update it there")
	}
	dir, err := paths.CacheDir("update")
	if err != nil {
		return err
	}
	ctx, cancel := context.WithTimeout(context.Background(), 15*time.Minute)
	defer cancel()
	setup, err := rel.Download(ctx, dir)
	if err != nil {
		return err
	}
	s.log.Printf("updating %s -> %s", app.Version, rel.Version)
	cmd := exec.Command(setup, "/quiet", "/noopen") // an open window comes back by itself
	cmd.Dir = filepath.Dir(setup)
	cmd.Env = os.Environ()
	cmd.SysProcAttr = &syscall.SysProcAttr{HideWindow: true, CreationFlags: 0x00000008 | 0x00000200} // detached, own group
	if err := cmd.Start(); err != nil {
		return err
	}
	return cmd.Process.Release()
}

//go:build windows

package server

import (
	"errors"
	"fmt"
	"io"
	"net/http"
	"os"
	"os/exec"
	"path/filepath"
	"strconv"
	"strings"
	"syscall"
	"time"

	"github.com/SkadidleSkadoodle/snapmural/internal/app"
	"github.com/SkadidleSkadoodle/snapmural/internal/launch"
	"github.com/SkadidleSkadoodle/snapmural/internal/paths"
)

// The new-user test runs a second Snapmural with an empty data folder, so
// the owner can see exactly what somebody who just installed it sees. While
// it runs this instance steps back: no tray icon or hotkeys, the live
// wallpaper hidden, no slideshow, and changes refused. When it ends the
// wallpaper goes back to what it was and the test's folder is deleted.

// ErrTrialAgain is how a test instance asks to be started over.
var ErrTrialAgain = errors.New("start the new-user test again")

// TrialAgainCode is the exit code for ErrTrialAgain.
const TrialAgainCode = 10

const trialDirName = ".snapmural-trial"

type trialState struct {
	cmd      *exec.Cmd
	stdin    io.Closer
	monitors int
	saved    app.Saved
	done     chan struct{}
}

// trialDir is the test's data folder, always next to the user's own folder
// and always with this exact name, because it gets deleted.
func trialDir() (string, error) {
	home, err := os.UserHomeDir()
	if err != nil {
		return "", err
	}
	return filepath.Join(home, trialDirName), nil
}

func removeTrialDir() error {
	dir, err := trialDir()
	if err != nil {
		return err
	}
	for i := 0; ; i++ { // the web view lets go of its files a moment after it closes
		if err = os.RemoveAll(dir); err == nil || i == 20 {
			return err
		}
		time.Sleep(250 * time.Millisecond)
	}
}

func (s *Server) trialRoutes(mux *http.ServeMux) {
	mux.HandleFunc("POST /api/trial", s.trialHandler)
}

// trialInfo is the status' "trial": whether this is a test, or runs one.
func (s *Server) trialInfo() map[string]any {
	s.mu.Lock()
	t := s.trial
	s.mu.Unlock()
	out := map[string]any{"self": paths.Trial(), "running": t != nil, "monitors": paths.PretendMonitors()}
	if t != nil {
		out["monitors"] = t.monitors
	}
	return out
}

func (s *Server) trialHandler(w http.ResponseWriter, r *http.Request) {
	var req struct {
		Action   string `json:"action"`   // start, end or again
		Monitors int    `json:"monitors"` // start: how many monitors to pretend there are (0 = all)
	}
	if err := readJSON(r, &req); err != nil {
		writeJSON(w, nil, err)
		return
	}
	var err error
	switch {
	case paths.Trial() && (req.Action == "end" || req.Action == "again"):
		s.again.Store(req.Action == "again")
		go func() { time.Sleep(200 * time.Millisecond); s.stop() }()
	case paths.Trial():
		err = errors.New("this already is a new-user test")
	case req.Action == "start":
		err = s.startTrial(req.Monitors)
	case req.Action == "end":
		s.endTrial()
	default:
		err = errors.New("action is start, end or again")
	}
	writeJSON(w, map[string]any{"ok": err == nil}, err)
}

func (s *Server) startTrial(monitors int) error {
	s.mu.Lock()
	if s.trial != nil {
		s.mu.Unlock()
		return errors.New("a new-user test is already running")
	}
	t := &trialState{monitors: max(0, monitors), done: make(chan struct{})}
	s.trial = t
	s.mu.Unlock()
	fail := func(err error) error {
		s.mu.Lock()
		s.trial = nil
		s.mu.Unlock()
		return err
	}
	if err := removeTrialDir(); err != nil {
		return fail(fmt.Errorf("the last test's folder is still in use: %w", err))
	}
	s.endOverlay(true)
	if _, err := s.session(func(sess *app.Session) (any, error) { t.saved = sess.SaveWallpaper(); return nil, nil }); err != nil {
		return fail(err)
	}
	s.away.Store(true)
	s.stopTray()
	s.liveSend("hide")
	if err := s.trialSpawn(t); err != nil {
		s.trialOver(t)
		return err
	}
	go s.trialWait(t)
	s.events.publish("trial")
	return nil
}

// trialSpawn starts the test instance and opens its window.
func (s *Server) trialSpawn(t *trialState) error {
	dir, err := trialDir()
	if err != nil {
		return err
	}
	if err := os.MkdirAll(dir, 0o755); err != nil {
		return err
	}
	exe, err := os.Executable()
	if err != nil {
		return err
	}
	cmd := exec.Command(exe, "serve")
	cmd.Env = append(os.Environ(), "SNAPMURAL_TRIAL=1", "SNAPMURAL_HOME="+dir, "SNAPMURAL_PORT="+strconv.Itoa(paths.TrialPort), "SNAPMURAL_MONITORS="+strconv.Itoa(t.monitors))
	cmd.SysProcAttr = &syscall.SysProcAttr{HideWindow: true, CreationFlags: 0x08000000}
	in, err := cmd.StdinPipe() // closes when this process ends for any reason: the test then ends too
	if err != nil {
		return err
	}
	if err := cmd.Start(); err != nil {
		return err
	}
	s.mu.Lock()
	t.cmd, t.stdin = cmd, in
	s.mu.Unlock()
	base := "http://127.0.0.1:" + strconv.Itoa(paths.TrialPort)
	c := &http.Client{Timeout: 2 * time.Second}
	for i := 0; i < 50; i++ {
		if resp, err := c.Get(base + "/api/status"); err == nil {
			resp.Body.Close()
			if resp.StatusCode == http.StatusOK {
				s.log.Printf("new-user test started (pid %d, monitors %d)", cmd.Process.Pid, t.monitors)
				openWindow(paths.TrialPort, "?welcome=1")
				return nil
			}
		}
		time.Sleep(200 * time.Millisecond)
	}
	cmd.Process.Kill()
	cmd.Wait()
	return errors.New("the new-user test didn't start")
}

func (s *Server) trialWait(t *trialState) {
	for {
		t.cmd.Wait()
		if t.cmd.ProcessState.ExitCode() != TrialAgainCode {
			break
		}
		launch.CloseWindow(paths.TrialPort)
		s.session(func(sess *app.Session) (any, error) { return nil, sess.RestoreWallpaper(t.saved) })
		if err := removeTrialDir(); err != nil {
			s.log.Printf("new-user test: %v", err)
		}
		if err := s.trialSpawn(t); err != nil {
			s.log.Printf("new-user test: %v", err)
			break
		}
	}
	s.trialOver(t)
}

// trialOver puts everything back.
func (s *Server) trialOver(t *trialState) {
	launch.CloseWindow(paths.TrialPort)
	if _, err := s.session(func(sess *app.Session) (any, error) { return nil, sess.RestoreWallpaper(t.saved) }); err != nil {
		s.log.Printf("new-user test: putting the wallpaper back: %v", err)
	}
	if err := removeTrialDir(); err != nil {
		s.log.Printf("new-user test: %v", err)
	}
	s.away.Store(false)
	s.mu.Lock()
	s.trial = nil
	s.mu.Unlock()
	if !s.stopping.Load() {
		s.liveSend("show")
		s.startTray()
		go s.checkShown() // the monitors may have changed meanwhile
	}
	s.log.Printf("new-user test ended")
	s.events.publish("trial")
	close(t.done)
}

// endTrial ends a running test and waits for everything to be back.
func (s *Server) endTrial() {
	s.mu.Lock()
	t := s.trial
	var in io.Closer
	if t != nil {
		in = t.stdin
	}
	s.mu.Unlock()
	if t == nil {
		return
	}
	if in != nil {
		in.Close()
	}
	select {
	case <-t.done:
	case <-time.After(15 * time.Second):
		if t.cmd != nil && t.cmd.Process != nil {
			t.cmd.Process.Kill()
		}
	}
}

// recoverTrial cleans up after a test that this app didn't see the end of
// (a crash or a restart of the PC): its wallpaper may still be showing.
func (s *Server) recoverTrial() {
	dir, err := trialDir()
	if err != nil {
		return
	}
	if _, err := os.Stat(dir); err != nil {
		return
	}
	launch.CloseWindow(paths.TrialPort)
	s.session(func(sess *app.Session) (any, error) {
		for _, p := range sess.SaveWallpaper().PerMon {
			if strings.HasPrefix(strings.ToLower(p), strings.ToLower(dir)) {
				return nil, s.reapply(sess)
			}
		}
		return nil, nil
	})
	if err := removeTrialDir(); err != nil {
		s.log.Printf("new-user test: %v", err)
	}
}

// watchParent ends a test instance when the app that started it goes away.
func (s *Server) watchParent() {
	io.Copy(io.Discard, os.Stdin)
	s.stop()
}

// refuseWhileAway answers requests that would change the desktop during a
// new-user test; reading stays possible.
func (s *Server) refuseWhileAway(r *http.Request) bool {
	if !s.away.Load() || r.Method == http.MethodGet {
		return false
	}
	switch r.URL.Path {
	case "/api/trial", "/api/shutdown", "/api/live/report", "/api/live/thumb":
		return false
	}
	return true
}

package live

import (
	"testing"

	"github.com/SkadidleSkadoodle/snapmural/internal/config"
	"github.com/SkadidleSkadoodle/snapmural/internal/win"
)

// The host enumerates monitors and windows every second. Each call used to
// allocate a new syscall callback, which crashed the process after 2000.
func TestEnumDoesNotLeakCallbacks(t *testing.T) {
	for i := 0; i < 3000; i++ {
		if _, err := enumMonitors(); err != nil {
			t.Fatal(err)
		}
		enumWindows(func(uintptr) {})
	}
}

func TestPauseReason(t *testing.T) {
	front := func() string { return "game.exe" }
	run := func() map[string]bool { return map[string]bool{"render.exe": true, "game.exe": true} }
	app := func(exe, when string) config.LivePause {
		return config.LivePause{Apps: []config.PauseApp{{Exe: exe, When: when}}}
	}
	for _, c := range []struct {
		r    config.LivePause
		p    win.Power
		want string
	}{
		{config.LivePause{}, win.Power{OnBattery: true}, ""},
		{config.LivePause{Battery: true}, win.Power{OnBattery: true}, "on battery"},
		{config.LivePause{Battery: true}, win.Power{}, ""},
		{config.LivePause{}, win.Power{Saver: true}, "battery saver is on"},
		{config.LivePause{NoSaver: true}, win.Power{Saver: true}, ""},
		{app("game.exe", "front"), win.Power{}, "game.exe is in front"},
		{app("render.exe", "front"), win.Power{}, ""},
		{app("render.exe", "running"), win.Power{}, "render.exe is running"},
		{app("other.exe", "running"), win.Power{}, ""},
	} {
		if got := pauseReason(c.r, c.p, front, run); got != c.want {
			t.Errorf("%+v %+v: %q, want %q", c.r, c.p, got, c.want)
		}
	}
}

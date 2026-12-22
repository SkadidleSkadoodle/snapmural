//go:build windows

package app

import (
	"os"
	"path/filepath"
	"strings"
	"testing"
)

func touch(t *testing.T, p string) string {
	t.Helper()
	if err := os.MkdirAll(filepath.Dir(p), 0o755); err != nil {
		t.Fatal(err)
	}
	if err := os.WriteFile(p, []byte("x"), 0o644); err != nil {
		t.Fatal(err)
	}
	return p
}

func TestRepaintReason(t *testing.T) {
	tmp := t.TempDir()
	root := filepath.Join(tmp, "cache")
	a1 := touch(t, filepath.Join(root, "applied", "slice-20261212-004520629-1.png"))
	a2 := touch(t, filepath.Join(root, "applied", "slice-20261212-004520629-2.png"))
	old := touch(t, filepath.Join(root, "applied", "slice-20261211-170639654-1.png"))
	d1 := touch(t, filepath.Join(root, "desktops", "0123456789abcdef-1.png"))
	d2 := touch(t, filepath.Join(root, "desktops", "0123456789abcdef-2.png"))
	gone := filepath.Join(root, "applied", "slice-20261210-170639654-1.png")
	own := touch(t, filepath.Join(tmp, "holiday-1.png"))
	for _, c := range []struct {
		name  string
		shown []string
		want  string
	}{
		{"same apply", []string{a1, a2}, ""},
		{"same apply, other case", []string{strings.ToUpper(a1), a2}, ""},
		{"cached desktop slices", []string{d1, d2}, ""},
		{"deleted slice (black monitor)", []string{gone, a2, a1}, "gone"},
		{"slice from another wallpaper", []string{old, a2}, "another wallpaper"},
		{"blank monitor", []string{a1, ""}, "no wallpaper"},
		{"user's own picture on one monitor", []string{own, a2}, ""},
		{"all picked outside Snapmural", []string{own, filepath.Join(tmp, "missing.png")}, ""},
		{"slice in the folder from before the rename", []string{`C:\Users\x\.spanwall\cache\desktops\abc-1.png`}, "gone"},
		{"solid colour", []string{"", ""}, ""},
		{"no monitors", nil, ""},
	} {
		got := repaintReason(root, c.shown)
		if (c.want == "") != (got == "") || !strings.Contains(got, c.want) {
			t.Errorf("%s: got %q, want %q", c.name, got, c.want)
		}
	}
}

func TestCleanOldKeepsFilesInUse(t *testing.T) {
	dir := t.TempDir()
	now := touch(t, filepath.Join(dir, "slice-20261212-004520629-1.png"))
	detached := touch(t, filepath.Join(dir, "slice-20261211-170639654-1.png"))
	unused := touch(t, filepath.Join(dir, "slice-20261211-170639654-2.png"))
	prev := touch(t, filepath.Join(dir, "preview.png"))
	cleanOld(dir, "20261212-004520629", map[string]bool{strings.ToLower(detached): true})
	for _, p := range []string{now, detached, prev} {
		if _, err := os.Stat(p); err != nil {
			t.Errorf("%s was deleted", filepath.Base(p))
		}
	}
	if _, err := os.Stat(unused); err == nil {
		t.Error("unused old slice was kept")
	}
}

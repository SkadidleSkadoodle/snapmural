//go:build windows

package app

import (
	"fmt"
	"os"
	"path/filepath"
	"strings"

	"github.com/SkadidleSkadoodle/snapmural/internal/paths"
)

// RepaintReason says why the attached monitors need their wallpaper set
// again, or "" if they are fine. Monitors can come and go while Snapmural
// isn't running: Windows then brings back whatever that monitor had last,
// which may be a deleted slice (black) or one from another wallpaper.
func (s *Session) RepaintReason() (string, error) {
	dir, err := paths.CacheDir("applied")
	if err != nil {
		return "", err
	}
	shown := make([]string, len(s.Monitors))
	for i, m := range s.Monitors {
		if shown[i], err = s.DW.Wallpaper(m.DevicePath); err != nil {
			return "", fmt.Errorf("read wallpaper on %s: %w", m.Name, err)
		}
	}
	return repaintReason(filepath.Dir(dir), shown), nil
}

// repaintReason checks the file shown on each monitor. Wallpapers that were
// picked outside Snapmural (not under cacheRoot) are left alone.
func repaintReason(cacheRoot string, shown []string) string {
	root := strings.ToLower(filepath.Clean(cacheRoot)) + string(filepath.Separator)
	old := `\` + paths.OldDir + `\cache\` // the folder has moved, Windows still has the old paths
	ours := func(p string) bool {
		p = strings.ToLower(filepath.Clean(p))
		return strings.HasPrefix(p, root) || strings.Contains(p, old)
	}
	batch, any := "", false
	for _, p := range shown {
		any = any || ours(p)
	}
	if !any {
		return ""
	}
	for i, p := range shown {
		if p == "" {
			return fmt.Sprintf("monitor %d has no wallpaper", i+1)
		}
		if !ours(p) {
			continue
		}
		if _, err := os.Stat(p); err != nil {
			return fmt.Sprintf("monitor %d's slice is gone (%s)", i+1, filepath.Base(p))
		}
		// Slices set together share everything before the last "-"
		// (slice-<stamp>-1.png, <hash>-1.png).
		b := strings.ToLower(p)
		if k := strings.LastIndex(b, "-"); k > 0 {
			b = b[:k]
		}
		if batch == "" {
			batch = b
		} else if b != batch {
			return fmt.Sprintf("monitor %d shows a slice from another wallpaper (%s)", i+1, filepath.Base(p))
		}
	}
	return ""
}

// inUse lists the files Windows has assigned to any monitor it remembers,
// attached or not (lower case).
func (s *Session) inUse() map[string]bool {
	used := map[string]bool{}
	n, _ := s.DW.MonitorCount()
	for i := 0; i < n; i++ {
		path, err := s.DW.MonitorPath(i)
		if err != nil || path == "" {
			continue
		}
		if f, err := s.DW.Wallpaper(path); err == nil && f != "" {
			used[strings.ToLower(filepath.Clean(f))] = true
		}
	}
	return used
}

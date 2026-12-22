package paths

import (
	"os"
	"path/filepath"
	"testing"
)

func TestDirsUnderRoot(t *testing.T) {
	root := t.TempDir()
	t.Setenv("SNAPMURAL_HOME", root)
	c, err := CacheDir("applied")
	if err != nil {
		t.Fatal(err)
	}
	if c != filepath.Join(root, "cache", "applied") {
		t.Fatalf("cache dir = %s", c)
	}
	if _, err := os.Stat(c); err != nil {
		t.Fatal("cache dir not created")
	}
	if d, _ := ConfigDir(); d != root {
		t.Fatalf("config dir = %s", d)
	}
}

func TestOldFolderMoves(t *testing.T) {
	home := t.TempDir()
	if got := rootIn(home); filepath.Base(got) != ".snapmural" {
		t.Fatalf("new user: %s", got)
	}
	os.MkdirAll(filepath.Join(home, OldDir), 0o755)
	os.WriteFile(filepath.Join(home, OldDir, "config.json"), []byte("{}"), 0o644)
	if _, err := os.Stat(filepath.Join(rootIn(home), "config.json")); err != nil {
		t.Fatal("the settings didn't move:", err)
	}
	if _, err := os.Stat(filepath.Join(home, OldDir)); err == nil {
		t.Error("the old folder is still there")
	}
}

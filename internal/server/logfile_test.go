package server

import (
	"os"
	"path/filepath"
	"strings"
	"testing"
)

func TestLogFileStaysSmall(t *testing.T) {
	p := filepath.Join(t.TempDir(), "x.log")
	os.WriteFile(p, []byte(strings.Repeat("old\n", 50)), 0o644) // already over the limit
	l, err := openLog(p, 100)
	if err != nil {
		t.Fatal(err)
	}
	for range 40 {
		if n, err := l.Write([]byte("line of 16 chars")); n != 16 || err != nil {
			t.Fatal(n, err)
		}
	}
	l.f.Close()
	for _, f := range []string{p, p + ".old"} {
		if fi, err := os.Stat(f); err != nil || fi.Size() == 0 || fi.Size() > 100 {
			t.Errorf("%s: %v %v", f, fi, err)
		}
	}
}

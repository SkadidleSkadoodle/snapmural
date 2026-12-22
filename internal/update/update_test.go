package update

import (
	"context"
	"crypto/sha256"
	"fmt"
	"net/http"
	"net/http/httptest"
	"net/url"
	"os"
	"path/filepath"
	"strings"
	"testing"
)

func TestNewer(t *testing.T) {
	for _, c := range []struct {
		a, b string
		want bool
	}{{"2.2.0", "2.1.0", true}, {"2.1.0", "2.1.0", false}, {"2.1.9", "2.2.0", false}, {"2.10.0", "2.9.9", true}, {"v3.0.0", "2.9.9", true},
		{"2.2.0", "2.2.0-dev", true}, {"2.2.0-dev", "2.2.0", false}, {"2.1.0", "2.2.0-dev", false}, {"nightly", "2.1.0", false}, {"2.2.0", "dev", false}} {
		if got := Newer(c.a, c.b); got != c.want {
			t.Errorf("Newer(%s, %s) = %v", c.a, c.b, got)
		}
	}
}

func TestLatest(t *testing.T) {
	host := "https://github.com/" + Repo
	body := `{"tag_name":"v2.3.0","html_url":"` + host + `/releases/tag/v2.3.0","assets":[
		{"name":"Snapmural-Setup.exe","browser_download_url":"%s/releases/download/v2.3.0/Snapmural-Setup.exe","digest":"sha256:` + strings.Repeat("a", 64) + `","size":10}]}`
	from := host
	srv := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) { fmt.Fprintf(w, body, from) }))
	defer srv.Close()
	old := api
	api = srv.URL
	defer func() { api = old }()
	r, err := Latest(context.Background())
	if err != nil || r.Version != "2.3.0" || !r.CanInstall() {
		t.Fatalf("%+v %v", r, err)
	}
	from = "https://example.com/x"
	if r, err = Latest(context.Background()); err != nil || r.CanInstall() {
		t.Fatalf("an installer from elsewhere was accepted: %+v %v", r, err)
	}
}

func TestSave(t *testing.T) {
	p := filepath.Join(t.TempDir(), "x", SetupName)
	if _, err := save(strings.NewReader("hello"), p, fmt.Sprintf("%x", sha256.Sum256([]byte("hello")))); err != nil {
		t.Fatal(err)
	}
	if _, err := save(strings.NewReader("hullo"), p, fmt.Sprintf("%x", sha256.Sum256([]byte("hello")))); err == nil {
		t.Fatal("wrong checksum accepted")
	}
	if _, err := os.Stat(p); err == nil {
		t.Fatal("bad download was kept")
	}
}

func TestTrusted(t *testing.T) {
	for s, want := range map[string]bool{"https://github.com/x": true, "https://release-assets.githubusercontent.com/x": true,
		"http://github.com/x": false, "https://evilgithubusercontent.com/x": false, "https://github.com.evil.com/x": false} {
		u, _ := url.Parse(s)
		if trusted(u) != want {
			t.Error(s)
		}
	}
}

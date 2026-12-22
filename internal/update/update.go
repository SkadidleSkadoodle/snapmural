// Package update looks for a newer Snapmural release on GitHub and downloads
// its installer. Nothing about the user or the PC is sent.
package update

import (
	"context"
	"crypto/sha256"
	"encoding/hex"
	"encoding/json"
	"errors"
	"fmt"
	"io"
	"net/http"
	"net/url"
	"os"
	"path/filepath"
	"strconv"
	"strings"
	"time"
)

// Repo is where releases come from.
const Repo = "SkadidleSkadoodle/snapmural"

// SetupName is the installer's file name in a release.
const SetupName = "Snapmural-Setup.exe"

const maxSetup = 200 << 20

var api = "https://api.github.com/repos/" + Repo + "/releases/latest"

// Release is the newest published release.
type Release struct {
	Version string // without the v
	Page    string // its page on GitHub
	Notes   string
	setup   string // download address of the installer; empty if it has none
	sha256  string
	size    int64
}

// CanInstall reports whether the release has an installer that can be checked.
func (r *Release) CanInstall() bool { return r.setup != "" && r.sha256 != "" }

// Latest asks GitHub for the newest release.
func Latest(ctx context.Context) (*Release, error) {
	ctx, cancel := context.WithTimeout(ctx, 20*time.Second)
	defer cancel()
	req, err := http.NewRequestWithContext(ctx, http.MethodGet, api, nil)
	if err != nil {
		return nil, err
	}
	req.Header.Set("Accept", "application/vnd.github+json")
	req.Header.Set("User-Agent", "Snapmural")
	resp, err := http.DefaultClient.Do(req)
	if err != nil {
		return nil, errors.New("GitHub can't be reached right now")
	}
	defer resp.Body.Close()
	if resp.StatusCode != http.StatusOK {
		return nil, fmt.Errorf("GitHub answered %s", resp.Status)
	}
	var d struct {
		Tag    string `json:"tag_name"`
		Page   string `json:"html_url"`
		Body   string `json:"body"`
		Assets []struct {
			Name   string `json:"name"`
			URL    string `json:"browser_download_url"`
			Digest string `json:"digest"`
			Size   int64  `json:"size"`
		} `json:"assets"`
	}
	if err := json.NewDecoder(io.LimitReader(resp.Body, 4<<20)).Decode(&d); err != nil {
		return nil, err
	}
	r := &Release{Version: strings.TrimPrefix(d.Tag, "v"), Page: d.Page, Notes: d.Body}
	if !strings.HasPrefix(r.Page, "https://github.com/"+Repo+"/") {
		r.Page = "https://github.com/" + Repo + "/releases/latest"
	}
	for _, a := range d.Assets {
		if a.Name == SetupName && strings.HasPrefix(a.URL, "https://github.com/"+Repo+"/") {
			r.setup, r.size = a.URL, a.Size
			if sum, ok := strings.CutPrefix(a.Digest, "sha256:"); ok && len(sum) == 64 {
				r.sha256 = sum
			}
		}
	}
	return r, nil
}

func parse(v string) (n [3]int, pre, ok bool) {
	v, rest, dash := strings.Cut(strings.TrimPrefix(v, "v"), "-")
	parts := strings.Split(v, ".")
	if len(parts) != 3 || (dash && rest == "") {
		return n, false, false
	}
	for i, p := range parts {
		x, err := strconv.Atoi(p)
		if err != nil || x < 0 {
			return n, false, false
		}
		n[i] = x
	}
	return n, dash, true
}

// Newer reports whether version a is newer than b. 2.2.0-dev comes before 2.2.0.
func Newer(a, b string) bool {
	x, xp, ok1 := parse(a)
	y, yp, ok2 := parse(b)
	if !ok1 || !ok2 {
		return false
	}
	for i := range x {
		if x[i] != y[i] {
			return x[i] > y[i]
		}
	}
	return yp && !xp
}

func trusted(u *url.URL) bool {
	h := u.Hostname()
	return u.Scheme == "https" && (h == "github.com" || strings.HasSuffix(h, ".githubusercontent.com"))
}

// Download saves the release's installer in dir and checks it against the
// checksum GitHub has for it. The file is deleted when it doesn't match.
func (r *Release) Download(ctx context.Context, dir string) (string, error) {
	if !r.CanInstall() {
		return "", errors.New("this release has no installer to download")
	}
	if r.size > maxSetup {
		return "", errors.New("the installer is bigger than it should be")
	}
	c := &http.Client{CheckRedirect: func(req *http.Request, via []*http.Request) error {
		if len(via) > 5 || !trusted(req.URL) {
			return fmt.Errorf("the download led to %s, which isn't GitHub", req.URL.Hostname())
		}
		return nil
	}}
	req, err := http.NewRequestWithContext(ctx, http.MethodGet, r.setup, nil)
	if err != nil {
		return "", err
	}
	req.Header.Set("User-Agent", "Snapmural")
	resp, err := c.Do(req)
	if err != nil {
		return "", err
	}
	defer resp.Body.Close()
	if resp.StatusCode != http.StatusOK {
		return "", fmt.Errorf("GitHub answered %s", resp.Status)
	}
	return save(resp.Body, filepath.Join(dir, SetupName), r.sha256)
}

func save(src io.Reader, path, want string) (string, error) {
	if err := os.MkdirAll(filepath.Dir(path), 0o755); err != nil {
		return "", err
	}
	f, err := os.Create(path)
	if err != nil {
		return "", err
	}
	h := sha256.New()
	n, err := io.Copy(io.MultiWriter(f, h), io.LimitReader(src, maxSetup+1))
	if cerr := f.Close(); err == nil {
		err = cerr
	}
	if err == nil && n > maxSetup {
		err = errors.New("the installer is bigger than it should be")
	}
	if err == nil && !strings.EqualFold(hex.EncodeToString(h.Sum(nil)), want) {
		err = errors.New("the downloaded installer doesn't match its checksum, so it was thrown away")
	}
	if err != nil {
		os.Remove(path)
		return "", err
	}
	return path, nil
}

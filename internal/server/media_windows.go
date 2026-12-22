//go:build windows

package server

import (
	"bytes"
	"crypto/sha256"
	"encoding/hex"
	"fmt"
	"image"
	"image/jpeg"
	"net/http"
	"os"
	"path/filepath"
	"strconv"
	"sync"
	"time"

	"golang.org/x/image/draw"

	"github.com/SkadidleSkadoodle/snapmural/internal/app"
	"github.com/SkadidleSkadoodle/snapmural/internal/imageio"
	"github.com/SkadidleSkadoodle/snapmural/internal/paths"
)

// preview renders without applying and returns a JPEG (base64 in JSON) plus
// the notes. With no images it draws the layout outlines.
func (s *Server) preview(w http.ResponseWriter, r *http.Request) {
	var req struct {
		app.ApplyRequest
		Width int `json:"width"`
	}
	if err := readJSON(r, &req); err != nil {
		writeJSON(w, nil, err)
		return
	}
	if req.Width <= 0 || req.Width > 1600 {
		req.Width = 1200
	}
	v, err := s.session(func(sess *app.Session) (any, error) {
		if err := resolveImages(sess.Cfg, req.Images); err != nil {
			return nil, err
		}
		img, notes, err := sess.Preview(req.ApplyRequest, req.Width)
		if err != nil {
			return nil, err
		}
		jpg, err := encodeJPEG(img, req.Width, 82)
		if err != nil {
			return nil, err
		}
		return map[string]any{"jpeg": jpg, "notes": notes}, nil
	})
	writeJSON(w, v, err)
}

// thumb serves a downscaled, letterbox-trimmed JPEG of an image, for the
// editor (which draws the wallpaper across the layout itself) and the
// library grid. ?image=<path or name>&w=<width>&trim=0|1
func (s *Server) thumb(w http.ResponseWriter, r *http.Request) {
	q := r.URL.Query()
	width, _ := strconv.Atoi(q.Get("w"))
	if width <= 0 || width > 2400 {
		width = 480
	}
	trim := q.Get("trim") != "0"
	name := q.Get("image")
	var path string
	_, err := s.session(func(sess *app.Session) (any, error) {
		if name == "" && sess.Cfg.LastApplied != nil && len(sess.Cfg.LastApplied.Images) > 0 {
			name = sess.Cfg.LastApplied.Images[0]
		}
		imgs := []string{name}
		if err := resolveImages(sess.Cfg, imgs); err != nil {
			return nil, err
		}
		path = imgs[0]
		return nil, nil
	})
	if err != nil {
		http.Error(w, err.Error(), http.StatusNotFound)
		return
	}
	st, err := os.Stat(path)
	if err != nil {
		http.Error(w, err.Error(), http.StatusNotFound)
		return
	}
	key := fmt.Sprintf("%s|%d|%d|%d|%v", path, st.Size(), st.ModTime().UnixNano(), width, trim)
	jpg, ok := s.thumbs.get(key)
	if !ok {
		img, err := imageio.Load(path)
		if err != nil {
			http.Error(w, err.Error(), http.StatusUnprocessableEntity)
			return
		}
		if trim {
			img = imageio.TrimBars(img)
		}
		if jpg, err = encodeJPEG(img, width, 85); err != nil {
			http.Error(w, err.Error(), http.StatusInternalServerError)
			return
		}
		s.thumbs.put(key, jpg)
	}
	w.Header().Set("Content-Type", "image/jpeg")
	w.Header().Set("Cache-Control", "max-age=300")
	w.Write(jpg)
}

func encodeJPEG(img image.Image, width, quality int) ([]byte, error) {
	b := img.Bounds()
	if b.Dx() > width {
		h := b.Dy() * width / b.Dx()
		dst := image.NewRGBA(image.Rect(0, 0, width, h))
		draw.ApproxBiLinear.Scale(dst, dst.Bounds(), img, b, draw.Src, nil)
		img = dst
	}
	var buf bytes.Buffer
	err := jpeg.Encode(&buf, img, &jpeg.Options{Quality: quality})
	return buf.Bytes(), err
}

// thumbCache keeps the small pictures made for the Library and the editor on
// disk: making one means decoding the full image, up to a second for a big one.
type thumbCache struct {
	dir string // "" = no cache
	mu  sync.Mutex
	n   int // written since the last clean-up
}

const maxThumbs = 600 // about 60 MB

func newThumbCache() *thumbCache {
	dir, err := paths.CacheDir("thumbs")
	if err != nil {
		dir = ""
	}
	return &thumbCache{dir: dir, n: 100} // clean up at the first new one
}

// file is where the thumbnail for a key (path, size, time, width) is.
func (c *thumbCache) file(k string) string {
	h := sha256.Sum256([]byte(k))
	return filepath.Join(c.dir, hex.EncodeToString(h[:12])+".jpg")
}

func (c *thumbCache) get(k string) ([]byte, bool) {
	if c.dir == "" {
		return nil, false
	}
	f := c.file(k)
	b, err := os.ReadFile(f)
	if err != nil || len(b) == 0 {
		return nil, false
	}
	if fi, err := os.Stat(f); err == nil && time.Since(fi.ModTime()) > 24*time.Hour {
		os.Chtimes(f, time.Time{}, time.Now()) // still wanted
	}
	return b, true
}

func (c *thumbCache) put(k string, b []byte) {
	if c.dir == "" {
		return
	}
	c.mu.Lock()
	defer c.mu.Unlock()
	f := c.file(k)
	if os.WriteFile(f+".tmp", b, 0o644) != nil || os.Rename(f+".tmp", f) != nil {
		os.Remove(f + ".tmp")
		return
	}
	if c.n++; c.n < 100 {
		return
	}
	c.n = 0
	app.PruneCache(c.dir, maxThumbs, nil)
}

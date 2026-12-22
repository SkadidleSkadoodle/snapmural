//go:build windows

package server

import (
	"bytes"
	"errors"
	"fmt"
	"image/png"
	"io"
	"net/http"
	"os"
	"path/filepath"
	"strings"
	"sync"

	"github.com/SkadidleSkadoodle/snapmural/internal/app"
	"github.com/SkadidleSkadoodle/snapmural/internal/live"
	"github.com/SkadidleSkadoodle/snapmural/internal/paths"
)

// Live scenes in the library: ratings (fav, ban) and folders hold them as
// "live:<name>", next to the images, and the editor makes their snapshots.

const livePrefix = "live:"

func liveKey(name string) string { return livePrefix + name }

func (s *Server) liveRate(w http.ResponseWriter, r *http.Request) {
	var req struct {
		Name   string `json:"name"`
		Rating string `json:"rating"` // fav, ban or none; empty leaves it
		Folder string `json:"folder"` // a library folder
		In     bool   `json:"in"`     // with folder: put it in (true) or take it out
	}
	if err := readJSON(r, &req); err != nil {
		writeJSON(w, nil, err)
		return
	}
	if !live.ValidName(req.Name) {
		writeJSON(w, nil, fmt.Errorf("bad scene name %q", req.Name))
		return
	}
	if req.Rating != "" && req.Rating != "fav" && req.Rating != "ban" && req.Rating != "none" {
		writeJSON(w, nil, errors.New("rating is fav, ban or none"))
		return
	}
	v, err := s.session(func(sess *app.Session) (any, error) {
		c := sess.Cfg
		if c.Ratings == nil {
			c.Ratings = map[string]string{}
		}
		switch req.Rating {
		case "":
		case "none":
			delete(c.Ratings, liveKey(req.Name))
		default:
			c.Ratings[liveKey(req.Name)] = req.Rating
		}
		if req.Folder != "" {
			if err := c.SetInFolder(req.Folder, liveKey(req.Name), req.In); err != nil {
				return nil, err
			}
		}
		if req.Rating == "fav" || req.Folder != "" && req.In {
			keepStarterScene(c, req.Name)
		}
		return map[string]any{"name": req.Name, "rating": c.Ratings[liveKey(req.Name)], "folders": c.FoldersOf(liveKey(req.Name))}, sess.Save()
	})
	s.changed("live", err)
	writeJSON(w, v, err)
}

// Snapshots live in the cache: <name>.png and <name>.ver (the scene version
// they were taken of), so an edited scene gets a new one.
func thumbDir() string {
	d, err := paths.CacheDir("live-thumbs")
	if err != nil {
		return ""
	}
	return d
}

// worldVersion names a snapshot of a scene's whole canvas, which also
// changes with the character size.
func worldVersion(ver string, charMM float64) string { return fmt.Sprintf("%s@%g", ver, charMM) }

// thumbFile is a snapshot's base name: the scene, or "<scene>.world" for
// its whole canvas (the editor draws that behind the monitors).
func thumbFile(r *http.Request) (string, bool) {
	name := r.URL.Query().Get("name")
	if !live.ValidName(name) {
		return "", false
	}
	if r.URL.Query().Get("kind") == "world" {
		name += ".world"
	}
	return name, true
}

// thumbVers is the scene version each snapshot was made of, as in its .ver
// file: only this program writes those, so each is read once.
var thumbVers sync.Map

func thumbFresh(name, ver string) bool {
	v, ok := thumbVers.Load(name)
	if !ok {
		b, _ := os.ReadFile(filepath.Join(thumbDir(), name+".ver"))
		v, _ = thumbVers.LoadOrStore(name, string(b))
	}
	return v == ver
}

func (s *Server) getLiveThumb(w http.ResponseWriter, r *http.Request) {
	name, ok := thumbFile(r)
	if !ok {
		http.Error(w, "bad name", http.StatusBadRequest)
		return
	}
	p := filepath.Join(thumbDir(), name+".png")
	if _, err := os.Stat(p); err != nil {
		http.Error(w, "no snapshot yet", http.StatusNotFound)
		return
	}
	w.Header().Set("Cache-Control", "no-cache")
	http.ServeFile(w, r, p)
}

func (s *Server) setLiveThumb(w http.ResponseWriter, r *http.Request) {
	name, ok := thumbFile(r)
	ver := r.URL.Query().Get("ver")
	if !ok || ver == "" || strings.ContainsAny(ver, "/\\") {
		writeJSON(w, nil, errors.New("name and ver are required"))
		return
	}
	data, err := io.ReadAll(io.LimitReader(r.Body, 8<<20))
	if err != nil {
		writeJSON(w, nil, err)
		return
	}
	if _, err := png.DecodeConfig(bytes.NewReader(data)); err != nil {
		writeJSON(w, nil, errors.New("the snapshot must be a PNG"))
		return
	}
	dir := thumbDir()
	if err := os.WriteFile(filepath.Join(dir, name+".png"), data, 0o644); err != nil {
		writeJSON(w, nil, err)
		return
	}
	os.WriteFile(filepath.Join(dir, name+".ver"), []byte(ver), 0o644)
	thumbVers.Store(name, ver)
	writeJSON(w, map[string]any{"name": name, "saved": true}, nil)
}

//go:build windows

package server

import (
	"fmt"
	"image"
	"io"
	"net/http"
	"path/filepath"
	"strings"
	"time"

	"github.com/SkadidleSkadoodle/snapmural/internal/app"
	"github.com/SkadidleSkadoodle/snapmural/internal/vdesk"
)

// photoState is the photo calibration going on, for the editor's panel.
type photoState struct {
	reading bool   // a photo is being worked on
	err     string // why the last photo didn't work
	phone   *phoneLink
}

const photoTips = "Sit where you normally sit, fit every screen fully in the frame (1x lens if it fits), avoid glare, then send or drop the photo."

// showDots covers every screen with the coloured dots for 15 minutes, or
// until a photo works out, a click or Esc.
func (s *Server) showDots() error {
	if s.overlayKind() == "photo" {
		return nil
	}
	return s.showCurtain("photo", 15*time.Minute, func(sess *app.Session) ([]*image.RGBA, error) { return sess.PhotoPattern(), nil })
}

// photoPattern shows (or removes) the coloured dot grid for a phone photo.
func (s *Server) photoPattern(w http.ResponseWriter, r *http.Request) {
	var req struct {
		Stop bool `json:"stop"`
	}
	if err := readJSON(r, &req); err != nil {
		writeJSON(w, nil, err)
		return
	}
	if req.Stop {
		s.endOverlay(true)
		writeJSON(w, map[string]any{"restored": true}, nil)
		return
	}
	s.setPhotoError(nil)
	err := s.showDots()
	writeJSON(w, map[string]any{"showing": err == nil, "tips": photoTips}, err)
}

func (s *Server) setPhotoError(err error) {
	s.mu.Lock()
	s.photo.err = ""
	if err != nil {
		s.photo.err = err.Error()
	}
	s.mu.Unlock()
}

// readPhoto works out a layout from a photo and keeps it as the pending
// proposal. The dots stay up when it fails, so the next photo can follow.
func (s *Server) readPhoto(path, mode, layout string) (*app.Proposal, error) {
	dots := s.overlayKind() == "photo"
	if mode == "" || mode == "auto" {
		mode = "auto"
		if dots {
			mode = "pattern" // the dots are up, so that's what the photo shows
		}
	}
	if mode != "pattern" {
		s.endOverlay(true) // the real wallpaper must be what's on screen
	}
	s.mu.Lock()
	s.photo.reading, s.photo.err = true, ""
	s.mu.Unlock()
	s.events.publish("photo")
	v, err := s.session(func(sess *app.Session) (any, error) { return sess.AlignPhoto(path, mode, layout) })
	s.mu.Lock()
	s.photo.reading = false
	if err == nil {
		s.proposal = v.(*app.Proposal)
	} else {
		s.photo.err = err.Error()
	}
	s.mu.Unlock()
	if err != nil {
		s.events.publish("photo")
		return nil, err
	}
	if s.overlayKind() == "photo" {
		s.endOverlay(true)
	}
	s.events.publish("proposal")
	return v.(*app.Proposal), nil
}

// align works out a layout from a photo: JSON {path, mode, layout}, or a
// multipart upload with a "photo" file (and optional mode/layout fields).
// The result is kept as the pending proposal; nothing is saved until
// /api/align/apply.
func (s *Server) align(w http.ResponseWriter, r *http.Request) {
	var req struct {
		Path   string `json:"path"`
		Mode   string `json:"mode"`
		Layout string `json:"layout"`
	}
	if strings.HasPrefix(r.Header.Get("Content-Type"), "multipart/") {
		if err := r.ParseMultipartForm(64 << 20); err != nil {
			writeJSON(w, nil, err)
			return
		}
		f, hdr, err := r.FormFile("photo")
		if err != nil {
			writeJSON(w, nil, fmt.Errorf("no photo in the upload: %w", err))
			return
		}
		data, err := io.ReadAll(io.LimitReader(f, 64<<20))
		f.Close()
		if err != nil {
			writeJSON(w, nil, err)
			return
		}
		if req.Path, err = app.SaveInboxPhoto(data, strings.ToLower(filepath.Ext(hdr.Filename))); err != nil {
			writeJSON(w, nil, err)
			return
		}
		req.Mode, req.Layout = r.FormValue("mode"), r.FormValue("layout")
	} else if err := readJSON(r, &req); err != nil {
		writeJSON(w, nil, err)
		return
	}
	if req.Path == "" {
		writeJSON(w, nil, fmt.Errorf("give a photo path or upload a photo"))
		return
	}
	p, err := s.readPhoto(req.Path, req.Mode, req.Layout)
	writeJSON(w, p, err)
}

// checkAlignment shows the test pattern as the pending proposal places it,
// in front of everything, until a click or Esc.
func (s *Server) checkAlignment(w http.ResponseWriter, r *http.Request) {
	var req struct {
		Stop bool `json:"stop"`
	}
	if err := readJSON(r, &req); err != nil {
		writeJSON(w, nil, err)
		return
	}
	if req.Stop {
		if s.overlayKind() == "check" {
			s.endOverlay(true)
		}
		writeJSON(w, map[string]any{"showing": false}, nil)
		return
	}
	s.mu.Lock()
	p := s.proposal
	s.mu.Unlock()
	if p == nil {
		writeJSON(w, nil, fmt.Errorf("no photo result to check"))
		return
	}
	err := s.showCurtain("check", 5*time.Minute, func(sess *app.Session) ([]*image.RGBA, error) {
		return sess.CalibrationImages(p.Layout, p.Placements())
	})
	writeJSON(w, map[string]any{"showing": err == nil}, err)
}

// discardAlignment ends the photo calibration without saving anything.
// keepPhone leaves the phone link open, to take another photo with it.
func (s *Server) discardAlignment(w http.ResponseWriter, r *http.Request) {
	var req struct {
		KeepPhone bool `json:"keepPhone"`
	}
	if err := readJSON(r, &req); err != nil {
		writeJSON(w, nil, err)
		return
	}
	if !req.KeepPhone {
		s.stopPhone()
	}
	if k := s.overlayKind(); k == "photo" || k == "check" {
		s.endOverlay(true)
	}
	s.mu.Lock()
	s.proposal, s.photo.err = nil, ""
	s.mu.Unlock()
	s.events.publish("photo")
	writeJSON(w, map[string]any{"ok": true}, nil)
}

// applyAlignment saves the pending proposal into its layout and re-applies
// the wallpaper.
func (s *Server) applyAlignment(w http.ResponseWriter, r *http.Request) {
	s.mu.Lock()
	p := s.proposal
	s.mu.Unlock()
	if p == nil {
		writeJSON(w, nil, fmt.Errorf("no photo result to apply; run align first"))
		return
	}
	s.endOverlay(false)
	v, err := s.session(func(sess *app.Session) (any, error) {
		info, err := sess.SaveLayout(p.Layout, p.Placements())
		if err != nil {
			return nil, err
		}
		if sess.Cfg.ActiveLayout != p.Layout {
			if _, err := sess.LayoutAction("activate", p.Layout, ""); err != nil {
				return nil, err
			}
		}
		if err := s.reapply(sess); err != nil {
			return nil, err
		}
		return info, nil
	})
	if err == nil {
		vdesk.ClearSavedWallpapers()
		s.stopPhone()
		s.mu.Lock()
		s.proposal = nil
		s.mu.Unlock()
	}
	s.changed("layout", err)
	writeJSON(w, v, err)
}

func (s *Server) getProposal(w http.ResponseWriter, r *http.Request) {
	s.mu.Lock()
	p := s.proposal
	s.mu.Unlock()
	writeJSON(w, map[string]any{"proposal": p}, nil)
}

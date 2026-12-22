//go:build windows

package server

import (
	"fmt"
	"math/rand"
	"net/http"
	"path/filepath"
	"strings"
	"time"

	"github.com/SkadidleSkadoodle/snapmural/internal/app"
	"github.com/SkadidleSkadoodle/snapmural/internal/config"
	"github.com/SkadidleSkadoodle/snapmural/internal/live"
	"github.com/SkadidleSkadoodle/snapmural/internal/vdesk"
	"github.com/SkadidleSkadoodle/snapmural/internal/web"
)

var rng = rand.New(rand.NewSource(time.Now().UnixNano()))

func interval(ss config.Slideshow) time.Duration {
	if ss.IntervalMin <= 0 {
		return 30 * time.Minute
	}
	return time.Duration(ss.IntervalMin) * time.Minute
}

// Which kinds of wallpaper an album holds.
func albumLive(src string) bool   { return src != "" && src != "fav" }
func albumImages(src string) bool { return src != "live" && src != "livefav" }

// slideStep shows the next (or previous) wallpaper of the album: a scene, or
// a set of images.
func (s *Server) slideStep(back bool) (any, error) {
	s.endOverlay(false)
	scene := false
	v, err := s.session(func(sess *app.Session) (any, error) {
		c := sess.Cfg
		ss, dir := c.Slideshow, wallpaperDir(c)
		var images, scenes []string
		if albumImages(ss.Source) {
			lib, err := app.Library(dir)
			if err != nil {
				return nil, err
			}
			for _, im := range lib {
				images = append(images, im.Name)
			}
		}
		if albumLive(ss.Source) && haveWebView() {
			for _, si := range libraryScenes(c) {
				scenes = append(scenes, liveKey(si.Name))
			}
		}
		names := append(append([]string{}, images...), scenes...)
		// Start the history with what is on screen now, so "previous" can
		// return to it.
		if !back && len(ss.History) == 0 {
			if cur := onScreen(c, dir); cur != nil {
				ss.History = [][]string{cur}
			}
		}
		weights := app.SlideWeights(names, c)
		if !back {
			some := false
			for _, v := range weights {
				some = some || v > 0
			}
			if !some {
				return nil, fmt.Errorf("%s has nothing to show yet", albumName(ss.Source))
			}
		}
		pick, hist, err := app.PickSlides(names, ss, 1, back, rng, weights)
		if err != nil {
			return nil, err
		}
		next := func() error {
			c.Slideshow.History = hist
			if c.Slideshow.Enabled {
				c.Slideshow.Next = time.Now().Add(interval(ss)).Format(time.RFC3339)
			}
			return sess.Save()
		}
		name, isLive := strings.CutPrefix(pick[0], livePrefix)
		if !isLive && !albumImages(ss.Source) {
			isLive = true // history from before scenes had their prefix
		}
		if isLive {
			if _, _, err := live.Open(web.FS(), scenesDir(), name+".js"); err != nil {
				return nil, err
			}
			scene = true
			c.Live.Scene, c.Live.Enabled = name, true
			return map[string]any{"scene": name, "images": []string{name}}, next()
		}
		mode := ss.Mode
		if mode == "" {
			mode = "span"
		}
		// Each group or monitor gets its own image.
		if count := app.SlideshowCount(mode, len(sess.SpanGroups()), len(sess.Monitors)); !back && count > 1 {
			ss.History = hist
			if more, _, err := app.PickSlides(images, ss, count-1, false, rng, weights); err == nil {
				pick = append(pick, more...)
				hist[len(hist)-1] = pick
			}
		}
		imgs := make([]string, len(pick))
		for i, n := range pick {
			imgs[i] = filepath.Join(dir, n)
		}
		res, err := sess.Apply(app.ApplyRequest{Images: imgs, Mode: mode})
		if err != nil {
			return nil, err
		}
		if err := s.liveOff(sess); err != nil {
			return nil, err
		}
		return map[string]any{"images": pick, "mode": mode, "totalMs": res.TotalMS}, next()
	})
	if scene && err == nil {
		s.liveSync()
		s.liveSend("reload")
		s.live.mu.Lock()
		s.live.watchVer = ""
		s.live.mu.Unlock()
		s.events.publish("live")
		s.changed("slideshow", nil)
		return v, nil
	}
	if err == nil {
		vdesk.ClearSavedWallpapers()
		go s.prerenderDesktops()
	}
	s.changed("wallpaper", err)
	return v, err
}

// onScreen is the wallpaper showing now as a history entry, or nil if it
// didn't come from the library.
func onScreen(c *config.Config, dir string) []string {
	if c.Live.Enabled {
		return []string{liveKey(c.Live.SceneName())}
	}
	if c.LastApplied == nil {
		return nil
	}
	var cur []string
	for _, p := range c.LastApplied.Images {
		if !strings.EqualFold(filepath.Dir(p), filepath.Clean(dir)) {
			return nil
		}
		cur = append(cur, filepath.Base(p))
	}
	return cur
}

func albumName(src string) string {
	switch src {
	case "", "any":
		return "the library"
	case "live":
		return "Live wallpapers"
	case "fav":
		return "Favourite images"
	case "livefav":
		return "Live favourites"
	case "anyfav":
		return "Favourites"
	}
	return "the folder " + src
}

// slideshowLoop changes the wallpaper when the slideshow is due.
func (s *Server) slideshowLoop() {
	for range time.Tick(20 * time.Second) {
		if s.away.Load() {
			continue
		}
		due, _ := s.session(func(sess *app.Session) (any, error) {
			ss := &sess.Cfg.Slideshow
			if !ss.Enabled || sess.Cfg.Live.Enabled && !albumLive(ss.Source) {
				return false, nil // off, or images only while the user has a live wallpaper up
			}
			next, err := time.Parse(time.RFC3339, ss.Next)
			if err != nil {
				ss.Next = time.Now().Add(interval(*ss)).Format(time.RFC3339)
				return false, sess.Save()
			}
			return time.Now().After(next), nil
		})
		if due == true {
			s.mu.Lock()
			busy := s.overlay != nil
			s.mu.Unlock()
			if busy {
				continue // don't replace test cards or a pattern; try again later
			}
			if v, err := s.slideStep(false); err != nil {
				s.log.Printf("slideshow: %v", err)
				s.notify("Slideshow couldn't change the wallpaper", err.Error(), true)
				s.session(func(sess *app.Session) (any, error) { // try again next interval, not every 20 s
					sess.Cfg.Slideshow.Next = time.Now().Add(interval(sess.Cfg.Slideshow)).Format(time.RFC3339)
					return nil, sess.Save()
				})
			} else {
				s.log.Printf("slideshow: %v", v)
			}
		}
	}
}

func (s *Server) getSlideshow(w http.ResponseWriter, r *http.Request) {
	v, err := s.session(func(sess *app.Session) (any, error) { return slideshowInfo(sess), nil })
	writeJSON(w, v, err)
}

func slideshowInfo(sess *app.Session) map[string]any {
	ss := sess.Cfg.Slideshow
	var cur []string
	if n := len(ss.History); n > 0 {
		cur = ss.History[n-1]
	}
	mode := ss.Mode
	if mode == "" {
		mode = "span"
	}
	order := ss.Order
	if order == "" {
		order = "shuffle"
	}
	return map[string]any{"enabled": ss.Enabled, "intervalMin": int(interval(ss) / time.Minute), "order": order,
		"mode": mode, "source": ss.Source, "next": ss.Next, "current": cur, "canGoBack": len(ss.History) > 1}
}

func (s *Server) setSlideshow(w http.ResponseWriter, r *http.Request) {
	var req struct {
		Enabled     *bool   `json:"enabled"`
		IntervalMin *int    `json:"intervalMin"`
		Order       *string `json:"order"`
		Mode        *string `json:"mode"`
		Source      *string `json:"source"` // see config.Slideshow
	}
	if err := readJSON(r, &req); err != nil {
		writeJSON(w, nil, err)
		return
	}
	v, err := s.session(func(sess *app.Session) (any, error) {
		ss := &sess.Cfg.Slideshow
		if req.IntervalMin != nil {
			if *req.IntervalMin < 1 || *req.IntervalMin > 30*24*60 {
				return nil, fmt.Errorf("interval must be 1 minute to 30 days")
			}
			ss.IntervalMin = *req.IntervalMin
		}
		if req.Order != nil {
			if *req.Order != "shuffle" && *req.Order != "name" {
				return nil, fmt.Errorf("order is shuffle or name")
			}
			ss.Order = *req.Order
		}
		if req.Mode != nil {
			if *req.Mode != "span" && *req.Mode != "groups" && *req.Mode != "per-display" {
				return nil, fmt.Errorf("mode is span, groups or per-display")
			}
			ss.Mode = *req.Mode
		}
		if req.Source != nil {
			src := strings.TrimSpace(*req.Source)
			switch {
			case strings.EqualFold(src, "any") || strings.EqualFold(src, "all"):
				src = "any"
			case src == "" || strings.EqualFold(src, "images"):
				src = ""
			case strings.EqualFold(src, "anyfav"):
				src = "anyfav"
			case strings.EqualFold(src, "fav") || strings.EqualFold(src, "favourites") || strings.EqualFold(src, "favorites"):
				src = "fav"
			case strings.EqualFold(src, "live") || strings.EqualFold(src, "live wallpapers"):
				src = "live"
			case strings.EqualFold(src, "livefav") || strings.EqualFold(src, "live favourites") || strings.EqualFold(src, "live favorites"):
				src = "livefav"
			default:
				i := sess.Cfg.FolderIndex(src)
				if i < 0 {
					return nil, fmt.Errorf("no album called %q", src)
				}
				src = sess.Cfg.Folders[i].Name
			}
			ss.Source = src
		}
		if req.Enabled != nil {
			ss.Enabled = *req.Enabled
		}
		if ss.Enabled && (req.Enabled != nil || req.IntervalMin != nil) {
			ss.Next = time.Now().Add(interval(*ss)).Format(time.RFC3339)
		}
		if !ss.Enabled {
			ss.Next = ""
		}
		return slideshowInfo(sess), sess.Save()
	})
	s.changed("slideshow", err)
	writeJSON(w, v, err)
}

func (s *Server) slideshowNext(w http.ResponseWriter, r *http.Request) {
	var req struct {
		Back bool `json:"back"`
	}
	if err := readJSON(r, &req); err != nil {
		writeJSON(w, nil, err)
		return
	}
	v, err := s.slideStep(req.Back)
	writeJSON(w, v, err)
}

// toggleSlideshow is for the tray and hotkeys.
func (s *Server) toggleSlideshow() (bool, error) {
	v, err := s.session(func(sess *app.Session) (any, error) {
		ss := &sess.Cfg.Slideshow
		ss.Enabled = !ss.Enabled
		ss.Next = ""
		if ss.Enabled {
			ss.Next = time.Now().Add(interval(*ss)).Format(time.RFC3339)
		}
		return ss.Enabled, sess.Save()
	})
	s.changed("slideshow", err)
	on, _ := v.(bool)
	return on, err
}

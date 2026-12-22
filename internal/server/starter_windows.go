//go:build windows

package server

import (
	"fmt"
	"io/fs"
	"net/http"
	"os"
	"path/filepath"
	"slices"
	"strings"

	"github.com/SkadidleSkadoodle/snapmural/internal/app"
	"github.com/SkadidleSkadoodle/snapmural/internal/config"
	"github.com/SkadidleSkadoodle/snapmural/internal/live"
	"github.com/SkadidleSkadoodle/snapmural/internal/paths"
	"github.com/SkadidleSkadoodle/snapmural/internal/web"
)

// The starter folder: a few scenes and images for somebody who just
// installed Snapmural. They are not in the library (and so not in the
// slideshow) until the user adds one, and the whole folder can be removed.

var starterScenes = []string{"the-hill", "murmuration", "blue-tide", "synchrony", "matrix", "donut"}

func starterShown(c *config.Config) bool { return c.Starter != nil && !c.Starter.Hidden }

func inStarter(c *config.Config, scene string) bool {
	return starterShown(c) && slices.Contains(starterScenes, scene)
}

// starterRank is a scene's place in the shown starter folder from 1, 0 = not in it.
func starterRank(c *config.Config, scene string) int {
	if !starterShown(c) {
		return 0
	}
	return slices.Index(starterScenes, scene) + 1
}

// libraryScenes lists the scenes that are part of the user's library.
func libraryScenes(c *config.Config) []live.SceneInfo {
	return slices.DeleteFunc(live.List(web.FS(), scenesDir()), func(si live.SceneInfo) bool {
		return !si.User && !c.SceneInLibrary(si.Name)
	})
}

// starterDir is where the images are unpacked: applying one needs a file.
func starterDir() string {
	root, err := paths.Root()
	if err != nil {
		return ""
	}
	return filepath.Join(root, "starter")
}

type starterImage struct {
	app.LibraryImage
	Rating  string   `json:"rating,omitempty"`
	Folders []string `json:"folders"`
	Library bool     `json:"library"` // a copy is in the wallpaper folder
}

// starterImages unpacks the folder's images and lists them, or returns nil
// when the folder isn't shown.
func starterImages(c *config.Config) []starterImage {
	if !starterShown(c) {
		return nil
	}
	dir := starterDir()
	ents, _ := fs.ReadDir(web.FS(), "starter")
	os.MkdirAll(dir, 0o755)
	for _, e := range ents {
		p := filepath.Join(dir, e.Name())
		if _, err := os.Stat(p); err == nil {
			continue
		}
		if b, err := fs.ReadFile(web.FS(), "starter/"+e.Name()); err == nil {
			os.WriteFile(p, b, 0o644)
		}
	}
	imgs, _ := app.Library(dir)
	out := []starterImage{}
	for _, im := range imgs {
		_, err := os.Stat(filepath.Join(wallpaperDir(c), im.Name))
		out = append(out, starterImage{im, c.Ratings[strings.ToLower(im.Name)], c.FoldersOf(im.Name), err == nil})
	}
	return out
}

func keepStarterScene(c *config.Config, name string) {
	if inStarter(c, name) && !c.SceneInLibrary(name) {
		c.Starter.Added = append(c.Starter.Added, name)
	}
}

// keepStarterImage copies one of the folder's images to the wallpaper
// folder. Other images are left alone.
func keepStarterImage(c *config.Config, path string) error {
	if !strings.EqualFold(filepath.Dir(path), starterDir()) {
		return nil
	}
	name := filepath.Base(path)
	os.MkdirAll(wallpaperDir(c), 0o755)
	to := filepath.Join(wallpaperDir(c), name)
	if _, err := os.Stat(to); err == nil {
		return nil
	}
	b, err := os.ReadFile(path)
	if err != nil {
		return err
	}
	c.Removed = slices.DeleteFunc(c.Removed, func(r string) bool { return strings.EqualFold(r, name) })
	return os.WriteFile(to, b, 0o644)
}

func (s *Server) starter(w http.ResponseWriter, r *http.Request) {
	var req struct {
		Action string `json:"action"` // add, remove (the folder) or show (it again)
		ID     string `json:"id"`     // add: "live:<scene>" or an image's path
	}
	if err := readJSON(r, &req); err != nil {
		writeJSON(w, nil, err)
		return
	}
	v, err := s.session(func(sess *app.Session) (any, error) {
		c := sess.Cfg
		switch req.Action {
		case "add":
			if name, ok := strings.CutPrefix(req.ID, livePrefix); ok {
				if !inStarter(c, name) {
					return nil, fmt.Errorf("%q is not in the starter folder", name)
				}
				keepStarterScene(c, name)
			} else if !strings.EqualFold(filepath.Dir(req.ID), starterDir()) {
				return nil, fmt.Errorf("%q is not in the starter folder", filepath.Base(req.ID))
			} else if err := keepStarterImage(c, req.ID); err != nil {
				return nil, err
			}
		case "remove":
			if c.Starter == nil {
				return nil, fmt.Errorf("there is no starter folder")
			}
			c.Starter.Hidden = true
			removeStarterFiles(c)
		case "show":
			if c.Starter == nil { // from before the folder existed: what is in the library stays
				c.Starter = &config.Starter{}
				for _, si := range live.List(web.FS(), scenesDir()) {
					if si.Builtin {
						c.Starter.Added = append(c.Starter.Added, si.Name)
					}
				}
			}
			c.Starter.Hidden = false
		default:
			return nil, fmt.Errorf("action is add, remove or show")
		}
		return map[string]any{"shown": starterShown(c)}, sess.Save()
	})
	s.changed("library", err)
	writeJSON(w, v, err)
}

// removeStarterFiles deletes the unpacked images, except any still in use as
// a wallpaper (it is rendered again when the monitors change).
func removeStarterFiles(c *config.Config) {
	used := map[string]bool{}
	mark := func(imgs []string) {
		for _, p := range imgs {
			used[strings.ToLower(p)] = true
		}
	}
	if c.LastApplied != nil {
		mark(c.LastApplied.Images)
	}
	for _, p := range c.Profiles {
		mark(p.Images)
	}
	ents, _ := fs.ReadDir(web.FS(), "starter")
	for _, e := range ents {
		if p := filepath.Join(starterDir(), e.Name()); !used[strings.ToLower(p)] {
			os.Remove(p)
		}
	}
	os.Remove(starterDir()) // only if it is empty
}

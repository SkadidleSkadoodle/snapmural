//go:build windows

package server

import (
	"crypto/rand"
	"encoding/hex"
	"errors"
	"fmt"
	"io"
	"io/fs"
	"net/http"
	"os"
	"path"
	"path/filepath"
	"strconv"
	"strings"
	"sync"
	"time"

	"github.com/jchv/go-webview2/webviewloader"

	"github.com/SkadidleSkadoodle/snapmural/internal/app"
	"github.com/SkadidleSkadoodle/snapmural/internal/config"
	"github.com/SkadidleSkadoodle/snapmural/internal/live"
	"github.com/SkadidleSkadoodle/snapmural/internal/paths"
	"github.com/SkadidleSkadoodle/snapmural/internal/web"
	"github.com/SkadidleSkadoodle/snapmural/internal/win"
)

// Video wallpapers, sharing scenes as files, and the sealed page imported
// scenes run in.
//
// An imported scene is somebody else's JavaScript. The live page doesn't run
// it itself: it puts a frame over the screens whose address starts with
// boxPrefix + a secret, served with a policy that gives it no origin
// (so no access to Snapmural's API or pages), no network except its own
// files, no forms, frames or windows. The live page's own policy keeps that
// frame from going anywhere else. It isn't told the location or the
// monitors' serial numbers.

const boxPrefix = "/live/x/"

var boxToken = func() string {
	b := make([]byte, 16)
	rand.Read(b)
	return hex.EncodeToString(b)
}()

func (s *Server) shareRoutes(mux *http.ServeMux) {
	mux.HandleFunc("GET /live/{$}", s.livePage)
	mux.HandleFunc("GET /live/media/{file}", s.liveMedia)
	mux.HandleFunc("GET "+boxPrefix+"{token}/{scene}/{path...}", s.boxFile)
	mux.HandleFunc("GET /api/live/export", s.exportScene)
	mux.HandleFunc("POST /api/live/import", s.importScene)
	mux.HandleFunc("POST /api/live/video", s.importVideo)
	mux.HandleFunc("POST /api/live/convert-upload", s.convertUpload)
	mux.HandleFunc("GET /api/live/apps", s.liveApps)
}

func (s *Server) livePage(w http.ResponseWriter, r *http.Request) {
	b, err := fs.ReadFile(web.FS(), "live/index.html")
	if err != nil {
		http.Error(w, err.Error(), http.StatusInternalServerError)
		return
	}
	w.Header().Set("Content-Type", "text/html; charset=utf-8")
	w.Header().Set("Cache-Control", "no-cache")
	// "self" isn't enough: the frame may only show sealed pages.
	w.Header().Set("Content-Security-Policy", "frame-src http://"+r.Host+boxPrefix)
	w.Write(b)
}

func serveMedia(w http.ResponseWriter, r *http.Request, file string) {
	if !live.ValidMedia(file) {
		http.Error(w, "no such video", http.StatusNotFound)
		return
	}
	if ct := map[string]string{".mp4": "video/mp4", ".m4v": "video/mp4", ".mov": "video/mp4", ".webm": "video/webm", ".mkv": "video/webm", ".ogv": "video/ogg"}[path.Ext(file)]; ct != "" {
		w.Header().Set("Content-Type", ct)
	}
	w.Header().Set("Cache-Control", "no-cache")
	http.ServeFile(w, r, filepath.Join(scenesDir(), live.MediaDir, file))
}

func (s *Server) liveMedia(w http.ResponseWriter, r *http.Request) {
	serveMedia(w, r, r.PathValue("file"))
}

// boxRuntime turns what the live page gets into the sealed version.
func (s *Server) boxRuntime(out map[string]any, name string, desk *live.Desk) {
	for i := range desk.Monitors {
		desk.Monitors[i].ID, desk.Monitors[i].Name = fmt.Sprint("m", i+1), fmt.Sprint("Monitor ", i+1)
	}
	out["desk"] = *desk
	out["box"] = boxPrefix + boxToken + "/" + name + "/"
}

func (s *Server) boxFile(w http.ResponseWriter, r *http.Request) {
	name, p := r.PathValue("scene"), r.PathValue("path")
	if r.PathValue("token") != boxToken || !live.ValidName(name) || !live.Imported(scenesDir(), name) {
		http.Error(w, "not found", http.StatusNotFound)
		return
	}
	here := "http://" + r.Host + boxPrefix + boxToken + "/" + name + "/"
	h := w.Header()
	h.Set("Content-Security-Policy", strings.Join([]string{"sandbox allow-scripts", "default-src 'none'", "script-src " + here, "style-src 'unsafe-inline'",
		"connect-src " + here, "media-src " + here, "img-src data: blob:", "form-action 'none'", "base-uri 'none'"}, "; "))
	h.Set("Access-Control-Allow-Origin", "*") // the page has no origin; the address holds the secret
	h.Set("Referrer-Policy", "no-referrer")
	h.Set("X-Content-Type-Options", "nosniff")
	h.Set("Cache-Control", "no-cache")
	var b []byte
	var err error
	ct := "text/javascript; charset=utf-8"
	switch dir, file := path.Split(p); {
	case p == "":
		b, err = fs.ReadFile(web.FS(), "live/index.html")
		ct = "text/html; charset=utf-8"
	case p == "runtime.js":
		b, err = fs.ReadFile(web.FS(), "live/runtime.js")
	case dir == "scenes/":
		b, err = live.BoxFile(web.FS(), scenesDir(), name, file)
		if strings.HasSuffix(file, ".json") {
			ct = "application/json"
		}
	case dir == "media/" && file != "" && file == live.Describe(web.FS(), scenesDir(), name).Video:
		serveMedia(w, r, file)
		return
	default:
		err = errors.New("not found")
	}
	if err != nil {
		http.Error(w, "not found", http.StatusNotFound)
		return
	}
	h.Set("Content-Type", ct)
	w.Write(b)
}

// ---- sharing ---------------------------------------------------------------------------

func (s *Server) exportScene(w http.ResponseWriter, r *http.Request) {
	name := r.URL.Query().Get("name")
	v, err := s.session(func(sess *app.Session) (any, error) { return sess.Cfg.Live.Params[name], nil })
	if err != nil {
		writeJSON(w, nil, err)
		return
	}
	params, _ := v.(map[string]any)
	tmp, err := os.CreateTemp("", "snapmural-export-")
	if err != nil {
		writeJSON(w, nil, err)
		return
	}
	defer os.Remove(tmp.Name())
	defer tmp.Close()
	if err := live.Export(tmp, web.FS(), scenesDir(), name, params, app.Version); err != nil {
		writeJSON(w, nil, err)
		return
	}
	w.Header().Set("Content-Type", "application/octet-stream")
	w.Header().Set("Content-Disposition", `attachment; filename="`+name+live.PackageExt+`"`)
	http.ServeContent(w, r, "", time.Now(), tmp)
}

// upload stores a request's body (a big file) in a temporary file.
func upload(r *http.Request, limit int64) (*os.File, int64, error) {
	if r.ContentLength > limit {
		return nil, 0, errors.New("the file is too big")
	}
	dir, err := paths.CacheDir("upload")
	if err != nil {
		return nil, 0, err
	}
	f, err := os.CreateTemp(dir, "in-")
	if err != nil {
		return nil, 0, err
	}
	n, err := io.Copy(f, io.LimitReader(r.Body, limit+1))
	if err == nil && n > limit {
		err = errors.New("the file is too big")
	}
	if err == nil {
		_, err = f.Seek(0, io.SeekStart)
	}
	if err != nil {
		f.Close()
		os.Remove(f.Name())
		return nil, 0, err
	}
	return f, n, nil
}

func (s *Server) importScene(w http.ResponseWriter, r *http.Request) {
	f, n, err := upload(r, live.MaxVideo+64<<20)
	if err != nil {
		writeJSON(w, nil, err)
		return
	}
	defer os.Remove(f.Name())
	defer f.Close()
	si, params, err := live.Import(f, n, web.FS(), scenesDir())
	if err != nil {
		writeJSON(w, nil, err)
		return
	}
	if len(params) > 0 {
		s.session(func(sess *app.Session) (any, error) {
			l := &sess.Cfg.Live
			if l.Params == nil {
				l.Params = map[string]map[string]any{}
			}
			l.Params[si.Name] = params
			return nil, sess.Save()
		})
	}
	s.log.Printf("live: imported %s (%s)", si.Name, si.Title)
	s.events.publish("live")
	writeJSON(w, map[string]any{"scene": si.Name, "title": si.Title}, nil)
}

// importVideo takes a video as the request's body; the page has already
// checked that it plays and knows its size.
func (s *Server) importVideo(w http.ResponseWriter, r *http.Request) {
	q := r.URL.Query()
	file := q.Get("file")
	ext := strings.ToLower(path.Ext(file))
	title := strings.TrimSpace(strings.TrimSuffix(file, path.Ext(file)))
	if t := strings.TrimSpace(q.Get("title")); t != "" {
		title = t
	}
	pw, _ := strconv.Atoi(q.Get("width"))
	ph, _ := strconv.Atoi(q.Get("height"))
	dir := scenesDir()
	name := live.FreeName(web.FS(), dir, title)
	media := name + ext
	if !live.ValidMedia(media) {
		writeJSON(w, nil, fmt.Errorf("Snapmural can't use %q files; use MP4 or WebM", ext))
		return
	}
	if r.ContentLength > live.MaxVideo {
		writeJSON(w, nil, errors.New("the video is over 1 GB; use a shorter or smaller one"))
		return
	}
	err := live.SaveMedia(dir, media, r.Body)
	if err == nil {
		if err = live.WriteVideo(dir, name, title, media, pw, ph); err != nil {
			os.Remove(filepath.Join(dir, live.MediaDir, media))
		}
	}
	if err != nil {
		writeJSON(w, nil, err)
		return
	}
	s.log.Printf("live: video %s added as %s", file, name)
	s.afterSceneWrite(name, q.Get("activate") == "1")
	writeJSON(w, map[string]any{"scene": name, "title": title}, nil)
}

// convertUpload turns a GIF or picture sent by the page into text art.
func (s *Server) convertUpload(w http.ResponseWriter, r *http.Request) {
	file := r.URL.Query().Get("file")
	ext := strings.ToLower(path.Ext(file))
	switch ext {
	case ".gif", ".jpg", ".jpeg", ".png", ".webp", ".bmp":
	default:
		writeJSON(w, nil, errors.New("this needs a GIF or a picture"))
		return
	}
	f, _, err := upload(r, 200<<20)
	if err != nil {
		writeJSON(w, nil, err)
		return
	}
	f.Close()
	defer os.Remove(f.Name())
	src := f.Name() + ext
	if err := os.Rename(f.Name(), src); err != nil {
		writeJSON(w, nil, err)
		return
	}
	defer os.Remove(src)
	title := strings.TrimSuffix(file, path.Ext(file))
	res, err := s.convertScene(convertRequest{Path: src, Name: live.FreeName(web.FS(), scenesDir(), title), Cols: 240, Opts: live.ClipOptions{Name: title}})
	writeJSON(w, res, err)
}

// ---- pause rules ------------------------------------------------------------------------

func cleanPause(p *config.LivePause) error {
	if len(p.Apps) > 100 {
		return errors.New("that is a lot of apps; keep it under 100")
	}
	seen := map[string]bool{}
	var out []config.PauseApp
	for _, a := range p.Apps {
		exe := strings.ToLower(strings.TrimSpace(a.Exe))
		if exe == "" || seen[exe] {
			continue
		}
		if strings.ContainsAny(exe, `/\:*?"<>|`) || len(exe) > 120 {
			return fmt.Errorf("%q isn't a program's file name (like game.exe)", a.Exe)
		}
		if !strings.Contains(exe, ".") {
			exe += ".exe"
		}
		if a.When != "running" {
			a.When = "front"
		}
		seen[exe] = true
		out = append(out, config.PauseApp{Exe: exe, When: a.When})
	}
	p.Apps = out
	return nil
}

func (s *Server) liveApps(w http.ResponseWriter, r *http.Request) {
	writeJSON(w, map[string]any{"apps": win.WindowApps()}, nil)
}

// ---- small things for the window -----------------------------------------------------------

var haveWebView = sync.OnceValue(func() bool {
	v, err := webviewloader.GetInstalledVersion()
	return err == nil && v != ""
})

// pickFolder shows Windows' folder dialog on this PC's screen.
func (s *Server) pickFolder(w http.ResponseWriter, r *http.Request) {
	var req struct {
		Start string `json:"start"`
	}
	if err := readJSON(r, &req); err != nil {
		writeJSON(w, nil, err)
		return
	}
	if !s.picking.CompareAndSwap(false, true) {
		writeJSON(w, nil, errors.New("the folder window is already open"))
		return
	}
	defer s.picking.Store(false)
	p, err := win.PickFolder("Choose your wallpaper folder", req.Start)
	writeJSON(w, map[string]any{"folder": p}, err)
}

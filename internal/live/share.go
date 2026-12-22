package live

import (
	"archive/zip"
	"encoding/json"
	"errors"
	"fmt"
	"io"
	"io/fs"
	"os"
	"path"
	"path/filepath"
	"regexp"
	"strings"
	"time"
)

// Sharing: a scene and everything it needs in one .snapmural file (a zip):
//
//	scene.json    name, title, description, settings
//	scene.js      the scene
//	helpers/_x.js modules it imports that don't ship with Snapmural
//	clip.json     a converted clip
//	media.mp4     its video
//
// A scene that came from such a file is marked with <name>.import.json and
// only ever runs in a sealed page (server/share_windows.go), because it is
// somebody else's code. The mark follows copies.

// PackageExt is the extension of a shared scene.
const PackageExt = ".snapmural"

// MediaDir holds the videos, inside the scenes folder.
const MediaDir = "media"

// MaxVideo is the biggest video a scene can have.
const MaxVideo = 1 << 30

const (
	maxClip       = 200 << 20
	maxHelpers    = 16
	packageFormat = 1
)

var (
	videoRE     = regexp.MustCompile(`(?m)^(\s*video:\s*")([^"]*)(")`)
	sizeRE      = regexp.MustCompile(`(?m)^\s*size:\s*\[\s*(\d+)\s*,\s*(\d+)\s*\]`)
	mediaRE     = regexp.MustCompile(`^[a-z0-9][a-z0-9_-]{0,60}\.(mp4|m4v|mov|webm|mkv|ogv)$`)
	helperRE    = regexp.MustCompile(`"\./(_[A-Za-z0-9_-]+\.js)"|'\./(_[A-Za-z0-9_-]+\.js)'`)
	helperOK    = regexp.MustCompile(`^_[A-Za-z0-9_-]{1,80}\.js$`)
	builtinOnly = map[string]bool{"_player.js": true, "_font.js": true}
)

// ValidMedia reports whether file can be a scene's video.
func ValidMedia(file string) bool { return mediaRE.MatchString(file) }

type packageInfo struct {
	Format      int            `json:"format"`
	Name        string         `json:"name"`
	Title       string         `json:"title"`
	Description string         `json:"description,omitempty"`
	Params      map[string]any `json:"params,omitempty"`
	App         string         `json:"app,omitempty"`
}

// ImportInfo is the mark of an imported scene.
type ImportInfo struct {
	Name string `json:"name"` // what it was called where it came from
	Date string `json:"date"`
}

func markFile(dir, name string) string { return filepath.Join(dir, name+".import.json") }

// Imported reports whether a scene is somebody else's code.
func Imported(dir, name string) bool {
	if !ValidName(name) {
		return false
	}
	_, err := os.Stat(markFile(dir, name))
	return err == nil
}

// Describe reads one scene's description.
func Describe(builtin fs.FS, dir, name string) SceneInfo {
	src, _, err := Open(builtin, dir, name+".js")
	if err != nil {
		return SceneInfo{Name: name, Title: name}
	}
	return describe(name, src)
}

func ownHelper(name string) string { return "_" + name + "--" } // prefix of an imported scene's own helpers

// BoxFile opens a file for an imported scene's sealed page: only what
// belongs to that scene, never the user's other files.
func BoxFile(builtin fs.FS, dir, name, file string) ([]byte, error) {
	if !Imported(dir, name) {
		return nil, fmt.Errorf("no imported scene %q", name)
	}
	switch {
	case file == name+".js", file == name+".clip.json", strings.HasPrefix(file, ownHelper(name)) && helperOK.MatchString(file):
		b, _, err := Open(emptyFS{}, dir, file)
		return b, err
	case builtinOnly[file]:
		return fs.ReadFile(builtin, path.Join(BuiltinDir, file))
	}
	return nil, fmt.Errorf("no scene file %q", file)
}

type emptyFS struct{}

func (emptyFS) Open(string) (fs.File, error) { return nil, fs.ErrNotExist }

// helpersOf lists the helper modules code imports, and theirs.
func helpersOf(code string, read func(string) ([]byte, bool)) (map[string]string, error) {
	out := map[string]string{}
	queue := []string{code}
	for len(queue) > 0 {
		c := queue[0]
		queue = queue[1:]
		for _, m := range helperRE.FindAllStringSubmatch(c, -1) {
			f := m[1] + m[2]
			if _, done := out[f]; done {
				continue
			}
			b, ok := read(f)
			if !ok {
				continue
			}
			if len(out) >= maxHelpers {
				return nil, errors.New("the scene uses too many helper files")
			}
			out[f] = string(b)
			queue = append(queue, string(b))
		}
	}
	return out, nil
}

// renameHelpers points imports of the given helpers at their new names.
func renameHelpers(code string, names map[string]string) string {
	return helperRE.ReplaceAllStringFunc(code, func(m string) string {
		q, f := m[:1], m[3:len(m)-1]
		if n, ok := names[f]; ok {
			return q + "./" + n + q
		}
		return m
	})
}

// CopyScene saves code as a new scene made from another one, with copies of
// that one's clip, helpers of its own and import mark.
func CopyScene(dir, from, to, code string) error {
	if !ValidName(from) || !ValidName(to) {
		return fmt.Errorf("bad scene name")
	}
	own, names := map[string]string{}, map[string]string{}
	ents, _ := os.ReadDir(dir)
	for _, e := range ents {
		if rest, ok := strings.CutPrefix(e.Name(), ownHelper(from)); ok && helperOK.MatchString(e.Name()) {
			b, err := os.ReadFile(filepath.Join(dir, e.Name()))
			if err != nil {
				return err
			}
			names[e.Name()] = ownHelper(to) + rest
			own[names[e.Name()]] = string(b)
		}
	}
	if clip, err := os.ReadFile(filepath.Join(dir, from+".clip.json")); err == nil {
		if err := writeAtomic(filepath.Join(dir, to+".clip.json"), clip); err != nil {
			return err
		}
		code = strings.ReplaceAll(code, `"`+from+`.clip.json"`, `"`+to+`.clip.json"`)
	}
	if mark, err := os.ReadFile(markFile(dir, from)); err == nil { // before the code: never unmarked, even for a moment
		if err := writeAtomic(markFile(dir, to), mark); err != nil {
			return err
		}
	}
	for f, b := range own {
		if err := writeAtomic(filepath.Join(dir, f), []byte(renameHelpers(b, names))); err != nil {
			return err
		}
	}
	return Write(dir, to, renameHelpers(code, names))
}

// deleteExtras removes what belongs to a deleted scene besides its code and
// clip: the import mark, its own helpers and its video, unless another scene
// (a copy) still shows that video.
func deleteExtras(dir, name, video string) {
	os.Remove(markFile(dir, name))
	used := false
	ents, _ := os.ReadDir(dir)
	for _, e := range ents {
		if strings.HasPrefix(e.Name(), ownHelper(name)) && helperOK.MatchString(e.Name()) {
			os.Remove(filepath.Join(dir, e.Name()))
			continue
		}
		if n, ok := strings.CutSuffix(e.Name(), ".js"); ok && ValidName(n) && video != "" && n != name {
			if b, err := os.ReadFile(filepath.Join(dir, e.Name())); err == nil && describe(n, b).Video == video {
				used = true
			}
		}
	}
	if ValidMedia(video) && !used {
		os.Remove(filepath.Join(dir, MediaDir, video))
	}
}

// FreeName turns want into a scene name nothing uses yet.
func FreeName(builtin fs.FS, dir, want string) string {
	var b strings.Builder
	for _, c := range strings.ToLower(strings.TrimSpace(want)) {
		switch {
		case c >= 'a' && c <= 'z' || c >= '0' && c <= '9' || c == '-' || c == '_':
			b.WriteRune(c)
		case c == ' ' || c == '.':
			b.WriteRune('-')
		}
	}
	base := strings.Trim(b.String(), "-_")
	if len(base) > 40 {
		base = strings.Trim(base[:40], "-_")
	}
	if base == "" {
		base = "scene"
	}
	name := base
	for i := 2; ; i++ {
		_, _, err := Open(builtin, dir, name+".js")
		if err != nil && !Imported(dir, name) {
			return name
		}
		name = fmt.Sprintf("%s-%d", base, i)
	}
}

// Export writes a scene as a .snapmural file.
func Export(w io.Writer, builtin fs.FS, dir, name string, params map[string]any, app string) error {
	if !ValidName(name) {
		return fmt.Errorf("no scene %q", name)
	}
	src, _, err := Open(builtin, dir, name+".js")
	if err != nil {
		return err
	}
	code := string(src)
	helpers, err := helpersOf(code, func(f string) ([]byte, bool) {
		if b, err := os.ReadFile(filepath.Join(dir, f)); err == nil {
			return b, true
		}
		if builtinOnly[f] { // ships with every Snapmural
			return nil, false
		}
		b, err := fs.ReadFile(builtin, path.Join(BuiltinDir, f))
		return b, err == nil
	})
	if err != nil {
		return err
	}
	names := map[string]string{} // drop the prefix an import gave them
	for f := range helpers {
		if rest, ok := strings.CutPrefix(f, ownHelper(name)); ok {
			names[f] = "_" + rest
		} else {
			names[f] = f
		}
	}
	si := describe(name, src)
	z := zip.NewWriter(w)
	put := func(file string, method uint16, r io.Reader) error {
		f, err := z.CreateHeader(&zip.FileHeader{Name: file, Method: method, Modified: time.Now()})
		if err != nil {
			return err
		}
		_, err = io.Copy(f, r)
		return err
	}
	info, err := json.MarshalIndent(packageInfo{Format: packageFormat, Name: name, Title: si.Title, Description: si.Description, Params: params, App: app}, "", "  ")
	if err != nil {
		return err
	}
	if err := put("scene.json", zip.Deflate, strings.NewReader(string(info))); err != nil {
		return err
	}
	if err := put("scene.js", zip.Deflate, strings.NewReader(renameHelpers(code, names))); err != nil {
		return err
	}
	for f, b := range helpers {
		if err := put("helpers/"+names[f], zip.Deflate, strings.NewReader(renameHelpers(b, names))); err != nil {
			return err
		}
	}
	for _, x := range [][2]string{{filepath.Join(dir, name+".clip.json"), "clip.json"}, {filepath.Join(dir, MediaDir, si.Video), "media" + path.Ext(si.Video)}} {
		if x[1] == "media" || (x[1] != "clip.json" && !ValidMedia(si.Video)) {
			continue
		}
		f, err := os.Open(x[0])
		if os.IsNotExist(err) && x[1] == "clip.json" {
			continue
		} else if err != nil {
			return err
		}
		method := uint16(zip.Deflate)
		if x[1] != "clip.json" {
			method = zip.Store // videos don't get smaller
		}
		err = put(x[1], method, f)
		f.Close()
		if err != nil {
			return err
		}
	}
	return z.Close()
}

// Import adds the scene in a .snapmural file under a free name, marked as
// imported, and returns it with the settings it came with.
func Import(r io.ReaderAt, size int64, builtin fs.FS, dir string) (SceneInfo, map[string]any, error) {
	fail := func(err error) (SceneInfo, map[string]any, error) { return SceneInfo{}, nil, err }
	z, err := zip.NewReader(r, size)
	if err != nil {
		return fail(errors.New("this isn't a Snapmural scene file"))
	}
	files := map[string]*zip.File{}
	for _, f := range z.File {
		files[f.Name] = f
	}
	read := func(name string, limit int64) ([]byte, error) {
		f := files[name]
		if f == nil {
			return nil, fs.ErrNotExist
		}
		rc, err := f.Open()
		if err != nil {
			return nil, err
		}
		defer rc.Close()
		b, err := io.ReadAll(io.LimitReader(rc, limit+1))
		if err == nil && int64(len(b)) > limit {
			err = fmt.Errorf("%s in this file is too big", name)
		}
		return b, err
	}
	meta, err := read("scene.json", 256<<10)
	if err != nil {
		return fail(errors.New("this isn't a Snapmural scene file"))
	}
	var info packageInfo
	if err := json.Unmarshal(meta, &info); err != nil || info.Format < 1 {
		return fail(errors.New("this scene file is damaged"))
	}
	if info.Format > packageFormat {
		return fail(errors.New("this scene was made with a newer Snapmural; update Snapmural to open it"))
	}
	src, err := read("scene.js", 2<<20)
	if err != nil {
		return fail(fmt.Errorf("this scene file is damaged: %w", err))
	}
	code := string(src)
	name := FreeName(builtin, dir, info.Name)

	names, helpers := map[string]string{}, map[string]string{}
	for file := range files {
		h, ok := strings.CutPrefix(file, "helpers/")
		if !ok || !helperOK.MatchString(h) {
			continue
		}
		if len(names) >= maxHelpers {
			return fail(errors.New("this scene has too many helper files"))
		}
		b, err := read(file, 2<<20)
		if err != nil {
			return fail(err)
		}
		n := ownHelper(name) + strings.TrimPrefix(h, "_")
		if !helperOK.MatchString(n) {
			return fail(fmt.Errorf("bad helper name %q", h))
		}
		names[h], helpers[n] = n, string(b)
	}
	code = renameHelpers(code, names)

	if err := os.MkdirAll(filepath.Join(dir, MediaDir), 0o755); err != nil {
		return fail(err)
	}
	undo := func(err error) (SceneInfo, map[string]any, error) {
		os.Remove(filepath.Join(dir, name+".js"))
		os.Remove(filepath.Join(dir, name+".clip.json"))
		deleteExtras(dir, name, describe(name, []byte(code)).Video)
		return fail(err)
	}
	// The mark goes first, so the code is never there without it.
	mark, _ := json.Marshal(ImportInfo{Name: info.Name, Date: time.Now().Format("2006-01-02")})
	if err := writeAtomic(markFile(dir, name), mark); err != nil {
		return fail(err)
	}
	if v := describe(name, src).Video; v != "" {
		ext := path.Ext(v)
		media := name + ext
		f := files["media"+ext]
		if !ValidMedia(media) || f == nil {
			return undo(errors.New("this scene file is missing its video"))
		}
		rc, err := f.Open()
		if err != nil {
			return undo(err)
		}
		err = SaveMedia(dir, media, rc)
		rc.Close()
		if err != nil {
			return undo(err)
		}
		code = videoRE.ReplaceAllString(code, "${1}"+media+"${3}")
	}
	if clip, err := read("clip.json", maxClip); err == nil {
		if !json.Valid(clip) {
			return undo(errors.New("this scene file is damaged"))
		}
		if err := writeAtomic(filepath.Join(dir, name+".clip.json"), clip); err != nil {
			return undo(err)
		}
		code = strings.ReplaceAll(code, `"`+info.Name+`.clip.json"`, `"`+name+`.clip.json"`)
	} else if !errors.Is(err, fs.ErrNotExist) {
		return undo(err)
	}
	for f, b := range helpers {
		if err := writeAtomic(filepath.Join(dir, f), []byte(renameHelpers(b, names))); err != nil {
			return undo(err)
		}
	}
	if err := Write(dir, name, code); err != nil {
		return undo(err)
	}
	if b, _ := json.Marshal(info.Params); len(b) > 16<<10 {
		info.Params = nil
	}
	return describe(name, []byte(code)), info.Params, nil
}

// SaveMedia stores a scene's video.
func SaveMedia(dir, file string, src io.Reader) error {
	if !ValidMedia(file) {
		return fmt.Errorf("Snapmural can't use this kind of file (%s); use MP4 or WebM", path.Ext(file))
	}
	d := filepath.Join(dir, MediaDir)
	if err := os.MkdirAll(d, 0o755); err != nil {
		return err
	}
	tmp := filepath.Join(d, file+".tmp")
	f, err := os.Create(tmp)
	if err != nil {
		return err
	}
	n, err := io.Copy(f, io.LimitReader(src, MaxVideo+1))
	if cerr := f.Close(); err == nil {
		err = cerr
	}
	if err == nil && n > MaxVideo {
		err = errors.New("the video is over 1 GB; use a shorter or smaller one")
	}
	if err == nil && n == 0 {
		err = errors.New("the video is empty")
	}
	if err == nil {
		err = os.Rename(tmp, filepath.Join(d, file))
	}
	if err != nil {
		os.Remove(tmp)
	}
	return err
}

// WriteVideo saves the scene that plays a video already stored with SaveMedia.
func WriteVideo(dir, name, title, file string, w, h int) error {
	if w < 16 || h < 16 || w > 16384 || h > 16384 {
		return errors.New("the video has no usable size")
	}
	t, _ := json.Marshal(strings.Map(func(r rune) rune {
		if r < 32 || r == '"' || r == '\\' {
			return -1
		}
		return r
	}, title))
	code := fmt.Sprintf(`// A video wallpaper, made by Snapmural (%s). The video is in the media folder next to this file.
export default {
  name: %s,
  description: "Video, %d x %d.",
  video: "%s",
  size: [%d, %d],
  fps: 30,
  params: {
    speed: { label: "Speed", type: "range", min: 0.25, max: 2, step: 0.05, default: 1 },
    brightness: { label: "Brightness", type: "range", min: 0.2, max: 1.5, step: 0.05, default: 1 },
    saturation: { label: "Colour", type: "range", min: 0, max: 2, step: 0.05, default: 1 },
    smooth: { label: "Up to 60 frames a second", type: "toggle", default: false },
  },
};
`, time.Now().Format("2006-01-02"), t, w, h, file, w, h)
	return Write(dir, name, code)
}

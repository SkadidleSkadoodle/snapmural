package live

import (
	"archive/zip"
	"bytes"
	"os"
	"path/filepath"
	"strings"
	"testing"
	"testing/fstest"
)

var shareFS = fstest.MapFS{
	"live/scenes/plasma.js":  {Data: []byte("export default {\n  name: \"Plasma\",\n  draw() {} }")},
	"live/scenes/_player.js": {Data: []byte("builtin player")},
	"live/scenes/_font.js":   {Data: []byte("builtin font")},
}

func must(t *testing.T, err error) {
	t.Helper()
	if err != nil {
		t.Fatal(err)
	}
}

func roundTrip(t *testing.T, from, to, name string) (SceneInfo, map[string]any) {
	t.Helper()
	var b bytes.Buffer
	must(t, Export(&b, shareFS, from, name, map[string]any{"speed": 2.0}, "test"))
	si, p, err := Import(bytes.NewReader(b.Bytes()), int64(b.Len()), shareFS, to)
	must(t, err)
	return si, p
}

func TestShareHelpers(t *testing.T) {
	a, b := t.TempDir(), t.TempDir()
	must(t, Write(a, "sea", "import x from \"./_waves.js\";\nimport { big } from \"./_font.js\";\nexport default {\n  name: \"Sea\",\n  draw() {} }"))
	must(t, os.WriteFile(filepath.Join(a, "_waves.js"), []byte("import './_deep.js'; export default 1"), 0o644))
	must(t, os.WriteFile(filepath.Join(a, "_deep.js"), []byte("export default 2"), 0o644))
	must(t, os.WriteFile(filepath.Join(a, "_private.js"), []byte("not for others"), 0o644))
	must(t, os.WriteFile(filepath.Join(b, "_waves.js"), []byte("my own waves"), 0o644))
	must(t, Write(b, "sea", "export default { mine: 1 }"))

	si, p := roundTrip(t, a, b, "sea")
	if si.Name != "sea-2" || si.Title != "Sea" || p["speed"] != 2.0 {
		t.Fatalf("%+v %v", si, p)
	}
	if mine, _ := os.ReadFile(filepath.Join(b, "_waves.js")); string(mine) != "my own waves" {
		t.Fatal("an import replaced the user's helper")
	}
	code, err := BoxFile(shareFS, b, "sea-2", "sea-2.js")
	if err != nil || !strings.Contains(string(code), `"./_sea-2--waves.js"`) || !strings.Contains(string(code), `"./_font.js"`) {
		t.Fatalf("%s %v", code, err)
	}
	if h, err := BoxFile(shareFS, b, "sea-2", "_sea-2--waves.js"); err != nil || !strings.Contains(string(h), "'./_sea-2--deep.js'") {
		t.Fatalf("%s %v", h, err)
	}
	// Its page sees its own files and Snapmural's helpers, nothing of the user's.
	for _, f := range []string{"sea.js", "_waves.js", "sea-2.import.json", "../config.json", "_sea--x.js"} {
		if _, err := BoxFile(shareFS, b, "sea-2", f); err == nil {
			t.Errorf("the sealed page can read %s", f)
		}
	}
	if _, err := BoxFile(shareFS, b, "sea", "sea.js"); err == nil {
		t.Error("a scene of the user's own was served as imported")
	}
	// Copies stay marked and keep working; sharing on drops the prefix again.
	must(t, CopyScene(b, "sea-2", "copy", string(code)))
	if c, err := BoxFile(shareFS, b, "copy", "copy.js"); err != nil || !strings.Contains(string(c), `"./_copy--waves.js"`) {
		t.Fatalf("%s %v", c, err)
	}
	c := t.TempDir()
	roundTrip(t, b, c, "sea-2")
	if _, err := os.Stat(filepath.Join(c, "_sea-2--waves.js")); err != nil {
		t.Fatal(err)
	}
	_, err = Delete(shareFS, b, "sea-2")
	must(t, err)
	if Imported(b, "sea-2") {
		t.Error("the mark stayed")
	}
	if _, err := os.Stat(filepath.Join(b, "_sea-2--waves.js")); err == nil {
		t.Error("the helper stayed")
	}
}

func TestShareVideo(t *testing.T) {
	a, b := t.TempDir(), t.TempDir()
	must(t, SaveMedia(a, "beach.mp4", strings.NewReader("video bytes")))
	must(t, WriteVideo(a, "beach", `The "beach"`, "beach.mp4", 3840, 1080))
	si := Describe(shareFS, a, "beach")
	if si.Video != "beach.mp4" || si.Size != [2]int{3840, 1080} || si.Title != "The beach" {
		t.Fatalf("%+v", si)
	}
	must(t, Write(b, "beach", "export default {}"))
	got, _ := roundTrip(t, a, b, "beach")
	if got.Name != "beach-2" || got.Video != "beach-2.mp4" || got.Size != si.Size {
		t.Fatalf("%+v", got)
	}
	if m, _ := os.ReadFile(filepath.Join(b, MediaDir, "beach-2.mp4")); string(m) != "video bytes" {
		t.Fatalf("media = %q", m)
	}
	code, _ := os.ReadFile(filepath.Join(b, "beach-2.js"))
	must(t, CopyScene(b, "beach-2", "again", string(code)))
	Delete(shareFS, b, "beach-2")
	if _, err := os.Stat(filepath.Join(b, MediaDir, "beach-2.mp4")); err != nil {
		t.Fatal("a copy still needs the video")
	}
	Delete(shareFS, b, "again")
	if _, err := os.Stat(filepath.Join(b, MediaDir, "beach-2.mp4")); err == nil {
		t.Fatal("the video stayed behind")
	}
	if err := SaveMedia(a, "x.exe", strings.NewReader("x")); err == nil {
		t.Fatal("any file accepted as video")
	}
}

func TestShareClip(t *testing.T) {
	a, b := t.TempDir(), t.TempDir()
	clip := &Clip{Cols: 2, Rows: 1, Frames: []ClipFrame{{MS: 100, Chars: "ab"}}}
	must(t, WriteClip(a, "cat", clip, ClipOptions{Name: "Cat"}))
	must(t, Write(b, "cat", "export default {}"))
	si, _ := roundTrip(t, a, b, "cat")
	code, _ := os.ReadFile(filepath.Join(b, "cat-2.js"))
	if si.Name != "cat-2" || !strings.Contains(string(code), `"cat-2.clip.json"`) {
		t.Fatalf("%+v\n%s", si, code)
	}
	if _, err := BoxFile(shareFS, b, "cat-2", "cat-2.clip.json"); err != nil {
		t.Fatal(err)
	}
}

func TestImportRejects(t *testing.T) {
	dir := t.TempDir()
	pack := func(files map[string]string) *bytes.Reader {
		var b bytes.Buffer
		z := zip.NewWriter(&b)
		for n, c := range files {
			w, _ := z.Create(n)
			w.Write([]byte(c))
		}
		z.Close()
		return bytes.NewReader(b.Bytes())
	}
	for what, f := range map[string]map[string]string{
		"nothing in it": {}, "no code": {"scene.json": `{"format":1,"name":"x"}`},
		"newer format":  {"scene.json": `{"format":9,"name":"x"}`, "scene.js": "x"},
		"missing video": {"scene.json": `{"format":1,"name":"x"}`, "scene.js": "export default {\n  video: \"x.mp4\",\n}"},
	} {
		r := pack(f)
		if _, _, err := Import(r, r.Size(), shareFS, dir); err == nil {
			t.Errorf("accepted a file with %s", what)
		}
	}
	r := pack(map[string]string{"scene.json": `{"format":1,"name":"../../evil"}`, "scene.js": "export default {}", "helpers/../../x.js": "x", "../y.js": "y"})
	si, _, err := Import(r, r.Size(), shareFS, dir)
	if err != nil || si.Name != "evil" {
		t.Fatalf("%+v %v", si, err)
	}
	var left []string
	filepath.Walk(dir, func(p string, i os.FileInfo, _ error) error {
		if !i.IsDir() {
			left = append(left, filepath.Base(p))
		}
		return nil
	})
	if strings.Join(left, ",") != "evil.import.json,evil.js" {
		t.Fatalf("files: %v", left)
	}
}

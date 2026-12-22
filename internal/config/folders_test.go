package config

import (
	"os"
	"path/filepath"
	"testing"
)

func TestFolders(t *testing.T) {
	c := New()
	if len(c.Folders) != 0 {
		t.Fatalf("a new config has folders: %+v", c.Folders)
	}
	c.CreateFolder("Evening")
	if err := c.CreateFolder("Space"); err != nil {
		t.Fatal(err)
	}
	for _, bad := range []string{"space", "All", "", "live", "Favourites"} {
		if c.CreateFolder(bad) == nil {
			t.Errorf("%q should be refused", bad)
		}
	}
	c.SetInFolder("Space", "A.jpg", true)
	c.SetInFolder("evening", "a.jpg", true)
	c.SetInFolder("Space", "live:reef", true)
	c.SetInFolder("Space", "a.jpg", true) // no duplicate
	if got := c.FoldersOf("A.JPG"); len(got) != 2 || got[0] != "Evening" || got[1] != "Space" {
		t.Errorf("folders of a.jpg: %v", got)
	}
	if len(c.Folders[1].Images) != 2 || !c.InFolder("space", "live:reef") {
		t.Errorf("duplicate entry: %v", c.Folders[1].Images)
	}
	c.SetInFolder("space", "a.jpg", false)
	if c.InFolder("Space", "a.jpg") {
		t.Error("not removed")
	}
	if err := c.RenameFolder("space", "Planets"); err != nil || c.Folders[1].Name != "Planets" {
		t.Errorf("rename: %v %+v", err, c.Folders)
	}
	if err := c.DeleteFolder("planets"); err != nil || len(c.Folders) != 1 {
		t.Errorf("delete: %v %+v", err, c.Folders)
	}
}

func TestDayNightFoldersGo(t *testing.T) {
	c := New()
	c.Folders = []Folder{{Name: "Day"}, {Name: "Night", Images: []string{"a.jpg"}}, {Name: "Space"}}
	c.Slideshow.Source = "Day"
	c.dropDayNight()
	if len(c.Folders) != 2 || c.FolderIndex("Night") != 0 || c.Slideshow.Source != "" {
		t.Errorf("%+v %q", c.Folders, c.Slideshow.Source)
	}
}

func TestStarterOnlyForNewUsers(t *testing.T) {
	dir := t.TempDir()
	c, err := Load(dir)
	if err != nil || c.Starter == nil || c.SceneInLibrary("the-hill") {
		t.Fatalf("new user: %+v %v", c.Starter, err)
	}
	c.Starter.Added = []string{"the-hill"}
	if err := c.Save(dir); err != nil {
		t.Fatal(err)
	}
	if c, _ = Load(dir); !c.SceneInLibrary("the-hill") || c.SceneInLibrary("plasma") {
		t.Errorf("after adding one: %+v", c.Starter)
	}
	os.WriteFile(filepath.Join(dir, fileName), []byte(`{"version":1,"folders":[{"name":"Day"},{"name":"Night"}]}`), 0o644)
	if c, _ = Load(dir); c.Starter != nil || !c.SceneInLibrary("plasma") || len(c.Folders) != 0 || c.Slideshow.Source != "" {
		t.Errorf("config from before: %+v", c)
	}
}

func TestForgetImage(t *testing.T) {
	c := New()
	c.Ratings = map[string]string{"a.jpg": "fav"}
	c.CreateFolder("Evening")
	c.SetInFolder("Evening", "a.jpg", true)
	c.Framing = map[string]Frame{`C:\\w\\a.jpg`: {Zoom: 2}, `C:\\w\\a.jpg|x,y`: {Zoom: 3}, `C:\\w\\b.jpg`: {Zoom: 1}}
	c.ForgetImage("A.jpg")
	if c.Ratings["a.jpg"] != "" || c.InFolder("Evening", "a.jpg") || !c.IsRemoved("a.JPG") || c.IsRemoved("b.jpg") {
		t.Errorf("%+v", c)
	}
	if len(c.Framing) != 1 {
		t.Logf("framing left (paths use the build OS's separator): %v", c.Framing)
	}
	c.ForgetImage("a.jpg")
	if len(c.Removed) != 1 {
		t.Errorf("removed twice: %v", c.Removed)
	}
}

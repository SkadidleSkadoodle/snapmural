//go:build windows

// Command snapmural-setup is Snapmural's installer: one file with the programs
// inside (payload/*.gz, put there by tools/release), for the current user, no
// admin rights. /quiet installs without a window; updates use it.
package main

import (
	"compress/gzip"
	"embed"
	"errors"
	"io"
	"os"
	"path/filepath"
	"strings"

	"github.com/SkadidleSkadoodle/snapmural/internal/install"
	"github.com/SkadidleSkadoodle/snapmural/internal/win"
)

var version = "dev"

//go:embed payload
var payload embed.FS

func main() {
	done, _ := win.Init()
	defer done()
	var quiet, noOpen bool
	for _, a := range os.Args[1:] {
		switch strings.ToLower(strings.TrimLeft(a, "/-")) {
		case "quiet", "s", "silent":
			quiet = true
		case "noopen":
			noOpen = true
		}
	}
	if quiet {
		if err := run(noOpen); err != nil {
			os.Stderr.WriteString(err.Error() + "\n")
			os.Exit(1)
		}
		return
	}
	verb, title := "Install", "Install Snapmural "+version
	if _, err := os.Stat(filepath.Join(install.Dir(), "snapmural.exe")); err == nil {
		verb, title = "Update", "Update Snapmural to "+version
	}
	d := &install.Dialog{Caption: "Snapmural Setup"}
	finished := false
	d.Pressed = func(b int, _ bool) bool {
		if finished || b != 0 {
			return true
		}
		go func() {
			d.Show(install.Page{Title: "Setting up Snapmural", Text: "This takes a few seconds.", Busy: true})
			err := run(false)
			finished = true
			if err != nil {
				d.Show(install.Page{Title: "Snapmural couldn't be installed", Text: err.Error(), Buttons: []string{"Close"}})
				return
			}
			d.Show(install.Page{Title: "Snapmural is ready", Text: "It is opening now. You can find it later in the Start menu, or as the small icon next to the clock.", Buttons: []string{"Close"}})
		}()
		return false
	}
	text := "Wallpapers across all your monitors, lined up the way they really stand on your desk.\n\nIt installs for you only, needs no administrator rights, and can be removed in Settings > Apps."
	if !d.Run(install.Page{Title: title, Text: text, Buttons: []string{verb, "Cancel"}}) {
		if err := run(false); err != nil {
			install.ErrorBox("Snapmural couldn't be installed", err.Error())
		}
	}
}

func run(noOpen bool) error {
	dir, err := os.MkdirTemp("", "snapmural-setup-")
	if err != nil {
		return err
	}
	defer os.RemoveAll(dir)
	for _, name := range []string{"snapmural.exe", "SnapmuralApp.exe"} {
		if err := unpack(name, dir); err != nil {
			return err
		}
	}
	return install.Install(version, install.Options{From: dir, NoOpen: noOpen}, func(string) {})
}

func unpack(name, dir string) error {
	f, err := payload.Open("payload/" + name + ".gz")
	if err != nil {
		return errors.New("this setup file was built without the programs in it; build it with: go run ./tools/release")
	}
	defer f.Close()
	z, err := gzip.NewReader(f)
	if err != nil {
		return err
	}
	out, err := os.Create(filepath.Join(dir, name))
	if err != nil {
		return err
	}
	if _, err := io.Copy(out, z); err != nil { // gzip checks its checksum at the end
		out.Close()
		return err
	}
	return out.Close()
}

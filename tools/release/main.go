// Command release builds Snapmural's Windows programs with their icon and
// version, and optionally the installer around them:
//
//	go run ./tools/release -bin bin                    snapmural.exe and SnapmuralApp.exe
//	go run ./tools/release -version 2.2.0 -dist dist   the files of a GitHub release
//
// It works on any system Go runs on.
package main

import (
	"archive/zip"
	"compress/gzip"
	"crypto/sha256"
	"flag"
	"fmt"
	"image"
	"io"
	"log"
	"os"
	"os/exec"
	"path/filepath"
	"regexp"
	"strings"

	"github.com/tc-hib/winres"
	"github.com/tc-hib/winres/version"

	"github.com/SkadidleSkadoodle/snapmural/internal/tray"
)

func main() {
	log.SetFlags(0)
	ver := flag.String("version", "", "version (default: the one in cmd/snapmural/main.go)")
	bin := flag.String("bin", "", "only build the programs, into this folder")
	dist := flag.String("dist", "dist", "folder for the release files")
	flag.Parse()
	if *ver == "" {
		src, err := os.ReadFile("cmd/snapmural/main.go")
		check(err)
		m := regexp.MustCompile(`var version = "([^"]+)"`).FindSubmatch(src)
		if m == nil {
			log.Fatal("no version in cmd/snapmural/main.go; run this from the repository's root")
		}
		*ver = string(m[1])
	}
	out := *bin
	if out == "" {
		out = filepath.Join(*dist, "programs")
	}
	check(os.MkdirAll(out, 0o755))
	resources("cmd/snapmural", "Snapmural background app", "snapmural.exe", *ver)
	resources("cmd/snapmural-app", "Snapmural", "SnapmuralApp.exe", *ver)
	build("cmd/snapmural", filepath.Join(out, "snapmural.exe"), "-X main.version="+*ver)
	build("cmd/snapmural-app", filepath.Join(out, "SnapmuralApp.exe"), "-H windowsgui")
	if *bin != "" {
		return
	}
	for _, n := range []string{"snapmural.exe", "SnapmuralApp.exe"} {
		pack(filepath.Join(out, n), filepath.Join("cmd/snapmural-setup/payload", n+".gz"))
	}
	resources("cmd/snapmural-setup", "Snapmural Setup", "Snapmural-Setup.exe", *ver)
	setup := filepath.Join(*dist, "Snapmural-Setup.exe")
	build("cmd/snapmural-setup", setup, "-H windowsgui -X main.version="+*ver)
	portable := filepath.Join(*dist, fmt.Sprintf("Snapmural-%s-windows-x64.zip", *ver))
	zipFiles(portable, filepath.Join(out, "snapmural.exe"), filepath.Join(out, "SnapmuralApp.exe"), "README.md", "LICENSE", "NOTICE")
	var sums strings.Builder
	for _, f := range []string{setup, portable} {
		b, err := os.ReadFile(f)
		check(err)
		fmt.Fprintf(&sums, "%x  %s\n", sha256.Sum256(b), filepath.Base(f))
		log.Printf("%s  %.1f MB", f, float64(len(b))/1e6)
	}
	check(os.WriteFile(filepath.Join(*dist, "SHA256SUMS.txt"), []byte(sums.String()), 0o644))
}

func check(err error) {
	if err != nil {
		log.Fatal(err)
	}
}

// resources writes the icon, manifest and version of a program, which the
// go tool links in by itself.
func resources(dir, desc, exe, ver string) {
	rs := winres.ResourceSet{}
	var imgs []image.Image
	for _, n := range []int{16, 20, 24, 32, 40, 48, 64, 128, 256} {
		imgs = append(imgs, tray.IconSize(n))
	}
	ico, err := winres.NewIconFromImages(imgs)
	check(err)
	check(rs.SetIcon(winres.Name("APP"), ico))
	rs.SetManifest(winres.AppManifest{
		ExecutionLevel: winres.AsInvoker, Compatibility: winres.Win10AndAbove,
		DPIAwareness: winres.DPIPerMonitorV2, UseCommonControlsV6: true, LongPathAware: true,
	})
	num := regexp.MustCompile(`^\d+\.\d+\.\d+`).FindString(ver)
	vi := version.Info{ProductVersion: [4]uint16{}, FileVersion: [4]uint16{}}
	vi.SetProductVersion(num)
	vi.SetFileVersion(num)
	for k, v := range map[string]string{version.ProductName: "Snapmural", version.FileDescription: desc, version.CompanyName: "Snapmural (open source)",
		version.OriginalFilename: exe, version.LegalCopyright: "MIT licence", version.ProductVersion: ver} {
		check(vi.Set(version.LangDefault, k, v))
	}
	rs.SetVersionInfo(vi)
	f, err := os.Create(filepath.Join(dir, "rsrc_windows_amd64.syso"))
	check(err)
	check(rs.WriteObject(f, winres.ArchAMD64))
	check(f.Close())
}

func build(pkg, out, ld string) {
	c := exec.Command("go", "build", "-trimpath", "-ldflags", "-s -w "+ld, "-o", out, "./"+pkg)
	c.Env = append(os.Environ(), "GOOS=windows", "GOARCH=amd64", "CGO_ENABLED=0")
	c.Stdout, c.Stderr = os.Stdout, os.Stderr
	check(c.Run())
}

func pack(src, dst string) {
	b, err := os.ReadFile(src)
	check(err)
	f, err := os.Create(dst)
	check(err)
	z, _ := gzip.NewWriterLevel(f, gzip.BestCompression)
	_, err = z.Write(b)
	check(err)
	check(z.Close())
	check(f.Close())
}

func zipFiles(dst string, files ...string) {
	f, err := os.Create(dst)
	check(err)
	z := zip.NewWriter(f)
	for _, p := range files {
		w, err := z.Create(filepath.Base(p))
		check(err)
		in, err := os.Open(p)
		check(err)
		_, err = io.Copy(w, in)
		check(err)
		in.Close()
	}
	check(z.Close())
	check(f.Close())
}

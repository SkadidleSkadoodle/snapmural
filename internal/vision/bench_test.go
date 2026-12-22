package vision

import (
	"image"
	_ "image/jpeg"
	"math"
	"os"
	"path/filepath"
	"sort"
	"testing"
	"time"
)

// The calibration photos in local\ (not in the repo) and the monitors in
// them, in palette order: laptop, Dell, Acer.
var benchMons = []Monitor{
	{ID: "laptop", ResW: 2560, ResH: 1600, WidthMM: 344.6, HeightMM: 215.4},
	{ID: "dell", ResW: 3440, ResH: 1440, WidthMM: 797.2, HeightMM: 333.7},
	{ID: "acer", ResW: 3440, ResH: 1440, WidthMM: 797.2, HeightMM: 333.7},
}

func benchPhotos(t *testing.T) map[string]image.Image {
	out := map[string]image.Image{}
	for _, g := range []string{"IMG_778*.jpg", "dots-*.jpg", "align-*.jpg"} {
		files, _ := filepath.Glob(filepath.Join("..", "..", "local", g))
		for _, f := range files {
			fh, err := os.Open(f)
			if err != nil {
				t.Fatal(err)
			}
			img, _, err := image.Decode(fh)
			fh.Close()
			if err == nil {
				out[filepath.Base(f)] = img
			}
		}
	}
	if len(out) == 0 {
		t.Skip("no photos in local")
	}
	return out
}

func benchNames(m map[string]image.Image) []string {
	var n []string
	for k := range m {
		n = append(n, k)
	}
	sort.Strings(n)
	return n
}

func rmsMax(e []float64) (float64, float64) {
	var s, m float64
	for _, v := range e {
		s += v * v
		m = math.Max(m, v)
	}
	return math.Sqrt(s / math.Max(1, float64(len(e)))), m
}

// TestBenchPhotos: how well dots that weren't used are predicted, on the
// real photos: every 5th dot left out in turn, and whole outer columns left
// out (the bezel side). Dots the rig calls hidden aren't scored.
func TestBenchPhotos(t *testing.T) {
	photos := benchPhotos(t)
	for _, name := range benchNames(photos) {
		if name == "IMG_7780.jpg" || name == "IMG_7781.jpg" {
			continue // an older dot grid, and a wallpaper photo
		}
		img := photos[name]
		t0 := time.Now()
		d := ReadDots(img, benchMons)
		took := time.Since(t0)
		if d.Rig == nil {
			t.Errorf("%s: no rig", name)
			continue
		}
		g := d.Rig
		t.Logf("%s: %.2f px, focal %.2f of the width, %v", name, g.RMS, g.F/g.w, took.Round(time.Millisecond))
		// All matched dots again, as the rig saw them.
		hs, dots := make([]*H, 3), make([]RigDots, 3)
		for i, m := range benchMons {
			var mine []Blob
			for _, b := range d.Blobs {
				if b.Class == i {
					mine = append(mine, b)
				}
			}
			if gm, err := MatchGrid(mine, DotGrid(m.ResW, m.ResH)); err == nil {
				h := gm.H
				hs[i], dots[i] = &h, RigDots{gm.Src, gm.Dst}
			}
		}
		type score struct{ old, rig []float64 }
		var cv, edge [3]score
		try := func(out func(i, k int) bool, sc *[3]score) {
			in, held := make([]RigDots, 3), make([]RigDots, 3)
			for i := range dots {
				for k := range dots[i].Src {
					to := &in[i]
					if out(i, k) {
						if q := g.Apply(i, dots[i].Src[k]); math.Hypot(q.X-dots[i].Dst[k].X, q.Y-dots[i].Dst[k].Y) > g.outlier() {
							continue
						}
						to = &held[i]
					}
					to.Src, to.Dst = append(to.Src, dots[i].Src[k]), append(to.Dst, dots[i].Dst[k])
				}
			}
			r, err := SolveRig(img.Bounds().Dx(), img.Bounds().Dy(), benchMons, hs, in)
			if err != nil {
				t.Error(err)
				return
			}
			for i, m := range benchMons {
				if hs[i] == nil {
					continue
				}
				h0, _ := FitHomography(in[i].Src, in[i].Dst)
				c := FitCurve(h0, in[i].Src, in[i].Dst, float64(m.ResW), float64(m.ResH))
				for k, p := range held[i].Src {
					q, a, b := held[i].Dst[k], c.Apply(p), r.Apply(i, p)
					sc[i].old = append(sc[i].old, math.Hypot(a.X-q.X, a.Y-q.Y))
					sc[i].rig = append(sc[i].rig, math.Hypot(b.X-q.X, b.Y-q.Y))
				}
			}
		}
		for f := 0; f < 5; f++ {
			try(func(i, k int) bool { return k%5 == f }, &cv)
		}
		col := func(i, k int, last bool) bool {
			pts := DotGrid(benchMons[i].ResW, benchMons[i].ResH).Points
			if last {
				return dots[i].Src[k].X > pts[len(pts)-1].X-1
			}
			return dots[i].Src[k].X < pts[0].X+1
		}
		try(func(i, k int) bool { return col(i, k, false) }, &edge)
		try(func(i, k int) bool { return col(i, k, true) }, &edge)
		for i, s := range d.Screens {
			if hs[i] == nil {
				t.Logf("   %-6s %s", benchMons[i].ID, s.Quality())
				continue
			}
			a, am := rmsMax(cv[i].old)
			b, bm := rmsMax(cv[i].rig)
			c, cm := rmsMax(edge[i].old)
			e, em := rmsMax(edge[i].rig)
			t.Logf("   %-6s held out %.2f (%.2f) -> %.2f (%.2f) | outer columns %.2f (%.2f) -> %.2f (%.2f) | %s, radius %.0f", benchMons[i].ID, a, am, b, bm, c, cm, e, em, s.Quality(), s.RadiusMM)
		}
		// How far the old reading put things from the rig's, on the desk.
		got := make([]func(Pt) Pt, 3)
		for i, s := range d.Screens {
			got[i] = s.View
		}
		old, of := oldRead(img)
		r, m := deskError(old, got, of, d.Screens[1].ViewFlat)
		t.Logf("   old reading differs by %.1f mm rms, %.1f mm at worst", r, m)
		r, m = seamError(old, got, of, d.Screens[1].ViewFlat)
		t.Logf("   at the bezels: %.1f mm rms, %.1f mm at worst", r, m)
	}
}

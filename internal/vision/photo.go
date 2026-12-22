package vision

import (
	"fmt"
	"image"
	"math"
)

// ScreenFit is one screen read from a dot photo.
type ScreenFit struct {
	Found   bool
	Problem string // why it wasn't found
	Matched int    // dots matched, of Expected
	Hidden  int    // matched but ignored: partly covered or cut off
	// Expected is how many dots the pattern has.
	Expected int
	RMS      float64 // how far the used dots are from the model, photo pixels
	Flat     H       // monitor pixels -> photo pixels, best flat fit
	// View is the same map as the eye would see it (no lens distortion),
	// curvature included, and ViewFlat its best flat fit.
	View     func(Pt) Pt
	ViewFlat H
	// Photo maps monitor pixels to the photo as taken.
	Photo func(Pt) Pt
	// From the rig (0 when it wasn't solved): distance from the camera to
	// the screen's centre and the curve radius (0 = flat), in mm.
	DistanceMM, RadiusMM float64
}

// DotPhoto is everything read from a photo of the dot pattern.
type DotPhoto struct {
	Screens []ScreenFit
	Blobs   []Blob
	Rig     *Rig // nil: solved per screen instead (see ReadDots)
}

// Found is how many screens were found.
func (d *DotPhoto) Found() int {
	n := 0
	for _, s := range d.Screens {
		if s.Found {
			n++
		}
	}
	return n
}

// ReadDots finds the dot pattern of every monitor (monitor i shows palette
// colour i) and solves the camera and the screens together. When that
// doesn't explain the dots (a wrong monitor size, an odd lens), it falls
// back to a separate smooth curve per screen.
func ReadDots(photo image.Image, mons []Monitor) *DotPhoto {
	blobs := DetectDots(photo)
	b := photo.Bounds()
	out := &DotPhoto{Blobs: blobs, Screens: make([]ScreenFit, len(mons))}
	hs := make([]*H, len(mons))
	dots := make([]RigDots, len(mons))
	grids := make([]Grid, len(mons))
	for i, m := range mons {
		var mine []Blob
		for _, bl := range blobs {
			if bl.Class == i%len(Palette) {
				mine = append(mine, bl)
			}
		}
		grids[i] = DotGrid(m.ResW, m.ResH)
		s := &out.Screens[i]
		s.Expected = len(grids[i].Points)
		gm, err := MatchGrid(mine, grids[i])
		s.Matched = gm.Matched
		if err != nil {
			s.Problem = err.Error()
			continue
		}
		h := gm.H
		hs[i], dots[i] = &h, RigDots{Src: gm.Src, Dst: gm.Dst}
		s.Found, s.Flat, s.RMS = true, h, gm.RMS
	}
	if out.Found() == 0 {
		return out
	}
	if g, err := SolveRig(b.Dx(), b.Dy(), mons, hs, dots); err == nil {
		// Now that every dot's place is known to a pixel or so, pick up the
		// ones missed before (washed out, or read as another colour).
		if g.addMissed(blobs, grids, dots) {
			g.solve(dots, 4, 40)
		}
		if g.RMS < 1.5*g.unit() {
			out.Rig = g
		}
	}
	for i := range out.Screens {
		s := &out.Screens[i]
		if !s.Found {
			continue
		}
		s.Matched = len(dots[i].Src)
		w, h := float64(mons[i].ResW), float64(mons[i].ResH)
		if g := out.Rig; g != nil && g.Screen[i].OK {
			s.View = func(p Pt) Pt { return g.ApplyIdeal(i, p) }
			s.Photo = func(p Pt) Pt { return g.Apply(i, p) }
			s.ViewFlat = flatten(s.View, w, h)
			s.RMS, s.Hidden = g.fitOf(i, dots[i])
			sc := &g.Screen[i]
			s.DistanceMM = math.Sqrt(sc.T[0]*sc.T[0] + sc.T[1]*sc.T[1] + sc.T[2]*sc.T[2])
			s.RadiusMM = sc.RadiusMM()
			continue
		}
		c := FitCurve(s.Flat, dots[i].Src, dots[i].Dst, w, h)
		s.RMS = CurveRMS(&c, dots[i].Src, dots[i].Dst)
		s.View, s.Photo, s.ViewFlat = c.Apply, c.Apply, s.Flat
	}
	return out
}

// Quality describes a screen's fit in words.
func (s *ScreenFit) Quality() string {
	if !s.Found {
		return s.Problem
	}
	q := fmt.Sprintf("%d of %d dots, %.1f px off", s.Matched-s.Hidden, s.Expected, s.RMS)
	if s.Hidden > 0 {
		q += fmt.Sprintf(" (%d partly hidden, ignored)", s.Hidden)
	}
	return q
}

// flatten is the best flat fit to a map over the whole screen.
func flatten(f func(Pt) Pt, w, h float64) H {
	var src, dst []Pt
	for r := 0; r <= 8; r++ {
		for c := 0; c <= 16; c++ {
			p := Pt{w * float64(c) / 16, h * float64(r) / 8}
			src, dst = append(src, p), append(dst, f(p))
		}
	}
	out, _ := FitHomography(src, dst)
	return out
}

// outlier is how far off a dot may be before it's taken as partly hidden.
func (g *Rig) outlier() float64 { return math.Max(4*g.RMS, 1.2*g.unit()) }

// fitOf is the error of screen i's dots, and how many are hidden.
func (g *Rig) fitOf(i int, d RigDots) (rms float64, hidden int) {
	var s float64
	n := 0
	for k := range d.Src {
		q := g.Apply(i, d.Src[k])
		if e := math.Hypot(q.X-d.Dst[k].X, q.Y-d.Dst[k].Y); e > g.outlier() {
			hidden++
		} else {
			s += e * e
			n++
		}
	}
	return math.Sqrt(s / float64(max(n, 1))), hidden
}

// addMissed matches unused blobs of any colour to grid points still without
// one, where they are right where the rig expects them.
func (g *Rig) addMissed(blobs []Blob, grids []Grid, dots []RigDots) bool {
	added := false
	for i := range g.Screen {
		if !g.Screen[i].OK {
			continue
		}
		have := map[Pt]bool{}
		for _, p := range dots[i].Src {
			have[p] = true
		}
		for _, p := range grids[i].Points {
			if have[p] {
				continue
			}
			q := g.Apply(i, p)
			for _, b := range blobs {
				if math.Hypot(b.C.X-q.X, b.C.Y-q.Y) < 2.5*g.unit() {
					dots[i].Src, dots[i].Dst = append(dots[i].Src, p), append(dots[i].Dst, b.C)
					added = true
					break
				}
			}
		}
	}
	return added
}

package vision

import (
	"image"
	"image/color"
	"math"
	"math/rand"
	"testing"
)

// deskRig is a made-up desk like a real one: a flat laptop turned towards
// the viewer, a curved ultrawide, and another above it tilted down, seen by
// a phone whose lens distorts.
func deskRig(w, h int) *Rig {
	k := float64(w) / 2016
	g := &Rig{F: 1515 * k, K: [3]float64{0.145, -0.18, -0.03}, CX: float64(w)/2 - 8*k, CY: float64(h)/2 - 12*k, w: float64(w), h: float64(h)}
	pose := func(m Monitor, x, y, z, tilt, turn, roll, radius float64) {
		s := RigScreen{OK: true, W: float64(m.ResW), Hgt: float64(m.ResH), WMM: m.WidthMM, HMM: m.HeightMM, T: [3]float64{x, y, z}}
		s.R = mul3(rodrigues([3]float64{0, 0, roll}), mul3(rodrigues([3]float64{0, turn, 0}), rodrigues([3]float64{tilt, 0, 0})))
		if radius > 0 {
			s.Bend = 1 / radius
		}
		g.Screen = append(g.Screen, s)
	}
	pose(benchMons[0], -385, 160, 950, -0.25, -0.45, 0.01, 0)
	pose(benchMons[1], 170, 185, 1110, -0.05, 0.03, -0.01, 1800)
	pose(benchMons[2], 162, -158, 1045, 0.2, 0.02, 0.005, 1500)
	return g
}

// rigPhoto draws the dots as the rig's camera sees them: clipped to white
// with a coloured glow, on dim screens, with noise. The bottom-left dot of
// the second screen is cut by the first one's corner.
func rigPhoto(g *Rig, w, h int, seed int64) *image.RGBA {
	img := image.NewRGBA(image.Rect(0, 0, w, h))
	buf := make([][3]float64, w*h)
	for i := range buf {
		buf[i] = [3]float64{6, 6, 8}
	}
	fill := func(poly []Pt, f func(d float64) ([3]float64, float64), glow float64) {
		x0, y0, x1, y1 := math.Inf(1), math.Inf(1), math.Inf(-1), math.Inf(-1)
		for _, p := range poly {
			x0, y0, x1, y1 = math.Min(x0, p.X), math.Min(y0, p.Y), math.Max(x1, p.X), math.Max(y1, p.Y)
		}
		for y := max(0, int(y0-glow)); y <= min(h-1, int(y1+glow)); y++ {
			for x := max(0, int(x0-glow)); x <= min(w-1, int(x1+glow)); x++ {
				// signed distance to the polygon (inside negative)
				d, in := math.Inf(1), false
				px, py := float64(x)+0.5, float64(y)+0.5
				for i := range poly {
					a, b := poly[i], poly[(i+1)%len(poly)]
					vx, vy := b.X-a.X, b.Y-a.Y
					u := math.Max(0, math.Min(1, ((px-a.X)*vx+(py-a.Y)*vy)/(vx*vx+vy*vy)))
					d = math.Min(d, math.Hypot(px-a.X-u*vx, py-a.Y-u*vy))
					if (a.Y > py) != (b.Y > py) && px < a.X+(py-a.Y)/vy*vx {
						in = !in
					}
				}
				if in {
					d = -d
				}
				c, al := f(d)
				for k := 0; k < 3; k++ {
					buf[y*w+x][k] = buf[y*w+x][k]*(1-al) + c[k]*al
				}
			}
		}
	}
	cover := func(d float64) float64 { return math.Max(0, math.Min(1, 0.5-d)) }
	for _, i := range []int{1, 2, 0} { // the laptop is in front
		s := &g.Screen[i]
		var edge []Pt
		for k := 0; k <= 16; k++ {
			edge = append(edge, g.Apply(i, Pt{s.W * float64(k) / 16, 0}))
		}
		for k := 16; k >= 0; k-- {
			edge = append(edge, g.Apply(i, Pt{s.W * float64(k) / 16, s.Hgt}))
		}
		fill(edge, func(d float64) ([3]float64, float64) { return [3]float64{42, 40, 50}, cover(d) }, 1)
		grid := DotGrid(int(s.W), int(s.Hgt))
		c := Palette[i]
		for _, p := range grid.Points {
			var ring []Pt
			for a := 0; a < 24; a++ {
				t := 2 * math.Pi * float64(a) / 24
				ring = append(ring, g.Apply(i, Pt{p.X + grid.Radius*math.Cos(t), p.Y + grid.Radius*math.Sin(t)}))
			}
			fill(ring, func(d float64) ([3]float64, float64) {
				if a := cover(d); a >= 1 {
					return [3]float64{255, 255, 255}, 1
				} else {
					gl := 0.8 * math.Exp(-math.Max(d, 0)/2.5)
					return [3]float64{255*a + float64(c.R)*(1-a), 255*a + float64(c.G)*(1-a), 255*a + float64(c.B)*(1-a)}, math.Max(a, gl)
				}
			}, 9)
		}
		if i == 1 { // the laptop's corner, over part of the bottom-left dot
			p := grid.Points[len(grid.Points)-grid.Cols]
			r := grid.Radius
			var c []Pt
			for _, q := range []Pt{{p.X - 3*r, p.Y - 1.6*r}, {p.X + 1.2*r, p.Y + 1.6*r}, {p.X - 3*r, p.Y + 1.6*r}} {
				c = append(c, g.Apply(1, q))
			}
			fill(c, func(d float64) ([3]float64, float64) { return [3]float64{9, 9, 9}, cover(d) }, 1)
		}
	}
	rng := rand.New(rand.NewSource(seed))
	for y := 0; y < h; y++ {
		for x := 0; x < w; x++ {
			v := buf[y*w+x]
			q := func(c float64) uint8 { return uint8(math.Max(0, math.Min(255, c+rng.NormFloat64()*4))) }
			img.SetRGBA(x, y, color.RGBA{q(v[0]), q(v[1]), q(v[2]), 255})
		}
	}
	return img
}

// deskMap is where screen i's pixels appear on the anchor's plane, in mm.
func deskMap(view func(Pt) Pt, flat H, a Monitor) func(Pt) Pt {
	inv, _ := flat.Inv()
	return func(p Pt) Pt {
		q := inv.Apply(view(p))
		return Pt{q.X * a.WidthMM / float64(a.ResW), q.Y * a.HeightMM / float64(a.ResH)}
	}
}

// deskError compares two readings of a photo in desk mm over the border and
// middle of every screen (measured on the anchor's plane, each with its own
// best flat fit of the anchor, as the layout is).
func deskError(got, want []func(Pt) Pt, gotFlat, wantFlat H) (rms, worst float64) {
	a := benchMons[1]
	var e []float64
	for i, m := range benchMons {
		if got[i] == nil {
			continue
		}
		f, g := deskMap(got[i], gotFlat, a), deskMap(want[i], wantFlat, a)
		for r := 0; r <= 4; r++ {
			for c := 0; c <= 8; c++ {
				p := Pt{float64(m.ResW) * float64(c) / 8, float64(m.ResH) * float64(r) / 4}
				x, y := f(p), g(p)
				e = append(e, math.Hypot(x.X-y.X, x.Y-y.Y))
			}
		}
	}
	return rmsMax(e)
}

// seamError is the visible part: how much an image breaks where two screens
// meet, the difference between the errors on both sides of a bezel (mm).
func seamError(got, want []func(Pt) Pt, gotFlat, wantFlat H) (rms, worst float64) {
	a := benchMons[1]
	at := func(i int, p Pt) (Pt, Pt) { // where it should be, and the error there
		x, y := deskMap(got[i], gotFlat, a)(p), deskMap(want[i], wantFlat, a)(p)
		return y, Pt{x.X - y.X, x.Y - y.Y}
	}
	var e []float64
	seam := func(i, j int, edgeI, edgeJ func(t float64) Pt) {
		if got[i] == nil || got[j] == nil {
			return
		}
		for k := 0; k <= 20; k++ {
			p, ep := at(i, edgeI(float64(k)/20))
			best, be := math.Inf(1), Pt{}
			for n := 0; n <= 200; n++ {
				q, eq := at(j, edgeJ(float64(n)/200))
				if d := math.Hypot(p.X-q.X, p.Y-q.Y); d < best {
					best, be = d, eq
				}
			}
			if best < 60 { // they face each other here
				e = append(e, math.Hypot(ep.X-be.X, ep.Y-be.Y))
			}
		}
	}
	seam(2, 1, func(t float64) Pt { return Pt{3440 * t, 1440} }, func(t float64) Pt { return Pt{3440 * t, 0} })
	seam(0, 1, func(t float64) Pt { return Pt{2560, 1600 * t} }, func(t float64) Pt { return Pt{0, 1440 * t} })
	return rmsMax(e)
}

// oldRead is how photos were read before the rig: a flat fit and a cubic
// curve per screen, lens distortion included.
func oldRead(photo image.Image) ([]func(Pt) Pt, H) {
	blobs := DetectDots(photo)
	out := make([]func(Pt) Pt, len(benchMons))
	var anchor H
	for i, m := range benchMons {
		var mine []Blob
		for _, b := range blobs {
			if b.Class == i {
				mine = append(mine, b)
			}
		}
		gm, err := MatchGrid(mine, DotGrid(m.ResW, m.ResH))
		if err != nil {
			continue
		}
		c := FitCurve(gm.H, gm.Src, gm.Dst, float64(m.ResW), float64(m.ResH))
		out[i] = c.Apply
		if i == 1 {
			anchor = gm.H
		}
	}
	return out, anchor
}

// The rig must place a made-up desk to well under a millimetre, from the
// photo alone, and work out the curves and distances.
func TestRigReadsKnownDesk(t *testing.T) {
	const w, h = 2016, 1512
	truth := deskRig(w, h)
	want := make([]func(Pt) Pt, 3)
	for i := range want {
		want[i] = func(p Pt) Pt { return truth.ApplyIdeal(i, p) }
	}
	wantFlat := flatten(want[1], 3440, 1440)
	photo := rigPhoto(truth, w, h, 5)

	old, oldFlat := oldRead(photo)
	r0, m0 := deskError(old, want, oldFlat, wantFlat)
	b0, bm0 := seamError(old, want, oldFlat, wantFlat)
	t.Logf("per-screen curves: %.2f mm rms, %.2f mm worst; breaks at bezels %.2f mm rms, %.2f mm worst", r0, m0, b0, bm0)

	d := ReadDots(photo, benchMons)
	if d.Rig == nil || d.Found() != 3 {
		t.Fatalf("rig not solved, %d screens", d.Found())
	}
	got := make([]func(Pt) Pt, 3)
	for i, s := range d.Screens {
		got[i] = s.View
		t.Logf("%s: %s, %.0f mm away (true %.0f), radius %.0f mm", benchMons[i].ID, s.Quality(), s.DistanceMM,
			math.Sqrt(truth.Screen[i].T[0]*truth.Screen[i].T[0]+truth.Screen[i].T[1]*truth.Screen[i].T[1]+truth.Screen[i].T[2]*truth.Screen[i].T[2]), s.RadiusMM)
	}
	r1, m1 := deskError(got, want, d.Screens[1].ViewFlat, wantFlat)
	b1, bm1 := seamError(got, want, d.Screens[1].ViewFlat, wantFlat)
	t.Logf("rig: %.2f mm rms, %.2f mm worst; breaks at bezels %.2f mm rms, %.2f mm worst", r1, m1, b1, bm1)
	if r1 > 0.5 || m1 > 1.5 {
		t.Errorf("rig is %.2f mm rms, %.2f mm worst off", r1, m1)
	}
	if d.Screens[1].Hidden != 1 {
		t.Errorf("the covered dot wasn't noticed (%d hidden)", d.Screens[1].Hidden)
	}
	if r := d.Screens[2].RadiusMM; math.Abs(r-1500) > 100 {
		t.Errorf("radius %.0f, want 1500", r)
	}
	if d.Screens[0].RadiusMM != 0 {
		t.Errorf("the laptop came out curved (%.0f mm)", d.Screens[0].RadiusMM)
	}
}

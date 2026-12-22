package vision

import (
	"errors"
	"math"
	"sort"
	"sync"
)

// The rig is the real thing in the photo: one camera and several screens of
// known size, each flat or bent into a cylinder (a curved monitor), all
// solved together from the matched dots. A free-form curve per screen has to
// guess what happens between and beyond the dots; the rig can only bend the
// way screens and lenses do, so it stays right up to the bezels, notices
// dots that are partly hidden, and knows the distances and angles.

// RigScreen is one screen's place in front of the camera (mm, camera axes:
// x right, y down, z away from the camera).
type RigScreen struct {
	OK     bool
	W, Hgt float64 // monitor pixels
	WMM    float64 // panel size along its surface
	HMM    float64
	R      [9]float64 // screen axes -> camera axes
	T      [3]float64 // the screen's centre
	Bend   float64    // 1 / curve radius in mm; 0 = flat, positive = edges towards the viewer
}

// Rig is a solved photo.
type Rig struct {
	F      float64    // focal length in photo pixels
	K      [3]float64 // radial lens distortion (r^2, r^4, r^6)
	CX, CY float64    // optical centre (the photo's centre)
	Screen []RigScreen
	RMS    float64 // photo pixels, over the dots that were used
	w, h   float64 // photo size
}

// RigDots is what was found of one screen: grid points (monitor pixels) and
// where they are in the photo. No points means the screen wasn't found.
type RigDots struct {
	Src, Dst []Pt
}

// Point3 is where a monitor pixel is in front of the camera.
func (s *RigScreen) Point3(p Pt) [3]float64 {
	a := (p.X/s.W - 0.5) * s.WMM // along the surface
	y := (p.Y/s.Hgt - 0.5) * s.HMM
	x, z := a, 0.0
	if t := a * s.Bend; math.Abs(t) > 1e-6 {
		x = math.Sin(t) / s.Bend
		z = -(1 - math.Cos(t)) / s.Bend
	} else {
		z = -a * a * s.Bend / 2
	}
	R := &s.R
	return [3]float64{R[0]*x + R[1]*y + R[2]*z + s.T[0], R[3]*x + R[4]*y + R[5]*z + s.T[1], R[6]*x + R[7]*y + R[8]*z + s.T[2]}
}

// project maps a point in front of the camera to the photo, with or without
// the lens distortion.
func (g *Rig) project(p [3]float64, lens bool) Pt {
	if p[2] < 1 {
		return Pt{math.Inf(1), math.Inf(1)}
	}
	x, y := p[0]/p[2], p[1]/p[2]
	k := 1.0
	if lens {
		r := x*x + y*y
		k += r * (g.K[0] + r*(g.K[1]+r*g.K[2]))
	}
	return Pt{g.CX + g.F*x*k, g.CY + g.F*y*k}
}

// Apply maps screen i's pixels to the photo.
func (g *Rig) Apply(i int, p Pt) Pt { return g.project(g.Screen[i].Point3(p), true) }

// unit is one pixel of a 2000 px wide photo, in this photo's pixels.
func (g *Rig) unit() float64 { return math.Max(g.w, g.h) / 2000 }

// ApplyIdeal is Apply without lens distortion: what the eye sees.
func (g *Rig) ApplyIdeal(i int, p Pt) Pt { return g.project(g.Screen[i].Point3(p), false) }

// RadiusMM is the curve radius, or 0 for a flat screen.
func (s *RigScreen) RadiusMM() float64 {
	if math.Abs(s.Bend) < 1.0/6000 {
		return 0
	}
	return 1 / s.Bend
}

func rodrigues(r [3]float64) [9]float64 {
	th := math.Sqrt(r[0]*r[0] + r[1]*r[1] + r[2]*r[2])
	if th < 1e-12 {
		return [9]float64{1, -r[2], r[1], r[2], 1, -r[0], -r[1], r[0], 1}
	}
	x, y, z := r[0]/th, r[1]/th, r[2]/th
	c, s := math.Cos(th), math.Sin(th)
	v := 1 - c
	return [9]float64{c + x*x*v, x*y*v - z*s, x*z*v + y*s, y*x*v + z*s, c + y*y*v, y*z*v - x*s, z*x*v - y*s, z*y*v + x*s, c + z*z*v}
}

func mul3(a, b [9]float64) [9]float64 {
	var c [9]float64
	for r := 0; r < 3; r++ {
		for k := 0; k < 3; k++ {
			c[r*3+k] = a[r*3]*b[k] + a[r*3+1]*b[3+k] + a[r*3+2]*b[6+k]
		}
	}
	return c
}

// poseFromH is a flat screen's pose from its homography, for a given focal
// length (the start of the search).
func poseFromH(h H, s *RigScreen, f, cx, cy float64) bool {
	// screen mm (from the centre) -> monitor px -> photo px -> camera rays
	m := Mul(H{1 / f, 0, -cx / f, 0, 1 / f, -cy / f, 0, 0, 1}, Mul(h, H{s.W / s.WMM, 0, s.W / 2, 0, s.Hgt / s.HMM, s.Hgt / 2, 0, 0, 1}))
	n := math.Sqrt(math.Hypot(math.Hypot(m[0], m[3]), m[6]) * math.Hypot(math.Hypot(m[1], m[4]), m[7]))
	if n == 0 || math.IsNaN(n) {
		return false
	}
	if m[8] < 0 {
		n = -n
	}
	a := [3]float64{m[0] / n, m[3] / n, m[6] / n}
	b := [3]float64{m[1] / n, m[4] / n, m[7] / n}
	// nearest rotation: orthonormalize symmetrically
	norm := func(v [3]float64) [3]float64 {
		l := math.Sqrt(v[0]*v[0] + v[1]*v[1] + v[2]*v[2])
		return [3]float64{v[0] / l, v[1] / l, v[2] / l}
	}
	cross := func(u, v [3]float64) [3]float64 {
		return [3]float64{u[1]*v[2] - u[2]*v[1], u[2]*v[0] - u[0]*v[2], u[0]*v[1] - u[1]*v[0]}
	}
	a, b = norm(a), norm(b)
	p := norm([3]float64{a[0] + b[0], a[1] + b[1], a[2] + b[2]})
	c := norm(cross(a, b))
	q := cross(c, p)
	for k := 0; k < 3; k++ {
		a[k], b[k] = (p[k]-q[k])/math.Sqrt2, (p[k]+q[k])/math.Sqrt2
	}
	s.R = [9]float64{a[0], b[0], c[0], a[1], b[1], c[1], a[2], b[2], c[2]}
	s.T = [3]float64{m[2] / n, m[5] / n, m[8] / n}
	return s.T[2] > 0
}

// SolveRig fits the camera and every found screen to the dots. w, h is the
// photo's size. mons gives the screens' sizes; dots[i] is empty for a screen
// that wasn't found.
func SolveRig(w, h int, mons []Monitor, hs []*H, dots []RigDots) (*Rig, error) {
	var best *Rig
	// A short run from the focal lengths of a phone's wide, main and 2x
	// lenses, then the full solve from the best one.
	for _, f := range []float64{0.5, 0.75, 1.0, 1.5} {
		g := &Rig{F: f * float64(max(w, h)), CX: float64(w) / 2, CY: float64(h) / 2, w: float64(w), h: float64(h), Screen: make([]RigScreen, len(mons))}
		n := 0
		for i, m := range mons {
			s := &g.Screen[i]
			s.W, s.Hgt, s.WMM, s.HMM = float64(m.ResW), float64(m.ResH), m.WidthMM, m.HeightMM
			if hs[i] == nil || len(dots[i].Src) < 10 {
				continue
			}
			if s.OK = poseFromH(*hs[i], s, g.F, g.CX, g.CY); s.OK {
				n++
			}
		}
		if n == 0 {
			continue
		}
		g.solve(dots, 1, 6)
		if best == nil || g.RMS < best.RMS {
			best = g
		}
	}
	if best == nil {
		return nil, errors.New("vision: couldn't work out the camera")
	}
	best.solve(dots, 4, 40)
	if math.IsNaN(best.RMS) || math.IsInf(best.RMS, 0) {
		return nil, errors.New("vision: couldn't work out the camera")
	}
	return best, nil
}

// rigCam is how many parameters the camera has: focal length, 3 distortion
// terms and the optical centre.
const rigCam = 6

// update moves the rig by a parameter step: the camera, then per screen a small
// turn (3), a shift (3) and the bend.
func (g *Rig) update(d []float64) *Rig {
	n := *g
	n.F *= math.Exp(d[0])
	n.K[0] += d[1]
	n.K[1] += d[2]
	n.K[2] += d[3]
	n.CX += d[4] * n.F
	n.CY += d[5] * n.F
	n.Screen = append([]RigScreen(nil), g.Screen...)
	k := rigCam
	for i := range n.Screen {
		s := &n.Screen[i]
		if !s.OK {
			continue
		}
		s.R = mul3(rodrigues([3]float64{d[k], d[k+1], d[k+2]}), s.R)
		s.T[0] += d[k+3] * 1000
		s.T[1] += d[k+4] * 1000
		s.T[2] += d[k+5] * 1000
		s.Bend += d[k+6] / 1000
		k += 7
	}
	return &n
}

// residuals are photo px (x, y per dot), then the priors.
func (g *Rig) residuals(dots []RigDots) []float64 {
	var r []float64
	for i := range g.Screen {
		if !g.Screen[i].OK {
			continue
		}
		for k, s := range dots[i].Src {
			q := g.Apply(i, s)
			r = append(r, q.X-dots[i].Dst[k].X, q.Y-dots[i].Dst[k].Y)
		}
	}
	return r
}

// solve is Levenberg-Marquardt with robust weights (Cauchy), so a dot that
// is half hidden behind another screen barely counts.
func (g *Rig) solve(dots []RigDots, rounds, iters int) {
	np := rigCam
	for _, s := range g.Screen {
		if s.OK {
			np += 7
		}
	}
	unit := g.unit() // one "pixel" of a 2000 px wide photo
	// Weak priors keep the camera sane when the dots say little about part of
	// it (one flat screen seen straight on): weight and starting value per
	// camera parameter.
	f0, cx0, cy0 := g.F, g.w/2, g.h/2
	wp := [rigCam]float64{0.3, 2, 2, 2, 60, 60}
	for k := range wp {
		wp[k] *= unit
	}
	prior := func(q *Rig) [rigCam]float64 {
		return [rigCam]float64{math.Log(q.F / f0), q.K[0], q.K[1], q.K[2], (q.CX - cx0) / f0, (q.CY - cy0) / f0}
	}
	scale := 3 * unit
	cost := func(q *Rig, r []float64) float64 {
		var c float64
		for k := 0; k+1 < len(r); k += 2 {
			c += scale * scale * math.Log1p((r[k]*r[k]+r[k+1]*r[k+1])/(scale*scale))
		}
		for k, v := range prior(q) {
			c += wp[k] * wp[k] * v * v
		}
		return c
	}
	cur := *g
	for round := 0; round < rounds; round++ {
		r := cur.residuals(dots)
		c0 := cost(&cur, r)
		lambda := 1e-3
		for it := 0; it < iters; it++ {
			J := make([][]float64, np)
			const e = 1e-6
			var wg sync.WaitGroup
			for p := 0; p < np; p++ {
				wg.Add(1)
				go func() {
					defer wg.Done()
					d := make([]float64, np)
					d[p] = e
					hi := cur.update(d).residuals(dots)
					d[p] = -e
					lo := cur.update(d).residuals(dots)
					col := make([]float64, len(r))
					for k := range col {
						col[k] = (hi[k] - lo[k]) / (2 * e)
					}
					J[p] = col
				}()
			}
			wg.Wait()
			wt := make([]float64, len(r))
			for k := 0; k+1 < len(r); k += 2 {
				v := 1 / (1 + (r[k]*r[k]+r[k+1]*r[k+1])/(scale*scale))
				wt[k], wt[k+1] = v, v
			}
			A := make([][]float64, np)
			for a := range A {
				A[a] = make([]float64, np+1)
				for b := range J {
					for k := range r {
						A[a][b] += wt[k] * J[a][k] * J[b][k]
					}
				}
				for k := range r {
					A[a][np] -= wt[k] * J[a][k] * r[k]
				}
			}
			for k, v := range prior(&cur) {
				A[k][k] += wp[k] * wp[k]
				A[k][np] -= wp[k] * wp[k] * v
			}
			better := false
			for try := 0; try < 8; try++ {
				m := make([][]float64, np)
				for a := range m {
					m[a] = append([]float64(nil), A[a]...)
					m[a][a] *= 1 + lambda
				}
				if gauss(m) != nil {
					lambda *= 10
					continue
				}
				d := make([]float64, np)
				for a := range d {
					d[a] = m[a][np]
				}
				nx := cur.update(d)
				nr := nx.residuals(dots)
				if c := cost(nx, nr); c < c0 {
					better = c0-c > 1e-7*c0
					cur, r, c0 = *nx, nr, c
					lambda = math.Max(lambda/5, 1e-9)
					break
				}
				lambda *= 6
			}
			if !better {
				break
			}
		}
		// Tighten the robust scale to the noise that's actually there.
		var es []float64
		for k := 0; k+1 < len(r); k += 2 {
			es = append(es, math.Hypot(r[k], r[k+1]))
		}
		sort.Float64s(es)
		if len(es) == 0 {
			break
		}
		med := es[len(es)/2]
		scale = math.Max(2.5*med, 0.3*unit)
		var s float64
		n := 0
		for _, v := range es {
			if v < 4*math.Max(med, 0.1*unit) {
				s += v * v
				n++
			}
		}
		cur.RMS = math.Sqrt(s / float64(max(n, 1)))
	}
	*g = cur
}

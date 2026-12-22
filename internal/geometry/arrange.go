package geometry

import "math"

// frameGapMM is the assumed gap between two screens' visible areas: two frames.
const frameGapMM = 14

// Arrange places monitors that have no position yet, from Windows'
// arrangement (x, y in Windows' pixels). Monitors that touch in Windows end
// up beside each other on the desk, each at its true size, lined up on their
// middles as far as Windows has them. placed holds the positions already
// known, by index; those stay as they are.
func Arrange(ds []Display, x, y []int, placed map[int]Placement) []Placement {
	out := make([]Placement, len(ds))
	done := make([]bool, len(ds))
	n := 0
	for i, p := range placed {
		out[i], done[i] = p, true
		n++
	}
	if n == 0 && len(ds) > 0 { // start from the main monitor
		first := 0
		for i := range ds {
			if x[i] == 0 && y[i] == 0 {
				first = i
			}
		}
		out[first], done[first] = Placement{Scale: 1}, true
		n = 1
	}
	for ; n < len(ds); n++ {
		best, at, pos := math.Inf(1), -1, Placement{}
		for i, d := range ds {
			if done[i] {
				continue
			}
			for j, m := range ds {
				if !done[j] {
					continue
				}
				p, s := out[j], out[j].S()
				mw, mh := m.WidthMM*s, m.HeightMM*s
				al, at0, ar, ab := x[j], y[j], x[j]+m.ResW, y[j]+m.ResH
				bl, bt, br, bb := x[i], y[i], x[i]+d.ResW, y[i]+d.ResH
				k := mw / float64(m.ResW)
				// centred on the neighbour, shifted as Windows has it
				cx := p.XMM + mw/2 + float64(bl+br-al-ar)/2*k - d.WidthMM/2
				cy := p.YMM + mh/2 + float64(bt+bb-at0-ab)/2*k - d.HeightMM/2
				alongY, alongX := min(ab, bb)-max(at0, bt), min(ar, br)-max(al, bl)
				for _, c := range []struct {
					gap, along int
					x, y       float64
				}{
					{bl - ar, alongY, p.XMM + mw + frameGapMM, cy},
					{al - br, alongY, p.XMM - d.WidthMM - frameGapMM, cy},
					{bt - ab, alongX, cx, p.YMM + mh + frameGapMM},
					{at0 - bb, alongX, cx, p.YMM - d.HeightMM - frameGapMM},
				} {
					if c.gap < -2 {
						continue
					}
					cost := float64(c.gap)
					if c.along <= 0 {
						cost += 1e6
					} else {
						cost -= float64(c.along) / 1e5
					}
					if cost < best {
						best, at, pos = cost, i, Placement{XMM: math.Round(c.x*10) / 10, YMM: math.Round(c.y*10) / 10, Scale: 1}
					}
				}
			}
		}
		if at < 0 { // mirrored or overlapping: put it to the right of everything
			right := 0.0
			for j := range ds {
				if done[j] {
					right = max(right, out[j].XMM+ds[j].WidthMM*out[j].S())
				} else if at < 0 {
					at = j
				}
			}
			pos = Placement{XMM: right + frameGapMM, Scale: 1}
		}
		out[at], done[at] = pos, true
	}
	return out
}

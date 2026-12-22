package geometry

import (
	"math"
	"testing"
)

func TestPyRoundMatchesPython(t *testing.T) {
	cases := map[float64]int{0.5: 0, 1.5: 2, 2.5: 2, -0.5: 0, 3.4999: 3, 3.5: 4}
	for in, want := range cases {
		if got := pyRound(in); got != want {
			t.Errorf("pyRound(%v) = %d, want %d", in, got, want)
		}
	}
}

func TestPlacementRoundTrip(t *testing.T) {
	ds := []Display{
		{ID: "a", ResW: 2560, ResH: 1600, WidthMM: 344.6, HeightMM: 215.4},
		{ID: "b", ResW: 3440, ResH: 1440, WidthMM: 797.2, HeightMM: 333.7},
	}
	ps := []Placement{{XMM: -10, YMM: 120}, {XMM: 350, YMM: 0}}
	offs, err := OffsetsFromPlacements(ds, ps)
	if err != nil {
		t.Fatal(err)
	}
	if offs[0][0] != 0 || offs[1][1] != 0 {
		t.Fatalf("layout not anchored at 0,0: %v", offs)
	}
	back, err := PlacementsFromOffsets(ds, offs)
	if err != nil {
		t.Fatal(err)
	}
	// back is relative to the new origin (-10, 0)
	if math.Abs(back[1].XMM-360) > 1e-9 || math.Abs(back[0].YMM-120) > 1e-9 {
		t.Fatalf("round trip mismatch: %v", back)
	}
}

func TestDensestDisplayKeepsNativeSize(t *testing.T) {
	ds := []Display{
		{ID: "laptop", ResW: 2560, ResH: 1600, WidthMM: 344.6, HeightMM: 215.4},
		{ID: "dell", ResW: 3440, ResH: 1440, WidthMM: 797.2, HeightMM: 333.7},
	}
	norm, err := NormResolutions(ds)
	if err != nil {
		t.Fatal(err)
	}
	if norm[0] != [2]int{2560, 1600} {
		t.Fatalf("laptop should keep native size, got %v", norm[0])
	}
	// Same physical width on the canvas: dell canvas width / laptop canvas width
	// must equal the ratio of physical widths.
	gotRatio := float64(norm[1][0]) / float64(norm[0][0])
	wantRatio := 797.2 / 344.6
	if math.Abs(gotRatio-wantRatio) > 0.001 {
		t.Fatalf("physical scale not preserved: %v vs %v", gotRatio, wantRatio)
	}
}

// Calibrating again and again from the same spot must leave the anchor where
// it is and at its true size (it used to grow with every photo).
func TestAnchorFrameDoesNotGrow(t *testing.T) {
	solved := []float64{-4, -9, 803, -7, 801, 338, -3, 341} // the anchor's shape, around its 797 x 334 rectangle
	cur := Placement{XMM: -22, YMM: -31, Scale: 1.19}
	for n := 0; n < 6; n++ {
		x, y, s := AnchorFrame(cur, solved)
		q := make([]float64, 8)
		for i := 0; i < 8; i += 2 {
			q[i], q[i+1] = x+s*solved[i], y+s*solved[i+1]
		}
		bx, by, bw, bh := QuadBox(q)
		next := Placement{XMM: bx, YMM: by, Scale: math.Max(bw/797, bh/334), Quad: q}
		if n > 0 {
			ox, oy, ow, oh := QuadBox(cur.Quad)
			if math.Abs(ox+ow/2-bx-bw/2) > 1e-9 || math.Abs(oy+oh/2-by-bh/2) > 1e-9 {
				t.Fatalf("round %d: the anchor moved", n)
			}
			if next.Scale > 1.06 {
				t.Fatalf("round %d: the anchor is ×%.3f", n, next.Scale)
			}
		}
		cur = next
	}
}

// Rebase must move the rectangle, its shape and its centre together.
func TestRebase(t *testing.T) {
	d := Display{WidthMM: 100, HeightMM: 50}
	p := Placement{XMM: 10, YMM: 20, Scale: 2, Quad: []float64{10, 20, 210, 20, 210, 120, 10, 120}}
	q := p.Rebase(0.5, 0, 0, 5, 5)
	if q.XMM != 10 || q.YMM != 15 || q.S() != 1 || q.Quad[2] != 110 || p.Quad[2] != 210 {
		t.Fatalf("%+v (from %+v)", q, p)
	}
	if x, y := q.Centre(d); x != 60 || y != 40 {
		t.Fatalf("centre %v, %v", x, y)
	}
}

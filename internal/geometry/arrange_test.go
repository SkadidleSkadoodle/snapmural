package geometry

import "testing"

func TestArrange(t *testing.T) {
	lap := Display{ResW: 2560, ResH: 1600, WidthMM: 345, HeightMM: 215}
	wide := Display{ResW: 3440, ResH: 1440, WidthMM: 797, HeightMM: 334}
	ds := []Display{lap, wide, wide}
	ps := Arrange(ds, []int{-2560, 0, 388}, []int{0, 0, -1440}, nil)
	if ps[1].XMM != 0 || ps[1].YMM != 0 {
		t.Fatalf("the main monitor starts at 0,0: %+v", ps[1])
	}
	if ps[0].XMM != -345-frameGapMM || ps[2].YMM != -334-frameGapMM {
		t.Errorf("neighbours don't touch: %+v", ps)
	}
	if ps[2].XMM < 80 || ps[2].XMM > 100 { // 388 px at 0.2317 mm
		t.Errorf("the upper one's shift is lost: %+v", ps[2])
	}
	// one known, moved and bigger than life: it stays, the rest join it
	ps = Arrange(ds[:2], []int{-2560, 0}, []int{0, 0}, map[int]Placement{1: {XMM: 500, YMM: 50, Scale: 1.2}})
	if ps[1].XMM != 500 || ps[0].XMM != 500-345-frameGapMM {
		t.Errorf("with a known neighbour: %+v", ps)
	}
	// alone, mirrored, and none
	if p := Arrange(ds[:1], []int{0}, []int{0}, nil); p[0].XMM != 0 {
		t.Errorf("alone: %+v", p)
	}
	if p := Arrange(ds[1:], []int{0, 0}, []int{0, 0}, nil); p[0].XMM == p[1].XMM {
		t.Errorf("mirrored monitors on top of each other: %+v", p)
	}
	Arrange(nil, nil, nil, nil)
}

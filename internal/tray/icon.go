package tray

import (
	"image"
	"image/color"
	"math"
)

// Icon is Snapmural's tray icon.
func Icon() image.Image { return IconSize(32) }

// IconSize draws Snapmural's icon at n x n pixels: three screens arranged
// like a desk, with one gradient spanning them.
func IconSize(n int) image.Image {
	type box struct{ x0, y0, x1, y1 float64 } // in 32nds of the icon, edges of the lit part
	screens := []box{{9, 3, 30.4, 14.2}, {9, 17, 30.4, 28.6}, {1.6, 18.6, 7.2, 27.4}}
	frame := 1.1
	if n >= 48 {
		frame = 0.8
	}
	const ss = 4
	img := image.NewNRGBA(image.Rect(0, 0, n, n))
	// how far a point is outside a rounded box (negative inside)
	dist := func(b box, r, x, y float64) float64 {
		dx := math.Max(b.x0+r-x, x-(b.x1-r))
		dy := math.Max(b.y0+r-y, y-(b.y1-r))
		return math.Hypot(math.Max(dx, 0), math.Max(dy, 0)) + math.Min(math.Max(dx, dy), 0) - r
	}
	for py := 0; py < n; py++ {
		for px := 0; px < n; px++ {
			var r, g, b, a float64
			for k := 0; k < ss*ss; k++ {
				x := (float64(px) + (float64(k%ss)+0.5)/ss) * 32 / float64(n)
				y := (float64(py) + (float64(k/ss)+0.5)/ss) * 32 / float64(n)
				for _, s := range screens {
					d := dist(s, 1, x, y)
					if d > frame {
						continue
					}
					a++
					if d > 0 {
						r, g, b = r+235, g+238, b+245
						break
					}
					t := (x + y) / 64 // violet at the top left to amber at the bottom right
					r, g, b = r+90+160*t, g+80+90*t, b+220-170*t
					break
				}
			}
			if a > 0 {
				img.SetNRGBA(px, py, color.NRGBA{uint8(r / a), uint8(g / a), uint8(b / a), uint8(255 * a / (ss * ss))})
			}
		}
	}
	return img
}

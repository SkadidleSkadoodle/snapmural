//go:build windows

package win

import (
	"os"
	"runtime"
	"testing"
	"time"
)

// A busy loop on one core must read as about one core's share of the PC.
func TestMeter(t *testing.T) {
	var m Meter
	me := Tree(uint32(os.Getpid()))
	if len(me) == 0 || me[0] != uint32(os.Getpid()) {
		t.Fatalf("Tree = %v", me)
	}
	m.Read(me)
	for end := time.Now().Add(700 * time.Millisecond); time.Now().Before(end); {
	}
	u := m.Read(me, nil)
	one := 100 / float64(runtime.NumCPU())
	t.Logf("%+v, one core is %.1f%%", u, one)
	if u[0].CPU < one*0.4 || u[0].CPU > one*2.5 {
		t.Errorf("CPU %.2f%%, want about %.2f%%", u[0].CPU, one)
	}
	if u[0].RAM < 1<<20 || u[0].RAM > 1<<30 {
		t.Errorf("RAM %d", u[0].RAM)
	}
	if u[1] != (Usage{GPU: u[1].GPU}) {
		t.Errorf("no processes use %+v", u[1])
	}
}

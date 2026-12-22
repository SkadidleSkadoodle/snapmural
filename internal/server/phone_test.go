//go:build windows

package server

import (
	"net/http/httptest"
	"testing"
	"time"
)

// The phone link must only answer its own random address, from devices on
// private networks.
func TestPhoneLinkIsPrivate(t *testing.T) {
	s := &Server{events: newBroker()}
	l := &phoneLink{token: "0123456789abcdef0123456789abcdef", timer: time.NewTimer(time.Hour)}
	h := s.phoneHandler(l)
	for _, c := range []struct {
		method, path, from string
		want               int
	}{
		{"GET", "/" + l.token, "192.168.1.20:5000", 200},
		{"GET", "/" + l.token + "/", "100.101.2.3:5000", 200},
		{"GET", "/" + l.token, "8.8.8.8:5000", 404},
		{"GET", "/", "192.168.1.20:5000", 404},
		{"GET", "/0123456789abcdef0123456789abcdee", "192.168.1.20:5000", 404},
		{"GET", "/api/status", "192.168.1.20:5000", 404},
		{"GET", "/" + l.token + "/api/status", "192.168.1.20:5000", 404},
		{"POST", "/wrong/dots", "192.168.1.20:5000", 404},
	} {
		r := httptest.NewRequest(c.method, c.path, nil)
		r.RemoteAddr = c.from
		w := httptest.NewRecorder()
		h.ServeHTTP(w, r)
		if w.Code != c.want {
			t.Errorf("%s %s from %s: %d, want %d", c.method, c.path, c.from, w.Code, c.want)
		}
	}
}

func TestFirewallRule(t *testing.T) {
	exe := `C:\Apps\snapmural-daemon.exe`
	for rule, want := range map[string]string{
		`v2.33|Action=Allow|Active=TRUE|Dir=In|Protocol=6|App=c:\apps\Snapmural-daemon.exe|Name=x|`: "allow",
		`v2.33|Action=Block|Active=TRUE|Dir=In|Protocol=6|App=C:\Apps\snapmural-daemon.exe|`:        "block",
		`v2.33|Action=Block|Active=FALSE|Dir=In|App=C:\Apps\snapmural-daemon.exe|`:                  "",
		`v2.33|Action=Allow|Active=TRUE|Dir=Out|App=C:\Apps\snapmural-daemon.exe|`:                  "",
		`v2.33|Action=Allow|Active=TRUE|Dir=In|App=C:\Apps\other.exe|`:                              "",
	} {
		if got := ruleFor(rule, exe); got != want {
			t.Errorf("%s: %q, want %q", rule, got, want)
		}
	}
}

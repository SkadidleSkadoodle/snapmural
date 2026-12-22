//go:build windows

package server

import (
	"context"
	"crypto/rand"
	"crypto/subtle"
	_ "embed"
	"encoding/hex"
	"errors"
	"fmt"
	"io"
	"net"
	"net/http"
	"net/netip"
	"os"
	"strings"
	"sync"
	"time"

	"golang.org/x/sys/windows/registry"
	"rsc.io/qr"

	"github.com/SkadidleSkadoodle/snapmural/internal/app"
	"github.com/SkadidleSkadoodle/snapmural/internal/paths"
)

// The phone link lets a phone on the same network take the calibration
// photo and send it straight here: the editor shows a QR code, the phone's
// page puts the dots on the screens and uploads the photo. It is a separate
// server from the app's (which stays on localhost) and can do nothing else.
// It only runs from the moment the person asks for it until the result is
// applied or dismissed, or it has been idle for 15 minutes, behind a random
// address, and only answers devices on private networks.

const (
	phonePort   = paths.DefaultPort + 1 // a new-user test borrows it: the firewall already knows this one
	phoneIdle   = 15 * time.Minute
	maxPhotoLen = 64 << 20
)

//go:embed phone.html
var phoneHTML []byte

type phoneAddr struct {
	Label string `json:"label"` // "Wi-Fi", "Tailscale"
	URL   string `json:"url"`
}

type phoneLink struct {
	srv   *http.Server
	token string
	addrs []phoneAddr
	timer *time.Timer
	busy  sync.Mutex // one photo at a time
	seen  bool       // a phone opened the page (under Server.mu)
}

// photoStatus is the photo calibration's state for /api/status.
func (s *Server) photoStatus() map[string]any {
	s.mu.Lock()
	defer s.mu.Unlock()
	m := map[string]any{"reading": s.photo.reading, "error": s.photo.err}
	if l := s.photo.phone; l != nil {
		m["phone"] = map[string]any{"addrs": l.addrs, "seen": l.seen}
	}
	return m
}

// photoPhone starts or stops the phone link.
func (s *Server) photoPhone(w http.ResponseWriter, r *http.Request) {
	var req struct {
		Stop  bool `json:"stop"`
		Local bool `json:"local"` // this computer only, to try the page out
	}
	if err := readJSON(r, &req); err != nil {
		writeJSON(w, nil, err)
		return
	}
	if req.Stop {
		s.stopPhone()
		writeJSON(w, map[string]any{"stopped": true}, nil)
		return
	}
	s.setPhotoError(nil)
	l, err := s.startPhone(req.Local)
	if err != nil {
		writeJSON(w, nil, err)
		return
	}
	exe, _ := os.Executable()
	writeJSON(w, map[string]any{"addrs": l.addrs, "firewall": firewallRule(exe)}, nil)
}

// photoPhoneQR is the QR code of address n.
func (s *Server) photoPhoneQR(w http.ResponseWriter, r *http.Request) {
	s.mu.Lock()
	l := s.photo.phone
	s.mu.Unlock()
	n := 0
	fmt.Sscan(r.URL.Query().Get("n"), &n)
	if l == nil || n < 0 || n >= len(l.addrs) {
		http.NotFound(w, r)
		return
	}
	c, err := qr.Encode(l.addrs[n].URL, qr.M)
	if err != nil {
		http.Error(w, err.Error(), http.StatusInternalServerError)
		return
	}
	w.Header().Set("Content-Type", "image/png")
	w.Header().Set("Cache-Control", "no-store")
	w.Write(c.PNG())
}

func (s *Server) startPhone(local bool) (*phoneLink, error) {
	s.mu.Lock()
	l := s.photo.phone
	s.mu.Unlock()
	if l != nil {
		l.timer.Reset(phoneIdle)
		return l, nil
	}
	ips, host := lanAddrs(), ""
	if local {
		ips, host = []phoneAddr{{"This computer", "127.0.0.1"}}, "127.0.0.1"
	}
	if len(ips) == 0 {
		return nil, errors.New("this computer isn't on a network the phone could reach")
	}
	b := make([]byte, 16)
	if _, err := rand.Read(b); err != nil {
		return nil, err
	}
	l = &phoneLink{token: hex.EncodeToString(b)}
	ln, err := net.Listen("tcp4", fmt.Sprintf("%s:%d", host, phonePort))
	if err != nil {
		if ln, err = net.Listen("tcp4", host+":0"); err != nil {
			return nil, fmt.Errorf("can't open the phone link: %w", err)
		}
	}
	port := ln.Addr().(*net.TCPAddr).Port
	for _, a := range ips {
		l.addrs = append(l.addrs, phoneAddr{a.Label, fmt.Sprintf("http://%s:%d/%s", a.URL, port, l.token)})
	}
	l.srv = &http.Server{Handler: s.phoneHandler(l), ReadHeaderTimeout: 10 * time.Second, ReadTimeout: 3 * time.Minute}
	l.timer = time.AfterFunc(phoneIdle, s.stopPhone)
	s.mu.Lock()
	if other := s.photo.phone; other != nil { // two clicks at once
		s.mu.Unlock()
		l.timer.Stop()
		ln.Close()
		return other, nil
	}
	s.photo.phone = l
	s.mu.Unlock()
	go l.srv.Serve(ln)
	s.log.Printf("photo: phone link open on port %d", port)
	return l, nil
}

// stopPhone closes the phone link; a reply on its way still gets there.
func (s *Server) stopPhone() {
	s.mu.Lock()
	l := s.photo.phone
	s.photo.phone = nil
	s.mu.Unlock()
	if l == nil {
		return
	}
	l.timer.Stop()
	go func() {
		ctx, cancel := context.WithTimeout(context.Background(), 5*time.Second)
		defer cancel()
		if l.srv.Shutdown(ctx) != nil {
			l.srv.Close()
		}
	}()
	s.log.Print("photo: phone link closed")
	s.events.publish("photo")
}

// localPeer reports whether a remote address is on a private network
// (home or office LAN, Tailscale) or this computer.
func localPeer(remote string) bool {
	ap, err := netip.ParseAddrPort(remote)
	if err != nil {
		return false
	}
	ip := ap.Addr().Unmap()
	return ip.IsLoopback() || ip.IsPrivate() || ip.IsLinkLocalUnicast() || tailnet.Contains(ip)
}

var tailnet = netip.MustParsePrefix("100.64.0.0/10")

func (s *Server) phoneHandler(l *phoneLink) http.Handler {
	return http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		token, rest, _ := strings.Cut(strings.TrimPrefix(r.URL.Path, "/"), "/")
		if !localPeer(r.RemoteAddr) || subtle.ConstantTimeCompare([]byte(token), []byte(l.token)) != 1 {
			http.NotFound(w, r)
			return
		}
		l.timer.Reset(phoneIdle)
		w.Header().Set("Cache-Control", "no-store")
		w.Header().Set("Referrer-Policy", "no-referrer")
		switch r.Method + " " + rest {
		case "GET ":
			w.Header().Set("Content-Type", "text/html; charset=utf-8")
			w.Header().Set("Content-Security-Policy", "default-src 'none'; style-src 'unsafe-inline'; script-src 'unsafe-inline'; img-src data: blob:; connect-src 'self'")
			w.Write(phoneHTML)
		case "POST dots":
			s.mu.Lock()
			l.seen = true
			s.mu.Unlock()
			err := s.showDots()
			writeJSON(w, map[string]any{"showing": err == nil}, err)
		case "POST photo":
			if !l.busy.TryLock() {
				writeJSON(w, nil, errors.New("still working on the last photo"))
				return
			}
			defer l.busy.Unlock()
			data, err := io.ReadAll(http.MaxBytesReader(w, r.Body, maxPhotoLen))
			if err != nil {
				writeJSON(w, nil, errors.New("the photo didn't arrive completely, try again"))
				return
			}
			path, err := app.SaveInboxPhoto(data, ".jpg")
			if err != nil {
				writeJSON(w, nil, err)
				return
			}
			p, err := s.readPhoto(path, "pattern", "")
			if err != nil {
				writeJSON(w, nil, err)
				return
			}
			type screen struct {
				Name  string `json:"name"`
				Found bool   `json:"found"`
			}
			var sc []screen
			for _, m := range p.Monitors {
				sc = append(sc, screen{m.Name, m.Found})
			}
			writeJSON(w, map[string]any{"screens": sc, "overlay": p.Overlay}, nil)
		default:
			http.NotFound(w, r)
		}
	})
}

// lanAddrs are this computer's addresses a phone could reach, the one the
// internet goes through first. URL holds the bare address.
func lanAddrs() []phoneAddr {
	main := ""
	// Connecting a UDP socket sends nothing; it only picks the route.
	if c, err := net.Dial("udp4", "192.0.2.1:9"); err == nil {
		main = c.LocalAddr().(*net.UDPAddr).IP.String()
		c.Close()
	}
	var first, rest []phoneAddr
	ifs, _ := net.Interfaces()
	for _, i := range ifs {
		if i.Flags&net.FlagUp == 0 || i.Flags&net.FlagLoopback != 0 {
			continue
		}
		as, _ := i.Addrs()
		for _, a := range as {
			n, ok := a.(*net.IPNet)
			if !ok || n.IP.To4() == nil {
				continue
			}
			ip, _ := netip.AddrFromSlice(n.IP.To4())
			switch {
			case tailnet.Contains(ip):
				rest = append(rest, phoneAddr{"Tailscale", ip.String()})
			case ip.String() == main && ip.IsPrivate():
				first = append(first, phoneAddr{"Same Wi-Fi", ip.String()})
			}
		}
	}
	return append(first, rest...)
}

// firewallRule is what Windows Firewall does with incoming connections to
// the exe: "allow", "block", or "" when it hasn't been asked yet.
func firewallRule(exe string) string {
	k, err := registry.OpenKey(registry.LOCAL_MACHINE, `SYSTEM\CurrentControlSet\Services\SharedAccess\Parameters\FirewallPolicy\FirewallRules`, registry.QUERY_VALUE)
	if err != nil {
		return ""
	}
	defer k.Close()
	names, _ := k.ReadValueNames(-1)
	out := ""
	for _, n := range names {
		v, _, err := k.GetStringValue(n)
		if err != nil {
			continue
		}
		switch ruleFor(v, exe) {
		case "block":
			return "block" // block rules win
		case "allow":
			out = "allow"
		}
	}
	return out
}

// ruleFor reads one firewall rule ("v2.33|Action=Allow|Active=TRUE|Dir=In|...")
// and returns its action if it is about exe.
func ruleFor(rule, exe string) string {
	f := map[string]string{}
	for _, p := range strings.Split(rule, "|") {
		if k, v, ok := strings.Cut(p, "="); ok {
			f[k] = v
		}
	}
	if !strings.EqualFold(f["App"], exe) || f["Dir"] != "In" || f["Active"] != "TRUE" {
		return ""
	}
	return strings.ToLower(f["Action"])
}

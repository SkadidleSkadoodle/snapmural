//go:build windows

// Command snapmural-app is Snapmural's window: the same pages the background
// app serves to a browser, in a window of their own with an icon in the
// taskbar and the Start menu. Built with -H windowsgui, so no console shows.
package main

import (
	"encoding/json"
	"flag"
	"net/http"
	"os"
	"os/exec"
	"path/filepath"
	"strings"
	"syscall"
	"time"
	"unsafe"

	"github.com/jchv/go-webview2/pkg/edge"
	"github.com/jchv/go-webview2/webviewloader"
	"golang.org/x/sys/windows"

	"github.com/SkadidleSkadoodle/snapmural/internal/install"
	"github.com/SkadidleSkadoodle/snapmural/internal/launch"
	"github.com/SkadidleSkadoodle/snapmural/internal/paths"
	"github.com/SkadidleSkadoodle/snapmural/internal/win"
)

var (
	user32 = windows.NewLazySystemDLL("user32.dll")
	dwmapi = windows.NewLazySystemDLL("dwmapi.dll")
	k32    = windows.NewLazySystemDLL("kernel32.dll")
	gdi32  = windows.NewLazySystemDLL("gdi32.dll")

	pRegisterClassExW     = user32.NewProc("RegisterClassExW")
	pCreateWindowExW      = user32.NewProc("CreateWindowExW")
	pDefWindowProcW       = user32.NewProc("DefWindowProcW")
	pDestroyWindow        = user32.NewProc("DestroyWindow")
	pFindWindowW          = user32.NewProc("FindWindowW")
	pGetMessageW          = user32.NewProc("GetMessageW")
	pTranslateMessage     = user32.NewProc("TranslateMessage")
	pDispatchMessageW     = user32.NewProc("DispatchMessageW")
	pPostQuitMessage      = user32.NewProc("PostQuitMessage")
	pPostMessageW         = user32.NewProc("PostMessageW")
	pSendMessageW         = user32.NewProc("SendMessageW")
	pShowWindow           = user32.NewProc("ShowWindow")
	pSetForegroundWindow  = user32.NewProc("SetForegroundWindow")
	pIsIconic             = user32.NewProc("IsIconic")
	pLoadImageW           = user32.NewProc("LoadImageW")
	pLoadCursorW          = user32.NewProc("LoadCursorW")
	pGetWindowPlacement   = user32.NewProc("GetWindowPlacement")
	pSetWindowPlacement   = user32.NewProc("SetWindowPlacement")
	pSystemParametersInfo = user32.NewProc("SystemParametersInfoW")
	pGetDpiForSystem      = user32.NewProc("GetDpiForSystem")
	pSetWindowPos         = user32.NewProc("SetWindowPos")
	pAllowSetForeground   = user32.NewProc("AllowSetForegroundWindow")
	pDwmSetAttribute      = dwmapi.NewProc("DwmSetWindowAttribute")
	pGetModuleHandleW     = k32.NewProc("GetModuleHandleW")
	pCreateSolidBrush     = gdi32.NewProc("CreateSolidBrush")
)

const (
	wmDestroy, wmMove, wmSize, wmSetFocus, wmClose = 0x2, 0x3, 0x5, 0x7, 0x10
	wmCopyData, wmGetMinMax, wmDpiChanged, wmApp   = 0x4A, 0x24, 0x2E0, 0x8000
	wsOverlappedWindow                             = 0x00CF0000
	background                                     = 0x171210 // BGR of the page's background, so nothing flashes white
)

type rect struct{ L, T, R, B int32 }

type app struct {
	wnd     uintptr
	view    *edge.Chromium
	url     string
	closing time.Time // when closing was first asked
	sure    bool      // the page agreed to close
	do      chan func()
}

var the *app

func str(s string) uintptr { p, _ := windows.UTF16PtrFromString(s); return uintptr(unsafe.Pointer(p)) }

func main() {
	url := flag.String("url", "http://"+paths.Addr()+"/", "page to show")
	uninstall := flag.Bool("uninstall", false, "remove Snapmural, after asking")
	flag.Parse()
	done, _ := win.Init()
	defer done()
	if *uninstall {
		install.UninstallDialog()
		return
	}
	class := launch.WindowClass(paths.Port())
	if w, _, _ := pFindWindowW.Call(str(class), 0); w != 0 { // already open: show that one
		var pid uint32
		windows.GetWindowThreadProcessId(windows.HWND(w), &pid)
		pAllowSetForeground.Call(uintptr(pid))
		target := ""
		if strings.Contains(*url, "?") {
			target = *url
		}
		b := append([]byte(target), 0)
		cd := struct {
			Data uintptr
			Len  uint32
			P    uintptr
		}{1, uint32(len(b)), uintptr(unsafe.Pointer(&b[0]))}
		pSendMessageW.Call(w, wmCopyData, 0, uintptr(unsafe.Pointer(&cd)))
		return
	}
	if v, err := webviewloader.GetInstalledVersion(); err != nil || v == "" { // an old Windows 10 without WebView2
		if start() == nil {
			install.Open(*url)
		}
		return
	}
	a := &app{url: *url, do: make(chan func(), 16)}
	the = a
	a.create(class)
	root, err := paths.Root()
	if err != nil {
		install.ErrorBox("Snapmural can't use its data folder", err.Error())
		return
	}
	a.view = edge.NewChromium()
	a.view.DataPath = filepath.Join(root, "webview-app")
	a.view.MessageCallback = a.message
	os.Setenv("WEBVIEW2_DEFAULT_BACKGROUND_COLOR", "FF101217")
	const args = "WEBVIEW2_ADDITIONAL_BROWSER_ARGUMENTS"
	os.Setenv(args, strings.TrimSpace(os.Getenv(args)+" --force-webrtc-ip-handling-policy=disable_non_proxied_udp")) // imported scenes stay offline
	if !a.view.Embed(a.wnd) {
		install.Open(*url)
		return
	}
	if s, err := a.view.GetSettings(); err == nil {
		s.PutIsStatusBarEnabled(false)
		s.PutIsZoomControlEnabled(true)
	}
	a.view.Init("window.snapmuralApp = true;")
	a.view.Resize()
	go a.connect()
	var msg [48]byte
	for {
		r, _, _ := pGetMessageW.Call(uintptr(unsafe.Pointer(&msg[0])), 0, 0, 0)
		if r == 0 || int32(r) == -1 {
			return
		}
		pTranslateMessage.Call(uintptr(unsafe.Pointer(&msg[0])))
		pDispatchMessageW.Call(uintptr(unsafe.Pointer(&msg[0])))
	}
}

// ui runs f on the window's thread.
func (a *app) ui(f func()) {
	a.do <- f
	pPostMessageW.Call(a.wnd, wmApp, 0, 0)
}

func up() bool {
	c := http.Client{Timeout: 3 * time.Second}
	r, err := c.Get("http://" + paths.Addr() + "/api/status")
	if err != nil {
		return false
	}
	r.Body.Close()
	return r.StatusCode == http.StatusOK
}

// start starts the background app (next to this exe) if it isn't running.
func start() error {
	if up() {
		return nil
	}
	exe, err := os.Executable()
	if err != nil {
		return err
	}
	cmd := exec.Command(filepath.Join(filepath.Dir(exe), "snapmural.exe"), "start")
	cmd.SysProcAttr = &syscall.SysProcAttr{HideWindow: true}
	return cmd.Run()
}

const waiting = `<!doctype html><meta charset="utf-8"><style>body{margin:0;height:100vh;display:grid;place-content:center;gap:12px;text-align:center;background:#101217;color:#e8eaf0;font:15px "Segoe UI",sans-serif}p{margin:0;color:#9aa3b5}</style>`

// connect shows the page once the background app answers.
func (a *app) connect() {
	if !up() {
		a.ui(func() { a.view.NavigateToString(waiting + `<b>Starting Snapmural…</b>`) })
		if err := start(); err != nil {
			a.ui(func() {
				a.view.NavigateToString(waiting + `<b>Snapmural didn't start</b><p>Close this window and open Snapmural again. If it keeps happening, restart Windows.</p>`)
			})
			return
		}
	}
	a.ui(func() { a.view.Navigate(a.url); a.view.Focus() })
	if paths.Trial() { // the test's window goes away with the test
		for miss := 0; miss < 5; {
			time.Sleep(2 * time.Second)
			if up() {
				miss = 0
			} else {
				miss++
			}
		}
		a.ui(func() { a.sure = true; pDestroyWindow.Call(a.wnd) })
	}
}

// message handles what the page asks of the window.
func (a *app) message(m string) {
	var d struct {
		Open  string `json:"open"`  // a link for the user's browser
		Close bool   `json:"close"` // yes, close
		Stay  bool   `json:"stay"`  // no, keep the window open
	}
	if json.Unmarshal([]byte(m), &d) != nil {
		return
	}
	switch {
	case strings.HasPrefix(d.Open, "https://"):
		install.Open(d.Open)
	case d.Close:
		a.sure = true
		pDestroyWindow.Call(a.wnd)
	case d.Stay:
		a.closing = time.Time{}
	}
}

func (a *app) create(class string) {
	inst, _, _ := pGetModuleHandleW.Call(0)
	big, _, _ := pLoadImageW.Call(inst, str("APP"), 1, 0, 0, 0x40) // LR_DEFAULTSIZE
	small, _, _ := pLoadImageW.Call(inst, str("APP"), 1, 16, 16, 0)
	cur, _, _ := pLoadCursorW.Call(0, 32512)
	bg, _, _ := pCreateSolidBrush.Call(background)
	cn, _ := windows.UTF16PtrFromString(class)
	wc := struct {
		Size, Style                uint32
		WndProc                    uintptr
		ClsExtra, WndExtra         int32
		Instance, Icon, Cursor, Bg uintptr
		MenuName, ClassName        *uint16
		IconSm                     uintptr
	}{WndProc: windows.NewCallback(wndProc), Instance: inst, Icon: big, Cursor: cur, Bg: bg, ClassName: cn, IconSm: small}
	wc.Size = uint32(unsafe.Sizeof(wc))
	pRegisterClassExW.Call(uintptr(unsafe.Pointer(&wc)))
	dpi, _, _ := pGetDpiForSystem.Call()
	var work rect
	pSystemParametersInfo.Call(0x30, 0, uintptr(unsafe.Pointer(&work)), 0) // SPI_GETWORKAREA
	w := min(int32(1360*dpi/96), (work.R-work.L)*94/100)
	h := min(int32(880*dpi/96), (work.B-work.T)*94/100)
	title := "Snapmural"
	if paths.Trial() {
		title = "Snapmural (new-user test)"
	}
	a.wnd, _, _ = pCreateWindowExW.Call(0, str(class), str(title), wsOverlappedWindow,
		uintptr(work.L+(work.R-work.L-w)/2), uintptr(work.T+(work.B-work.T-h)/2), uintptr(w), uintptr(h), 0, 0, inst, 0)
	dark := int32(1)
	pDwmSetAttribute.Call(a.wnd, 20, uintptr(unsafe.Pointer(&dark)), 4) // DWMWA_USE_IMMERSIVE_DARK_MODE
	if !a.loadPlace() {
		pShowWindow.Call(a.wnd, 1)
	}
	pSetForegroundWindow.Call(a.wnd)
}

// ---- where the window was ------------------------------------------------------------

type placement struct {
	Length, Flags, Show uint32
	Min, Max            [2]int32
	Normal              rect
}

func placeFile() string {
	root, err := paths.Root()
	if err != nil {
		return ""
	}
	return filepath.Join(root, "window.json")
}

func (a *app) savePlace() {
	var p placement
	p.Length = uint32(unsafe.Sizeof(p))
	if r, _, _ := pGetWindowPlacement.Call(a.wnd, uintptr(unsafe.Pointer(&p))); r != 0 {
		b, _ := json.Marshal(p)
		os.WriteFile(placeFile(), b, 0o644)
	}
}

// loadPlace shows the window where it was last. Windows itself keeps it on
// a monitor that is still there.
func (a *app) loadPlace() bool {
	b, err := os.ReadFile(placeFile())
	var p placement
	if err != nil || json.Unmarshal(b, &p) != nil || p.Normal.R-p.Normal.L < 400 || p.Normal.B-p.Normal.T < 300 {
		return false
	}
	p.Length = uint32(unsafe.Sizeof(p))
	if p.Show != 3 { // maximised stays maximised, anything else opens normally
		p.Show = 1
	}
	r, _, _ := pSetWindowPlacement.Call(a.wnd, uintptr(unsafe.Pointer(&p)))
	return r != 0
}

func (a *app) front() {
	if ic, _, _ := pIsIconic.Call(a.wnd); ic != 0 {
		pShowWindow.Call(a.wnd, 9)
	}
	pSetForegroundWindow.Call(a.wnd)
}

func wndProc(w, msg, wp, lp uintptr) uintptr {
	a := the
	ready := a != nil && a.view != nil && a.view.GetController() != nil
	switch msg {
	case wmApp:
		for {
			select {
			case f := <-a.do:
				f()
				continue
			default:
			}
			return 0
		}
	case wmSize:
		if ready {
			a.view.Resize()
			a.view.GetController().PutIsVisible(wp != 1) // minimised: the page rests
		}
	case wmMove:
		if ready {
			a.view.NotifyParentWindowPositionChanged()
		}
	case wmSetFocus:
		if ready {
			a.view.Focus()
		}
	case wmDpiChanged:
		r := *(*rect)(ptr(lp))
		pSetWindowPos.Call(w, 0, uintptr(r.L), uintptr(r.T), uintptr(r.R-r.L), uintptr(r.B-r.T), 0x14)
		return 0
	case wmGetMinMax:
		dpi, _, _ := pGetDpiForSystem.Call()
		mm := (*[10]int32)(ptr(lp))
		mm[6], mm[7] = int32(760*dpi/96), int32(520*dpi/96)
		return 0
	case wmCopyData:
		cd := (*struct {
			Data uintptr
			Len  uint32
			P    uintptr
		})(ptr(lp))
		if cd.Data == 1 && cd.Len > 0 && cd.Len < 2048 {
			u := strings.TrimRight(string(unsafe.Slice((*byte)(ptr(cd.P)), cd.Len)), "\x00")
			if ready && strings.HasPrefix(u, "http://"+paths.Addr()+"/") {
				a.view.Navigate(u)
			}
		}
		a.front()
		return 1
	case launch.CloseNow:
		pDestroyWindow.Call(w)
		return 0
	case wmClose:
		// The page may hold unsaved changes: it answers with close or stay.
		// A page that doesn't answer can't keep the window open.
		if ready && !a.sure && (a.closing.IsZero() || time.Since(a.closing) < time.Second) {
			a.closing = time.Now()
			a.view.Eval(`(window.appClosing || (() => chrome.webview.postMessage('{"close":true}')))()`)
			return 0
		}
		pDestroyWindow.Call(w)
		return 0
	case wmDestroy:
		a.savePlace()
		pPostQuitMessage.Call(0)
		return 0
	}
	r, _, _ := pDefWindowProcW.Call(w, msg, wp, lp)
	return r
}

// ptr reads an address Windows passed in a message.
func ptr(p uintptr) unsafe.Pointer { return *(*unsafe.Pointer)(unsafe.Pointer(&p)) }

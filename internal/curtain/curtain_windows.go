//go:build windows

// Package curtain covers the monitors with full-screen pictures that stay in
// front of everything: the dots for a photo calibration and the test pattern
// that checks its result. Unlike a wallpaper they aren't hidden by open
// windows, and what is on the desktop (a still or a live wallpaper) isn't
// touched. A click or Esc closes them.
package curtain

import (
	"errors"
	"fmt"
	"image"
	"runtime"
	"sync"
	"syscall"
	"time"
	"unsafe"

	"golang.org/x/sys/windows"
)

var (
	user32   = windows.NewLazySystemDLL("user32.dll")
	gdi32    = windows.NewLazySystemDLL("gdi32.dll")
	kernel32 = windows.NewLazySystemDLL("kernel32.dll")

	pRegisterClassExW   = user32.NewProc("RegisterClassExW")
	pCreateWindowExW    = user32.NewProc("CreateWindowExW")
	pDefWindowProcW     = user32.NewProc("DefWindowProcW")
	pGetMessageW        = user32.NewProc("GetMessageW")
	pDispatchMessageW   = user32.NewProc("DispatchMessageW")
	pPostThreadMessageW = user32.NewProc("PostThreadMessageW")
	pPeekMessageW       = user32.NewProc("PeekMessageW")
	pDestroyWindow      = user32.NewProc("DestroyWindow")
	pShowWindow         = user32.NewProc("ShowWindow")
	pUpdateWindow       = user32.NewProc("UpdateWindow")
	pInvalidateRect     = user32.NewProc("InvalidateRect")
	pBeginPaint         = user32.NewProc("BeginPaint")
	pEndPaint           = user32.NewProc("EndPaint")
	pSetCursor          = user32.NewProc("SetCursor")
	pRegisterHotKey     = user32.NewProc("RegisterHotKey")
	pUnregisterHotKey   = user32.NewProc("UnregisterHotKey")
	pSetDIBitsToDevice  = gdi32.NewProc("SetDIBitsToDevice")
	pGetModuleHandleW   = kernel32.NewProc("GetModuleHandleW")
)

const (
	wmPaint      = 0x000F
	wmClose      = 0x0010
	wmEraseBkgnd = 0x0014
	wmSetCursor  = 0x0020
	wmLButtonUp  = 0x0202
	wmRButtonUp  = 0x0205
	wmHotkey     = 0x0312
	wmApp        = 0x8000
	wmStop       = wmApp + 1
	wmRepaint    = wmApp + 2

	wsPopup        = 0x80000000
	wsExTopmost    = 0x00000008
	wsExToolWindow = 0x00000080 // not in the taskbar or Alt+Tab
	wsExNoActivate = 0x08000000
	swShowNA       = 8
	vkEscape       = 0x1B
)

// Picture fills one monitor. X and Y are where Windows puts the monitor.
type Picture struct {
	X, Y  int
	Image *image.RGBA // the monitor's resolution
}

type pane struct {
	hwnd uintptr
	w, h int
	bgra []byte
}

// Curtain is a set of pictures on screen.
type Curtain struct {
	mu      sync.Mutex // guards panes' pixels
	panes   []*pane
	thread  uint32
	shown   time.Time
	onClose func()
	done    chan struct{}
}

type wndClassEx struct {
	Size       uint32
	Style      uint32
	WndProc    uintptr
	ClsExtra   int32
	WndExtra   int32
	Instance   uintptr
	Icon       uintptr
	Cursor     uintptr
	Background uintptr
	MenuName   *uint16
	ClassName  *uint16
	IconSm     uintptr
}

type msg struct {
	HWnd    uintptr
	Message uint32
	WParam  uintptr
	LParam  uintptr
	Time    uint32
	Pt      [2]int32
	private uint32
}

type paintStruct struct {
	Hdc       uintptr
	Erase     int32
	RcPaint   [4]int32
	Restore   int32
	IncUpdate int32
	Reserved  [32]byte
}

type bitmapInfo struct {
	Size          uint32
	Width, Height int32
	Planes, Bits  uint16
	Compression   uint32
	SizeImage     uint32
	XPPM, YPPM    int32
	Used, Import  uint32
	Colors        [4]byte
}

var (
	classOnce sync.Once
	classErr  error
	className = windows.StringToUTF16Ptr("SpanwallCurtain")
	curMu     sync.Mutex
	cur       *Curtain // the one on screen (the window procedure needs it)
)

func registerClass() error {
	classOnce.Do(func() {
		inst, _, _ := pGetModuleHandleW.Call(0)
		wc := wndClassEx{WndProc: syscall.NewCallback(wndProc), Instance: inst, ClassName: className}
		wc.Size = uint32(unsafe.Sizeof(wc))
		if r, _, err := pRegisterClassExW.Call(uintptr(unsafe.Pointer(&wc))); r == 0 {
			classErr = fmt.Errorf("curtain: RegisterClassEx: %w", err)
		}
	})
	return classErr
}

// Show puts the pictures up, replacing any already there. onClose runs (on
// its own goroutine) when the person closes them with a click or Esc, not
// after Close.
func Show(pics []Picture, onClose func()) (*Curtain, error) {
	if len(pics) == 0 {
		return nil, errors.New("curtain: nothing to show")
	}
	curMu.Lock()
	old := cur
	curMu.Unlock()
	if old != nil {
		old.Close()
	}
	c := &Curtain{onClose: onClose, done: make(chan struct{})}
	for _, p := range pics {
		b := p.Image.Bounds()
		c.panes = append(c.panes, &pane{w: b.Dx(), h: b.Dy(), bgra: toBGRA(p.Image)})
	}
	ready := make(chan error, 1)
	go c.run(pics, ready)
	if err := <-ready; err != nil {
		return nil, err
	}
	return c, nil
}

func toBGRA(img *image.RGBA) []byte {
	b := img.Bounds()
	w, h := b.Dx(), b.Dy()
	out := make([]byte, w*h*4)
	for y := 0; y < h; y++ {
		s := img.Pix[y*img.Stride : y*img.Stride+w*4]
		d := out[y*w*4 : (y+1)*w*4]
		for i := 0; i < len(s); i += 4 {
			d[i], d[i+1], d[i+2], d[i+3] = s[i+2], s[i+1], s[i], 255
		}
	}
	return out
}

// Update swaps picture i for one of the same size.
func (c *Curtain) Update(i int, img *image.RGBA) {
	b := img.Bounds()
	if i < 0 || i >= len(c.panes) || b.Dx() != c.panes[i].w || b.Dy() != c.panes[i].h {
		return
	}
	px := toBGRA(img)
	c.mu.Lock()
	c.panes[i].bgra = px
	c.mu.Unlock()
	pPostThreadMessageW.Call(uintptr(c.thread), wmRepaint, uintptr(i), 0)
}

// Closed reports whether the pictures are gone.
func (c *Curtain) Closed() bool {
	select {
	case <-c.done:
		return true
	default:
		return false
	}
}

// Close takes the pictures down and waits until they are gone.
func (c *Curtain) Close() {
	select {
	case <-c.done:
		return
	default:
	}
	pPostThreadMessageW.Call(uintptr(c.thread), wmStop, 0, 0)
	select {
	case <-c.done:
	case <-time.After(3 * time.Second):
	}
}

func (c *Curtain) run(pics []Picture, ready chan<- error) {
	runtime.LockOSThread()
	defer runtime.UnlockOSThread()
	defer close(c.done)
	if err := registerClass(); err != nil {
		ready <- err
		return
	}
	c.thread = windows.GetCurrentThreadId()
	var m msg
	pPeekMessageW.Call(uintptr(unsafe.Pointer(&m)), 0, 0, 0, 0) // makes the message queue

	curMu.Lock()
	cur = c
	curMu.Unlock()
	c.shown = time.Now()
	inst, _, _ := pGetModuleHandleW.Call(0)
	drop := func() {
		for _, p := range c.panes {
			if p.hwnd != 0 {
				pDestroyWindow.Call(p.hwnd)
			}
		}
		curMu.Lock()
		if cur == c {
			cur = nil
		}
		curMu.Unlock()
	}
	for i, p := range c.panes {
		h, _, err := pCreateWindowExW.Call(wsExTopmost|wsExToolWindow|wsExNoActivate, uintptr(unsafe.Pointer(className)), 0, wsPopup,
			uintptr(int32(pics[i].X)), uintptr(int32(pics[i].Y)), uintptr(p.w), uintptr(p.h), 0, 0, inst, 0)
		if h == 0 {
			drop()
			ready <- fmt.Errorf("curtain: CreateWindowEx: %w", err)
			return
		}
		p.hwnd = h
	}
	for _, p := range c.panes {
		pShowWindow.Call(p.hwnd, swShowNA)
		pUpdateWindow.Call(p.hwnd)
	}
	// Esc works whichever window has the keyboard, while the curtain is up.
	const escID = 1
	pRegisterHotKey.Call(0, escID, 0, vkEscape)
	ready <- nil

	byUser := false
loop:
	for {
		r, _, _ := pGetMessageW.Call(uintptr(unsafe.Pointer(&m)), 0, 0, 0)
		if int32(r) <= 0 {
			break
		}
		if m.HWnd == 0 {
			switch m.Message {
			case wmHotkey, wmClose:
				byUser = true
				break loop
			case wmStop:
				break loop
			case wmRepaint:
				pInvalidateRect.Call(c.panes[m.WParam].hwnd, 0, 0)
			}
			continue
		}
		pDispatchMessageW.Call(uintptr(unsafe.Pointer(&m)))
	}
	pUnregisterHotKey.Call(0, escID)
	drop()
	if byUser && c.onClose != nil {
		go c.onClose()
	}
}

func wndProc(hwnd, message, wparam, lparam uintptr) uintptr {
	curMu.Lock()
	c := cur
	curMu.Unlock()
	switch message {
	case wmPaint:
		var ps paintStruct
		dc, _, _ := pBeginPaint.Call(hwnd, uintptr(unsafe.Pointer(&ps)))
		if c != nil {
			c.paint(hwnd, dc)
		}
		pEndPaint.Call(hwnd, uintptr(unsafe.Pointer(&ps)))
		return 0
	case wmEraseBkgnd:
		return 1
	case wmSetCursor:
		pSetCursor.Call(0) // a pointer in the photo is just another bright spot
		return 1
	case wmLButtonUp, wmRButtonUp:
		// Not the click that opened it.
		if c != nil && time.Since(c.shown) > 600*time.Millisecond {
			pPostThreadMessageW.Call(uintptr(c.thread), wmClose, 0, 0)
		}
		return 0
	case wmClose:
		if c != nil {
			pPostThreadMessageW.Call(uintptr(c.thread), wmClose, 0, 0)
		}
		return 0
	}
	r, _, _ := pDefWindowProcW.Call(hwnd, message, wparam, lparam)
	return r
}

func (c *Curtain) paint(hwnd, dc uintptr) {
	c.mu.Lock()
	defer c.mu.Unlock()
	for _, p := range c.panes {
		if p.hwnd != hwnd {
			continue
		}
		bi := bitmapInfo{Width: int32(p.w), Height: -int32(p.h), Planes: 1, Bits: 32}
		bi.Size = 40
		pSetDIBitsToDevice.Call(dc, 0, 0, uintptr(p.w), uintptr(p.h), 0, 0, 0, uintptr(p.h),
			uintptr(unsafe.Pointer(&p.bgra[0])), uintptr(unsafe.Pointer(&bi)), 0)
	}
}

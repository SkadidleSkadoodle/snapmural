//go:build windows

package install

import (
	"encoding/binary"
	"runtime"
	"unsafe"

	"golang.org/x/sys/windows"
)

// Dialogs for the installer and the uninstaller: Windows' own task dialogs,
// whose pages can follow each other in one window. Without the common
// controls 6 manifest (a plain `go build`) they fall back to message boxes.

var (
	comctl32               = windows.NewLazySystemDLL("comctl32.dll")
	procTaskDialogIndirect = comctl32.NewProc("TaskDialogIndirect")
	procSendMessageW       = user32.NewProc("SendMessageW")
	procGetModuleHandleW   = windows.NewLazySystemDLL("kernel32.dll").NewProc("GetModuleHandleW")
	procLoadImageW         = user32.NewProc("LoadImageW")
)

// Page is one page of a Dialog.
type Page struct {
	Title, Text string
	Check       string   // a tick box under the text
	Checked     bool     // its starting state
	Buttons     []string // the first is the main one, the last also closes the window; none on a Busy page
	Busy        bool     // a moving progress bar instead of buttons
}

// Dialog is a window that shows Pages.
type Dialog struct {
	Caption string
	// Pressed gets the button's index and the tick box, and returns true to close.
	Pressed func(button int, checked bool) bool
	hwnd    uintptr
	page    Page
	checked bool
	keep    [][]byte // pages Windows may still read
}

var active *Dialog // one dialog per process

const (
	tdmNavigate, tdmMarquee, tdmMarqueeOn            = 0x400 + 101, 0x400 + 103, 0x400 + 107
	tdnCreated, tdnNavigated, tdnClicked, tdnChecked = 0, 1, 2, 8
	buttonBase                                       = 100
)

func (d *Dialog) wide(s string) uint64 {
	if s == "" {
		return 0
	}
	u, _ := windows.UTF16FromString(s)
	b := unsafe.Slice((*byte)(unsafe.Pointer(&u[0])), len(u)*2)
	d.keep = append(d.keep, b)
	return uint64(uintptr(unsafe.Pointer(&b[0])))
}

// config lays out a TASKDIALOGCONFIG, which is packed to single bytes.
func (d *Dialog) config(p Page) *byte {
	le := binary.LittleEndian
	flags := uint32(0x1000 | 0x0002 | 0x0008) // position to window, icon from handle, allow cancel
	var btns []byte
	for i, t := range p.Buttons {
		btns = le.AppendUint32(btns, uint32(buttonBase+i))
		btns = le.AppendUint64(btns, d.wide(t))
	}
	common := uint32(0)
	if p.Busy {
		flags = 0x1000 | 0x0002 | 0x0400 // marquee progress bar
		// A page without buttons gets an OK button; a disabled one of ours reads better.
		btns = le.AppendUint64(le.AppendUint32(nil, buttonBase), d.wide("Please wait"))
	}
	if p.Checked {
		flags |= 0x0100
	}
	d.keep = append(d.keep, btns)
	inst, _, _ := procGetModuleHandleW.Call(0)
	name, _ := windows.UTF16PtrFromString("APP")
	icon, _, _ := procLoadImageW.Call(inst, uintptr(unsafe.Pointer(name)), 1, 0, 0, 0x40|0x8000)
	b := make([]byte, 0, 160)
	b = le.AppendUint32(b, 160)
	b = le.AppendUint64(b, 0) // parent
	b = le.AppendUint64(b, 0) // instance
	b = le.AppendUint32(b, flags)
	b = le.AppendUint32(b, common)
	b = le.AppendUint64(b, d.wide(d.Caption))
	b = le.AppendUint64(b, uint64(icon))
	b = le.AppendUint64(b, d.wide(p.Title))
	b = le.AppendUint64(b, d.wide(p.Text))
	b = le.AppendUint32(b, uint32(len(btns)/12))
	b = le.AppendUint64(b, uint64(uintptr(unsafe.Pointer(&btns[0]))))
	b = le.AppendUint32(b, buttonBase)
	b = le.AppendUint32(b, 0) // radio buttons
	b = le.AppendUint64(b, 0)
	b = le.AppendUint32(b, 0)
	b = le.AppendUint64(b, d.wide(p.Check))
	for i := 0; i < 5; i++ { // expander texts, footer icon and text
		b = le.AppendUint64(b, 0)
	}
	b = le.AppendUint64(b, uint64(dialogCallback))
	b = le.AppendUint64(b, 0)
	b = le.AppendUint32(b, 260) // width in dialog units
	d.keep = append(d.keep, b)
	return &b[0]
}

var dialogCallback = windows.NewCallback(func(w, msg, wp, lp, data uintptr) uintptr {
	d := active
	switch msg {
	case tdnCreated, tdnNavigated:
		d.hwnd = w
		if d.page.Busy {
			procSendMessageW.Call(w, tdmMarquee, 1, 0)
			procSendMessageW.Call(w, tdmMarqueeOn, 1, 30)
			procSendMessageW.Call(w, 0x400+111, buttonBase, 0) // disable the button
		}
	case tdnChecked:
		d.checked = wp != 0
	case tdnClicked:
		if d.page.Busy {
			return 1
		}
		i := int(wp) - buttonBase
		if i < 0 { // Esc or the window's X
			i = len(d.page.Buttons) - 1
		}
		if d.Pressed(i, d.checked) {
			return 0
		}
		return 1 // S_FALSE: stay open
	}
	return 0
})

// Show moves the dialog to another page; call it from Pressed or any goroutine.
func (d *Dialog) Show(p Page) {
	d.page, d.checked = p, p.Checked
	procSendMessageW.Call(d.hwnd, tdmNavigate, 0, uintptr(unsafe.Pointer(d.config(p))))
}

// Run shows the dialog and returns when it closes. False means this process
// can't show one; nothing has happened then.
func (d *Dialog) Run(p Page) bool {
	if procTaskDialogIndirect.Find() != nil {
		return false
	}
	runtime.LockOSThread()
	defer runtime.UnlockOSThread()
	active, d.page, d.checked = d, p, p.Checked
	r, _, _ := procTaskDialogIndirect.Call(uintptr(unsafe.Pointer(d.config(p))), 0, 0, 0)
	runtime.KeepAlive(d)
	return r == 0
}

// ErrorBox shows a plain error message.
func ErrorBox(title, text string) {
	windows.MessageBox(0, windows.StringToUTF16Ptr(text), windows.StringToUTF16Ptr(title), windows.MB_ICONERROR)
}

func askBox(title, text string) bool {
	r, _ := windows.MessageBox(0, windows.StringToUTF16Ptr(text), windows.StringToUTF16Ptr(title), windows.MB_OKCANCEL|windows.MB_ICONQUESTION)
	return r == 1
}

// UninstallDialog is what Settings > Apps > Uninstall opens.
func UninstallDialog() {
	quiet := func(string) {}
	d := &Dialog{Caption: "Uninstall Snapmural"}
	finished := false
	d.Pressed = func(b int, purge bool) bool {
		if finished || b != 0 {
			return true
		}
		go func() {
			d.Show(Page{Title: "Removing Snapmural", Busy: true})
			err := Uninstall(purge, quiet)
			finished = true
			if err != nil {
				d.Show(Page{Title: "Snapmural couldn't be removed", Text: err.Error(), Buttons: []string{"Close"}})
				return
			}
			d.Show(Page{Title: "Snapmural is gone", Text: "Your desktop keeps its last still wallpaper until you pick another one in Windows Settings.", Buttons: []string{"Close"}})
		}()
		return false
	}
	ok := d.Run(Page{Title: "Remove Snapmural from this PC?", Text: "Your wallpaper pictures stay where they are.",
		Check: "Also delete my settings, monitor layouts and live wallpapers", Buttons: []string{"Uninstall", "Cancel"}})
	if !ok && askBox("Uninstall Snapmural", "Remove Snapmural from this PC? Your settings are kept.") {
		if err := Uninstall(false, quiet); err != nil {
			ErrorBox("Snapmural couldn't be removed", err.Error())
		}
	}
}

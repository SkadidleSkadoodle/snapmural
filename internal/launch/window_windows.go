//go:build windows

package launch

import (
	"fmt"
	"unsafe"

	"golang.org/x/sys/windows"
)

var (
	user32           = windows.NewLazySystemDLL("user32.dll")
	procFindWindowW  = user32.NewProc("FindWindowW")
	procPostMessageW = user32.NewProc("PostMessageW")
	procIsWindow     = user32.NewProc("IsWindow")
)

// WindowClass is the window class of Snapmural's own window; one per instance.
func WindowClass(port int) string { return fmt.Sprintf("SnapmuralApp127.0.0.1-%d", port) }

// CloseNow is the message that closes the window without asking (WM_APP + 1).
const CloseNow = 0x8001

// CloseWindow closes Snapmural's window and reports whether it was open.
func CloseWindow(port int) bool {
	class, _ := windows.UTF16PtrFromString(WindowClass(port))
	w, _, _ := procFindWindowW.Call(uintptr(unsafe.Pointer(class)), 0)
	if w == 0 {
		return false
	}
	procPostMessageW.Call(w, CloseNow, 0, 0)
	for i := 0; i < 25; i++ {
		if r, _, _ := procIsWindow.Call(w); r == 0 {
			break
		}
		windows.SleepEx(100, false)
	}
	return true
}

//go:build windows

package win

import (
	"errors"
	"runtime"
	"syscall"
	"unsafe"

	"golang.org/x/sys/windows"
)

// PickFolder shows Windows' folder dialog and returns the chosen folder, or
// "" when it was cancelled. start is the folder it opens in.
func PickFolder(title, start string) (string, error) {
	type result struct {
		path string
		err  error
	}
	ch := make(chan result, 1)
	go func() { // a thread of its own: the dialog runs its own message loop
		runtime.LockOSThread()
		defer runtime.UnlockOSThread()
		if err := windows.CoInitializeEx(0, windows.COINIT_APARTMENTTHREADED); err != nil && err != syscall.Errno(1) {
			ch <- result{"", err}
			return
		}
		defer windows.CoUninitialize()
		p, err := pickFolder(title, start)
		ch <- result{p, err}
	}()
	r := <-ch
	return r.path, r.err
}

type comObject struct{ vtbl *[32]uintptr }

func (o *comObject) call(i int, args ...uintptr) uintptr {
	r, _, _ := syscall.SyscallN(o.vtbl[i], append([]uintptr{uintptr(unsafe.Pointer(o))}, args...)...)
	return r
}

var (
	ole32                = windows.NewLazySystemDLL("ole32.dll")
	procCoCreateInstance = ole32.NewProc("CoCreateInstance")
	procSHCreateItem     = windows.NewLazySystemDLL("shell32.dll").NewProc("SHCreateItemFromParsingName")

	clsidFileOpenDialog = windows.GUID{Data1: 0xDC1C5A9C, Data2: 0xE88A, Data3: 0x4DDE, Data4: [8]byte{0xA5, 0xA1, 0x60, 0xF8, 0x2A, 0x20, 0xAE, 0xF7}}
	iidFileOpenDialog   = windows.GUID{Data1: 0xD57C7288, Data2: 0xD4AD, Data3: 0x4768, Data4: [8]byte{0xBE, 0x02, 0x9D, 0x96, 0x95, 0x32, 0xD9, 0x60}}
	iidShellItem        = windows.GUID{Data1: 0x43826D1E, Data2: 0xE718, Data3: 0x42EE, Data4: [8]byte{0xBC, 0x55, 0xA1, 0xE2, 0x61, 0xC3, 0x7B, 0xFE}}
)

func pickFolder(title, start string) (string, error) {
	var d *comObject
	if r, _, _ := procCoCreateInstance.Call(uintptr(unsafe.Pointer(&clsidFileOpenDialog)), 0, 1, uintptr(unsafe.Pointer(&iidFileOpenDialog)), uintptr(unsafe.Pointer(&d))); r != 0 {
		return "", errors.New("Windows' folder dialog isn't available")
	}
	defer d.call(2)
	// IFileOpenDialog: 3 Show, 9 SetOptions, 12 SetFolder, 17 SetTitle, 20 GetResult
	d.call(9, 0x20|0x40|0x800) // pick folders, real folders only, must exist
	if t, err := windows.UTF16PtrFromString(title); err == nil {
		d.call(17, uintptr(unsafe.Pointer(t)))
	}
	if p, err := windows.UTF16PtrFromString(start); err == nil && start != "" {
		var item *comObject
		if r, _, _ := procSHCreateItem.Call(uintptr(unsafe.Pointer(p)), 0, uintptr(unsafe.Pointer(&iidShellItem)), uintptr(unsafe.Pointer(&item))); r == 0 {
			d.call(12, uintptr(unsafe.Pointer(item)))
			item.call(2)
		}
	}
	owner, _, _ := procGetForegroundWindow.Call() // Snapmural's window or the browser
	switch r := uint32(d.call(3, owner)); r {
	case 0:
	case 0x800704C7: // cancelled
		return "", nil
	default:
		return "", syscall.Errno(r)
	}
	var item *comObject
	if d.call(20, uintptr(unsafe.Pointer(&item))) != 0 {
		return "", errors.New("no folder came back")
	}
	defer item.call(2)
	var name *uint16
	if item.call(5, 0x80058000, uintptr(unsafe.Pointer(&name))) != 0 { // SIGDN_FILESYSPATH
		return "", errors.New("that isn't a folder on this PC")
	}
	defer windows.CoTaskMemFree(unsafe.Pointer(name))
	return windows.UTF16PtrToString(name), nil
}

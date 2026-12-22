//go:build windows

package win

import (
	"os"
	"path/filepath"
	"sort"
	"strings"
	"sync"
	"syscall"
	"unsafe"

	"golang.org/x/sys/windows"
)

var (
	procGetForegroundWindow   = user32.NewProc("GetForegroundWindow")
	procGetWindowTextLength   = user32.NewProc("GetWindowTextLengthW")
	procGetWindow             = user32.NewProc("GetWindow")
	procDwmGetWindowAttribute = windows.NewLazySystemDLL("dwmapi.dll").NewProc("DwmGetWindowAttribute")
	procGetSystemPowerStatus  = windows.NewLazySystemDLL("kernel32.dll").NewProc("GetSystemPowerStatus")
)

// Power is the PC's power state.
type Power struct {
	OnBattery bool // running on its battery right now
	Saver     bool // Windows' battery (energy) saver is on
	Percent   int  // charge, -1 without a battery
}

// PowerStatus reads the power state.
func PowerStatus() Power {
	var ps struct {
		ACLine, Flag, Percent, Saver byte
		Life, Full                   uint32
	}
	procGetSystemPowerStatus.Call(uintptr(unsafe.Pointer(&ps)))
	p := Power{Percent: -1, Saver: ps.Saver == 1}
	if ps.Flag&128 == 0 && ps.Percent <= 100 { // 128: no battery
		p.Percent, p.OnBattery = int(ps.Percent), ps.ACLine == 0
	}
	return p
}

// exeOf is a process' program, in lower case ("game.exe"), or "".
func exeOf(pid uint32) string {
	h, err := windows.OpenProcess(windows.PROCESS_QUERY_LIMITED_INFORMATION, false, pid)
	if err != nil {
		return ""
	}
	defer windows.CloseHandle(h)
	b := make([]uint16, 1024)
	n := uint32(len(b))
	if windows.QueryFullProcessImageName(h, 0, &b[0], &n) != nil {
		return ""
	}
	return strings.ToLower(filepath.Base(windows.UTF16ToString(b[:n])))
}

// FrontApp is the program whose window is in front, in lower case.
func FrontApp() string {
	w, _, _ := procGetForegroundWindow.Call()
	if w == 0 {
		return ""
	}
	var pid uint32
	windows.GetWindowThreadProcessId(windows.HWND(w), &pid)
	return exeOf(pid)
}

// RunningApps is every running program, in lower case.
func RunningApps() map[string]bool {
	out := map[string]bool{}
	snap, err := windows.CreateToolhelp32Snapshot(windows.TH32CS_SNAPPROCESS, 0)
	if err != nil {
		return out
	}
	defer windows.CloseHandle(snap)
	var e windows.ProcessEntry32
	e.Size = uint32(unsafe.Sizeof(e))
	for err = windows.Process32First(snap, &e); err == nil; err = windows.Process32Next(snap, &e) {
		out[strings.ToLower(windows.UTF16ToString(e.ExeFile[:]))] = true
	}
	return out
}

var (
	appsMu   sync.Mutex
	appsPIDs map[uint32]bool
	// created once: callback slots are never freed
	appsCallback = syscall.NewCallback(func(w, _ uintptr) uintptr {
		if v, _, _ := procIsWindowVisible.Call(w); v == 0 {
			return 1
		}
		if n, _, _ := procGetWindowTextLength.Call(w); n == 0 {
			return 1
		}
		if o, _, _ := procGetWindow.Call(w, 4); o != 0 { // GW_OWNER: a dialog of another window
			return 1
		}
		var cloaked uint32
		procDwmGetWindowAttribute.Call(w, 14, uintptr(unsafe.Pointer(&cloaked)), 4)
		if cloaked == 1 {
			return 1
		}
		var pid uint32
		windows.GetWindowThreadProcessId(windows.HWND(w), &pid)
		appsPIDs[pid] = true
		return 1
	})
)

// WindowApps lists the programs that have a window open, for picking one.
func WindowApps() []string {
	appsMu.Lock()
	defer appsMu.Unlock()
	appsPIDs = map[uint32]bool{}
	windows.EnumWindows(appsCallback, nil)
	set := map[string]bool{}
	for pid := range appsPIDs {
		if pid == uint32(os.Getpid()) {
			continue
		}
		switch exe := exeOf(pid); exe {
		case "", "explorer.exe", "snapmuralapp.exe", "snapmural-daemon.exe", "snapmural.exe", "applicationframehost.exe", "textinputhost.exe", "systemsettings.exe", "shellexperiencehost.exe":
		default:
			set[exe] = true
		}
	}
	out := make([]string, 0, len(set))
	for e := range set {
		out = append(out, e)
	}
	sort.Strings(out)
	return out
}

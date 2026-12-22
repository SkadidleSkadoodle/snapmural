//go:build windows

package win

import (
	"regexp"
	"strconv"
	"time"
	"unsafe"

	"golang.org/x/sys/windows"
)

var (
	pdh                      = windows.NewLazySystemDLL("pdh.dll")
	procPdhOpenQuery         = pdh.NewProc("PdhOpenQueryW")
	procPdhAddEnglishCounter = pdh.NewProc("PdhAddEnglishCounterW")
	procPdhCollectQueryData  = pdh.NewProc("PdhCollectQueryData")
	procPdhGetArray          = pdh.NewProc("PdhGetFormattedCounterArrayW")
	procK32GetProcessMemory  = windows.NewLazySystemDLL("kernel32.dll").NewProc("K32GetProcessMemoryInfo")
	procGetWindowThreadPID   = user32.NewProc("GetWindowThreadProcessId")
	procFindWindowClass      = user32.NewProc("FindWindowW")
	procGetActiveProcessors  = windows.NewLazySystemDLL("kernel32.dll").NewProc("GetActiveProcessorCount")
)

// Usage is what some processes take of the PC, counted like Task Manager does.
type Usage struct {
	CPU float64 `json:"cpu"` // percent of all cores together
	GPU float64 `json:"gpu"` // percent of the busiest part of a graphics chip, -1 if Windows doesn't say
	RAM uint64  `json:"ram"` // bytes only these processes use (private working set)
}

// Meter measures processes between one Read and the next. Not safe for
// concurrent use.
type Meter struct {
	query, counter uintptr
	at             time.Time
	cpu            map[procKey]time.Duration
}

type procKey struct {
	pid  uint32
	born int64
}

// Age is how long ago the last Read was.
func (m *Meter) Age() time.Duration { return time.Since(m.at) }

// Tree is a process with everything it started.
func Tree(root uint32) []uint32 {
	if root == 0 {
		return nil
	}
	snap, err := windows.CreateToolhelp32Snapshot(windows.TH32CS_SNAPPROCESS, 0)
	if err != nil {
		return []uint32{root}
	}
	defer windows.CloseHandle(snap)
	kids := map[uint32][]uint32{}
	var e windows.ProcessEntry32
	e.Size = uint32(unsafe.Sizeof(e))
	for err = windows.Process32First(snap, &e); err == nil; err = windows.Process32Next(snap, &e) {
		if e.ProcessID != e.ParentProcessID {
			kids[e.ParentProcessID] = append(kids[e.ParentProcessID], e.ProcessID)
		}
	}
	out, seen := []uint32{root}, map[uint32]bool{root: true}
	for i := 0; i < len(out); i++ {
		for _, k := range kids[out[i]] {
			if !seen[k] {
				seen[k] = true
				out = append(out, k)
			}
		}
	}
	return out
}

// WindowPID is the process behind the window of a class, 0 without one.
func WindowPID(class string) uint32 {
	c, _ := windows.UTF16PtrFromString(class)
	h, _, _ := procFindWindowClass.Call(uintptr(unsafe.Pointer(c)), 0)
	var pid uint32
	if h != 0 {
		procGetWindowThreadPID.Call(h, uintptr(unsafe.Pointer(&pid)))
	}
	return pid
}

// Read measures each group of processes since the last Read. The first one
// only starts the clocks: its CPU and GPU are 0.
func (m *Meter) Read(groups ...[]uint32) []Usage {
	gpu, gpuOK := m.gpu() // first: it can take a while, and the CPU times are read right after the clock
	now, before := time.Now(), m.cpu
	span := now.Sub(m.at)
	m.at, m.cpu = now, map[procKey]time.Duration{}
	cores, _, _ := procGetActiveProcessors.Call(0xFFFF) // every processor group
	out := make([]Usage, len(groups))
	for i, g := range groups {
		engines := map[string]float64{}
		for _, pid := range g {
			key, used, ram, ok := procUse(pid)
			if !ok {
				continue
			}
			m.cpu[key] = used
			if was, ok := before[key]; ok && span > 0 && cores > 0 {
				out[i].CPU += 100 * float64(used-was) / float64(span) / float64(cores)
			}
			out[i].RAM += ram
			for eng, v := range gpu[pid] {
				engines[eng] += v
			}
		}
		for _, v := range engines {
			out[i].GPU = max(out[i].GPU, min(v, 100))
		}
		if !gpuOK {
			out[i].GPU = -1
		}
	}
	return out
}

func procUse(pid uint32) (key procKey, cpu time.Duration, ram uint64, ok bool) {
	h, err := windows.OpenProcess(windows.PROCESS_QUERY_LIMITED_INFORMATION, false, pid)
	if err != nil {
		return
	}
	defer windows.CloseHandle(h)
	var born, exit, kernel, user windows.Filetime
	if windows.GetProcessTimes(h, &born, &exit, &kernel, &user) != nil {
		return
	}
	ticks := func(f windows.Filetime) int64 { return int64(f.HighDateTime)<<32 | int64(f.LowDateTime) } // 100 ns
	var mem struct {                                                                                    // PROCESS_MEMORY_COUNTERS_EX2
		cb, faults                                       uint32
		peakWS, ws, peakPaged, paged, peakNonPaged, nonP uintptr
		pagefile, peakPagefile, private                  uintptr
		privateWS                                        uintptr // Windows 10 22H2 and later
		shared                                           uint64
	}
	full := unsafe.Sizeof(mem)
	mem.cb = uint32(full)
	if r, _, _ := procK32GetProcessMemory.Call(uintptr(h), uintptr(unsafe.Pointer(&mem)), full); r != 0 {
		ram = uint64(mem.privateWS)
	} else {
		ex := unsafe.Offsetof(mem.privateWS)
		mem.cb = uint32(ex)
		procK32GetProcessMemory.Call(uintptr(h), uintptr(unsafe.Pointer(&mem)), ex)
		ram = uint64(min(mem.private, mem.ws))
	}
	return procKey{pid, ticks(born)}, time.Duration(ticks(kernel)+ticks(user)) * 100, ram, true
}

// gpuName reads "pid_1234_luid_0x0_0x1_phys_0_eng_3_engtype_3D": the
// process, and which engine of which chip.
var gpuName = regexp.MustCompile(`^pid_(\d+)_(luid_.+_eng_\d+)`)

// gpu is every process' use of every graphics engine, in percent.
func (m *Meter) gpu() (map[uint32]map[string]float64, bool) {
	if m.query == 0 {
		if pdh.Load() != nil {
			return nil, false
		}
		if r, _, _ := procPdhOpenQuery.Call(0, 0, uintptr(unsafe.Pointer(&m.query))); r != 0 {
			m.query = 0
			return nil, false
		}
		path, _ := windows.UTF16PtrFromString(`\GPU Engine(*)\Utilization Percentage`)
		if r, _, _ := procPdhAddEnglishCounter.Call(m.query, uintptr(unsafe.Pointer(path)), 0, uintptr(unsafe.Pointer(&m.counter))); r != 0 {
			m.counter = 0
		}
	}
	if m.counter == 0 {
		return nil, false
	}
	if r, _, _ := procPdhCollectQueryData.Call(m.query); r != 0 {
		return nil, true // nothing uses a graphics chip right now
	}
	type item struct {
		name   *uint16
		status uint32
		_      uint32
		value  float64
	}
	const format, moreData = 0x200 | 0x8000, 0x800007D2 // PDH_FMT_DOUBLE | PDH_FMT_NOCAP100
	var size, n uint32
	for range 3 { // the list can grow between the two calls
		r, _, _ := procPdhGetArray.Call(m.counter, format, uintptr(unsafe.Pointer(&size)), uintptr(unsafe.Pointer(&n)), 0)
		if r != moreData || size == 0 {
			return nil, true // the first collect has nothing to compare with
		}
		buf := make([]item, size/uint32(unsafe.Sizeof(item{}))+1)
		r, _, _ = procPdhGetArray.Call(m.counter, format, uintptr(unsafe.Pointer(&size)), uintptr(unsafe.Pointer(&n)), uintptr(unsafe.Pointer(&buf[0])))
		if r == moreData {
			size = 0
			continue
		}
		if r != 0 {
			return nil, true
		}
		out := map[uint32]map[string]float64{}
		for _, it := range buf[:n] {
			if it.status > 1 || it.value <= 0 {
				continue
			}
			f := gpuName.FindStringSubmatch(windows.UTF16PtrToString(it.name))
			if f == nil {
				continue
			}
			pid, _ := strconv.ParseUint(f[1], 10, 32)
			if out[uint32(pid)] == nil {
				out[uint32(pid)] = map[string]float64{}
			}
			out[uint32(pid)][f[2]] += it.value
		}
		return out, true
	}
	return nil, true
}

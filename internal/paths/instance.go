package paths

import (
	"os"
	"strconv"
)

// Snapmural normally runs once per user, on port 47920. The new-user test
// (Settings, or `snapmural try-new`) runs a second, throwaway instance next
// to it: its own port and data folder, passed in the environment, and no
// changes to anything that outlives it (see Trial).

// DefaultPort is the background app's port.
const DefaultPort = 47920

// TrialPort is the port of a new-user test.
const TrialPort = 47940

// Port is the port of this instance's background app (SNAPMURAL_PORT overrides it).
func Port() int {
	if p, err := strconv.Atoi(os.Getenv("SNAPMURAL_PORT")); err == nil && p > 1023 && p < 65535 {
		return p
	}
	return DefaultPort
}

// Addr is where this instance's background app listens. Localhost only.
func Addr() string { return "127.0.0.1:" + strconv.Itoa(Port()) }

// Trial reports whether this is a new-user test: start at sign-in, the
// accent colour, the lock screen and updates are then only pretended.
func Trial() bool { return os.Getenv("SNAPMURAL_TRIAL") != "" }

// PretendMonitors is how many monitors a new-user test should see (0 = all).
func PretendMonitors() int {
	n, _ := strconv.Atoi(os.Getenv("SNAPMURAL_MONITORS"))
	return max(0, n)
}

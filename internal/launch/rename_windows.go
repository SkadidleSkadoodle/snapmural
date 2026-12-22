//go:build windows

package launch

import (
	"os"
	"path/filepath"

	"golang.org/x/sys/windows/registry"

	"github.com/SkadidleSkadoodle/snapmural/internal/paths"
)

const oldName = "Spanwall" // the app's name up to 2.1

// CarryOver replaces what the app left in Windows under its old name: start
// at sign-in goes over to the new name, the scheduled task and the installed
// programs go. The background app calls it at startup. (paths.Root moves the
// data folder.)
func CarryOver(log func(string, ...any)) {
	if paths.Port() != paths.DefaultPort || paths.Trial() || os.Getenv("SNAPMURAL_HOME") != "" {
		return
	}
	k, err := registry.OpenKey(registry.CURRENT_USER, runKey, registry.QUERY_VALUE|registry.SET_VALUE)
	if err == nil {
		defer k.Close()
		if _, _, err := k.GetStringValue(oldName); err == nil {
			if err := SetAutostart(true); err != nil {
				log("carry over start at sign-in: %v", err)
				return
			}
			k.DeleteValue(oldName)
			log("start at sign-in carried over from %s", oldName)
		}
	}
	dir := filepath.Join(os.Getenv("LOCALAPPDATA"), "Programs", oldName)
	old, _ := filepath.Glob(filepath.Join(dir, "spanwall*.exe*"))
	for _, f := range append(old, filepath.Join(dir, "Spanwall.mcpb"), filepath.Join(dir, "manifest.json")) {
		os.Remove(f) // one that Claude has open stays until the next start
	}
	os.Remove(dir) // only if nothing else is in it
	if root, err := paths.Root(); err == nil {
		os.Remove(filepath.Join(root, "spanwall.log"))
		os.Remove(filepath.Join(root, "spanwall.log.old"))
	}
	task := filepath.Join(os.Getenv("SystemRoot"), "System32", "Tasks", oldName)
	if _, err := os.Stat(task); err == nil {
		out, err := powershell("Unregister-ScheduledTask -TaskName '" + oldName + "' -Confirm:$false")
		log("old scheduled task removed: %v %s", err == nil, out)
	}
}

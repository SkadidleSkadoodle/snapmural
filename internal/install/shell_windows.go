//go:build windows

package install

import (
	"fmt"
	"os"
	"os/exec"
	"path/filepath"
	"strings"
	"syscall"

	"golang.org/x/sys/windows"
	"golang.org/x/sys/windows/registry"

	"github.com/SkadidleSkadoodle/snapmural/internal/launch"
	"github.com/SkadidleSkadoodle/snapmural/internal/paths"
)

// What makes Snapmural a normal Windows program: a Start menu shortcut and an
// entry in Settings > Apps > Installed apps, all for the current user only.

const uninstallKey = `Software\Microsoft\Windows\CurrentVersion\Uninstall\`

func shortcutPath() (string, error) {
	dir, err := windows.KnownFolderPath(windows.FOLDERID_Programs, windows.KF_FLAG_CREATE)
	if err != nil {
		return "", err
	}
	return filepath.Join(dir, launch.TaskName+".lnk"), nil
}

func psQuote(s string) string { return "'" + strings.ReplaceAll(s, "'", "''") + "'" }

func register(dir, version string) error {
	exe := filepath.Join(dir, launch.WindowExe)
	lnk, err := shortcutPath()
	if err != nil {
		return err
	}
	script := fmt.Sprintf(`$s=(New-Object -ComObject WScript.Shell).CreateShortcut(%s);$s.TargetPath=%s;$s.WorkingDirectory=%s;$s.Description='Wallpapers across all your monitors';$s.Save()`,
		psQuote(lnk), psQuote(exe), psQuote(dir))
	cmd := exec.Command("powershell", "-NoProfile", "-NonInteractive", "-ExecutionPolicy", "Bypass", "-Command", script)
	cmd.SysProcAttr = &syscall.SysProcAttr{HideWindow: true}
	if out, err := cmd.CombinedOutput(); err != nil {
		return fmt.Errorf("Start menu shortcut: %v: %s", err, out)
	}
	k, _, err := registry.CreateKey(registry.CURRENT_USER, uninstallKey+launch.TaskName, registry.SET_VALUE)
	if err != nil {
		return err
	}
	defer k.Close()
	var size uint64
	entries, _ := os.ReadDir(dir)
	for _, e := range entries {
		if fi, err := e.Info(); err == nil {
			size += uint64(fi.Size())
		}
	}
	for name, v := range map[string]string{
		"DisplayName": launch.TaskName, "DisplayVersion": version, "Publisher": "Snapmural (open source)",
		"DisplayIcon": exe, "InstallLocation": dir,
		"UninstallString":      fmt.Sprintf(`"%s" --uninstall`, exe),
		"QuietUninstallString": fmt.Sprintf(`"%s" uninstall`, filepath.Join(dir, "snapmural.exe")),
		"URLInfoAbout":         "https://github.com/SkadidleSkadoodle/snapmural",
	} {
		if err := k.SetStringValue(name, v); err != nil {
			return err
		}
	}
	for name, v := range map[string]uint32{"NoModify": 1, "NoRepair": 1, "EstimatedSize": uint32(size / 1024)} {
		if err := k.SetDWordValue(name, v); err != nil {
			return err
		}
	}
	return nil
}

func unregister() {
	if lnk, err := shortcutPath(); err == nil {
		os.Remove(lnk)
	}
	registry.DeleteKey(registry.CURRENT_USER, uninstallKey+launch.TaskName)
}

var (
	user32 = windows.NewLazySystemDLL("user32.dll")
)

// Open opens a file or a web address the way a double-click would.
func Open(target string) {
	windows.ShellExecute(0, windows.StringToUTF16Ptr("open"), windows.StringToUTF16Ptr(target), nil, nil, 1)
}

// openApp shows Snapmural's window, or the page in the browser without it.
func openApp(query string) {
	url := "http://" + paths.Addr() + "/" + query
	if cmd := exec.Command(filepath.Join(Dir(), launch.WindowExe), "--url", url); cmd.Start() != nil {
		Open(url)
	}
}

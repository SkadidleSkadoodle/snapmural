//go:build windows

package install

import (
	"fmt"
	"io"
	"os"
	"os/exec"
	"path/filepath"
	"strings"
	"syscall"
	"time"
	"unsafe"

	"golang.org/x/sys/windows"

	"github.com/SkadidleSkadoodle/snapmural/internal/client"
	"github.com/SkadidleSkadoodle/snapmural/internal/launch"
	"github.com/SkadidleSkadoodle/snapmural/internal/paths"
)

// Dir is where Snapmural installs for the current user.
func Dir() string {
	if d := os.Getenv("SNAPMURAL_INSTALL_DIR"); d != "" { // tests
		return d
	}
	return filepath.Join(os.Getenv("LOCALAPPDATA"), "Programs", "Snapmural")
}

// Installed reports whether the running program is an installed one (and
// not a copy in a folder of its own, like a build from source).
func Installed() bool {
	self, err := os.Executable()
	return err == nil && strings.EqualFold(filepath.Dir(self), Dir())
}

// Options are how to install.
type Options struct {
	// From is a folder with snapmural.exe and SnapmuralApp.exe; empty means
	// the folder of the running exe, which is then snapmural.exe itself.
	From string
	// NoOpen doesn't show Snapmural's window afterwards (unless it was open).
	NoOpen bool
}

// Install copies the programs to Dir, adds them to the Start menu and
// Installed apps, packs the Claude extension, turns on start at sign-in,
// starts the background app and opens the window. Over an older version it
// keeps the start at sign-in choice. log gets one line per step.
func Install(version string, opt Options, log func(string)) error {
	self, err := os.Executable()
	if err != nil {
		return err
	}
	src, from := self, filepath.Dir(self)
	if opt.From != "" {
		src, from = filepath.Join(opt.From, "snapmural.exe"), opt.From
	}
	dir := Dir()
	if err := os.MkdirAll(dir, 0o755); err != nil {
		return err
	}
	exe := filepath.Join(dir, "snapmural.exe")
	mcp := filepath.Join(dir, "snapmural-mcp.exe")
	_, err = os.Stat(exe)
	update := err == nil
	wasOpen := launch.CloseWindow(paths.Port())
	if client.Running() {
		log("Stopping the running background app")
		if err := launch.Stop(); err != nil {
			return err
		}
	}
	if !strings.EqualFold(src, exe) {
		if err := copyRetry(src, exe); err != nil {
			return fmt.Errorf("copy to %s: %w", exe, err)
		}
		win := filepath.Join(from, launch.WindowExe)
		if _, err := os.Stat(win); err == nil {
			if err := copyRetry(win, filepath.Join(dir, launch.WindowExe)); err != nil {
				return fmt.Errorf("copy to %s: %w", dir, err)
			}
		}
	}
	log("Installed " + exe)
	if err := copyRetry(exe, mcp); err != nil {
		log("Claude extension binary is in use: turn the Snapmural extension off in Claude Desktop (Settings > Extensions) and run install again to update it")
	}
	pkg, err := PackExtension(dir, mcp, version)
	if err != nil {
		return err
	}
	log("Claude extension: " + pkg)
	if on, _ := launch.Autostart(); on || !update {
		if err := launch.SetAutostartExe(exe, true); err != nil {
			return err
		}
		log("Starts when you sign in (turn off in Settings)")
	}
	if _, err := os.Stat(filepath.Join(dir, launch.WindowExe)); err == nil {
		if err := register(dir, version); err != nil {
			return err
		}
		log("Added to the Start menu and to Installed apps")
	}
	cmd := exec.Command(exe, "start")
	cmd.SysProcAttr = &syscall.SysProcAttr{HideWindow: true}
	if out, err := cmd.CombinedOutput(); err != nil {
		return fmt.Errorf("start: %v: %s", err, out)
	}
	log("Background app running at " + client.Base)
	if wasOpen || !opt.NoOpen {
		openApp("")
	}
	return nil
}

// Uninstall stops Snapmural, removes start at sign-in, the Start menu entry
// and the scheduled task, and deletes the program folder (after this process
// exits). Settings in %USERPROFILE%\.snapmural are kept unless purge is set.
func Uninstall(purge bool, log func(string)) error {
	launch.CloseWindow(paths.Port())
	if client.Running() {
		if err := launch.Stop(); err != nil {
			return err
		}
	}
	log("Stopped the background app")
	if err := launch.SetAutostartExe("", false); err != nil {
		return err
	}
	launch.RemoveTask()
	unregister()
	log("Removed start at sign-in, the Start menu entry and the scheduled task")
	// Only the files Snapmural made go, and the folder if nothing else is in it.
	del := []string{`del /q ` + quoted(Dir(), "snapmural*.exe*", launch.WindowExe+"*", "Snapmural.mcpb", "manifest.json"), fmt.Sprintf(`rmdir "%s"`, Dir())}
	targets := []string{Dir()}
	if purge {
		if root, err := paths.Root(); err == nil {
			targets = append(targets, root)
			del = append(del, fmt.Sprintf(`rmdir /s /q "%s"`, root))
		}
	}
	// This exe may live in the folder being removed: delete after we exit.
	// Twice, because the dialog that says goodbye may still be open.
	// Raw command line: Go's argument quoting would mangle the quoted paths
	// for cmd. ping is the delay because timeout needs a console.
	all := strings.Join(del, " & ")
	c := exec.Command(filepath.Join(os.Getenv("SystemRoot"), "System32", "cmd.exe"))
	c.Dir = os.TempDir()
	c.SysProcAttr = &syscall.SysProcAttr{HideWindow: true,
		CmdLine: `cmd.exe /c "ping -n 4 127.0.0.1 >nul & ` + all + ` & ping -n 30 127.0.0.1 >nul & ` + all + `"`}
	if err := c.Start(); err != nil {
		return err
	}
	log("Removing " + strings.Join(targets, " and "))
	log("If Claude Desktop has the Snapmural extension, remove it in Settings > Extensions")
	return nil
}

func quoted(dir string, names ...string) string {
	for i, n := range names {
		names[i] = `"` + filepath.Join(dir, n) + `"`
	}
	return strings.Join(names, " ")
}

func copyRetry(src, dst string) error {
	var err error
	for i := 0; i < 15; i++ {
		if err = copyFile(src, dst); err == nil {
			return nil
		}
		time.Sleep(200 * time.Millisecond)
	}
	return err
}

func copyFile(src, dst string) error {
	in, err := os.Open(src)
	if err != nil {
		return err
	}
	defer in.Close()
	tmp := dst + ".new"
	out, err := os.Create(tmp)
	if err != nil {
		return err
	}
	if _, err := io.Copy(out, in); err != nil {
		out.Close()
		os.Remove(tmp)
		return err
	}
	if err := out.Close(); err != nil {
		return err
	}
	return os.Rename(tmp, dst)
}

// LaunchedFromExplorer reports whether this console was created just for
// this process (double-click), as opposed to a terminal.
func LaunchedFromExplorer() bool {
	ids := make([]uint32, 4)
	r, _, _ := procGetConsoleProcessList.Call(uintptr(unsafe.Pointer(&ids[0])), uintptr(len(ids)))
	return r == 1
}

var procGetConsoleProcessList = windows.NewLazySystemDLL("kernel32.dll").NewProc("GetConsoleProcessList")

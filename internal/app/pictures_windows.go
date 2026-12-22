package app

import "golang.org/x/sys/windows"

// picturesDir is the user's Pictures folder, wherever Windows keeps it.
func picturesDir() string {
	p, _ := windows.KnownFolderPath(windows.FOLDERID_Pictures, 0)
	return p
}

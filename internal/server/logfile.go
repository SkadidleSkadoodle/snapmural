package server

import (
	"os"
	"sync"
)

// logFile is snapmural.log. When it is full it becomes snapmural.log.old and a
// new one starts, so the two never take more than twice the limit.
type logFile struct {
	mu    sync.Mutex
	path  string
	limit int64
	f     *os.File
	size  int64
}

func openLog(path string, limit int64) (*logFile, error) {
	l := &logFile{path: path, limit: limit}
	return l, l.open()
}

func (l *logFile) open() error {
	f, err := os.OpenFile(l.path, os.O_CREATE|os.O_APPEND|os.O_WRONLY, 0o644)
	if err != nil {
		return err
	}
	l.f, l.size = f, 0
	if fi, err := f.Stat(); err == nil {
		l.size = fi.Size()
	}
	return nil
}

func (l *logFile) Write(p []byte) (int, error) {
	l.mu.Lock()
	defer l.mu.Unlock()
	if l.f != nil && l.size > 0 && l.size+int64(len(p)) > l.limit {
		l.f.Close()
		l.f = nil
		os.Rename(l.path, l.path+".old") // if it can't, the old file simply goes on
	}
	if l.f == nil {
		if err := l.open(); err != nil {
			return len(p), nil // logging must never stop the app
		}
	}
	n, err := l.f.Write(p)
	l.size += int64(n)
	return n, err
}

package main

import (
	"encoding/binary"
	"fmt"
	"net/http"
	"net/http/httptest"
	"os"
	"path/filepath"
	"strings"
	"testing"
)

func TestProcessAPI(t *testing.T) {
	root := t.TempDir()
	processDir := filepath.Join(root, "42")
	if err := os.Mkdir(processDir, 0755); err != nil {
		t.Fatal(err)
	}
	if err := os.WriteFile(filepath.Join(processDir, "status"), []byte("Name:\ttest\nPPid:\t1\nVmRSS:\t4 kB\n"), 0644); err != nil {
		t.Fatal(err)
	}
	if err := os.WriteFile(filepath.Join(processDir, "smaps"), []byte("1000-2000 rw-p 00000000 00:00 0 [heap]\nSize: 4 kB\nRss: 4 kB\nPss: 4 kB\nSwap: 0 kB\nShared_Clean: 0 kB\nShared_Dirty: 0 kB\nPrivate_Clean: 4 kB\nPrivate_Dirty: 0 kB\n"), 0644); err != nil {
		t.Fatal(err)
	}
	maps := fmt.Sprintf("0-%x rw-p 00000000 00:00 0 [heap]\n", os.Getpagesize())
	if err := os.WriteFile(filepath.Join(processDir, "maps"), []byte(maps), 0644); err != nil {
		t.Fatal(err)
	}
	pagemap := make([]byte, 8)
	binary.LittleEndian.PutUint64(pagemap, (uint64(1)<<63)|1)
	if err := os.WriteFile(filepath.Join(processDir, "pagemap"), pagemap, 0644); err != nil {
		t.Fatal(err)
	}
	if err := os.WriteFile(filepath.Join(root, "meminfo"), []byte("MemTotal: 1000 kB\nMemFree: 200 kB\nMemAvailable: 600 kB\nCached: 300 kB\nSlab: 40 kB\n"), 0644); err != nil {
		t.Fatal(err)
	}
	iomem := fmt.Sprintf("%08x-%08x : System RAM\n", os.Getpagesize(), 3*os.Getpagesize()-1)
	if err := os.WriteFile(filepath.Join(root, "iomem"), []byte(iomem), 0644); err != nil {
		t.Fatal(err)
	}
	flags := make([]byte, 24)
	binary.LittleEndian.PutUint64(flags[8:], 1<<12)
	if err := os.WriteFile(filepath.Join(root, "kpageflags"), flags, 0644); err != nil {
		t.Fatal(err)
	}
	handler := newHandler(root)
	for _, tc := range []struct {
		path   string
		status int
		body   string
	}{
		{"/api/processes", http.StatusOK, `"pid":42`},
		{"/api/memory", http.StatusOK, `"totalKb":1000`},
		{"/api/physical/overview", http.StatusOK, `"bins"`},
		{"/api/physical/process/42", http.StatusOK, `[1]`},
		{"/api/physical/mappers?startPfn=1&count=1", http.StatusOK, `"pid":42`},
		{"/api/physical/pages?startPfn=1&count=2", http.StatusOK, `"kind":"anonymous"`},
		{"/api/physical/pages?startPfn=1&count=513", http.StatusBadRequest, "1–512"},
		{"/api/processes/42/regions", http.StatusOK, `"path":"[heap]"`},
		{"/api/processes/0/regions", http.StatusBadRequest, "positive integer"},
		{"/api/processes/99/regions", http.StatusNotFound, "no longer exists"},
	} {
		response := httptest.NewRecorder()
		handler.ServeHTTP(response, httptest.NewRequest(http.MethodGet, tc.path, nil))
		if response.Code != tc.status || !strings.Contains(response.Body.String(), tc.body) {
			t.Errorf("%s: got %d %s", tc.path, response.Code, response.Body.String())
		}
	}
}

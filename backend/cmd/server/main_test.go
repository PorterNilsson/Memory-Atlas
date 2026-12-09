package main

import (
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
	handler := newHandler(root)
	for _, tc := range []struct {
		path   string
		status int
		body   string
	}{
		{"/api/processes", http.StatusOK, `"pid":42`},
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

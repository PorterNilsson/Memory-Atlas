package proc

import (
	"os"
	"path/filepath"
	"testing"
)

func TestReadMemoryInfoRejectsImpossibleTotals(t *testing.T) {
	root := t.TempDir()
	path := filepath.Join(root, "meminfo")
	if err := os.WriteFile(path, []byte("MemTotal: 100 kB\nMemFree: 120 kB\nMemAvailable: 70 kB\nCached: 20 kB\nSlab: 10 kB\n"), 0644); err != nil {
		t.Fatal(err)
	}
	if _, err := ReadMemoryInfo(root); err == nil {
		t.Fatal("expected inconsistent memory totals to be rejected")
	}
}

func TestReadMemoryInfoAllowsReservedFreeMemory(t *testing.T) {
	root := t.TempDir()
	path := filepath.Join(root, "meminfo")
	if err := os.WriteFile(path, []byte("MemTotal: 100 kB\nMemFree: 80 kB\nMemAvailable: 70 kB\nCached: 20 kB\nSlab: 10 kB\n"), 0644); err != nil {
		t.Fatal(err)
	}
	info, err := ReadMemoryInfo(root)
	if err != nil || info.FreeKB != 80 || info.AvailableKB != 70 {
		t.Fatalf("unexpected memory info: %+v, %v", info, err)
	}
}

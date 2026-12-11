package proc

import (
	"encoding/binary"
	"os"
	"path/filepath"
	"testing"
)

func TestReadPhysicalMemory(t *testing.T) {
	root := t.TempDir()
	if err := os.WriteFile(filepath.Join(root, "iomem"), []byte("00001000-00002fff : System RAM\n  00002000-00002fff : reserved\n"), 0644); err != nil {
		t.Fatal(err)
	}
	ranges, err := ReadRAMRanges(root)
	if err != nil || len(ranges) != 1 || ranges[0].Start != "0x1000" || ranges[0].End != "0x3000" {
		t.Fatalf("unexpected RAM ranges: %+v, %v", ranges, err)
	}
	flags := make([]byte, 32)
	binary.LittleEndian.PutUint64(flags[8:], 1<<12)
	binary.LittleEndian.PutUint64(flags[16:], 1<<7)
	binary.LittleEndian.PutUint64(flags[24:], 1<<10)
	if err := os.WriteFile(filepath.Join(root, "kpageflags"), flags, 0644); err != nil {
		t.Fatal(err)
	}
	pages, err := ReadPhysicalPages(root, 1, 3)
	if err != nil || len(pages) != 3 || pages[0].Kind != "anonymous" || pages[1].Kind != "slab" || pages[2].Kind != "free" {
		t.Fatalf("unexpected physical pages: %+v, %v", pages, err)
	}
}

func TestReservedPageFlag(t *testing.T) {
	if got := pageKind(1 << 32); got != "reserved" {
		t.Fatalf("bit 32 classified as %q, want reserved", got)
	}
}

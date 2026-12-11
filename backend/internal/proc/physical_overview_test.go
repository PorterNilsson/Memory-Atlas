package proc

import (
	"encoding/binary"
	"os"
	"path/filepath"
	"testing"
)

func TestReadPhysicalOverviewCountsPageFlags(t *testing.T) {
	root := t.TempDir()
	flags := make([]byte, 5*8)
	binary.LittleEndian.PutUint64(flags[8:], 1<<10)
	binary.LittleEndian.PutUint64(flags[16:], 1<<10)
	binary.LittleEndian.PutUint64(flags[24:], 1<<7)
	binary.LittleEndian.PutUint64(flags[32:], 1<<12)
	if err := os.WriteFile(filepath.Join(root, "kpageflags"), flags, 0644); err != nil {
		t.Fatal(err)
	}
	bins, err := ReadPhysicalOverview(root, []RAMRange{{Start: "0x1000", End: "0x5000"}}, 4096)
	if err != nil || len(bins) != 4 || bins[0].Counts["free"] != 1 || bins[2].Counts["slab"] != 1 || bins[2].FirstKernelPFN == nil || *bins[2].FirstKernelPFN != 3 || bins[3].Counts["anonymous"] != 1 {
		t.Fatalf("unexpected overview: %+v, %v", bins, err)
	}
}

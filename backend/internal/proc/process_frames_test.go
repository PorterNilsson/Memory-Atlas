package proc

import (
	"encoding/binary"
	"os"
	"path/filepath"
	"testing"
)

func TestProcessFramesReverseMapping(t *testing.T) {
	root := t.TempDir()
	for _, pid := range []string{"1", "2"} {
		dir := filepath.Join(root, pid)
		if err := os.Mkdir(dir, 0755); err != nil {
			t.Fatal(err)
		}
		if err := os.WriteFile(filepath.Join(dir, "status"), []byte("Name:\ttest\nPPid:\t0\nVmSize:\t8 kB\nVmRSS:\t4 kB\n"), 0644); err != nil {
			t.Fatal(err)
		}
		if err := os.WriteFile(filepath.Join(dir, "maps"), []byte("1000-3000 rw-p 00000000 00:00 0 [heap]\n"), 0644); err != nil {
			t.Fatal(err)
		}
		entries := make([]byte, 24)
		binary.LittleEndian.PutUint64(entries[8:], (uint64(1)<<63)|7)
		if pid == "1" {
			binary.LittleEndian.PutUint64(entries[16:], (uint64(1)<<63)|8)
		}
		if err := os.WriteFile(filepath.Join(dir, "pagemap"), entries, 0644); err != nil {
			t.Fatal(err)
		}
	}
	frames, err := ReadProcessFrames(root, 1, 4096)
	if err != nil || len(frames) != 2 || frames[0] != 7 || frames[1] != 8 {
		t.Fatalf("unexpected frames: %v, %v", frames, err)
	}
	mappers, skipped, err := ReadNeighborhoodMappers(root, 7, 2, 4096)
	if err != nil || skipped != 0 || len(mappers) != 3 || mappers[0].PFN != 7 || mappers[1].PFN != 8 || mappers[2].PFN != 7 {
		t.Fatalf("unexpected mappers: %+v, skipped %d, %v", mappers, skipped, err)
	}
}

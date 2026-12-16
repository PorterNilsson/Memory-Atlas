package proc

import (
	"bufio"
	"encoding/binary"
	"fmt"
	"math"
	"os"
	"path/filepath"
	"regexp"
	"strconv"
)

type RAMRange struct {
	Start string `json:"start"`
	End   string `json:"end"`
}

type PhysicalPage struct {
	PFN   uint64 `json:"pfn"`
	Flags string `json:"flags"`
	Kind  string `json:"kind"`
}

var ramLine = regexp.MustCompile(`^\s*([0-9a-fA-F]+)-([0-9a-fA-F]+)\s*:\s*System RAM\s*$`)

func ReadRAMRanges(root string) ([]RAMRange, error) {
	file, err := os.Open(filepath.Join(root, "iomem"))
	if err != nil {
		return nil, err
	}
	defer file.Close()
	var ranges []RAMRange
	scanner := bufio.NewScanner(file)
	for scanner.Scan() {
		match := ramLine.FindStringSubmatch(scanner.Text())
		if match == nil {
			continue
		}
		start, err := strconv.ParseUint(match[1], 16, 64)
		if err != nil {
			return nil, err
		}
		end, err := strconv.ParseUint(match[2], 16, 64)
		if err != nil || end < start || end == ^uint64(0) {
			return nil, fmt.Errorf("invalid RAM range: %s", scanner.Text())
		}
		if start == 0 && end == 0 { // Unprivileged /proc/iomem may hide addresses.
			continue
		}
		ranges = append(ranges, RAMRange{
			Start: fmt.Sprintf("0x%x", start),
			End:   fmt.Sprintf("0x%x", end+1),
		})
	}
	if err := scanner.Err(); err != nil {
		return nil, err
	}
	if len(ranges) == 0 {
		return nil, fmt.Errorf("no visible System RAM ranges in iomem")
	}
	return ranges, nil
}

func ReadPhysicalPages(root string, startPFN uint64, count int) ([]PhysicalPage, error) {
	if count < 1 || count > 512 || startPFN > uint64(math.MaxInt64/8)-uint64(count) {
		return nil, fmt.Errorf("invalid page range")
	}
	file, err := os.Open(filepath.Join(root, "kpageflags"))
	if err != nil {
		return nil, err
	}
	defer file.Close()
	buf := make([]byte, count*8)
	if _, err := file.ReadAt(buf, int64(startPFN*8)); err != nil {
		return nil, err
	}
	pages := make([]PhysicalPage, count)
	for i := range pages {
		flags := binary.LittleEndian.Uint64(buf[i*8:])
		pages[i] = PhysicalPage{
			PFN:   startPFN + uint64(i),
			Flags: fmt.Sprintf("0x%x", flags),
			Kind:  pageKind(flags),
		}
	}
	return pages, nil
}

func pageKind(flags uint64) string {
	kinds := [...]string{"free", "slab", "page table", "anonymous", "non-anon LRU", "reserved", "other"}
	return kinds[pageKindID(flags)]
}

func pageKindID(flags uint64) uint8 {
	has := func(bit uint) bool { return flags&(1<<bit) != 0 }
	switch {
	case has(20):
		return 6
	case has(10):
		return 0
	case has(7):
		return 1
	case has(26):
		return 2
	case has(12):
		return 3
	case has(5):
		return 4
	case has(32):
		return 5
	default:
		return 6
	}
}

package proc

import (
	"bufio"
	"encoding/binary"
	"fmt"
	"os"
	"path/filepath"
	"sort"
	"strconv"
)

type PhysicalMapper struct {
	PFN            uint64 `json:"pfn"`
	PID            int    `json:"pid"`
	Name           string `json:"name"`
	VirtualAddress string `json:"virtualAddress"`
	Path           string `json:"path"`
}

func ReadProcessFrames(root string, pid int, pageSize uint64) ([]uint64, error) {
	seen := make(map[uint64]bool)
	err := walkProcessFrames(root, pid, pageSize, func(pfn, _ uint64, _ string) {
		seen[pfn] = true
	})
	if err != nil {
		return nil, err
	}
	frames := make([]uint64, 0, len(seen))
	for pfn := range seen {
		frames = append(frames, pfn)
	}
	sort.Slice(frames, func(i, j int) bool { return frames[i] < frames[j] })
	return frames, nil
}

func ReadProcessMappings(root string, pid int, pageSize uint64) ([]PhysicalMapper, error) {
	processes, err := ListProcesses(root)
	if err != nil {
		return nil, err
	}
	name := "unknown"
	for _, process := range processes {
		if process.PID == pid {
			name = process.Name
			break
		}
	}
	mappings := make([]PhysicalMapper, 0)
	err = walkProcessFrames(root, pid, pageSize, func(pfn, virtual uint64, path string) {
		mappings = append(mappings, PhysicalMapper{
			PFN: pfn, PID: pid, Name: name,
			VirtualAddress: fmt.Sprintf("0x%x", virtual), Path: path,
		})
	})
	if err != nil {
		return nil, err
	}
	sort.Slice(mappings, func(i, j int) bool {
		if mappings[i].PFN != mappings[j].PFN {
			return mappings[i].PFN < mappings[j].PFN
		}
		return mappings[i].VirtualAddress < mappings[j].VirtualAddress
	})
	return mappings, nil
}

func ReadNeighborhoodMappers(root string, startPFN uint64, count int, pageSize uint64) ([]PhysicalMapper, int, error) {
	processes, err := ListProcesses(root)
	if err != nil {
		return nil, 0, err
	}
	mappers := make([]PhysicalMapper, 0)
	skipped := 0
	for _, process := range processes {
		err := walkProcessFrames(root, process.PID, pageSize, func(pfn, virtual uint64, path string) {
			if pfn >= startPFN && pfn-startPFN < uint64(count) {
				mappers = append(mappers, PhysicalMapper{
					PFN: pfn, PID: process.PID, Name: process.Name,
					VirtualAddress: fmt.Sprintf("0x%x", virtual), Path: path,
				})
			}
		})
		if err != nil {
			skipped++ // Processes can exit or deny pagemap access during the scan.
		}
	}
	return mappers, skipped, nil
}

func walkProcessFrames(root string, pid int, pageSize uint64, visit func(uint64, uint64, string)) error {
	if pageSize == 0 {
		return fmt.Errorf("invalid page size")
	}
	dir := filepath.Join(root, strconv.Itoa(pid))
	maps, err := os.Open(filepath.Join(dir, "maps"))
	if err != nil {
		return err
	}
	defer maps.Close()
	pagemap, err := os.Open(filepath.Join(dir, "pagemap"))
	if err != nil {
		return err
	}
	defer pagemap.Close()
	buf := make([]byte, 4096*8)
	scanner := bufio.NewScanner(maps)
	scanner.Buffer(make([]byte, 4096), 1024*1024)
	for scanner.Scan() {
		match := regionHeader.FindStringSubmatch(scanner.Text())
		if match == nil {
			continue
		}
		start, err := strconv.ParseUint(match[1], 16, 64)
		if err != nil {
			return err
		}
		end, err := strconv.ParseUint(match[2], 16, 64)
		if err != nil || end < start {
			return fmt.Errorf("invalid maps range for PID %d", pid)
		}
		for virtual := start; virtual < end; {
			count := int(min(uint64(4096), (end-virtual)/pageSize))
			if count == 0 {
				break
			}
			if _, err := pagemap.ReadAt(buf[:count*8], int64((virtual/pageSize)*8)); err != nil {
				return err
			}
			for i := 0; i < count; i++ {
				entry := binary.LittleEndian.Uint64(buf[i*8:])
				if entry&(uint64(1)<<63) != 0 {
					visit(entry&((uint64(1)<<55)-1), virtual+uint64(i)*pageSize, match[4])
				}
			}
			virtual += uint64(count) * pageSize
		}
	}
	return scanner.Err()
}

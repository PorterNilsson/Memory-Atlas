package proc

import (
	"bufio"
	"fmt"
	"os"
	"path/filepath"
	"strings"
)

type MemoryInfo struct {
	TotalKB     uint64 `json:"totalKb"`
	FreeKB      uint64 `json:"freeKb"`
	AvailableKB uint64 `json:"availableKb"`
	CachedKB    uint64 `json:"cachedKb"`
	SlabKB      uint64 `json:"slabKb"`
}

func ReadMemoryInfo(root string) (MemoryInfo, error) {
	file, err := os.Open(filepath.Join(root, "meminfo"))
	if err != nil {
		return MemoryInfo{}, err
	}
	defer file.Close()

	var info MemoryInfo
	seen := make(map[string]bool)
	scanner := bufio.NewScanner(file)
	for scanner.Scan() {
		key, value, ok := strings.Cut(scanner.Text(), ":")
		if !ok {
			continue
		}
		switch key {
		case "MemTotal", "MemFree", "MemAvailable", "Cached", "Slab":
			n, err := parseKB(strings.TrimSpace(value))
			if err != nil {
				return MemoryInfo{}, fmt.Errorf("meminfo %s: %w", key, err)
			}
			seen[key] = true
			switch key {
			case "MemTotal":
				info.TotalKB = n
			case "MemFree":
				info.FreeKB = n
			case "MemAvailable":
				info.AvailableKB = n
			case "Cached":
				info.CachedKB = n
			case "Slab":
				info.SlabKB = n
			}
		}
	}
	if err := scanner.Err(); err != nil {
		return MemoryInfo{}, err
	}
	for _, key := range []string{"MemTotal", "MemFree", "MemAvailable", "Cached", "Slab"} {
		if !seen[key] {
			return MemoryInfo{}, fmt.Errorf("meminfo lacks %s", key)
		}
	}
	if info.TotalKB == 0 || info.FreeKB > info.TotalKB || info.AvailableKB > info.TotalKB {
		return MemoryInfo{}, fmt.Errorf("inconsistent meminfo totals")
	}
	return info, nil
}

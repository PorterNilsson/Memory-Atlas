package proc

import (
	"bufio"
	"fmt"
	"io"
	"os"
	"path/filepath"
	"regexp"
	"sort"
	"strconv"
	"strings"
)

type Process struct {
	PID      int     `json:"pid"`
	PPID     int     `json:"ppid"`
	Name     string  `json:"name"`
	VmSizeKB *uint64 `json:"vmSizeKb"`
	RSSKB    *uint64 `json:"rssKb"`
}

type Region struct {
	Start          string `json:"start"`
	End            string `json:"end"`
	Perms          string `json:"perms"`
	Path           string `json:"path"`
	SizeKB         uint64 `json:"sizeKb"`
	RSSKB          uint64 `json:"rssKb"`
	PSSKB          uint64 `json:"pssKb"`
	SwapKB         uint64 `json:"swapKb"`
	SharedCleanKB  uint64 `json:"sharedCleanKb"`
	SharedDirtyKB  uint64 `json:"sharedDirtyKb"`
	PrivateCleanKB uint64 `json:"privateCleanKb"`
	PrivateDirtyKB uint64 `json:"privateDirtyKb"`
}

var regionHeader = regexp.MustCompile(`^([0-9a-fA-F]+)-([0-9a-fA-F]+)\s+(\S+)\s+\S+\s+\S+\s+\d+\s*(.*)$`)

func ListProcesses(root string) ([]Process, error) {
	entries, err := os.ReadDir(root)
	if err != nil {
		return nil, err
	}

	processes := make([]Process, 0)
	for _, entry := range entries {
		pid, err := strconv.Atoi(entry.Name())
		if err != nil || pid <= 0 || !entry.IsDir() {
			continue
		}
		file, err := os.Open(filepath.Join(root, entry.Name(), "status"))
		if err != nil { // A process may have exited between listing and reading.
			continue
		}
		process, parseErr := parseStatus(file, pid)
		closeErr := file.Close()
		if parseErr == nil && closeErr == nil {
			// Kernel threads have no userspace address space or RSS to inspect.
			hasVirtualMemory := process.VmSizeKB != nil && *process.VmSizeKB > 0
			hasResidentMemory := process.RSSKB != nil && *process.RSSKB > 0
			if !hasVirtualMemory && !hasResidentMemory {
				continue
			}
			processes = append(processes, process)
		}
	}

	sort.Slice(processes, func(i, j int) bool {
		a, b := processes[i], processes[j]
		if a.RSSKB == nil {
			return false
		}
		if b.RSSKB == nil {
			return true
		}
		if *a.RSSKB != *b.RSSKB {
			return *a.RSSKB > *b.RSSKB
		}
		return a.PID < b.PID
	})
	return processes, nil
}

func parseStatus(reader io.Reader, pid int) (Process, error) {
	process := Process{PID: pid}
	seenName, seenPPID := false, false
	scanner := bufio.NewScanner(reader)
	for scanner.Scan() {
		key, value, ok := strings.Cut(scanner.Text(), ":")
		if !ok {
			continue
		}
		value = strings.TrimSpace(value)
		switch key {
		case "Name":
			process.Name, seenName = value, value != ""
		case "PPid":
			parent, err := strconv.Atoi(value)
			if err != nil {
				return Process{}, fmt.Errorf("invalid parent PID %q: %w", value, err)
			}
			process.PPID = parent
			seenPPID = true
		case "VmSize":
			n, err := parseKB(value)
			if err != nil {
				return Process{}, err
			}
			process.VmSizeKB = &n
		case "VmRSS":
			n, err := parseKB(value)
			if err != nil {
				return Process{}, err
			}
			process.RSSKB = &n
		}
	}
	if err := scanner.Err(); err != nil {
		return Process{}, err
	}
	if !seenName || !seenPPID {
		return Process{}, fmt.Errorf("status for PID %d lacks name or parent PID", pid)
	}
	return process, nil
}

func ReadRegions(root string, pid int) ([]Region, error) {
	file, err := os.Open(filepath.Join(root, strconv.Itoa(pid), "smaps"))
	if err != nil {
		return nil, err
	}
	defer file.Close()
	return parseRegions(file)
}

func parseRegions(reader io.Reader) ([]Region, error) {
	regions := make([]Region, 0)
	var current *Region
	var seen map[string]bool
	finish := func() error {
		if current == nil {
			return nil
		}
		for _, key := range []string{"Size", "Rss", "Pss", "Swap", "Shared_Clean", "Shared_Dirty", "Private_Clean", "Private_Dirty"} {
			if !seen[key] {
				return fmt.Errorf("region %s lacks %s", current.Start, key)
			}
		}
		regions = append(regions, *current)
		return nil
	}

	scanner := bufio.NewScanner(reader)
	scanner.Buffer(make([]byte, 4096), 1024*1024)
	for scanner.Scan() {
		line := scanner.Text()
		if match := regionHeader.FindStringSubmatch(line); match != nil {
			if err := finish(); err != nil {
				return nil, err
			}
			start, err := strconv.ParseUint(match[1], 16, 64)
			if err != nil {
				return nil, err
			}
			end, err := strconv.ParseUint(match[2], 16, 64)
			if err != nil || end <= start {
				return nil, fmt.Errorf("invalid region address range: %s", line)
			}
			current = &Region{
				Start: fmt.Sprintf("0x%x", start),
				End:   fmt.Sprintf("0x%x", end),
				Perms: match[3],
				Path:  match[4],
			}
			seen = make(map[string]bool)
			continue
		}
		if current == nil {
			continue
		}
		key, value, ok := strings.Cut(line, ":")
		if !ok {
			continue
		}
		if key != "Size" && key != "Rss" && key != "Pss" && key != "Swap" && key != "Shared_Clean" && key != "Shared_Dirty" && key != "Private_Clean" && key != "Private_Dirty" {
			continue
		}
		n, err := parseKB(strings.TrimSpace(value))
		if err != nil {
			return nil, fmt.Errorf("region %s %s: %w", current.Start, key, err)
		}
		seen[key] = true
		switch key {
		case "Size":
			current.SizeKB = n
		case "Rss":
			current.RSSKB = n
		case "Pss":
			current.PSSKB = n
		case "Swap":
			current.SwapKB = n
		case "Shared_Clean":
			current.SharedCleanKB = n
		case "Shared_Dirty":
			current.SharedDirtyKB = n
		case "Private_Clean":
			current.PrivateCleanKB = n
		case "Private_Dirty":
			current.PrivateDirtyKB = n
		}
	}
	if err := scanner.Err(); err != nil {
		return nil, err
	}
	if err := finish(); err != nil {
		return nil, err
	}
	return regions, nil
}

func parseKB(value string) (uint64, error) {
	fields := strings.Fields(value)
	if len(fields) != 2 || fields[1] != "kB" {
		return 0, fmt.Errorf("invalid kilobyte value %q", value)
	}
	return strconv.ParseUint(fields[0], 10, 64)
}

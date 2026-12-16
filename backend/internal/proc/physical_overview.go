package proc

import (
	"encoding/base64"
	"encoding/binary"
	"fmt"
	"math"
	"os"
	"path/filepath"
	"strconv"
)

type PhysicalRangeMap struct {
	StartPFN  uint64 `json:"startPfn"`
	PageCount uint64 `json:"pageCount"`
	Kinds     string `json:"kinds"`
}

// ReadPhysicalRangeMaps returns two 4-bit page-kind IDs per byte, base64 encoded.
func ReadPhysicalRangeMaps(root string, ranges []RAMRange, pageSize uint64) ([]PhysicalRangeMap, error) {
	file, err := os.Open(filepath.Join(root, "kpageflags"))
	if err != nil {
		return nil, err
	}
	defer file.Close()

	out := make([]PhysicalRangeMap, 0, len(ranges))
	buf := make([]byte, 8192*8)
	for _, r := range ranges {
		start, end, err := rangePFNs(r, pageSize)
		if err != nil {
			return nil, err
		}
		pageCount := end - start
		if pageCount == 0 {
			continue
		}
		packed := make([]byte, (pageCount+1)/2)
		for offset := uint64(0); offset < pageCount; {
			count := int(min(uint64(8192), pageCount-offset))
			pfn := start + offset
			if pfn > math.MaxInt64/8 {
				return nil, fmt.Errorf("physical address too large")
			}
			if _, err := file.ReadAt(buf[:count*8], int64(pfn*8)); err != nil {
				return nil, err
			}
			for i := 0; i < count; i++ {
				id := pageKindID(binary.LittleEndian.Uint64(buf[i*8:]))
				index := offset + uint64(i)
				if index%2 == 0 {
					packed[index/2] = id
				} else {
					packed[index/2] |= id << 4
				}
			}
			offset += uint64(count)
		}
		out = append(out, PhysicalRangeMap{
			StartPFN: start, PageCount: pageCount,
			Kinds: base64.StdEncoding.EncodeToString(packed),
		})
	}
	if len(out) == 0 {
		return nil, fmt.Errorf("no complete RAM pages")
	}
	return out, nil
}

type PhysicalBin struct {
	StartPFN       uint64         `json:"startPfn"`
	PageCount      uint64         `json:"pageCount"`
	Counts         map[string]int `json:"counts"`
	FirstKernelPFN *uint64        `json:"firstKernelPfn,omitempty"`
}

func ReadPhysicalOverview(root string, ranges []RAMRange, pageSize uint64) ([]PhysicalBin, error) {
	var total uint64
	for _, r := range ranges {
		start, end, err := rangePFNs(r, pageSize)
		if err != nil {
			return nil, err
		}
		total += end - start
	}
	if total == 0 {
		return nil, fmt.Errorf("no complete RAM pages")
	}
	pagesPerBin := max(uint64(1), (total+1023)/1024)
	file, err := os.Open(filepath.Join(root, "kpageflags"))
	if err != nil {
		return nil, err
	}
	defer file.Close()
	bins := make([]PhysicalBin, 0, 1024+len(ranges))
	buf := make([]byte, 8192*8)
	for _, r := range ranges {
		start, end, _ := rangePFNs(r, pageSize)
		for pfn := start; pfn < end; {
			binEnd := min(end, pfn+pagesPerBin)
			bin := PhysicalBin{StartPFN: pfn, PageCount: binEnd - pfn, Counts: make(map[string]int)}
			for offset := pfn; offset < binEnd; {
				count := int(min(8192, binEnd-offset))
				if offset > math.MaxInt64/8 {
					return nil, fmt.Errorf("physical address too large")
				}
				if _, err := file.ReadAt(buf[:count*8], int64(offset*8)); err != nil {
					return nil, err
				}
				for i := 0; i < count; i++ {
					kind := pageKind(binary.LittleEndian.Uint64(buf[i*8:]))
					bin.Counts[kind]++
					if bin.FirstKernelPFN == nil && (kind == "slab" || kind == "page table") {
						pfn := offset + uint64(i)
						bin.FirstKernelPFN = &pfn
					}
				}
				offset += uint64(count)
			}
			bins = append(bins, bin)
			pfn = binEnd
		}
	}
	return bins, nil
}

func rangePFNs(r RAMRange, pageSize uint64) (uint64, uint64, error) {
	start, err := strconv.ParseUint(r.Start, 0, 64)
	if err != nil {
		return 0, 0, err
	}
	end, err := strconv.ParseUint(r.End, 0, 64)
	if err != nil || pageSize == 0 || end < start {
		return 0, 0, fmt.Errorf("invalid physical RAM range")
	}
	return (start + pageSize - 1) / pageSize, end / pageSize, nil
}

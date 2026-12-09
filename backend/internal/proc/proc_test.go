package proc

import (
	"os"
	"path/filepath"
	"strings"
	"testing"
)

func TestListProcessesSkipsExitedAndKeepsUnknownMemory(t *testing.T) {
	root := t.TempDir()
	for pid, status := range map[string]string{
		"12": "Name:\tworker\nPPid:\t1\nVmSize:\t800 kB\nVmRSS:\t200 kB\n",
		"7":  "Name:\tkthreadd\nPPid:\t0\n",
		"9":  "Name:\texited\nPPid:\t1\nVmRSS:\tbad\n",
	} {
		dir := filepath.Join(root, pid)
		if err := os.Mkdir(dir, 0755); err != nil {
			t.Fatal(err)
		}
		if err := os.WriteFile(filepath.Join(dir, "status"), []byte(status), 0644); err != nil {
			t.Fatal(err)
		}
	}
	processes, err := ListProcesses(root)
	if err != nil {
		t.Fatal(err)
	}
	if len(processes) != 2 || processes[0].PID != 12 || processes[1].PID != 7 {
		t.Fatalf("unexpected processes: %+v", processes)
	}
	if processes[0].RSSKB == nil || *processes[0].RSSKB != 200 {
		t.Fatalf("unexpected RSS: %+v", processes[0].RSSKB)
	}
	if processes[1].RSSKB != nil {
		t.Fatalf("kernel thread should have unknown RSS: %+v", processes[1].RSSKB)
	}
}

func TestParseRegionsPreservesPathWithSpaces(t *testing.T) {
	smaps := "7f000000-7f002000 rw-p 00000000 00:00 0 /tmp/a file (deleted)\n" +
		"Size:                  8 kB\n" +
		"Rss:                   8 kB\n" +
		"Pss:                   6 kB\n" +
		"Swap:                  0 kB\n" +
		"Shared_Clean:          4 kB\n" +
		"Shared_Dirty:          0 kB\n" +
		"Private_Clean:         4 kB\n" +
		"Private_Dirty:         0 kB\n" +
		"VmFlags: rd wr\n"
	regions, err := parseRegions(strings.NewReader(smaps))
	if err != nil {
		t.Fatal(err)
	}
	if len(regions) != 1 || regions[0].Path != "/tmp/a file (deleted)" || regions[0].RSSKB != 8 || regions[0].SharedCleanKB != 4 || regions[0].PrivateCleanKB != 4 || regions[0].Start != "0x7f000000" {
		t.Fatalf("unexpected regions: %+v", regions)
	}
}

func TestParseRegionsRejectsMissingMetrics(t *testing.T) {
	_, err := parseRegions(strings.NewReader("1000-2000 rw-p 00000000 00:00 0\nSize: 4 kB\n"))
	if err == nil || !strings.Contains(err.Error(), "lacks Rss") {
		t.Fatalf("expected missing RSS error, got %v", err)
	}
}

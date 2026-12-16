package history

import (
	"os"
	"path/filepath"
	"strings"
	"testing"
	"time"
)

func TestCapturePersistsAndSeparatesPIDReuse(t *testing.T) {
	root := t.TempDir()
	dir := filepath.Join(root, "42")
	if err := os.Mkdir(dir, 0755); err != nil {
		t.Fatal(err)
	}
	write := func(name, value string) {
		t.Helper()
		if err := os.WriteFile(filepath.Join(dir, name), []byte(value), 0644); err != nil {
			t.Fatal(err)
		}
	}
	write("status", "Name:\tworker\nPPid:\t1\nVmRSS:\t8 kB\n")
	fields := make([]string, 20)
	for i := range fields {
		fields[i] = "0"
	}
	setProcess := func(start, pss string) {
		fields[19] = start
		write("stat", "42 (worker with space) "+strings.Join(fields, " ")+"\n")
		write("smaps_rollup", "0000-1000 ---p 0000 00:00 0\nPss: "+pss+" kB\n")
	}
	path := filepath.Join(t.TempDir(), "history.sqlite")
	store, err := Open(path)
	if err != nil {
		t.Fatal(err)
	}
	setProcess("100", "12")
	first := time.Unix(1000, 0)
	if err := store.Capture(root, first); err != nil {
		t.Fatal(err)
	}
	setProcess("100", "20")
	if err := store.Capture(root, first.Add(5*time.Second)); err != nil {
		t.Fatal(err)
	}
	if err := store.Close(); err != nil {
		t.Fatal(err)
	}
	store, err = Open(path)
	if err != nil {
		t.Fatal(err)
	}
	defer store.Close()
	series, err := store.Process(42, 100)
	if err != nil || len(series.Samples) != 2 || series.Samples[0].PSSKB != 12 || series.Samples[1].PSSKB != 20 {
		t.Fatalf("unexpected persisted series: %+v, %v", series, err)
	}
	setProcess("100", "4")
	if err := store.Capture(root, first.Add(10*time.Second)); err != nil {
		t.Fatal(err)
	}
	series, err = store.Process(42, 100)
	if err != nil || len(series.Samples) != 3 || series.Samples[2].PSSKB != 4 {
		t.Fatalf("lower PSS sample was not retained: %+v, %v", series, err)
	}
	setProcess("200", "4") // Same PID, new process.
	if err := store.Capture(root, first.Add(15*time.Second)); err != nil {
		t.Fatal(err)
	}
	series, err = store.Process(42, 0)
	if err != nil || len(series.Samples) != 1 || series.Samples[0].PSSKB != 4 {
		t.Fatalf("PID reuse mixed histories: %+v, %v", series, err)
	}
	processes, err := store.Processes()
	if err != nil || len(processes) != 2 || processes[0].StartTicks != 200 || processes[1].StartTicks != 100 {
		t.Fatalf("process identities missing from picker: %+v, %v", processes, err)
	}
	if err := store.Close(); err != nil {
		t.Fatal(err)
	}
	store, err = OpenFresh(path)
	if err != nil {
		t.Fatal(err)
	}
	defer store.Close()
	processes, err = store.Processes()
	if err != nil || len(processes) != 0 {
		t.Fatalf("history remained after fresh open: %+v, %v", processes, err)
	}
	series, err = store.Process(42, 0)
	if err != nil || len(series.Samples) != 0 {
		t.Fatalf("samples remained after fresh open: %+v, %v", series, err)
	}
}

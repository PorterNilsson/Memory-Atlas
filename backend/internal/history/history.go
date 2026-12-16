package history

import (
	"bufio"
	"context"
	"database/sql"
	"fmt"
	"os"
	"path/filepath"
	"strconv"
	"strings"
	"time"

	"github.com/PorterNilsson/Memory-Atlas/backend/internal/proc"
	_ "github.com/mattn/go-sqlite3"
)

type Sample struct {
	At    int64  `json:"at"`
	PSSKB uint64 `json:"pssKb"`
}

type Series struct {
	PID        int      `json:"pid"`
	StartTicks int64    `json:"startTicks"`
	Name       string   `json:"name"`
	Samples    []Sample `json:"samples"`
}

type Store struct {
	db *sql.DB
}

// OpenFresh removes any prior database and SQLite journal files before opening it.
func OpenFresh(path string) (*Store, error) {
	for _, suffix := range []string{"-wal", "-shm", "-journal", ""} {
		if err := os.Remove(path + suffix); err != nil && !os.IsNotExist(err) {
			return nil, fmt.Errorf("remove previous history database %q: %w", path+suffix, err)
		}
	}
	return Open(path)
}

func Open(path string) (*Store, error) {
	db, err := sql.Open("sqlite3", path)
	if err != nil {
		return nil, err
	}
	db.SetMaxOpenConns(1)
	_, err = db.Exec(`PRAGMA foreign_keys = ON;
		CREATE TABLE IF NOT EXISTS snapshots (
			id INTEGER PRIMARY KEY,
			taken_at INTEGER NOT NULL
		);
		CREATE TABLE IF NOT EXISTS process_samples (
			snapshot_id INTEGER NOT NULL REFERENCES snapshots(id),
			pid INTEGER NOT NULL,
			start_ticks INTEGER NOT NULL,
			name TEXT NOT NULL,
			pss_kb INTEGER NOT NULL,
			PRIMARY KEY (snapshot_id, pid)
		);
		CREATE INDEX IF NOT EXISTS process_history ON process_samples(pid, start_ticks, snapshot_id);`)
	if err != nil {
		db.Close()
		return nil, err
	}
	return &Store{db: db}, nil
}

func (s *Store) Close() error { return s.db.Close() }

type Process struct {
	PID        int    `json:"pid"`
	StartTicks int64  `json:"startTicks"`
	Name       string `json:"name"`
}

func (s *Store) Processes() ([]Process, error) {
	rows, err := s.db.Query(`SELECT samples.pid, samples.start_ticks, samples.name FROM process_samples AS samples
		JOIN (SELECT pid, start_ticks, MAX(snapshot_id) AS latest FROM process_samples
			GROUP BY pid, start_ticks) AS last
		ON samples.pid = last.pid AND samples.start_ticks = last.start_ticks
			AND samples.snapshot_id = last.latest
		ORDER BY samples.name, samples.pid, samples.start_ticks DESC`)
	if err != nil {
		return nil, err
	}
	defer rows.Close()
	processes := []Process{}
	for rows.Next() {
		var process Process
		if err := rows.Scan(&process.PID, &process.StartTicks, &process.Name); err != nil {
			return nil, err
		}
		processes = append(processes, process)
	}
	return processes, rows.Err()
}

// Capture reads each process's pre-summed PSS. Processes that exit or deny access
// while being read are skipped; one database transaction keeps each sample together.
func (s *Store) Capture(root string, at time.Time) error {
	processes, err := proc.ListProcesses(root)
	if err != nil {
		return err
	}
	tx, err := s.db.Begin()
	if err != nil {
		return err
	}
	defer tx.Rollback()
	result, err := tx.Exec(`INSERT INTO snapshots(taken_at) VALUES (?)`, at.UnixMilli())
	if err != nil {
		return err
	}
	snapshotID, err := result.LastInsertId()
	if err != nil {
		return err
	}
	for _, process := range processes {
		start, err := readStartTicks(root, process.PID)
		if err != nil {
			continue
		}
		pss, err := readPSS(root, process.PID)
		if err != nil {
			continue
		}
		confirmed, err := readStartTicks(root, process.PID)
		if err != nil || confirmed != start { // PID changed while being sampled.
			continue
		}
		if _, err := tx.Exec(`INSERT INTO process_samples(snapshot_id, pid, start_ticks, name, pss_kb)
			VALUES (?, ?, ?, ?, ?)`, snapshotID, process.PID, start, process.Name, pss); err != nil {
			return err
		}
	}
	return tx.Commit()
}

func (s *Store) Process(pid int, startTicks int64) (Series, error) {
	series := Series{PID: pid, Samples: []Sample{}}
	var err error
	if startTicks == 0 {
		err = s.db.QueryRow(`SELECT start_ticks, name FROM process_samples
			WHERE pid = ? ORDER BY snapshot_id DESC LIMIT 1`, pid).Scan(&series.StartTicks, &series.Name)
	} else {
		err = s.db.QueryRow(`SELECT start_ticks, name FROM process_samples
			WHERE pid = ? AND start_ticks = ? ORDER BY snapshot_id DESC LIMIT 1`, pid, startTicks).Scan(&series.StartTicks, &series.Name)
	}
	if err == sql.ErrNoRows {
		return series, nil
	}
	if err != nil {
		return series, err
	}
	rows, err := s.db.Query(`SELECT taken_at, pss_kb FROM (
		SELECT snapshots.taken_at, process_samples.pss_kb
		FROM process_samples JOIN snapshots ON snapshots.id = process_samples.snapshot_id
		WHERE pid = ? AND start_ticks = ? ORDER BY snapshot_id DESC LIMIT 720
	) ORDER BY taken_at`, pid, series.StartTicks)
	if err != nil {
		return series, err
	}
	defer rows.Close()
	for rows.Next() {
		var sample Sample
		if err := rows.Scan(&sample.At, &sample.PSSKB); err != nil {
			return series, err
		}
		series.Samples = append(series.Samples, sample)
	}
	return series, rows.Err()
}

func readStartTicks(root string, pid int) (int64, error) {
	data, err := os.ReadFile(filepath.Join(root, strconv.Itoa(pid), "stat"))
	if err != nil {
		return 0, err
	}
	end := strings.LastIndexByte(string(data), ')')
	if end < 0 {
		return 0, fmt.Errorf("invalid stat for PID %d", pid)
	}
	fields := strings.Fields(string(data[end+1:]))
	if len(fields) < 20 { // Field 22 is index 19 after the command name.
		return 0, fmt.Errorf("stat for PID %d lacks start time", pid)
	}
	return strconv.ParseInt(fields[19], 10, 64)
}

func readPSS(root string, pid int) (uint64, error) {
	file, err := os.Open(filepath.Join(root, strconv.Itoa(pid), "smaps_rollup"))
	if err != nil {
		return 0, err
	}
	defer file.Close()
	scanner := bufio.NewScanner(file)
	for scanner.Scan() {
		value, ok := strings.CutPrefix(scanner.Text(), "Pss:")
		if !ok {
			continue
		}
		fields := strings.Fields(value)
		if len(fields) != 2 || fields[1] != "kB" {
			return 0, fmt.Errorf("invalid Pss for PID %d", pid)
		}
		return strconv.ParseUint(fields[0], 10, 64)
	}
	if err := scanner.Err(); err != nil {
		return 0, err
	}
	return 0, fmt.Errorf("Pss missing for PID %d", pid)
}

func (s *Store) Poll(ctx context.Context, root string, interval time.Duration, report func(error)) {
	if err := s.Capture(root, time.Now()); err != nil {
		report(err)
	}
	ticker := time.NewTicker(interval)
	defer ticker.Stop()
	for {
		select {
		case <-ctx.Done():
			return
		case at := <-ticker.C:
			if err := s.Capture(root, at); err != nil {
				report(err)
			}
		}
	}
}

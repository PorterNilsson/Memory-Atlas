package main

import (
	"context"
	"encoding/json"
	"errors"
	"log"
	"net/http"
	"os"
	"path/filepath"
	"strconv"
	"time"

	"github.com/PorterNilsson/Memory-Atlas/backend/internal/history"
	"github.com/PorterNilsson/Memory-Atlas/backend/internal/proc"
)

func main() {
	dbPath := os.Getenv("MEMORY_ATLAS_DB")
	if dbPath == "" {
		dbPath = "/var/lib/memory-atlas/history.sqlite"
	}
	if err := os.MkdirAll(filepath.Dir(dbPath), 0750); err != nil {
		log.Fatal(err)
	}
	store, err := history.Open(dbPath)
	if err != nil {
		log.Fatal(err)
	}
	defer store.Close()
	if err := store.Reset(); err != nil {
		log.Fatal(err)
	}
	go store.Poll(context.Background(), "/proc", 5*time.Second, func(err error) {
		log.Printf("capturing PSS: %v", err)
	})
	server := &http.Server{
		Addr:              "127.0.0.1:8080",
		Handler:           newHandlerWithHistory("/proc", store),
		ReadHeaderTimeout: 5 * time.Second,
	}
	log.Printf("Memory Atlas API listening on %s", server.Addr)
	log.Fatal(server.ListenAndServe())
}

func newHandler(root string) http.Handler {
	return newHandlerWithHistory(root, nil)
}

func newHandlerWithHistory(root string, store *history.Store) http.Handler {
	mux := http.NewServeMux()
	if store != nil {
		mux.HandleFunc("GET /api/history/processes", func(w http.ResponseWriter, _ *http.Request) {
			processes, err := store.Processes()
			if err != nil {
				writeError(w, http.StatusInternalServerError, "could not list PSS history")
				return
			}
			writeJSON(w, http.StatusOK, processes)
		})
		mux.HandleFunc("GET /api/history/processes/{pid}", func(w http.ResponseWriter, r *http.Request) {
			pid, err := strconv.Atoi(r.PathValue("pid"))
			if err != nil || pid <= 0 {
				writeError(w, http.StatusBadRequest, "PID must be a positive integer")
				return
			}
			startTicks := int64(0)
			if raw := r.URL.Query().Get("startTicks"); raw != "" {
				startTicks, err = strconv.ParseInt(raw, 10, 64)
				if err != nil || startTicks <= 0 {
					writeError(w, http.StatusBadRequest, "startTicks must be positive")
					return
				}
			}
			series, err := store.Process(pid, startTicks)
			if err != nil {
				log.Printf("reading PSS history for PID %d: %v", pid, err)
				writeError(w, http.StatusInternalServerError, "could not read PSS history")
				return
			}
			writeJSON(w, http.StatusOK, series)
		})
	}
	mux.HandleFunc("GET /api/memory", func(w http.ResponseWriter, _ *http.Request) {
		info, err := proc.ReadMemoryInfo(root)
		if err != nil {
			log.Printf("reading memory info: %v", err)
			writeError(w, http.StatusInternalServerError, "could not read system memory")
			return
		}
		writeJSON(w, http.StatusOK, info)
	})
	mux.HandleFunc("GET /api/physical/overview", func(w http.ResponseWriter, _ *http.Request) {
		ranges, err := proc.ReadRAMRanges(root)
		if err != nil {
			writeError(w, http.StatusForbidden, "cannot read physical RAM ranges; run the API as root")
			return
		}
		pageSize := os.Getpagesize()
		bins, err := proc.ReadPhysicalOverview(root, ranges, uint64(pageSize))
		if err != nil {
			writeError(w, http.StatusForbidden, "cannot read physical page flags; run the API as root")
			return
		}
		writeJSON(w, http.StatusOK, struct {
			PageSizeBytes int                `json:"pageSizeBytes"`
			Ranges        []proc.RAMRange    `json:"ranges"`
			Bins          []proc.PhysicalBin `json:"bins"`
		}{PageSizeBytes: pageSize, Ranges: ranges, Bins: bins})
	})
	mux.HandleFunc("GET /api/physical/atlas", func(w http.ResponseWriter, _ *http.Request) {
		ranges, err := proc.ReadRAMRanges(root)
		if err != nil {
			writeError(w, http.StatusForbidden, "cannot read physical RAM ranges; run the API as root")
			return
		}
		pageSize := os.Getpagesize()
		pageRanges, err := proc.ReadPhysicalRangeMaps(root, ranges, uint64(pageSize))
		if err != nil {
			writeError(w, http.StatusForbidden, "cannot read physical page flags; run the API as root")
			return
		}
		writeJSON(w, http.StatusOK, struct {
			PageSizeBytes int                     `json:"pageSizeBytes"`
			Ranges        []proc.PhysicalRangeMap `json:"ranges"`
		}{PageSizeBytes: pageSize, Ranges: pageRanges})
	})
	mux.HandleFunc("GET /api/physical/process/{pid}", func(w http.ResponseWriter, r *http.Request) {
		pid, err := strconv.Atoi(r.PathValue("pid"))
		if err != nil || pid <= 0 {
			writeError(w, http.StatusBadRequest, "PID must be a positive integer")
			return
		}
		frames, err := proc.ReadProcessFrames(root, pid, uint64(os.Getpagesize()))
		if err != nil {
			switch {
			case errors.Is(err, os.ErrNotExist):
				writeError(w, http.StatusNotFound, "process no longer exists")
			case errors.Is(err, os.ErrPermission):
				writeError(w, http.StatusForbidden, "cannot read process page map; run the API as root")
			default:
				writeError(w, http.StatusInternalServerError, "could not read process page map")
			}
			return
		}
		writeJSON(w, http.StatusOK, frames)
	})
	mux.HandleFunc("GET /api/physical/process/{pid}/mappings", func(w http.ResponseWriter, r *http.Request) {
		pid, err := strconv.Atoi(r.PathValue("pid"))
		if err != nil || pid <= 0 {
			writeError(w, http.StatusBadRequest, "PID must be a positive integer")
			return
		}
		mappings, err := proc.ReadProcessMappings(root, pid, uint64(os.Getpagesize()))
		if err != nil {
			switch {
			case errors.Is(err, os.ErrNotExist):
				writeError(w, http.StatusNotFound, "process no longer exists")
			case errors.Is(err, os.ErrPermission):
				writeError(w, http.StatusForbidden, "cannot read process page map; run the API as root")
			default:
				writeError(w, http.StatusInternalServerError, "could not read process page mappings")
			}
			return
		}
		writeJSON(w, http.StatusOK, mappings)
	})
	mux.HandleFunc("GET /api/physical/mappers", func(w http.ResponseWriter, r *http.Request) {
		start, startErr := strconv.ParseUint(r.URL.Query().Get("startPfn"), 10, 64)
		count, countErr := strconv.Atoi(r.URL.Query().Get("count"))
		if startErr != nil || countErr != nil || count < 1 || count > 512 {
			writeError(w, http.StatusBadRequest, "startPfn and count (1–512) are required")
			return
		}
		mappers, skipped, err := proc.ReadNeighborhoodMappers(root, start, count, uint64(os.Getpagesize()))
		if err != nil {
			writeError(w, http.StatusInternalServerError, "could not read process page maps")
			return
		}
		writeJSON(w, http.StatusOK, struct {
			Mappers []proc.PhysicalMapper `json:"mappers"`
			Skipped int                   `json:"skipped"`
		}{Mappers: mappers, Skipped: skipped})
	})
	mux.HandleFunc("GET /api/physical/pages", func(w http.ResponseWriter, r *http.Request) {
		start, startErr := strconv.ParseUint(r.URL.Query().Get("startPfn"), 10, 64)
		count, countErr := strconv.Atoi(r.URL.Query().Get("count"))
		if startErr != nil || countErr != nil || count < 1 || count > 512 {
			writeError(w, http.StatusBadRequest, "startPfn and count (1–512) are required")
			return
		}
		pages, err := proc.ReadPhysicalPages(root, start, count)
		if err != nil {
			switch {
			case errors.Is(err, os.ErrPermission):
				writeError(w, http.StatusForbidden, "cannot read physical page flags; run the API as root")
			default:
				writeError(w, http.StatusInternalServerError, "could not read physical page flags")
			}
			return
		}
		writeJSON(w, http.StatusOK, pages)
	})
	mux.HandleFunc("GET /api/processes", func(w http.ResponseWriter, _ *http.Request) {
		processes, err := proc.ListProcesses(root)
		if err != nil {
			writeError(w, http.StatusInternalServerError, "could not read process list")
			return
		}
		writeJSON(w, http.StatusOK, processes)
	})
	mux.HandleFunc("GET /api/processes/{pid}/regions", func(w http.ResponseWriter, r *http.Request) {
		pid, err := strconv.Atoi(r.PathValue("pid"))
		if err != nil || pid <= 0 {
			writeError(w, http.StatusBadRequest, "PID must be a positive integer")
			return
		}
		regions, err := proc.ReadRegions(root, pid)
		if err != nil {
			switch {
			case errors.Is(err, os.ErrNotExist):
				writeError(w, http.StatusNotFound, "process no longer exists")
			case errors.Is(err, os.ErrPermission):
				writeError(w, http.StatusForbidden, "cannot read this process")
			default:
				log.Printf("reading regions for PID %d: %v", pid, err)
				writeError(w, http.StatusInternalServerError, "could not read process regions")
			}
			return
		}
		writeJSON(w, http.StatusOK, struct {
			PID           int           `json:"pid"`
			PageSizeBytes int           `json:"pageSizeBytes"`
			Regions       []proc.Region `json:"regions"`
		}{PID: pid, PageSizeBytes: os.Getpagesize(), Regions: regions})
	})
	return mux
}

func writeError(w http.ResponseWriter, status int, message string) {
	writeJSON(w, status, struct {
		Error string `json:"error"`
	}{Error: message})
}

func writeJSON(w http.ResponseWriter, status int, value any) {
	w.Header().Set("Content-Type", "application/json; charset=utf-8")
	w.WriteHeader(status)
	if err := json.NewEncoder(w).Encode(value); err != nil {
		log.Printf("writing response: %v", err)
	}
}

package main

import (
	"encoding/json"
	"errors"
	"log"
	"net/http"
	"os"
	"strconv"
	"time"

	"github.com/PorterNilsson/Memory-Atlas/backend/internal/proc"
)

func main() {
	server := &http.Server{
		Addr:              "127.0.0.1:8080",
		Handler:           newHandler("/proc"),
		ReadHeaderTimeout: 5 * time.Second,
	}
	log.Printf("Memory Atlas API listening on %s", server.Addr)
	log.Fatal(server.ListenAndServe())
}

func newHandler(root string) http.Handler {
	mux := http.NewServeMux()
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

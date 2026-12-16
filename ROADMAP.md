# Memory Atlas roadmap

Memory Atlas is a browser tool for exploring Linux process memory, physical RAM, and changes over time. The Go API runs in a Debian VM; the Vite, TypeScript, and Tailwind frontend runs in a browser. Live inspection reads Linux `/proc`. PSS history is stored in SQLite on the VM's local disk.

## Current state

| Area | Status | What exists |
|---|---|---|
| VM and development setup | Done | Debian arm64 in UTM, SSH access, and a VirtioFS share for the repository. |
| Process explorer | Initial view | Searchable process list with PID, parent, virtual size, and RSS; tasks without user memory can be shown. It is a list, not a parent-child tree. |
| Virtual memory | Done | Per-process regions from `smaps`, a scrollable page-level virtual map with unmapped spans collapsed to page-count labels, and RSS, PSS, USS, swap, permissions, and per-page residency. |
| Physical RAM | Page-level view | One canvas cell per physical base page across `iomem` System RAM ranges; address holes collapse to page-count labels. The shared process sidebar highlights resident pages, and clicking a page shows mappings found through `pagemap`. Colors show page flags, not exact ownership. |
| PSS history | Done | The API clears prior history at startup, then polls readable processes every 5 seconds and stores PSS samples in SQLite. The graph refreshes every 5 seconds while open and scales to the selected process's observed range so decreases are visible. Exited processes remain selectable until restart; process start time distinguishes reused PIDs within one boot. |
| Definitions | Done | In-app explanations for memory terms and the current views. |

The live views and PSS collector read `/proc` sequentially, so a collection is not an atomic view of the whole machine. A process may exit or deny access during a scan. Physical pages with no observed user-process mapping cannot automatically be assigned to the kernel; they may be reserved, cached, free, or otherwise unclassified.

## SQLite schema in use

The database defaults to `/var/lib/memory-atlas/history.sqlite` inside Debian. `MEMORY_ATLAS_DB` can choose another local path. It contains PSS samples only; live region and physical-page detail are not saved.

```mermaid
erDiagram
    SNAPSHOTS ||--o{ PROCESS_SAMPLES : contains

    SNAPSHOTS {
        INTEGER id PK
        INTEGER taken_at "Unix milliseconds"
    }
    PROCESS_SAMPLES {
        INTEGER snapshot_id PK, FK
        INTEGER pid PK
        INTEGER start_ticks "process start from proc stat"
        TEXT name
        INTEGER pss_kb
    }
```

`(snapshot_id, pid)` is the primary key for a process reading in one collection. `(pid, start_ticks)` distinguishes reused PIDs within one boot. A future boot identifier will make identities reliable across VM reboots. An index on `(pid, start_ticks, snapshot_id)` supports timeline queries. The graph requests the most recent 720 samples for one instance. The API clears all rows on startup; samples are gathered only while it is running.

## Data flow

```mermaid
flowchart LR
    PROC["Linux /proc"] -->|live reads| API["Go API"]
    PROC -->|smaps_rollup every 5 seconds| COLLECTOR["PSS collector in Go API"]
    COLLECTOR --> DB[("SQLite on Debian disk")]
    DB -->|history queries| API
    API -->|HTTP JSON| UI["Browser UI"]
```

The live process and region views use `/proc/PID/status` and `/proc/PID/smaps`. The physical view uses `/proc/meminfo`, `/proc/iomem`, `/proc/kpageflags`, and `/proc/PID/pagemap`. The history collector uses `/proc/PID/smaps_rollup` for PSS and `/proc/PID/stat` for process identity. The physical page APIs require elevated permissions in the VM.

## Future work

1. **Improve the physical RAM visualization.** Make the whole-machine map easier to read across scales while retaining address order and local detail. Show shared mappings and uncertainty clearly, distinguish RAM address gaps, and improve page categories without claiming precise kernel or process ownership where the kernel interfaces do not provide it. The current physical view stays in place for now.
2. **Show per-page virtual state.** Use `/proc/PID/pagemap` for a selected region to distinguish resident, swapped, and untouched virtual pages, with clear permission and accuracy limits.
3. **Expand saved snapshots if needed.** Add process and region summaries to SQLite so more than PSS can be replayed or compared. Design retention and query limits before storing large amounts of page-level data.
4. **Add cgroup context and snapshot comparisons.** Show cgroup memory charges and compare two saved observations after the supporting data is collected.
5. **Complete process identity and navigation.** Add a boot identifier to saved samples, and turn the process list into a parent-child tree if that helps exploration.

The earlier proposal included a full process tree, complete physical-page ownership, cgroup tables, and a larger snapshot schema. Those remain goals rather than descriptions of the current implementation.

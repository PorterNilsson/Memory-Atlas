# Memory Atlas

A live view of memory in a Linux VM. The app shows a selected process's virtual address map, a proportional machine RAM overview, and saved PSS history.

## Layout

- `backend/`: Go API that reads Linux `/proc` directly.
- `frontend/`: Vite, TypeScript, and Tailwind browser app.

Live process data comes from `/proc/PID/status` and `/proc/PID/smaps`; machine totals come from `/proc/meminfo`. PID 1 is selected on load. Tasks with neither reported virtual size nor RSS, usually kernel threads, are hidden by default and can be shown with the checkbox. The Physical RAM tab shows total RAM to two decimal places, a proportional consumption bar, and one compressed map of all System RAM ranges from `/proc/iomem` and `/proc/kpageflags`. Its selector focuses resident pages of a process or kernel pages identified by slab and page-table flags. Selecting an overview row shows individual physical pages and process mappings found through `/proc/PID/pagemap`. Shared pages can list several processes. Unclassified pages remain “other.” Refresh reads current data again; it is not an atomic snapshot. All API memory values are in KiB, and addresses are hex strings.

The API samples each readable process's PSS from `/proc/PID/smaps_rollup` every five seconds. Each collection is saved as one SQLite snapshot. The PSS history tab graphs the most recent 720 samples for a process; older samples remain in the database. History survives API and browser restarts, and exited processes stay in the picker. A process's kernel start time distinguishes a reused PID within one boot; the schema does not yet include a boot identifier. The database defaults to `/var/lib/memory-atlas/history.sqlite` inside Debian, away from the shared VirtioFS repository. Set `MEMORY_ATLAS_DB` to choose another local path. Samples begin when the API starts; missed intervals are not filled in.

## Run in the Debian VM

Install Go once, if needed:

```sh
sudo apt update
sudo apt install golang-go gcc
```

From the shared repo in Debian:

```sh
cd ~/Memory-Atlas/Memory-Atlas/backend
go test ./...
go build -o /tmp/memory-atlas-api ./cmd/server
sudo /tmp/memory-atlas-api
```

The API reads `/proc` as root and listens only on `127.0.0.1:8080` inside Debian. It creates the SQLite database and starts sampling immediately. Leave this terminal running. The SQLite Go driver requires CGO and a C compiler (`gcc`).

## Open the browser app on the Mac

In a separate Mac terminal, keep an SSH tunnel open (replace the IP if the VM's address changed):

```sh
ssh -N -L 127.0.0.1:8080:127.0.0.1:8080 porter@192.168.64.8
```

From the repo root in another Mac terminal:

```sh
cd frontend
npm ci
npm run dev
```

Open `http://127.0.0.1:5173`. Vite proxies `/api` through the tunnel. Run `npm run typecheck`, `npm run lint`, `npm run format:check`, and `npm run build` to check the frontend.

Use **About & definitions** in the header for a short guide to virtual memory, the displayed metrics, and region labels. It is also available directly at `http://127.0.0.1:5173/#/about`.

To compare the display with Linux's source data, choose a PID in the app and inspect `/proc/PID/status`, `/proc/PID/maps`, and `/proc/PID/smaps` in Debian. Processes can exit between requests; select another process or press Refresh if that happens.

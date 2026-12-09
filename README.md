# Memory Atlas

A live, read-only view of memory used by processes in a Linux VM. The first screen lists processes and shows each selected process's memory summary and scrollable virtual address map.

## Layout

- `backend/`: Go API that reads Linux `/proc` directly.
- `frontend/`: Vite, TypeScript, and Tailwind browser app.

No database is used in this first version. All values are read when you select a process or press Refresh. The process list uses `VmRSS` and `VmSize` from `/proc/PID/status`; these are quick estimates. The selected process's RSS, PSS, USS, and swap summary adds values from `/proc/PID/smaps`. Green USS sits inside the cyan PSS span; the rest of RSS is labeled RSS minus PSS, and swap is separate from resident RAM. "Multiply mapped" can include two mappings in the same process, so it is not an exact count of pages shared with other processes. The map has a two-option scale control: True scale shows 2 MiB at 24 px per 4 KiB, with proportional mapping heights and gaps; Overview fits the lowest through highest mapping into a compressed track and enlarges tiny blocks for labels. Use the picker to focus on a region. Previous/Next appears only in True scale to move through address windows. Selecting a region shows mapped virtual pages, resident RAM page equivalents, and swapped page equivalents using the server's page size. All API memory values are in KiB, and addresses are hex strings.

## Run in the Debian VM

Install Go once, if needed:

```sh
sudo apt update
sudo apt install golang-go
```

From the shared repo in Debian:

```sh
cd ~/Memory-Atlas/Memory-Atlas/backend
go test ./...
go build -o /tmp/memory-atlas-api ./cmd/server
sudo /tmp/memory-atlas-api
```

The API reads `/proc` as root and listens only on `127.0.0.1:8080` inside Debian. Leave this terminal running.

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

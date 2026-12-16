# Memory Atlas

A live view of memory in a Linux VM. The app shows a selected process's page-level virtual map, a page-level physical RAM map, and saved PSS history.

## Layout

- `backend/`: Go API that reads Linux `/proc` directly.
- `frontend/`: Vite, TypeScript, and Tailwind browser app.

Live process data comes from `/proc/PID/status`, `/proc/PID/smaps`, and `/proc/PID/pagemap`; physical page states come from `/proc/kpageflags`. PID 1 is selected on load. The process sidebar can be hidden or shown in either memory view. Tasks with neither reported virtual size nor RSS, usually kernel threads, are hidden by default and can be shown with the checkbox. The virtual map shows one cell per base page and collapses unmapped spans into labeled gaps. The Physical RAM tab shows one cell per physical page, with address holes collapsed and labeled by page count. Select a process in the sidebar to highlight its resident pages, then click a page to list process mappings found through `/proc/PID/pagemap`. Shared pages can list several processes. Unclassified pages remain “other.” Refresh reads current data again; it is not an atomic snapshot. All API memory values are in KiB, and addresses are hex strings.

The API samples each readable process's PSS from `/proc/PID/smaps_rollup` every five seconds. Each collection is saved as one SQLite snapshot. The PSS history tab graphs the most recent 720 samples for a process and scales to that process's observed range, so drops are visible. At startup, the API deletes the prior SQLite database and its journal files, then creates a fresh database; history is limited to the current API run. A process's kernel start time distinguishes a reused PID within one boot. The database defaults to `/var/lib/memory-atlas/history.sqlite` inside Debian, away from the shared VirtioFS repository. Set `MEMORY_ATLAS_DB` to choose another local path. Samples begin when the API starts; missed intervals are not filled in.

## Mount the shared repository in the Debian VM

In UTM, enable **VirtFS** directory sharing and share the repository root. Add the persistent mount to `/etc/fstab`:

```sh
sudo mkdir -p /mnt/utm
sudo nano /etc/fstab
```

Add this line, save the file, and mount the share:

```fstab
share /mnt/utm 9p trans=virtio,version=9p2000.L,rw,_netdev,nofail,auto 0 0
```

```sh
sudo mount -a
findmnt /mnt/utm
```

The UTM share tag is `share`. This entry is for the QEMU VM using VirtFS.

## Run in the Debian VM

Install Go once, if needed:

```sh
sudo apt update
sudo apt install golang-go gcc
```

From the mounted repository root in Debian:

```sh
cd /mnt/utm/backend
go test ./...
go build -o /tmp/memory-atlas-api ./cmd/server
sudo /tmp/memory-atlas-api
```

The API reads `/proc` as root and listens only on `127.0.0.1:8080` inside Debian. It deletes any prior SQLite database, creates a fresh one, and starts sampling immediately. Leave this terminal running. The SQLite Go driver requires CGO and a C compiler (`gcc`).

## Open the browser app on the Mac

In a separate Mac terminal, set `VM_IP` to the address shown by `hostname -I` in the Debian VM, then keep the SSH tunnel open:

```sh
VM_IP=192.168.64.8
VM_USER=your-vm-username
ssh -N -L 127.0.0.1:8080:127.0.0.1:8080 "$VM_USER@$VM_IP"
```

From the repository root on the Mac, in another terminal:

```sh
cd frontend
npm ci
npm run dev
```

Open `http://127.0.0.1:5173`. Vite proxies `/api` through the tunnel. Run `npm run typecheck`, `npm run lint`, `npm run format:check`, and `npm run build` to check the frontend.

Use **About & definitions** in the header for a short guide to virtual memory, the displayed metrics, and region labels. It is also available directly at `http://127.0.0.1:5173/#/about`.

To compare the display with Linux's source data, choose a PID in the app and inspect `/proc/PID/status`, `/proc/PID/maps`, and `/proc/PID/smaps` in Debian. Processes can exit between requests; select another process or press Refresh if that happens.

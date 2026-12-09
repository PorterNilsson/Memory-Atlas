# Working memory

## How we work

- Keep each implementation step small enough to read and understand every line of code.
- Explain the purpose of each change before moving to the next step.
- Keep the roadmap as a proposal; record scope decisions here as they are made.

## Environment established

- Host: Apple Silicon (`arm64`); guest: Debian 13 arm64 in UTM with Apple virtualization and UEFI boot.
- SSH works from macOS Terminal into Debian. The guest IP was `192.168.64.8` during setup; it may change.
- UTM shares this repository through VirtioFS. In Debian the files are visible at `~/Memory-Atlas/Memory-Atlas`. The outer directory is the mount point; UTM presents the selected repo as the inner directory.
- The mount is inside the Debian home directory, so the home directory itself and its SSH configuration remain available.
- Clipboard sharing does not provide paste in the Linux text console. Use SSH from macOS Terminal for paste.
- Headless operation was discussed, but whether the display device was removed has not been confirmed.

## Proposed first milestone (for review)

1. ~~Set up the VM and shared folder.~~ Completed.
2. Read one process's `/proc/PID/status` and `/proc/PID/maps`; explain each field used.
3. Add `smaps` summaries and a process list only after the first collector is understood.

Defer the database, API, UI, physical page scan, cgroups, and history until the Linux data model and access limits are clear. The original roadmap remains in `ROADMAP.md`.

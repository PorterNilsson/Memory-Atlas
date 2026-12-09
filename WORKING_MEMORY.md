# Working memory

## How we work

- Keep code changes small enough to review every line, and explain them before moving on.

## Status

- VM setup is complete: Debian 13 arm64 in UTM, SSH access, and the repository mounted through VirtioFS.
- Next: inspect one process's `/proc/PID/status` and `/proc/PID/maps`, then decide what to collect.

## Scope

- Keep `ROADMAP.md` as the proposal. Defer the database, API, UI, physical page scan, cgroups, and history until the collector's first data model is clear.

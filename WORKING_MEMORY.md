# Working memory

## How we work

- Keep code changes small enough to review every line, and explain them before moving on.

## Status

- VM setup is complete: Debian 13 arm64 in UTM, SSH access, and the repository mounted through VirtioFS.
- First visual version uses a Go `/proc` API and a Vite, TypeScript, and Tailwind browser app.

## Scope

- Keep `ROADMAP.md` as the proposal. The first screen has a process picker, process summary, and virtual address map; database, per-page and physical maps, cgroups, and history come later.

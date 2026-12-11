# Final report: Memory Atlas

## Project summary

Memory Atlas presents Linux memory in a more digestible, actionable format. It shows the files mapped into each process, lets users inspect where process pages appear in physical RAM through reverse lookup, and graphs a process's proportional set size (PSS) over time.

## Diagrams

The browser reads live memory data from a Go API running in a Debian VM. A collector in that API saves periodic PSS samples to SQLite on the VM's local disk.

```mermaid
flowchart LR
    B["Browser: TypeScript + Vite"] -->|HTTP JSON through SSH tunnel| A["Go API in Debian VM"]
    A -->|live process and page reads| P["Linux /proc"]
    A -->|PSS collection every 5 seconds| P
    A -->|save and query history| D[("SQLite")]
```

The current database contains PSS history. Live memory regions and physical page details are read on demand.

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
        INTEGER start_ticks
        TEXT name
        INTEGER pss_kb
    }
```

`snapshot_id` and `pid` form the sample's primary key. `pid` and `start_ticks` identify a process instance within one boot, so a reused PID does not mix histories during that boot.

## Demo

The preview jumps between the process map, physical RAM view, and PSS history. The full recording shows the complete interaction.

![Animated Memory Atlas demo showing the process view, physical RAM map, and PSS history](demo.gif)

[Watch the full screen recording](demo.mov).

## What I learned

1. **Virtual memory is much easier to observe than physical memory.** Linux exposes process mappings clearly, but attributing physical pages to a process or the kernel is much harder. The physical visualization is useful, though it is not as complete as I initially hoped.
2. **PSS is a useful accounting measure.** I was skeptical of proportional set size at first. Seeing how it divides the cost of shared pages made it much more convincing for understanding a process's RAM use.
3. **The browser was the right interface for this project.** I considered a terminal UI, but the browser gave me much more flexibility for interactive maps, navigation, and time series graphs.

## Does the project integrate with AI?

No. The current app collects, stores, and visualizes Linux memory data without an AI model at runtime. A future AI assistant could investigate system-wide savings from shared libraries, help explain what is in caches, or turn the definitions page into a retrieval-augmented generation (RAG) tutor that answers questions using relevant documentation and the observed data.

## How I used AI to build it

I used AI throughout development, primarily as a coding assistant. The project idea, architecture, and display decisions were mine. I did most of the research directly from documentation, and used AI explanations to help interpret some of the more obscure Linux kernel memory readings.

## Why this project interests me

I run a homelab with limited RAM, and I have always cared about using memory efficiently. Linux exposes a great deal of memory information, but its virtual filesystems and command-line tools can be difficult to interpret; I wanted a visual way to see what was actually happening.

More broadly, I think software often spends memory too freely. Interpreted applications, statically compiled builds, and containers all involve tradeoffs that are easier to discuss when their memory use is visible. I would eventually like to explore code and data segments, memory protections, and other security details more deeply, though the kernel does not make every aspect easy to expose in a tool.

## Reliability, scaling, performance, authentication, and concurrency

- **Failover:** This is a single-box prototype. If the VM or API goes down, the tool goes down with it. SQLite retains committed samples on the VM's disk, and collection resumes after restart; the outage leaves a gap. The current architecture does not address failover or aggregation across machines.
- **Scaling:** The current app observes one machine. For several machines, I would run an independent collector on each and send summaries to a central aggregator. The aggregator could become a bottleneck, although the current five-second sampling interval leaves room for a modest number of machines. A future design could signal each collector to adjust its sampling granularity. Physical reverse lookup also scans process page maps and would need more careful indexing or limits for larger workloads.
- **Performance:** The VM and app felt fast during the demo, but the VM was lightly loaded; a busier machine could behave differently. The collector reads each accessible process's `smaps_rollup` every five seconds and writes one SQLite transaction per collection. The graph requests at most 720 recent samples, and the physical map groups pages before showing a local detail window. Memory changes while it is read, so the values are time-sensitive observations rather than a perfectly simultaneous machine-wide snapshot; the observer also consumes some memory itself.
- **Authentication:** There are no app user accounts. The API binds to `127.0.0.1` inside the VM and is reached from my Mac through an SSH tunnel. The API runs with elevated permissions for physical page data, so access to that tunnel matters. I would add app-level authentication before exposing it beyond my own VM.
- **Concurrency:** The collector runs in a Go goroutine while HTTP handlers serve requests. SQLite uses one open connection, and each collection scans processes serially. I prefer that simple approach because it limits load on this VM; capturing every short burst of memory use is not a goal. A collection is not an atomic machine-wide snapshot.

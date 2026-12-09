export const aboutHtml = `
  <article class="mx-auto max-w-4xl space-y-8 rounded-xl border border-slate-700/70 bg-slate-900/70 p-5 sm:p-8">
    <header>
      <p class="mb-2 text-xs font-semibold uppercase tracking-[0.25em] text-cyan-400">About this view</p>
      <h2 class="text-2xl font-bold text-white">Reading a process's memory</h2>
      <p class="mt-3 text-slate-300">Memory Atlas currently shows live process summaries and the virtual memory regions of one selected process. The figures describe mappings, not a complete inventory of physical RAM.</p>
    </header>

    <section aria-labelledby="lesson-heading" class="space-y-4">
      <h3 id="lesson-heading" class="text-lg font-semibold text-white">Virtual space and physical RAM</h3>
      <div class="grid gap-2 text-center text-sm sm:grid-cols-3">
        <div class="rounded-lg border border-cyan-400/30 bg-cyan-400/10 p-4"><strong class="block text-cyan-200">Virtual addresses</strong><span class="text-slate-300">The addresses a process sees.</span></div>
        <div class="rounded-lg border border-slate-600 bg-slate-800 p-4"><strong class="block text-white">Page mappings</strong><span class="text-slate-300">Linux connects some pages to RAM.</span></div>
        <div class="rounded-lg border border-emerald-400/30 bg-emerald-400/10 p-4"><strong class="block text-emerald-200">Physical RAM</strong><span class="text-slate-300">The machine's actual memory.</span></div>
      </div>
      <p class="text-sm leading-6 text-slate-300">A process can reserve or map a large virtual range without keeping all of it in RAM. Some pages have never been touched; some may be swapped out or can be read again from a file. Two processes can also map the same physical page. That is why adding their RSS values does not tell you total RAM use.</p>
      <p class="text-sm leading-6 text-slate-300">The vertical map shows virtual addresses: blank gaps are unmapped ranges. True-scale focus shows a 2 MiB window at 24 pixels per 4 KiB, so mapping heights and gaps are proportional. The overview spans the lowest to highest mapping but compresses that range into a readable track and enlarges small blocks for labels. Neither view shows physical RAM locations.</p>
    </section>

    <section aria-labelledby="terms-heading">
      <h3 id="terms-heading" class="mb-4 text-lg font-semibold text-white">Terms on this screen</h3>
      <dl class="grid gap-3 sm:grid-cols-2">
        <div class="rounded-lg bg-slate-950/60 p-4"><dt class="font-semibold text-white">PID and Parent</dt><dd class="mt-1 text-sm leading-6 text-slate-300">Process ID and parent process ID (PPID). Parent 2 commonly points to <code>kthreadd</code>, the creator of kernel threads.</dd></div>
        <div class="rounded-lg bg-slate-950/60 p-4"><dt class="font-semibold text-white">Virtual (VmSize, VSZ, VSS)</dt><dd class="mt-1 text-sm leading-6 text-slate-300">Total size of a process's mapped virtual address space. It is not the amount of physical RAM in use.</dd></div>
        <div class="rounded-lg bg-slate-950/60 p-4"><dt class="font-semibold text-white">RSS</dt><dd class="mt-1 text-sm leading-6 text-slate-300">Resident set size: mapped pages currently in RAM. Shared pages count in full for every process that maps them. The process-list value from <code>status</code> is a quick estimate; region values come from <code>smaps</code>.</dd></div>
        <div class="rounded-lg bg-slate-950/60 p-4"><dt class="font-semibold text-white">PSS</dt><dd class="mt-1 text-sm leading-6 text-slate-300">Proportional set size: shared resident pages are divided among their mappers. The summary adds PSS across the selected process's mappings.</dd></div>
        <div class="rounded-lg bg-slate-950/60 p-4"><dt class="font-semibold text-white">USS and the bar</dt><dd class="mt-1 text-sm leading-6 text-slate-300">Unique set size (USS) adds <code>Private_Clean</code> and <code>Private_Dirty</code>. It is included in PSS, which is included in RSS. Green marks USS inside the cyan PSS span; violet is RSS minus PSS. These are resident-RAM accounting values, not physical addresses.</dd></div>
        <div class="rounded-lg bg-slate-950/60 p-4"><dt class="font-semibold text-white">Swap</dt><dd class="mt-1 text-sm leading-6 text-slate-300">Memory stored in swap instead of RAM. Swap is outside RSS; the bar adds it after the resident RAM portions.</dd></div>
        <div class="rounded-lg bg-slate-950/60 p-4"><dt class="font-semibold text-white">Region size and units</dt><dd class="mt-1 text-sm leading-6 text-slate-300">Size is the virtual range covered by one mapping. KiB, MiB, and GiB are binary units: each step is 1,024 times the previous one.</dd></div>
        <div class="rounded-lg bg-slate-950/60 p-4"><dt class="font-semibold text-white">Address and path</dt><dd class="mt-1 text-sm leading-6 text-slate-300">The hexadecimal start–end range is virtual, not a physical RAM address. A file path identifies the file backing that mapping, such as a program or library; the same file may have several regions. Bracketed names such as <code>[heap]</code>, <code>[stack]</code>, and <code>[vdso]</code> are special mapping labels. When the kernel gives no pathname, this app displays <code>[anonymous]</code>.</dd></div>
        <div class="rounded-lg bg-slate-950/60 p-4"><dt class="font-semibold text-white">Permissions</dt><dd class="mt-1 text-sm leading-6 text-slate-300"><code>r</code> read, <code>w</code> write, <code>x</code> execute, <code>-</code> absent permission. The last letter is <code>p</code> for private copy-on-write or <code>s</code> for shared.</dd></div>
        <div class="rounded-lg bg-slate-950/60 p-4"><dt class="font-semibold text-white">— (dash)</dt><dd class="mt-1 text-sm leading-6 text-slate-300">The kernel did not report that value for this process. It means unavailable, not zero.</dd></div>
        <div class="rounded-lg bg-slate-950/60 p-4"><dt class="font-semibold text-white">Page counts</dt><dd class="mt-1 text-sm leading-6 text-slate-300">Selecting a map block shows mapped virtual pages, resident RAM page equivalents, and swapped page equivalents in base-page units. A huge page counts as multiple base pages; this view does not show physical page addresses.</dd></div>
      </dl>
    </section>

    <section aria-labelledby="limits-heading" class="space-y-3">
      <h3 id="limits-heading" class="text-lg font-semibold text-white">What the app shows today</h3>
      <p class="text-sm leading-6 text-slate-300">Search processes by name or PID, select one, and inspect process totals above a scrollable virtual address map. Choose a mapping for its path, address, size, and permissions. Select another process or press Refresh to read current data. There is no automatic timeline, physical RAM grid, per-page view, or exact cross-process sharing lookup yet.</p>
      <p class="text-xs leading-5 text-slate-400">Sources: <a class="text-cyan-300 underline" href="https://docs.kernel.org/filesystems/proc.html" target="_blank" rel="noopener noreferrer">Linux /proc documentation</a>, <a class="text-cyan-300 underline" href="https://man7.org/linux/man-pages/man5/proc_pid_maps.5.html" target="_blank" rel="noopener noreferrer">maps manual</a>, and <a class="text-cyan-300 underline" href="https://man7.org/linux/man-pages/man5/proc_pid_smaps.5.html" target="_blank" rel="noopener noreferrer">smaps manual</a>.</p>
    </section>
  </article>
`

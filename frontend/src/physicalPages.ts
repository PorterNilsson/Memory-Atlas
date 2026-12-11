export type RAMRange = { start: string; end: string }
export type PhysicalBin = {
  startPfn: number
  pageCount: number
  counts: Record<string, number>
  firstKernelPfn?: number
}
export type PhysicalOverview = {
  pageSizeBytes: number
  ranges: RAMRange[]
  bins: PhysicalBin[]
}
export type PhysicalPage = { pfn: number; flags: string; kind: string }
export type PhysicalMapper = {
  pfn: number
  pid: number
  name: string
  virtualAddress: string
  path: string
}
export type PhysicalProcess = {
  pid: number
  name: string
  rssKb: number | null
}

const colors: Record<string, string> = {
  free: 'bg-slate-500',
  slab: 'bg-map-code',
  'page table': 'bg-map-stack',
  anonymous: 'bg-map-heap',
  'non-anon LRU': 'bg-map-file',
  reserved: 'bg-slate-600',
  other: 'bg-slate-400',
  'no page': 'bg-slate-900',
}

type PhysicalAPI = {
  processFrames: (pid: number) => Promise<number[]>
  pages: (start: number, count: number) => Promise<PhysicalPage[]>
  mappers: (
    start: number,
    count: number,
  ) => Promise<{ mappers: PhysicalMapper[]; skipped: number }>
}

function firstFrameInBin(frames: number[], bin: PhysicalBin): number | null {
  let left = 0
  let right = frames.length
  while (left < right) {
    const middle = Math.floor((left + right) / 2)
    if (frames[middle] < bin.startPfn) left = middle + 1
    else right = middle
  }
  return left < frames.length && frames[left] < bin.startPfn + bin.pageCount
    ? frames[left]
    : null
}

export function renderPhysicalPages(
  host: HTMLElement,
  overview: PhysicalOverview,
  processes: PhysicalProcess[],
  api: PhysicalAPI,
  initialFocus: string,
  onFocusChange: (value: string) => void,
): void {
  host.replaceChildren()
  const pageSize = BigInt(overview.pageSizeBytes)
  const heading = document.createElement('h3')
  heading.className = 'mt-8 text-lg font-semibold text-white'
  heading.textContent = 'Physical RAM map'
  const explanation = document.createElement('p')
  explanation.className = 'mt-1 text-sm text-slate-400'
  explanation.textContent =
    'The overview covers all reported RAM. Colored widths show page counts within each group. The outline marks the selected process or identified kernel pages. Select a row to see individual page addresses and process mappings.'
  const picker = document.createElement('select')
  picker.className =
    'mt-4 max-w-full rounded-lg border border-slate-700 bg-slate-950 px-3 py-2 text-sm text-white'
  picker.setAttribute('aria-label', 'Focus physical map by process or kernel')
  const kernelOption = document.createElement('option')
  kernelOption.value = 'kernel'
  kernelOption.textContent = 'Kernel (identified pages)'
  picker.append(kernelOption)
  for (const process of processes.filter((item) => item.rssKb !== null)) {
    const option = document.createElement('option')
    option.value = String(process.pid)
    option.textContent = `${process.name} · PID ${process.pid}`
    picker.append(option)
  }
  picker.value = [...picker.options].some(
    (option) => option.value === initialFocus,
  )
    ? initialFocus
    : 'kernel'
  const legend = document.createElement('div')
  legend.className =
    'mt-4 flex flex-wrap gap-x-4 gap-y-2 text-xs text-slate-300'
  for (const [kind, color] of Object.entries(colors)) {
    const item = document.createElement('span')
    item.className = 'inline-flex items-center gap-1.5'
    const swatch = document.createElement('span')
    swatch.className = `h-2.5 w-2.5 rounded-sm ${color}`
    item.append(swatch, kind)
    legend.append(item)
  }
  const message = document.createElement('p')
  message.className = 'mt-3 text-sm text-slate-400'
  message.setAttribute('role', 'status')
  const map = document.createElement('div')
  map.className =
    'mt-3 h-[70vh] min-h-80 overflow-y-auto rounded-lg border border-slate-700 bg-slate-950'
  map.setAttribute('aria-label', 'Whole-machine physical RAM map')
  map.tabIndex = 0
  const localTitle = document.createElement('h4')
  localTitle.className = 'mt-6 text-sm font-semibold text-white'
  localTitle.textContent = 'Local physical addresses'
  const localMessage = document.createElement('p')
  localMessage.className = 'mt-2 text-xs text-slate-400'
  localMessage.setAttribute('role', 'status')
  const detail = document.createElement('p')
  detail.className = 'mt-2 break-all font-mono text-xs text-slate-300'
  const local = document.createElement('div')
  local.className =
    'mt-3 h-[45vh] min-h-64 overflow-y-auto rounded-lg border border-slate-700 bg-slate-950'
  local.setAttribute('aria-label', 'Physical page neighborhood')
  local.tabIndex = 0

  let frames: number[] = []
  let focusRequest = 0
  let localRequest = 0
  const rows: Array<{ bin: PhysicalBin; button: HTMLButtonElement }> = []
  function highlighted(bin: PhysicalBin): boolean {
    return picker.value === 'kernel'
      ? (bin.counts.slab ?? 0) + (bin.counts['page table'] ?? 0) > 0
      : firstFrameInBin(frames, bin) !== null
  }
  function paintHighlights(): void {
    for (const row of rows) {
      const active = highlighted(row.bin)
      row.button.classList.toggle('ring-2', active)
      row.button.classList.toggle('ring-inset', active)
      row.button.classList.toggle('ring-accent', active)
    }
  }

  async function showNeighborhood(bin: PhysicalBin): Promise<void> {
    const request = ++localRequest
    const range = overview.ranges.find(
      (item) =>
        bin.startPfn >= Number(BigInt(item.start) / pageSize) &&
        bin.startPfn < Number(BigInt(item.end) / pageSize),
    )
    if (!range) return
    const first = Number((BigInt(range.start) + pageSize - 1n) / pageSize)
    const last = Number(BigInt(range.end) / pageSize)
    const target =
      picker.value === 'kernel'
        ? (bin.firstKernelPfn ?? bin.startPfn)
        : (firstFrameInBin(frames, bin) ?? bin.startPfn)
    const start = Math.max(first, Math.min(target - 256, last - 512))
    const count = Math.min(512, last - start)
    localTitle.textContent = `Local physical addresses · 0x${(BigInt(start) * pageSize).toString(16)}–0x${(BigInt(start + count) * pageSize).toString(16)}`
    localMessage.textContent = 'Reading page flags and process mappings…'
    try {
      const [pages, result] = await Promise.all([
        api.pages(start, count),
        api.mappers(start, count),
      ])
      if (request !== localRequest) return
      const byPage = new Map<number, PhysicalMapper[]>()
      for (const mapper of result.mappers) {
        const group = byPage.get(mapper.pfn) ?? []
        group.push(mapper)
        byPage.set(mapper.pfn, group)
      }
      local.replaceChildren()
      for (const page of pages) {
        const address = `0x${(BigInt(page.pfn) * pageSize).toString(16)}`
        const mappers = byPage.get(page.pfn) ?? []
        const names = [
          ...new Set(mappers.map((mapper) => `${mapper.name} (${mapper.pid})`)),
        ]
        const button = document.createElement('button')
        button.type = 'button'
        button.className = `block h-6 w-full truncate border-b border-slate-950/40 px-2 text-left font-mono text-xs leading-6 ${colors[page.kind] ?? colors.other} ${page.kind === 'free' || page.kind === 'no page' ? 'text-white' : 'text-slate-950'} hover:brightness-110`
        button.textContent = `${address} · ${page.kind}${names.length ? ` · ${names.join(', ')}` : ''}`
        if (
          picker.value !== 'kernel' &&
          mappers.some((mapper) => String(mapper.pid) === picker.value)
        ) {
          button.classList.add('ring-2', 'ring-inset', 'ring-accent')
        }
        button.addEventListener('click', () => {
          const mapped = mappers.map(
            (mapper) =>
              `${mapper.name} PID ${mapper.pid} at ${mapper.virtualAddress}${mapper.path ? ` (${mapper.path})` : ''}`,
          )
          detail.textContent = `${address} · PFN ${page.pfn} · ${page.kind} · flags ${page.flags} · ${mapped.length ? mapped.join('; ') : 'No process mapping observed'}`
        })
        local.append(button)
      }
      local.scrollTop = 0
      detail.textContent = ''
      localMessage.textContent = result.skipped
        ? `${result.skipped} processes could not be inspected; mapper list may be incomplete.`
        : ''
    } catch (error) {
      if (request !== localRequest) return
      localMessage.textContent =
        error instanceof Error
          ? error.message
          : 'Could not read physical pages.'
    }
  }

  let previousEnd = -1
  for (const bin of overview.bins) {
    if (previousEnd >= 0 && bin.startPfn > previousEnd) {
      const gap = document.createElement('p')
      gap.className =
        'border-y border-slate-700 bg-slate-900 px-2 py-3 font-mono text-xs text-slate-400'
      gap.textContent = `Address gap · 0x${(BigInt(previousEnd) * pageSize).toString(16)}–0x${(BigInt(bin.startPfn) * pageSize).toString(16)}`
      map.append(gap)
    }
    const button = document.createElement('button')
    button.type = 'button'
    button.className =
      'relative flex h-6 w-full overflow-hidden border-b border-slate-950/40 text-left'
    for (const [kind, color] of Object.entries(colors)) {
      const count = bin.counts[kind] ?? 0
      if (count === 0) continue
      const segment = document.createElement('span')
      segment.className = color
      segment.style.width = `${(count / bin.pageCount) * 100}%`
      button.append(segment)
    }
    const label = document.createElement('span')
    label.className =
      'absolute left-1 top-0 truncate bg-slate-950/80 px-1 font-mono text-xs leading-6 text-white'
    label.textContent = `0x${(BigInt(bin.startPfn) * pageSize).toString(16)} · ${bin.pageCount.toLocaleString()} pages`
    button.append(label)
    button.addEventListener('click', () => void showNeighborhood(bin))
    map.append(button)
    rows.push({ bin, button })
    previousEnd = bin.startPfn + bin.pageCount
  }

  async function changeFocus(): Promise<void> {
    const request = ++focusRequest
    localRequest++
    frames = []
    local.replaceChildren()
    detail.textContent = ''
    message.textContent =
      picker.value === 'kernel' ? '' : 'Locating resident process pages…'
    if (picker.value !== 'kernel') {
      try {
        const loaded = await api.processFrames(Number(picker.value))
        if (request !== focusRequest) return
        frames = loaded
        message.textContent = `${frames.length.toLocaleString()} resident physical pages mapped by this process.`
      } catch (error) {
        if (request !== focusRequest) return
        message.textContent =
          error instanceof Error
            ? error.message
            : 'Could not locate process pages.'
      }
    }
    paintHighlights()
    const first = rows.find((row) => highlighted(row.bin))
    if (first) {
      map.scrollTop = Math.max(0, first.button.offsetTop - map.offsetTop - 120)
      void showNeighborhood(first.bin)
    } else {
      local.replaceChildren()
      localMessage.textContent = 'No matching physical pages were found.'
    }
  }

  picker.addEventListener('change', () => {
    onFocusChange(picker.value)
    void changeFocus()
  })
  host.append(
    heading,
    explanation,
    picker,
    legend,
    message,
    map,
    localTitle,
    localMessage,
    detail,
    local,
  )
  void changeFocus()
}

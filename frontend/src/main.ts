import './style.css'
import { aboutHtml } from './about'
import { renderHistory, type PssSeries } from './history'
import { renderMemoryMap, type Region } from './memoryMap'
import {
  renderPhysicalPages,
  type PhysicalAtlas,
  type PhysicalMapper,
} from './physicalPages'

type Process = {
  pid: number
  ppid: number
  name: string
  vmSizeKb: number | null
  rssKb: number | null
}

const app = document.querySelector<HTMLDivElement>('#app')!
app.innerHTML = `
  <div class="mx-auto min-h-screen max-w-7xl px-4 py-8 sm:px-6">
    <header class="mb-8 flex flex-wrap items-end justify-between gap-4">
      <div>
        <h1 class="text-3xl font-bold tracking-tight text-white">Memory Atlas</h1>
        <p class="mt-2 text-sm font-medium tracking-wide text-accent">Linux memory observability tool</p>
      </div>
      <div class="flex flex-wrap items-center gap-3">
        <button id="toggle-sidebar" type="button" class="rounded-lg border border-slate-700 px-3 py-2 text-sm text-slate-300 hover:bg-slate-800">Hide processes</button>
        <nav aria-label="Main navigation" class="flex gap-1 rounded-lg border border-slate-700 bg-slate-900 p-1 text-sm">
          <a id="explore-link" href="#/explore" class="rounded-md px-3 py-1.5 text-slate-300 hover:text-white">Explore</a>
          <a id="history-link" href="#/history" class="rounded-md px-3 py-1.5 text-slate-300 hover:text-white">PSS history</a>
          <a id="about-link" href="#/about" class="rounded-md px-3 py-1.5 text-slate-300 hover:text-white">About</a>
        </nav>
        <button id="refresh" type="button" class="rounded-lg border border-accent/40 bg-accent/15 px-4 py-2 text-sm font-semibold text-accent hover:bg-accent/25">Refresh</button>
      </div>
    </header>
    <div id="explore-view" class="grid gap-5 lg:grid-cols-[19rem_minmax(0,1fr)]">
      <aside id="process-sidebar" class="rounded-xl border border-slate-700/70 bg-slate-900/70 p-4">
        <div class="mb-4 flex items-center justify-between gap-2">
          <h2 class="font-semibold text-white">Processes</h2>
          <span id="process-count" class="text-xs text-slate-400"></span>
        </div>
        <label for="search" class="sr-only">Search processes by name or PID</label>
        <input id="search" type="search" placeholder="Search name or PID" class="mb-3 w-full rounded-lg border border-slate-700 bg-slate-950 px-3 py-2 text-sm text-white outline-none placeholder:text-slate-500 focus:border-accent" />
        <p id="process-message" class="mb-2 text-sm text-slate-400" role="status"></p>
        <div id="process-list" class="max-h-[70vh] space-y-1 overflow-y-auto"></div>
      </aside>
      <main class="min-w-0 rounded-xl border border-slate-700/70 bg-slate-900/70 p-5">
        <div class="mb-5 inline-flex rounded-lg border border-slate-700 bg-slate-950 p-1" role="group" aria-label="Memory view">
          <button id="virtual-tab" type="button" class="rounded-md px-3 py-1.5 text-sm">Process virtual</button>
          <button id="physical-tab" type="button" class="rounded-md px-3 py-1.5 text-sm">Physical RAM</button>
        </div>
        <div id="virtual-pane">
          <div id="selection" class="mb-5"></div>
          <div id="summary" class="mb-5"></div>
          <p id="region-message" class="text-sm text-slate-400" role="status"></p>
          <div id="regions"></div>
        </div>
        <div id="physical-pane" hidden>
          <p id="physical-page-message" class="mt-4 text-sm text-slate-400" role="status"></p>
          <div id="physical-page-map"></div>
        </div>
      </main>
    </div>
    <section id="history-view" class="rounded-xl border border-slate-700/70 bg-slate-900/70 p-5" hidden>
      <h2 class="text-xl font-semibold text-white">Process PSS over time</h2>
      <p class="mt-2 text-sm text-slate-400">The API samples every process every 5 seconds and saves PSS in SQLite. Choose a process to see its recent samples.</p>
      <label for="history-process" class="mt-5 block text-sm text-slate-300">Process</label>
      <select id="history-process" class="mt-2 max-w-full rounded-lg border border-slate-700 bg-slate-950 px-3 py-2 text-sm text-white"></select>
      <p id="history-message" class="mt-4 text-sm text-slate-400" role="status"></p>
      <div id="history-chart" class="mt-4"></div>
    </section>
    <div id="about-view" hidden></div>
  </div>
`

const exploreView = element<HTMLDivElement>('explore-view')
const processSidebar = element<HTMLElement>('process-sidebar')
const toggleSidebar = element<HTMLButtonElement>('toggle-sidebar')
const historyView = element<HTMLElement>('history-view')
const aboutView = element<HTMLDivElement>('about-view')
const exploreLink = element<HTMLAnchorElement>('explore-link')
const historyLink = element<HTMLAnchorElement>('history-link')
const aboutLink = element<HTMLAnchorElement>('about-link')
const historyProcess = element<HTMLSelectElement>('history-process')
const historyMessage = element<HTMLParagraphElement>('history-message')
const historyChart = element<HTMLDivElement>('history-chart')
const refresh = element<HTMLButtonElement>('refresh')
const processCount = element<HTMLSpanElement>('process-count')
const processMessage = element<HTMLParagraphElement>('process-message')
const processList = element<HTMLDivElement>('process-list')
const search = element<HTMLInputElement>('search')
const virtualTab = element<HTMLButtonElement>('virtual-tab')
const physicalTab = element<HTMLButtonElement>('physical-tab')
const virtualPane = element<HTMLDivElement>('virtual-pane')
const physicalPane = element<HTMLDivElement>('physical-pane')
const physicalPageMessage = element<HTMLParagraphElement>(
  'physical-page-message',
)
const physicalPageMap = element<HTMLDivElement>('physical-page-map')
const selection = element<HTMLDivElement>('selection')
const summary = element<HTMLDivElement>('summary')
const regionMessage = element<HTMLParagraphElement>('region-message')
const regions = element<HTMLDivElement>('regions')
aboutView.innerHTML = aboutHtml

let processes: Process[] = []
let selected: Process | null = null
let regionRequest: AbortController | null = null
let memoryLoad = 0
let sidebarVisible = true
let memoryView: 'virtual' | 'physical' = 'virtual'
let setPhysicalFocus: ((pid: number) => void) | null = null
let historyLoad = 0
let historyOptions: { pid: number; startTicks: number; name: string }[] = []

function setMemoryView(view: 'virtual' | 'physical'): void {
  memoryView = view
  virtualPane.hidden = view !== 'virtual'
  physicalPane.hidden = view !== 'physical'
  virtualPane.style.display = view === 'virtual' ? '' : 'none'
  physicalPane.style.display = view === 'physical' ? '' : 'none'
  for (const [button, active] of [
    [virtualTab, view === 'virtual'],
    [physicalTab, view === 'physical'],
  ] as const) {
    button.className = `rounded-md px-3 py-1.5 text-sm ${active ? 'bg-slate-700 text-white' : 'text-slate-300 hover:bg-slate-800'}`
    button.setAttribute('aria-pressed', String(active))
  }
  updateSidebarLayout()
}

function updateSidebarLayout(): void {
  processSidebar.hidden = !sidebarVisible
  processSidebar.style.display = sidebarVisible ? '' : 'none'
  exploreView.className = sidebarVisible
    ? 'grid gap-5 lg:grid-cols-[19rem_minmax(0,1fr)]'
    : 'grid gap-5'
  toggleSidebar.textContent = sidebarVisible
    ? 'Hide processes'
    : 'Show processes'
  toggleSidebar.setAttribute('aria-expanded', String(sidebarVisible))
}

function syncView(): void {
  const onAbout = window.location.hash === '#/about'
  const onHistory = window.location.hash === '#/history'
  exploreView.hidden = onAbout || onHistory
  exploreView.style.display = onAbout || onHistory ? 'none' : ''
  historyView.hidden = !onHistory
  historyView.style.display = onHistory ? '' : 'none'
  aboutView.hidden = !onAbout
  refresh.style.visibility = onAbout || onHistory ? 'hidden' : 'visible'
  toggleSidebar.hidden = onAbout || onHistory
  toggleSidebar.style.display = onAbout || onHistory ? 'none' : ''
  refresh.disabled = onAbout
  exploreLink.setAttribute(
    'aria-current',
    onAbout || onHistory ? 'false' : 'page',
  )
  historyLink.setAttribute('aria-current', onHistory ? 'page' : 'false')
  aboutLink.setAttribute('aria-current', onAbout ? 'page' : 'false')
  exploreLink.classList.toggle('bg-slate-700', !onAbout && !onHistory)
  historyLink.classList.toggle('bg-slate-700', onHistory)
  aboutLink.classList.toggle('bg-slate-700', onAbout)
  document.title = onAbout
    ? 'About · Memory Atlas'
    : onHistory
      ? 'PSS history · Memory Atlas'
      : 'Memory Atlas'
  if (onHistory) {
    void loadHistoryProcesses()
  }
}

function updateHistoryProcesses(): void {
  const current = historyProcess.value
  const latestStarts = new Map<number, number>()
  for (const process of historyOptions)
    latestStarts.set(
      process.pid,
      Math.max(latestStarts.get(process.pid) ?? 0, process.startTicks),
    )
  const options = historyOptions.filter(
    (process) => process.startTicks === latestStarts.get(process.pid),
  )
  const label = (process: (typeof options)[number]) =>
    `${process.name} · PID ${process.pid}`
  if (
    [...historyProcess.options].length === options.length &&
    options.every(
      (process, index) =>
        historyProcess.options[index].value ===
          `${process.pid}:${process.startTicks}` &&
        historyProcess.options[index].textContent === label(process),
    )
  )
    return
  historyProcess.replaceChildren()
  for (const process of options) {
    const option = document.createElement('option')
    option.value = `${process.pid}:${process.startTicks}`
    option.textContent = label(process)
    historyProcess.append(option)
  }
  if ([...historyProcess.options].some((option) => option.value === current))
    historyProcess.value = current
  else {
    const preferred = options.find((item) => item.pid === 1)
    if (preferred)
      historyProcess.value = `${preferred.pid}:${preferred.startTicks}`
    else if (options.length > 0)
      historyProcess.value = `${options[0].pid}:${options[0].startTicks}`
  }
}

async function loadHistoryProcesses(): Promise<void> {
  try {
    historyOptions = await fetchJSON<
      { pid: number; startTicks: number; name: string }[]
    >('/api/history/processes')
    if (!historyOptions.some((process) => process.pid === 1)) {
      const pidOne = processes.find((process) => process.pid === 1)
      if (pidOne) {
        historyOptions.push({ pid: 1, startTicks: 0, name: pidOne.name })
      }
    }
    updateHistoryProcesses()
    void loadHistory()
  } catch (error) {
    historyMessage.textContent =
      error instanceof Error ? error.message : 'Could not list PSS history.'
  }
}

async function loadHistory(): Promise<void> {
  const identity = historyProcess.value
  if (!identity) return
  const [pid, startTicks] = identity.split(':')
  const current = ++historyLoad
  try {
    const query = startTicks === '0' ? '' : `?startTicks=${startTicks}`
    const series = await fetchJSON<PssSeries>(
      `/api/history/processes/${pid}${query}`,
    )
    if (current !== historyLoad || historyProcess.value !== identity) return
    renderHistory(historyChart, series)
    historyMessage.textContent = ''
  } catch (error) {
    if (current !== historyLoad) return
    historyMessage.textContent =
      error instanceof Error ? error.message : 'Could not load PSS history.'
  }
}

function element<T extends HTMLElement>(id: string): T {
  const found = document.getElementById(id)
  if (!found) throw new Error(`Missing element: ${id}`)
  return found as T
}

function formatMemory(value: number | null): string {
  if (value === null) return '—'
  if (value >= 1024 * 1024) return `${(value / (1024 * 1024)).toFixed(1)} GiB`
  if (value >= 1024) return `${(value / 1024).toFixed(1)} MiB`
  return `${value} KiB`
}

async function fetchJSON<T>(path: string, signal?: AbortSignal): Promise<T> {
  const response = await fetch(path, { signal })
  if (!response.ok) {
    const body = await response.json().catch(() => null)
    throw new Error(body?.error ?? `Request failed (${response.status})`)
  }
  return (await response.json()) as T
}

function renderProcesses(): void {
  const term = search.value.trim().toLowerCase()
  const visible = processes.filter(
    (process) =>
      process.name.toLowerCase().includes(term) ||
      String(process.pid).includes(term),
  )
  processCount.textContent = `${visible.length} shown`
  processList.replaceChildren()
  for (const process of visible) {
    const button = document.createElement('button')
    button.type = 'button'
    button.className =
      'flex w-full items-center justify-between gap-3 rounded-lg px-3 py-2 text-left text-sm hover:bg-slate-800 ' +
      (selected?.pid === process.pid
        ? 'bg-accent/15 text-white'
        : 'text-slate-300')
    button.setAttribute('aria-pressed', String(selected?.pid === process.pid))
    const identity = document.createElement('span')
    identity.className = 'min-w-0 truncate'
    identity.textContent = `${process.name} · ${process.pid}`
    const rss = document.createElement('span')
    rss.className = 'shrink-0 text-xs text-slate-400'
    rss.textContent = formatMemory(process.rssKb)
    button.append(identity, rss)
    button.addEventListener(
      'click',
      () => void selectProcess(process, memoryView !== 'physical'),
    )
    processList.append(button)
  }
  if (visible.length === 0 && !processMessage.textContent) {
    processMessage.textContent = 'No matching processes.'
  } else if (
    visible.length > 0 &&
    processMessage.textContent === 'No matching processes.'
  ) {
    processMessage.textContent = ''
  }
}

function renderSelection(): void {
  selection.replaceChildren()
  if (!selected) {
    selection.innerHTML =
      '<p class="text-slate-400">Choose a process to inspect its memory regions.</p>'
    return
  }
  const title = document.createElement('h2')
  title.className = 'text-xl font-semibold text-white'
  title.textContent = `${selected.name} · PID ${selected.pid}`
  const details = document.createElement('p')
  details.className = 'mt-2 text-sm text-slate-400'
  details.textContent = `Parent ${selected.ppid} · Virtual ${formatMemory(selected.vmSizeKb)}`
  selection.append(title, details)
}

function renderSummary(items: Region[]): void {
  summary.replaceChildren()
  if (items.length === 0) return
  const totals = items.reduce(
    (sum, region) => ({
      rss: sum.rss + region.rssKb,
      pss: sum.pss + region.pssKb,
      uss: sum.uss + region.privateCleanKb + region.privateDirtyKb,
      shared: sum.shared + region.sharedCleanKb + region.sharedDirtyKb,
      swap: sum.swap + region.swapKb,
    }),
    { rss: 0, pss: 0, uss: 0, shared: 0, swap: 0 },
  )
  const heading = document.createElement('h3')
  heading.className = 'mb-2 text-sm font-semibold text-white'
  heading.textContent = 'Process memory: resident RAM and swap'
  const pss = Math.min(totals.rss, totals.pss)
  const uss = Math.min(pss, totals.uss)
  const remainingRss = totals.rss - pss
  const totalWidth = totals.rss + totals.swap
  const track = document.createElement('div')
  track.className = 'flex h-7 overflow-hidden rounded-lg bg-slate-800'
  track.setAttribute('role', 'img')
  track.setAttribute(
    'aria-label',
    `USS ${formatMemory(totals.uss)}, PSS ${formatMemory(totals.pss)} including USS, RSS minus PSS ${formatMemory(remainingRss)}, swap ${formatMemory(totals.swap)}`,
  )
  const pssPart = document.createElement('div')
  pssPart.className = 'flex h-full bg-map-code'
  pssPart.style.width = `${totalWidth ? (pss / totalWidth) * 100 : 0}%`
  const ussPart = document.createElement('div')
  ussPart.className = 'h-full bg-map-heap'
  ussPart.style.width = `${pss ? (uss / pss) * 100 : 0}%`
  pssPart.append(ussPart)
  const remainingPart = document.createElement('div')
  remainingPart.className = 'h-full bg-map-file'
  remainingPart.style.width = `${totalWidth ? (remainingRss / totalWidth) * 100 : 0}%`
  const swapPart = document.createElement('div')
  swapPart.className = 'h-full bg-map-stack'
  swapPart.style.width = `${totalWidth ? (totals.swap / totalWidth) * 100 : 0}%`
  track.append(pssPart, remainingPart, swapPart)
  const legend = document.createElement('div')
  legend.className = 'mt-3 grid gap-2 text-xs sm:grid-cols-2'
  for (const part of [
    { name: 'USS', value: totals.uss, color: 'bg-map-heap' },
    { name: 'PSS (includes USS)', value: totals.pss, color: 'bg-map-code' },
    { name: 'RSS − PSS', value: remainingRss, color: 'bg-map-file' },
    { name: 'Swap', value: totals.swap, color: 'bg-map-stack' },
  ]) {
    const item = document.createElement('div')
    item.className = 'flex items-center gap-2 text-slate-300'
    const swatch = document.createElement('span')
    swatch.className = `h-2.5 w-2.5 shrink-0 rounded-sm ${part.color}`
    const value = document.createElement('span')
    value.textContent = `${part.name} ${formatMemory(part.value)}`
    item.append(swatch, value)
    legend.append(item)
  }
  const totalsLine = document.createElement('p')
  totalsLine.className = 'mt-2 text-xs text-slate-300'
  totalsLine.textContent = `RSS ${formatMemory(totals.rss)} · PSS ${formatMemory(totals.pss)}`
  const multiplyMapped = document.createElement('p')
  multiplyMapped.className = 'mt-1 text-xs text-slate-400'
  multiplyMapped.textContent = `Multiply mapped: ${formatMemory(totals.shared)}`
  summary.append(heading, track, legend, totalsLine, multiplyMapped)
}

async function selectProcess(
  process: Process,
  switchView = true,
): Promise<void> {
  if (switchView) setMemoryView('virtual')
  regionRequest?.abort()
  regionRequest = new AbortController()
  selected = process
  setPhysicalFocus?.(process.pid)
  renderProcesses()
  renderSelection()
  summary.replaceChildren()
  regions.replaceChildren()
  regionMessage.textContent = 'Loading memory regions…'
  try {
    const result = await fetchJSON<{
      pid: number
      pageSizeBytes: number
      regions: Region[]
    }>(`/api/processes/${process.pid}/regions`, regionRequest.signal)
    const residentMappings = await fetchJSON<PhysicalMapper[]>(
      `/api/physical/process/${process.pid}/mappings`,
      regionRequest.signal,
    )
    renderSummary(result.regions)
    renderMemoryMap(
      regions,
      result.regions,
      result.pageSizeBytes,
      process.pid,
      residentMappings,
      (pfn) =>
        fetchJSON<{ mappers: PhysicalMapper[]; skipped: number }>(
          `/api/physical/mappers?startPfn=${pfn}&count=1`,
        ),
    )
    regionMessage.textContent = result.regions.length
      ? ''
      : 'No user-space regions reported for this process.'
  } catch (error) {
    if (error instanceof DOMException && error.name === 'AbortError') return
    regionMessage.textContent =
      error instanceof Error ? error.message : 'Could not load regions.'
  }
}

async function loadMemory(): Promise<void> {
  const current = ++memoryLoad
  physicalPageMessage.textContent = 'Building physical page map…'
  try {
    const result = await fetchJSON<PhysicalAtlas>('/api/physical/atlas')
    if (current !== memoryLoad) return
    setPhysicalFocus = renderPhysicalPages(
      physicalPageMap,
      result,
      {
        processMappings: (pid) =>
          fetchJSON<PhysicalMapper[]>(`/api/physical/process/${pid}/mappings`),
        mappers: (start, count) =>
          fetchJSON<{ mappers: PhysicalMapper[]; skipped: number }>(
            `/api/physical/mappers?startPfn=${start}&count=${count}`,
          ),
      },
      selected?.pid ?? 1,
    )
    physicalPageMessage.textContent = ''
  } catch (error) {
    if (current !== memoryLoad) return
    physicalPageMap.replaceChildren()
    physicalPageMessage.textContent =
      error instanceof Error
        ? error.message
        : 'Could not load physical RAM page map.'
  }
}

async function loadProcesses(): Promise<void> {
  processMessage.textContent = 'Loading processes…'
  try {
    processes = await fetchJSON<Process[]>('/api/processes')
    processMessage.textContent = processes.length ? '' : 'No processes found.'
    if (selected) {
      const updated = processes.find((process) => process.pid === selected?.pid)
      if (updated) {
        await selectProcess(updated, false)
      } else {
        regionRequest?.abort()
        selected = null
        summary.replaceChildren()
        regions.replaceChildren()
        regionMessage.textContent = 'The selected process has exited.'
        renderSelection()
      }
    } else {
      const init = processes.find((process) => process.pid === 1)
      if (init) await selectProcess(init, false)
    }
    renderProcesses()
  } catch (error) {
    processMessage.textContent =
      error instanceof Error ? error.message : 'Could not load processes.'
  }
}

refresh.addEventListener('click', () => void loadProcesses().then(loadMemory))
toggleSidebar.addEventListener('click', () => {
  sidebarVisible = !sidebarVisible
  updateSidebarLayout()
})
search.addEventListener('input', renderProcesses)
virtualTab.addEventListener('click', () => setMemoryView('virtual'))
physicalTab.addEventListener('click', () => setMemoryView('physical'))
historyProcess.addEventListener('change', () => void loadHistory())
window.addEventListener('hashchange', syncView)
window.setInterval(() => {
  if (window.location.hash === '#/history') {
    void loadHistoryProcesses()
  }
}, 5000)
syncView()
setMemoryView('virtual')
renderSelection()
void loadProcesses().then(loadMemory)

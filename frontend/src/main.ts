import './style.css'
import { aboutHtml } from './about'
import { renderMemoryMap, type Region } from './memoryMap'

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
        <p class="mb-2 text-xs font-semibold uppercase tracking-[0.25em] text-cyan-400">Linux memory observatory</p>
        <h1 class="text-3xl font-bold tracking-tight text-white">Memory Atlas</h1>
        <p class="mt-2 text-sm text-slate-400">A live view of processes and their virtual memory regions.</p>
      </div>
      <div class="flex flex-wrap items-center gap-3">
        <nav aria-label="Main navigation" class="flex gap-1 rounded-lg border border-slate-700 bg-slate-900 p-1 text-sm">
          <a id="explore-link" href="#/explore" class="rounded-md px-3 py-1.5 text-slate-300 hover:text-white">Explore</a>
          <a id="about-link" href="#/about" class="rounded-md px-3 py-1.5 text-slate-300 hover:text-white">About &amp; definitions</a>
        </nav>
        <button id="refresh" type="button" class="rounded-lg border border-cyan-400/30 bg-cyan-400/10 px-4 py-2 text-sm font-semibold text-cyan-200 hover:bg-cyan-400/20">Refresh</button>
      </div>
    </header>
    <div id="explore-view" class="grid gap-5 lg:grid-cols-[19rem_minmax(0,1fr)]">
      <aside class="rounded-xl border border-slate-700/70 bg-slate-900/70 p-4">
        <div class="mb-4 flex items-center justify-between gap-2">
          <h2 class="font-semibold text-white">Processes</h2>
          <span id="process-count" class="text-xs text-slate-400"></span>
        </div>
        <label for="search" class="sr-only">Search processes by name or PID</label>
        <input id="search" type="search" placeholder="Search name or PID" class="mb-3 w-full rounded-lg border border-slate-700 bg-slate-950 px-3 py-2 text-sm text-white outline-none placeholder:text-slate-500 focus:border-cyan-400" />
        <p id="process-message" class="mb-2 text-sm text-slate-400" role="status"></p>
        <div id="process-list" class="max-h-[70vh] space-y-1 overflow-y-auto"></div>
      </aside>
      <main class="min-w-0 rounded-xl border border-slate-700/70 bg-slate-900/70 p-5">
        <div id="selection" class="mb-5"></div>
        <div id="summary" class="mb-5"></div>
        <p id="region-message" class="text-sm text-slate-400" role="status"></p>
        <div id="regions"></div>
      </main>
    </div>
    <div id="about-view" hidden></div>
  </div>
`

const exploreView = element<HTMLDivElement>('explore-view')
const aboutView = element<HTMLDivElement>('about-view')
const exploreLink = element<HTMLAnchorElement>('explore-link')
const aboutLink = element<HTMLAnchorElement>('about-link')
const refresh = element<HTMLButtonElement>('refresh')
const processCount = element<HTMLSpanElement>('process-count')
const processMessage = element<HTMLParagraphElement>('process-message')
const processList = element<HTMLDivElement>('process-list')
const search = element<HTMLInputElement>('search')
const selection = element<HTMLDivElement>('selection')
const summary = element<HTMLDivElement>('summary')
const regionMessage = element<HTMLParagraphElement>('region-message')
const regions = element<HTMLDivElement>('regions')
aboutView.innerHTML = aboutHtml

let processes: Process[] = []
let selected: Process | null = null
let regionRequest: AbortController | null = null

function syncView(): void {
  const onAbout = window.location.hash === '#/about'
  exploreView.hidden = onAbout
  exploreView.style.display = onAbout ? 'none' : ''
  aboutView.hidden = !onAbout
  refresh.style.visibility = onAbout ? 'hidden' : 'visible'
  refresh.disabled = onAbout
  exploreLink.setAttribute('aria-current', onAbout ? 'false' : 'page')
  aboutLink.setAttribute('aria-current', onAbout ? 'page' : 'false')
  exploreLink.classList.toggle('bg-slate-700', !onAbout)
  aboutLink.classList.toggle('bg-slate-700', onAbout)
  document.title = onAbout ? 'About · Memory Atlas' : 'Memory Atlas'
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
        ? 'bg-cyan-400/15 text-cyan-100'
        : 'text-slate-300')
    button.setAttribute('aria-pressed', String(selected?.pid === process.pid))
    const identity = document.createElement('span')
    identity.className = 'min-w-0 truncate'
    identity.textContent = `${process.name} · ${process.pid}`
    const rss = document.createElement('span')
    rss.className = 'shrink-0 text-xs text-slate-400'
    rss.textContent = formatMemory(process.rssKb)
    button.append(identity, rss)
    button.addEventListener('click', () => void selectProcess(process))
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
  pssPart.className = 'flex h-full bg-cyan-400'
  pssPart.style.width = `${totalWidth ? (pss / totalWidth) * 100 : 0}%`
  const ussPart = document.createElement('div')
  ussPart.className = 'h-full bg-emerald-400'
  ussPart.style.width = `${pss ? (uss / pss) * 100 : 0}%`
  pssPart.append(ussPart)
  const remainingPart = document.createElement('div')
  remainingPart.className = 'h-full bg-violet-400'
  remainingPart.style.width = `${totalWidth ? (remainingRss / totalWidth) * 100 : 0}%`
  const swapPart = document.createElement('div')
  swapPart.className = 'h-full bg-amber-400'
  swapPart.style.width = `${totalWidth ? (totals.swap / totalWidth) * 100 : 0}%`
  track.append(pssPart, remainingPart, swapPart)
  const legend = document.createElement('div')
  legend.className = 'mt-3 grid gap-2 text-xs sm:grid-cols-2'
  for (const part of [
    { name: 'USS', value: totals.uss, color: 'bg-emerald-400' },
    { name: 'PSS (includes USS)', value: totals.pss, color: 'bg-cyan-400' },
    { name: 'RSS − PSS', value: remainingRss, color: 'bg-violet-400' },
    { name: 'Swap', value: totals.swap, color: 'bg-amber-400' },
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
  const caveat = document.createElement('p')
  caveat.className = 'mt-1 text-xs leading-5 text-slate-400'
  caveat.textContent = `Green USS is part of the cyan PSS span; PSS is part of RSS. Swap is outside RSS. Multiply mapped: ${formatMemory(totals.shared)} (may include two mappings in this process).`
  summary.append(heading, track, legend, totalsLine, caveat)
}

async function selectProcess(process: Process): Promise<void> {
  regionRequest?.abort()
  regionRequest = new AbortController()
  selected = process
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
    renderSummary(result.regions)
    renderMemoryMap(regions, result.regions, result.pageSizeBytes)
    regionMessage.textContent = result.regions.length
      ? ''
      : 'No user-space regions reported. Kernel threads often have none.'
  } catch (error) {
    if (error instanceof DOMException && error.name === 'AbortError') return
    regionMessage.textContent =
      error instanceof Error ? error.message : 'Could not load regions.'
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
        await selectProcess(updated)
      } else {
        regionRequest?.abort()
        selected = null
        summary.replaceChildren()
        regions.replaceChildren()
        regionMessage.textContent = 'The selected process has exited.'
        renderSelection()
      }
    }
    renderProcesses()
  } catch (error) {
    processMessage.textContent =
      error instanceof Error ? error.message : 'Could not load processes.'
  }
}

refresh.addEventListener('click', () => void loadProcesses())
search.addEventListener('input', renderProcesses)
window.addEventListener('hashchange', syncView)
syncView()
renderSelection()
void loadProcesses()

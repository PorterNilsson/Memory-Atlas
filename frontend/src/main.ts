import './style.css'
import { aboutHtml } from './about'

type Process = {
  pid: number
  ppid: number
  name: string
  vmSizeKb: number | null
  rssKb: number | null
}

type Region = {
  start: string
  end: string
  perms: string
  path: string
  sizeKb: number
  rssKb: number
  pssKb: number
  swapKb: number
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
        <div id="selection" class="mb-6"></div>
        <p id="region-message" class="text-sm text-slate-400" role="status"></p>
        <div id="regions" class="space-y-3"></div>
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
  details.textContent = `Parent ${selected.ppid} · Virtual ${formatMemory(selected.vmSizeKb)} · RSS ${formatMemory(selected.rssKb)}`
  selection.append(title, details)
}

function renderRegions(items: Region[]): void {
  regions.replaceChildren()
  for (const region of items) {
    const row = document.createElement('article')
    row.className = 'rounded-lg border border-slate-700/60 bg-slate-950/60 p-4'
    const title = document.createElement('div')
    title.className = 'flex flex-wrap items-baseline justify-between gap-2'
    const path = document.createElement('span')
    path.className = 'break-all font-mono text-sm text-white'
    path.textContent = region.path || '[anonymous]'
    const amount = document.createElement('span')
    amount.className = 'shrink-0 text-sm text-cyan-200'
    amount.textContent = `${formatMemory(region.rssKb)} / ${formatMemory(region.sizeKb)} resident`
    title.append(path, amount)
    const address = document.createElement('p')
    address.className = 'mt-1 break-all font-mono text-xs text-slate-500'
    address.textContent = `${region.start}–${region.end} · ${region.perms} · PSS ${formatMemory(region.pssKb)} · Swap ${formatMemory(region.swapKb)}`
    const track = document.createElement('div')
    track.className = 'mt-3 h-2 overflow-hidden rounded-full bg-slate-800'
    track.setAttribute('role', 'progressbar')
    track.setAttribute(
      'aria-label',
      `Resident fraction for ${region.path || 'anonymous region'}`,
    )
    const percent = region.sizeKb
      ? Math.min(100, (region.rssKb / region.sizeKb) * 100)
      : 0
    track.setAttribute('aria-valuenow', String(Math.round(percent)))
    track.setAttribute('aria-valuemin', '0')
    track.setAttribute('aria-valuemax', '100')
    const fill = document.createElement('div')
    fill.className = 'h-full rounded-full bg-cyan-400'
    fill.style.width = `${percent}%`
    track.append(fill)
    row.append(title, address, track)
    regions.append(row)
  }
}

async function selectProcess(process: Process): Promise<void> {
  regionRequest?.abort()
  regionRequest = new AbortController()
  selected = process
  renderProcesses()
  renderSelection()
  regions.replaceChildren()
  regionMessage.textContent = 'Loading memory regions…'
  try {
    const result = await fetchJSON<{ pid: number; regions: Region[] }>(
      `/api/processes/${process.pid}/regions`,
      regionRequest.signal,
    )
    renderRegions(result.regions)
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

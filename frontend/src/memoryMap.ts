export type Region = {
  start: string
  end: string
  perms: string
  path: string
  sizeKb: number
  rssKb: number
  pssKb: number
  swapKb: number
  sharedCleanKb: number
  sharedDirtyKb: number
  privateCleanKb: number
  privateDirtyKb: number
}

type LocatedRegion = Region & { first: bigint; last: bigint }

const overviewHeight = 16000
const focusSpan = 2n * 1024n * 1024n
const pixelsPerByte = 24 / 4096

function label(region: Region): string {
  return region.path || '[anonymous]'
}

function color(region: Region): string {
  if (region.path === '[heap]') return 'bg-map-heap'
  if (region.path.startsWith('[stack')) return 'bg-map-stack'
  if (region.perms.includes('x')) return 'bg-map-code'
  if (region.path.startsWith('/')) return 'bg-map-file'
  return 'bg-slate-400'
}

function formatBytes(bytes: bigint): string {
  if (bytes >= 1024n ** 3n)
    return `${(Number(bytes) / 1024 ** 3).toFixed(1)} GiB`
  if (bytes >= 1024n ** 2n)
    return `${(Number(bytes) / 1024 ** 2).toFixed(1)} MiB`
  return `${Number(bytes / 1024n)} KiB`
}

export function renderMemoryMap(
  host: HTMLElement,
  regions: Region[],
  pageSizeBytes: number,
): void {
  host.replaceChildren()
  if (regions.length === 0) return

  const located = regions
    .map((region) => ({
      ...region,
      first: BigInt(region.start),
      last: BigInt(region.end),
    }))
    .sort((a, b) => (a.first < b.first ? -1 : a.first > b.first ? 1 : 0))

  const controls = document.createElement('div')
  controls.className = 'mb-4 flex flex-wrap items-center gap-2'
  const picker = document.createElement('select')
  picker.className =
    'max-w-full rounded-lg border border-slate-700 bg-slate-950 px-3 py-2 text-sm text-white'
  picker.setAttribute('aria-label', 'Jump to memory region')
  located.forEach((region, index) => {
    const option = document.createElement('option')
    option.value = String(index)
    option.textContent = `${region.start} · ${label(region)}`
    picker.append(option)
  })
  const fullButton = document.createElement('button')
  fullButton.type = 'button'
  fullButton.textContent = 'Overview'
  const focusButton = document.createElement('button')
  focusButton.type = 'button'
  focusButton.textContent = 'True scale'
  const modeSwitch = document.createElement('div')
  modeSwitch.className =
    'inline-flex rounded-lg border border-slate-700 bg-slate-950 p-1'
  modeSwitch.setAttribute('role', 'group')
  modeSwitch.setAttribute('aria-label', 'Map scale')
  modeSwitch.append(fullButton, focusButton)
  const previousButton = document.createElement('button')
  previousButton.type = 'button'
  previousButton.className =
    'rounded-lg border border-slate-700 px-3 py-2 text-sm text-slate-200 hover:bg-slate-800'
  previousButton.textContent = 'Previous 2 MiB'
  const nextButton = document.createElement('button')
  nextButton.type = 'button'
  nextButton.className = previousButton.className
  nextButton.textContent = 'Next 2 MiB'
  const paging = document.createElement('div')
  paging.className = 'flex flex-wrap gap-2'
  paging.append(previousButton, nextButton)
  controls.append(picker, modeSwitch, paging)

  const legend = document.createElement('div')
  legend.className =
    'mb-3 flex flex-wrap gap-x-4 gap-y-2 text-xs text-slate-300'
  for (const [name, swatchColor] of [
    ['Executable mapping', 'bg-map-code'],
    ['Non-executable file mapping', 'bg-map-file'],
    ['Heap', 'bg-map-heap'],
    ['Stack', 'bg-map-stack'],
    ['Other', 'bg-slate-400'],
  ]) {
    const item = document.createElement('span')
    item.className = 'inline-flex items-center gap-1.5'
    const swatch = document.createElement('span')
    swatch.className = `h-2.5 w-2.5 rounded-sm ${swatchColor}`
    swatch.setAttribute('aria-hidden', 'true')
    item.append(swatch, document.createTextNode(name))
    legend.append(item)
  }
  const windowLabel = document.createElement('p')
  windowLabel.className = 'mb-2 font-mono text-xs text-slate-400'
  const viewport = document.createElement('div')
  viewport.className =
    'h-[70vh] min-h-80 overflow-y-auto rounded-lg border border-slate-700 bg-slate-950'
  viewport.setAttribute('aria-label', 'Scrollable virtual address map')
  viewport.tabIndex = 0
  const track = document.createElement('div')
  track.className = 'relative w-full border-x border-slate-700 bg-slate-900'
  track.style.height = `${overviewHeight}px`
  viewport.append(track)
  const detail = document.createElement('div')
  detail.className = 'mb-4 min-w-0 rounded-lg bg-slate-950/80 p-4 text-sm'

  let chosen = located.reduce(
    (best, region, index) =>
      region.rssKb > located[best].rssKb ? index : best,
    0,
  )
  picker.value = String(chosen)
  let mode: 'overview' | 'focus' = 'focus'
  let focusStart = 0n
  const fullStart = located[0].first
  const fullEnd = located.reduce(
    (end, region) => (region.last > end ? region.last : end),
    located[0].last,
  )

  function syncMode(): void {
    for (const [button, active] of [
      [fullButton, mode === 'overview'],
      [focusButton, mode === 'focus'],
    ] as const) {
      button.className = `rounded-md px-3 py-1.5 text-sm ${active ? 'bg-slate-700 text-white' : 'text-slate-300 hover:bg-slate-800'}`
      button.setAttribute('aria-pressed', String(active))
    }
    paging.style.display = mode === 'focus' ? '' : 'none'
  }

  function showDetail(region: LocatedRegion): void {
    detail.replaceChildren()
    const name = document.createElement('p')
    name.className = 'break-all font-mono text-white'
    name.textContent = label(region)
    const meta = document.createElement('p')
    meta.className = 'mt-1 break-all font-mono text-xs text-slate-400'
    meta.textContent = `${region.start}–${region.end} · ${region.perms} · ${formatBytes(region.last - region.first)} mapped`
    const pages = document.createElement('p')
    pages.className = 'mt-2 text-xs leading-5 text-slate-300'
    const mappedPages = (region.last - region.first) / BigInt(pageSizeBytes)
    const residentPages = Math.round((region.rssKb * 1024) / pageSizeBytes)
    const swappedPages = Math.round((region.swapKb * 1024) / pageSizeBytes)
    pages.textContent = `${mappedPages.toLocaleString()} mapped · ${residentPages.toLocaleString()} resident · ${swappedPages.toLocaleString()} swapped (${pageSizeBytes / 1024} KiB base pages)`
    detail.append(name, meta, pages)
  }

  function draw(
    start: bigint,
    end: bigint,
    detailed: boolean,
    resetScroll = true,
  ): number {
    const previousScroll = viewport.scrollTop
    track.replaceChildren()
    windowLabel.textContent = `0x${start.toString(16)} → 0x${end.toString(16)}`
    const scale = detailed
      ? pixelsPerByte
      : overviewHeight / Number(end - start)
    let bottom = 0
    let previousEnd = start
    let selectedTop = 0
    for (const [index, region] of located.entries()) {
      if (region.last <= start || region.first >= end) continue
      const visibleStart = region.first < start ? start : region.first
      const visibleEnd = region.last > end ? end : region.last
      bottom += Math.max(
        0,
        Math.round(Number(visibleStart - previousEnd) * scale),
      )
      const top = bottom
      const height = Math.max(
        detailed ? 0 : 24,
        Math.round(Number(visibleEnd - visibleStart) * scale),
      )
      if (index === chosen) selectedTop = top
      const block = document.createElement('button')
      block.type = 'button'
      block.className =
        `absolute left-1 right-1 truncate whitespace-nowrap px-2 text-left text-xs leading-6 text-slate-950 ${color(region)} ` +
        (index === chosen
          ? 'ring-2 ring-inset ring-white'
          : 'hover:brightness-125')
      block.style.top = `${top}px`
      block.style.height = `${height}px`
      block.title = `${label(region)} · ${region.perms} · ${region.start}–${region.end}`
      block.setAttribute('aria-label', block.title)
      block.textContent = label(region)
      block.addEventListener('click', () => {
        chosen = index
        picker.value = String(index)
        showDetail(region)
        draw(start, end, detailed, false)
      })
      track.append(block)
      bottom += height
      previousEnd = visibleEnd
    }
    track.style.height = `${bottom + Math.round(Number(end - previousEnd) * scale)}px`
    viewport.scrollTop = resetScroll ? 0 : previousScroll
    return selectedTop
  }

  function showFocus(centerSelected: boolean): void {
    mode = 'focus'
    syncMode()
    const selectedTop = draw(focusStart, focusStart + focusSpan, true)
    viewport.scrollTop = centerSelected ? Math.max(0, selectedTop - 120) : 0
  }

  function focus(): void {
    const region = located[chosen]
    focusStart =
      region.first > focusSpan / 4n ? region.first - focusSpan / 4n : 0n
    showFocus(true)
  }

  picker.addEventListener('change', () => {
    chosen = Number(picker.value)
    showDetail(located[chosen])
    focus()
  })
  fullButton.addEventListener('click', () => {
    mode = 'overview'
    syncMode()
    const selectedTop = draw(fullStart, fullEnd, false)
    viewport.scrollTop = Math.max(0, selectedTop - 120)
  })
  focusButton.addEventListener('click', focus)
  previousButton.addEventListener('click', () => {
    focusStart = focusStart > focusSpan ? focusStart - focusSpan : 0n
    showFocus(false)
  })
  nextButton.addEventListener('click', () => {
    focusStart += focusSpan
    showFocus(false)
  })
  host.append(controls, legend, windowLabel, detail, viewport)
  showDetail(located[chosen])
  focus()
}

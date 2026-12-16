export type PhysicalRangeMap = {
  startPfn: number
  pageCount: number
  kinds: string
}

export type PhysicalAtlas = {
  pageSizeBytes: number
  ranges: PhysicalRangeMap[]
}

export type PhysicalMapper = {
  pfn: number
  pid: number
  name: string
  virtualAddress: string
  path: string
}

type PhysicalAPI = {
  processMappings: (pid: number) => Promise<PhysicalMapper[]>
  mappers: (
    start: number,
    count: number,
  ) => Promise<{ mappers: PhysicalMapper[]; skipped: number }>
}

const pageKinds = [
  'free',
  'slab',
  'page table',
  'anonymous',
  'non-anon LRU',
  'reserved',
  'other',
] as const

const kindColors: [number, number, number][] = [
  [120, 137, 158],
  [216, 172, 115],
  [207, 142, 155],
  [134, 180, 152],
  [173, 149, 197],
  [82, 101, 123],
  [163, 177, 194],
]

const selectedColor: [number, number, number] = [56, 189, 248]
const pageWidth = 1024
const maxCanvasPages = pageWidth * 16000

type CanvasPart = {
  canvas: HTMLCanvasElement
  range: PhysicalRangeMap
  offset: number
  count: number
  data: ImageData
}

function addressFor(pfn: number, pageSize: number): string {
  return `0x${(BigInt(pfn) * BigInt(pageSize)).toString(16)}`
}

function decodeKinds(encoded: string): Uint8Array {
  const binary = atob(encoded)
  return Uint8Array.from(binary, (char) => char.charCodeAt(0))
}

function writeColor(
  data: Uint8ClampedArray,
  pixel: number,
  color: [number, number, number],
): void {
  const i = pixel * 4
  data[i] = color[0]
  data[i + 1] = color[1]
  data[i + 2] = color[2]
  data[i + 3] = 255
}

export function renderPhysicalPages(
  host: HTMLElement,
  atlas: PhysicalAtlas,
  api: PhysicalAPI,
  initialPID: number,
): (pid: number) => void {
  host.replaceChildren()
  const heading = document.createElement('h2')
  heading.className = 'text-xl font-semibold text-white'
  heading.textContent = `Physical RAM · ${atlas.pageSizeBytes / 1024} KiB pages`
  const description = document.createElement('p')
  description.className = 'mt-1 text-sm text-slate-400'
  description.textContent =
    'Each pixel is one physical page, in address order. The process selected in the sidebar is highlighted; click a page to inspect its mappings.'

  const message = document.createElement('p')
  message.className = 'mt-3 text-sm text-slate-400'
  message.setAttribute('role', 'status')
  const zoomControls = document.createElement('div')
  zoomControls.className = 'mt-4 flex items-center gap-2 text-sm'
  const zoomLabel = document.createElement('span')
  zoomLabel.className = 'mr-1 text-xs text-slate-400'
  zoomLabel.textContent = 'Zoom'
  const zoomOut = document.createElement('button')
  zoomOut.type = 'button'
  zoomOut.className =
    'rounded border border-slate-700 px-3 py-1 text-slate-200 hover:bg-slate-800'
  zoomOut.textContent = '−'
  zoomOut.setAttribute('aria-label', 'Zoom out')
  const zoomInput = document.createElement('input')
  zoomInput.type = 'number'
  zoomInput.min = '100'
  zoomInput.max = '3200'
  zoomInput.step = '25'
  zoomInput.value = '100'
  zoomInput.className =
    'w-20 rounded border border-slate-700 bg-slate-950 px-2 py-1 text-center text-xs tabular-nums text-white'
  zoomInput.setAttribute('aria-label', 'Zoom percentage')
  const percentLabel = document.createElement('span')
  percentLabel.className = 'text-xs text-slate-400'
  percentLabel.textContent = '%'
  const zoomIn = document.createElement('button')
  zoomIn.type = 'button'
  zoomIn.className = zoomOut.className
  zoomIn.textContent = '+'
  zoomIn.setAttribute('aria-label', 'Zoom in')
  const zoomReset = document.createElement('button')
  zoomReset.type = 'button'
  zoomReset.className =
    'rounded border border-slate-700 px-3 py-1 text-xs text-slate-300 hover:bg-slate-800'
  zoomReset.textContent = 'Reset zoom'
  zoomControls.append(
    zoomLabel,
    zoomOut,
    zoomInput,
    percentLabel,
    zoomIn,
    zoomReset,
  )
  const legend = document.createElement('div')
  legend.className =
    'mt-4 flex flex-wrap gap-x-4 gap-y-2 text-xs text-slate-300'
  pageKinds.forEach((kind, id) => {
    const item = document.createElement('span')
    item.className = 'inline-flex items-center gap-1.5'
    const swatch = document.createElement('span')
    swatch.className = 'h-2.5 w-2.5 rounded-sm'
    const [r, g, b] = kindColors[id]
    swatch.style.backgroundColor = `rgb(${r} ${g} ${b})`
    item.append(swatch, kind)
    legend.append(item)
  })
  const selectedLegend = document.createElement('span')
  selectedLegend.className = 'inline-flex items-center gap-1.5'
  const selectedSwatch = document.createElement('span')
  selectedSwatch.className = 'h-2.5 w-2.5 rounded-sm'
  selectedSwatch.style.backgroundColor = `rgb(${selectedColor.join(' ')})`
  selectedLegend.append(selectedSwatch, 'Selected process page')
  legend.append(selectedLegend)
  const pageLegend = document.createElement('span')
  pageLegend.className = 'inline-flex items-center gap-1.5'
  const pageSwatch = document.createElement('span')
  pageSwatch.className = 'h-2.5 w-2.5 rounded-sm bg-white'
  pageLegend.append(pageSwatch, 'Selected page')
  legend.append(pageLegend)

  const map = document.createElement('div')
  map.className =
    'mt-3 max-h-[70vh] overflow-auto rounded-lg border border-slate-700 bg-slate-950 p-2'
  map.setAttribute('aria-label', 'Physical RAM page map')
  const details = document.createElement('div')
  details.className = 'mt-4 min-h-16 rounded-lg bg-slate-950/80 p-4 text-sm'
  details.textContent =
    'Click a physical page to inspect its mappings. The selected sidebar process is highlighted in cyan.'
  host.append(heading, description, message, zoomControls, legend, map, details)

  const parts: CanvasPart[] = []
  const decodedRanges = new Map<PhysicalRangeMap, Uint8Array>()
  let previousEnd = -1
  for (const range of atlas.ranges) {
    const gapStart = previousEnd >= 0 ? previousEnd : 0
    if (range.startPfn > gapStart) {
      const gapCount = range.startPfn - gapStart
      const gap = document.createElement('p')
      gap.className =
        'my-2 border-y border-slate-700 bg-slate-900 px-2 py-2 font-mono text-xs text-slate-400'
      gap.textContent = `${gapCount.toLocaleString()} address pages with no RAM · ${addressFor(gapStart, atlas.pageSizeBytes)}–${addressFor(range.startPfn, atlas.pageSizeBytes)}`
      map.append(gap)
    }

    const rangeLabel = document.createElement('p')
    rangeLabel.className = 'mt-3 font-mono text-xs text-slate-400'
    rangeLabel.textContent = `${addressFor(range.startPfn, atlas.pageSizeBytes)} · ${range.pageCount.toLocaleString()} pages`
    map.append(rangeLabel)

    const kinds = decodeKinds(range.kinds)
    decodedRanges.set(range, kinds)
    for (let offset = 0; offset < range.pageCount; offset += maxCanvasPages) {
      const count = Math.min(maxCanvasPages, range.pageCount - offset)
      const width = pageWidth
      const height = Math.ceil(count / width)
      const canvas = document.createElement('canvas')
      canvas.width = width
      canvas.height = height
      canvas.style.imageRendering = 'pixelated'
      canvas.setAttribute(
        'aria-label',
        `Physical RAM pages at ${atlas.pageSizeBytes / 1024} KiB granularity`,
      )
      const context = canvas.getContext('2d')
      if (!context) continue
      const data = context.createImageData(width, height)
      for (let i = 0; i < count; i++) {
        const packed = kinds[(offset + i) >> 1] ?? 0
        const id = (offset + i) % 2 === 0 ? packed & 0x0f : packed >> 4
        writeColor(data.data, i, kindColors[id] ?? kindColors[6])
      }
      context.putImageData(data, 0, 0)
      canvas.dataset.pfn = String(range.startPfn + offset)
      canvas.dataset.count = String(count)
      canvas.className = 'block h-auto w-full cursor-crosshair'
      canvas.style.width = '100%'
      canvas.style.height = 'auto'
      const part = { canvas, range, offset, count, data }
      parts.push(part)
      map.append(canvas)
      previousEnd = range.startPfn + offset + count
    }
  }

  let selectedMappings: PhysicalMapper[] = []
  let selectedPFN = Number.NaN
  let processRequest = 0
  let pageRequest = 0
  let zoom = 1

  function setZoom(next: number): void {
    const value = Math.max(1, Math.min(32, next))
    if (value === zoom) return
    const oldZoom = zoom
    const centerX = map.scrollLeft + map.clientWidth / 2
    const centerY = map.scrollTop + map.clientHeight / 2
    zoom = value
    for (const part of parts) part.canvas.style.width = `${zoom * 100}%`
    zoomInput.value = String(Math.round(zoom * 100))
    zoomOut.disabled = zoom <= 1
    zoomIn.disabled = zoom >= 32
    requestAnimationFrame(() => {
      const ratio = zoom / oldZoom
      map.scrollLeft = centerX * ratio - map.clientWidth / 2
      map.scrollTop = centerY * ratio - map.clientHeight / 2
    })
  }

  zoomOut.disabled = true
  zoomIn.addEventListener('click', () => setZoom(zoom * 2))
  zoomOut.addEventListener('click', () => setZoom(zoom / 2))
  zoomReset.addEventListener('click', () => setZoom(1))
  zoomInput.addEventListener('change', () => {
    const percent = Number(zoomInput.value)
    if (Number.isFinite(percent)) setZoom(percent / 100)
    zoomInput.value = String(Math.round(zoom * 100))
  })
  zoomInput.addEventListener('keydown', (event) => {
    if (event.key === 'Enter') zoomInput.blur()
  })

  function paintSelectedPages(): void {
    for (const part of parts) {
      const context = part.canvas.getContext('2d')
      if (!context) continue
      context.putImageData(part.data, 0, 0)
      for (const mapping of selectedMappings) {
        const index = mapping.pfn - part.range.startPfn - part.offset
        if (index < 0 || index >= part.count) continue
        const x = index % part.canvas.width
        const y = Math.floor(index / part.canvas.width)
        context.fillStyle = `rgb(${selectedColor.join(' ')})`
        context.fillRect(x, y, 1, 1)
      }
      const selectedIndex = selectedPFN - part.range.startPfn - part.offset
      if (
        Number.isInteger(selectedPFN) &&
        selectedIndex >= 0 &&
        selectedIndex < part.count
      ) {
        context.fillStyle = '#ffffff'
        context.fillRect(
          selectedIndex % part.canvas.width,
          Math.floor(selectedIndex / part.canvas.width),
          1,
          1,
        )
      }
    }
  }

  async function showPage(pfn: number): Promise<void> {
    const request = ++pageRequest
    selectedPFN = pfn
    paintSelectedPages()
    details.textContent = `Reading mappings for ${addressFor(pfn, atlas.pageSizeBytes)}…`
    try {
      const result = await api.mappers(pfn, 1)
      if (request !== pageRequest) return
      const pageRange = atlas.ranges.find(
        (range) =>
          pfn >= range.startPfn && pfn < range.startPfn + range.pageCount,
      )
      let kind = 'outside reported System RAM'
      if (pageRange) {
        const index = pfn - pageRange.startPfn
        const packed = decodedRanges.get(pageRange)?.[index >> 1] ?? 0
        const id = index % 2 === 0 ? packed & 0x0f : packed >> 4
        kind = pageKinds[id] ?? 'other'
      }
      details.replaceChildren()
      const title = document.createElement('p')
      title.className = 'font-mono text-white'
      title.textContent = `${addressFor(pfn, atlas.pageSizeBytes)} · PFN ${pfn} · ${kind}`
      details.append(title)
      if (result.mappers.length) {
        const list = document.createElement('ul')
        list.className = 'mt-2 space-y-1 text-xs text-slate-300'
        for (const mapper of result.mappers) {
          const item = document.createElement('li')
          item.className = 'break-all font-mono'
          item.textContent = `${mapper.name} PID ${mapper.pid} at ${mapper.virtualAddress}${mapper.path ? ` · ${mapper.path}` : ''}`
          list.append(item)
        }
        details.append(list)
      } else {
        const noMaps = document.createElement('p')
        noMaps.className = 'mt-2 text-xs text-slate-400'
        noMaps.textContent = 'No process mapping was found for this page.'
        details.append(noMaps)
      }
      if (result.skipped) {
        const skipped = document.createElement('p')
        skipped.className = 'mt-2 text-xs text-amber-300'
        skipped.textContent = `${result.skipped} processes could not be inspected, so the mapping list may be incomplete.`
        details.append(skipped)
      }
    } catch (error) {
      if (request !== pageRequest) return
      details.textContent =
        error instanceof Error ? error.message : 'Could not read page mappings.'
    }
  }

  for (const part of parts) {
    part.canvas.addEventListener('click', (event) => {
      const rect = part.canvas.getBoundingClientRect()
      const x = Math.floor(
        (event.clientX - rect.left) * (part.canvas.width / rect.width),
      )
      const y = Math.floor(
        (event.clientY - rect.top) * (part.canvas.height / rect.height),
      )
      const index = y * part.canvas.width + x
      if (index >= part.count) return
      void showPage(part.range.startPfn + part.offset + index)
    })
  }

  async function chooseProcess(pid: number): Promise<void> {
    const request = ++processRequest
    pageRequest++
    selectedMappings = []
    selectedPFN = Number.NaN
    paintSelectedPages()
    details.textContent =
      'Click a physical page to inspect its mappings. The selected sidebar process is highlighted in cyan.'
    message.textContent = `Loading resident pages for PID ${pid}…`
    try {
      const mappings = await api.processMappings(pid)
      if (request !== processRequest) return
      selectedMappings = mappings
      paintSelectedPages()
      message.textContent = `${new Set(mappings.map((mapping) => mapping.pfn)).size.toLocaleString()} resident physical pages mapped by PID ${pid}.`
    } catch (error) {
      if (request !== processRequest) return
      message.textContent =
        error instanceof Error
          ? error.message
          : 'Could not locate process pages.'
    }
  }

  void chooseProcess(initialPID)
  return (pid) => void chooseProcess(pid)
}

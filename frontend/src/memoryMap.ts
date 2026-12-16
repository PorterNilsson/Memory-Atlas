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

export type ResidentMapping = {
  pfn: number
  pid: number
  name: string
  virtualAddress: string
  path: string
}

type LocatedRegion = Region & { first: bigint; last: bigint }

type MapperLookup = (
  pfn: number,
) => Promise<{ mappers: ResidentMapping[]; skipped: number }>

const pageWidth = 1024
const maxCanvasPages = pageWidth * 16000

function label(region: Region): string {
  return region.path || '[anonymous]'
}

function color(region: Region): [number, number, number] {
  if (region.path === '[heap]') return [134, 180, 152]
  if (region.path.startsWith('[stack')) return [207, 142, 155]
  if (region.perms.includes('x')) return [216, 172, 115]
  if (region.path.startsWith('/')) return [173, 149, 197]
  return [163, 177, 194]
}

function formatBytes(bytes: bigint): string {
  if (bytes >= 1024n ** 3n)
    return `${(Number(bytes) / 1024 ** 3).toFixed(1)} GiB`
  if (bytes >= 1024n ** 2n)
    return `${(Number(bytes) / 1024 ** 2).toFixed(1)} MiB`
  return `${Number(bytes / 1024n)} KiB`
}

function putPixel(data: Uint8ClampedArray, index: number, rgb: number[]): void {
  const offset = index * 4
  data[offset] = rgb[0]
  data[offset + 1] = rgb[1]
  data[offset + 2] = rgb[2]
  data[offset + 3] = 255
}

export function renderMemoryMap(
  host: HTMLElement,
  regions: Region[],
  pageSizeBytes: number,
  pid: number,
  residentMappings: ResidentMapping[],
  findMappers: MapperLookup,
): void {
  host.replaceChildren()
  if (regions.length === 0) return
  const pageLabel = `${pageSizeBytes / 1024} KiB`

  const located = regions
    .map((region) => ({
      ...region,
      first: BigInt(region.start),
      last: BigInt(region.end),
    }))
    .sort((a, b) => (a.first < b.first ? -1 : a.first > b.first ? 1 : 0))

  const heading = document.createElement('h3')
  heading.className = 'mb-2 text-sm font-semibold text-white'
  heading.textContent = `Virtual address map · ${pageLabel} pages`
  const explanation = document.createElement('p')
  explanation.className = 'mb-4 text-xs text-slate-400'
  explanation.textContent = `Each pixel is one mapped ${pageLabel} base page. Unmapped address spans are collapsed and labeled by page count; brighter pages are resident in RAM.`
  const legend = document.createElement('div')
  legend.className =
    'mb-3 flex flex-wrap gap-x-4 gap-y-2 text-xs text-slate-300'
  for (const [name, rgb] of [
    ['Executable mapping', [216, 172, 115]],
    ['Non-executable file mapping', [173, 149, 197]],
    ['Heap', [134, 180, 152]],
    ['Stack', [207, 142, 155]],
    ['Other mapping', [163, 177, 194]],
    ['Resident page', [255, 205, 86]],
  ] as [string, number[]][]) {
    const item = document.createElement('span')
    item.className = 'inline-flex items-center gap-1.5'
    const swatch = document.createElement('span')
    swatch.className = 'h-2.5 w-2.5 rounded-sm'
    swatch.style.backgroundColor = `rgb(${rgb.join(' ')})`
    item.append(swatch, name)
    legend.append(item)
  }

  const pickerLabel = document.createElement('label')
  pickerLabel.className = 'mb-3 grid max-w-full gap-1 text-xs text-slate-400'
  pickerLabel.append('Jump to mapped region')
  const picker = document.createElement('select')
  picker.className =
    'max-w-full rounded-lg border border-slate-700 bg-slate-950 px-3 py-2 text-sm text-white'
  located.forEach((region, index) => {
    const option = document.createElement('option')
    option.value = String(index)
    option.textContent = `${region.start} · ${label(region)}`
    picker.append(option)
  })
  pickerLabel.append(picker)

  const detail = document.createElement('div')
  detail.className = 'mb-3 min-h-16 rounded-lg bg-slate-950/80 p-4 text-sm'
  detail.textContent = 'Select a page to inspect its address and mappings.'
  const map = document.createElement('div')
  map.className =
    'max-h-[70vh] overflow-auto rounded-lg border border-slate-700 bg-slate-950 p-2'
  map.setAttribute('aria-label', 'Page-level virtual address map')
  map.tabIndex = 0

  const mappingsByVA = new Map<bigint, ResidentMapping>()
  for (const mapping of residentMappings) {
    mappingsByVA.set(BigInt(mapping.virtualAddress), mapping)
  }

  type CanvasPart = {
    canvas: HTMLCanvasElement
    region: LocatedRegion
    pageOffset: number
    pageCount: number
  }
  const canvasParts: CanvasPart[] = []
  const pageSize = BigInt(pageSizeBytes)
  let previousEnd = 0n
  let detailRequest = 0

  function addGap(start: bigint, end: bigint): void {
    const count = (end - start) / pageSize
    if (count <= 0n) return
    const gap = document.createElement('p')
    gap.className =
      'my-2 border-y border-slate-700 bg-slate-900 px-2 py-2 font-mono text-xs text-slate-400'
    gap.textContent = `${count.toLocaleString()} virtual pages unmapped · 0x${start.toString(16)}–0x${end.toString(16)}`
    map.append(gap)
  }

  function showRegionSummary(region: LocatedRegion): void {
    detail.replaceChildren()
    const title = document.createElement('p')
    title.className = 'break-all font-mono text-white'
    title.textContent = `${region.start}–${region.end} · ${label(region)}`
    const meta = document.createElement('p')
    meta.className = 'mt-1 break-all font-mono text-xs text-slate-400'
    meta.textContent = `${region.perms} · ${formatBytes(region.last - region.first)} mapped range`
    const pages = document.createElement('p')
    pages.className = 'mt-2 text-xs leading-5 text-slate-300'
    const mappedPages = (region.last - region.first) / pageSize
    const residentPages = Math.round((region.rssKb * 1024) / pageSizeBytes)
    const swappedPages = Math.round((region.swapKb * 1024) / pageSizeBytes)
    pages.textContent = `${mappedPages.toLocaleString()} virtual pages · ${residentPages.toLocaleString()} resident · ${swappedPages.toLocaleString()} swapped (${pageLabel} base pages)`
    detail.append(title, meta, pages)
  }

  async function showPage(
    region: LocatedRegion,
    address: bigint,
  ): Promise<void> {
    const request = ++detailRequest
    const mapping = mappingsByVA.get(address)
    detail.replaceChildren()
    const title = document.createElement('p')
    title.className = 'break-all font-mono text-white'
    title.textContent = `0x${address.toString(16)} · ${label(region)}`
    const meta = document.createElement('p')
    meta.className = 'mt-1 break-all font-mono text-xs text-slate-400'
    meta.textContent = `${region.perms} · ${pageLabel} page · ${mapping ? `resident at physical 0x${(BigInt(mapping.pfn) * pageSize).toString(16)}` : 'not resident in RAM'}`
    detail.append(title, meta)
    if (!mapping) return

    const status = document.createElement('p')
    status.className = 'mt-2 text-xs text-slate-400'
    status.textContent = 'Looking for other process mappings…'
    detail.append(status)
    try {
      const result = await findMappers(mapping.pfn)
      if (request !== detailRequest) return
      const others = result.mappers.filter(
        (item) =>
          item.pid !== pid || item.virtualAddress !== mapping.virtualAddress,
      )
      status.textContent = others.length
        ? `Also mapped by ${others.map((item) => `${item.name} PID ${item.pid} at ${item.virtualAddress}`).join('; ')}`
        : 'No other process mapping was found for this resident page.'
      if (result.skipped) {
        status.textContent += ` ${result.skipped} processes could not be inspected, so the list may be incomplete.`
      }
    } catch (error) {
      if (request !== detailRequest) return
      status.textContent =
        error instanceof Error ? error.message : 'Could not read page mappings.'
    }
  }

  for (const [index, region] of located.entries()) {
    if (region.first > previousEnd) addGap(previousEnd, region.first)
    const startPage = (region.first + pageSize - 1n) / pageSize
    const endPage = region.last / pageSize
    const pages = Number(endPage - startPage)
    const baseColor = color(region)
    const regionLabel = document.createElement('p')
    regionLabel.className = 'mt-3 font-mono text-xs text-slate-400'
    regionLabel.textContent = `${region.start}–${region.end} · ${label(region)} · ${region.perms} · ${pages.toLocaleString()} pages`
    map.append(regionLabel)
    for (let offset = 0; offset < pages; offset += maxCanvasPages) {
      const count = Math.min(maxCanvasPages, pages - offset)
      const width = Math.min(pageWidth, count)
      const height = Math.ceil(count / width)
      const canvas = document.createElement('canvas')
      canvas.width = width
      canvas.height = height
      canvas.style.imageRendering = 'pixelated'
      canvas.className = 'block h-auto max-w-none cursor-crosshair'
      canvas.style.width = `${width}px`
      canvas.style.height = `${height}px`
      canvas.title = `${region.start} · ${label(region)} · ${region.perms}`
      const context = canvas.getContext('2d')
      if (!context) continue
      const data = context.createImageData(width, height)
      for (let page = 0; page < count; page++) {
        const address = (startPage + BigInt(offset + page)) * pageSize
        if (mappingsByVA.has(address)) {
          putPixel(data.data, page, [255, 205, 86])
        } else {
          putPixel(data.data, page, baseColor)
        }
      }
      context.putImageData(data, 0, 0)
      const part = { canvas, region, pageOffset: offset, pageCount: count }
      canvasParts.push(part)
      canvas.addEventListener('click', (event) => {
        const rect = canvas.getBoundingClientRect()
        const x = Math.floor(
          (event.clientX - rect.left) * (canvas.width / rect.width),
        )
        const y = Math.floor(
          (event.clientY - rect.top) * (canvas.height / rect.height),
        )
        const pageIndex = y * canvas.width + x
        if (pageIndex >= part.pageCount) return
        const address =
          (startPage + BigInt(part.pageOffset + pageIndex)) * pageSize
        picker.value = String(index)
        void showPage(region, address)
      })
      map.append(canvas)
    }
    previousEnd = region.last
  }

  picker.addEventListener('change', () => {
    const index = Number(picker.value)
    const region = located[index]
    if (!region) return
    const part = canvasParts.find((item) => item.region === region)
    if (part) {
      map.scrollTop = Math.max(0, part.canvas.offsetTop - map.offsetTop - 100)
      showRegionSummary(region)
    }
  })

  host.append(heading, explanation, pickerLabel, legend, detail, map)
  const first = located[0]
  if (first) showRegionSummary(first)
}

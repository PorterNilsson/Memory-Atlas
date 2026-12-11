export type MemoryInfo = {
  totalKb: number
  freeKb: number
  availableKb: number
  cachedKb: number
  slabKb: number
}

function formatMemory(kb: number): string {
  if (kb >= 1024 * 1024) return `${(kb / (1024 * 1024)).toFixed(2)} GiB`
  if (kb >= 1024) return `${(kb / 1024).toFixed(2)} MiB`
  return `${kb.toFixed(2)} KiB`
}

export function renderPhysicalMap(host: HTMLElement, memory: MemoryInfo): void {
  host.replaceChildren()
  const freeAndAvailable = Math.min(memory.freeKb, memory.availableKb)
  const parts = [
    {
      label: 'Not readily available',
      kb: memory.totalKb - memory.availableKb,
      color: 'bg-map-stack',
    },
    {
      label: 'Available after reclaim',
      kb: memory.availableKb - freeAndAvailable,
      color: 'bg-map-heap',
    },
    {
      label: 'Free and available',
      kb: freeAndAvailable,
      color: 'bg-slate-600',
    },
  ]

  const title = document.createElement('h2')
  title.className = 'text-xl font-semibold text-white'
  title.textContent = 'Machine RAM'
  const description = document.createElement('p')
  description.className = 'mt-2 text-sm text-slate-400'
  description.textContent = `Total usable RAM ${formatMemory(memory.totalKb)} · /proc/meminfo`

  const bar = document.createElement('div')
  bar.className = 'mt-5 flex h-7 overflow-hidden rounded-lg bg-slate-800'
  bar.setAttribute('role', 'img')
  bar.setAttribute(
    'aria-label',
    parts.map((part) => `${part.label}: ${formatMemory(part.kb)}`).join(', '),
  )
  const legend = document.createElement('div')
  legend.className = 'mt-3 grid gap-2 text-xs sm:grid-cols-3'
  for (const part of parts) {
    const fraction = (part.kb / memory.totalKb) * 100
    const barPart = document.createElement('div')
    barPart.className = part.color
    barPart.style.width = `${fraction}%`
    bar.append(barPart)

    const item = document.createElement('div')
    item.className = 'flex items-center gap-2 text-slate-300'
    const swatch = document.createElement('span')
    swatch.className = `h-2.5 w-2.5 shrink-0 rounded-sm ${part.color}`
    item.append(swatch, `${part.label} ${formatMemory(part.kb)}`)
    legend.append(item)
  }

  const detail = document.createElement('p')
  detail.className = 'mt-2 text-xs text-slate-400'
  detail.textContent = `Free ${formatMemory(memory.freeKb)} · Cached ${formatMemory(memory.cachedKb)} · Slab ${formatMemory(memory.slabKb)}`
  host.append(title, description, bar, legend, detail)
}

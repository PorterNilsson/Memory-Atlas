export type PssSeries = {
  pid: number
  startTicks: number
  name: string
  samples: { at: number; pssKb: number }[]
}

function formatPss(kb: number): string {
  return kb >= 1024 ? `${(kb / 1024).toFixed(2)} MiB` : `${kb} KiB`
}

export function renderHistory(host: HTMLElement, series: PssSeries): void {
  host.replaceChildren()
  const samples = series.samples
  if (samples.length === 0) {
    host.textContent = `${series.name || `PID ${series.pid}`} · No PSS samples yet. The collector runs every 5 seconds.`
    return
  }
  const latest = samples[samples.length - 1]
  const heading = document.createElement('p')
  heading.className = 'mb-4 text-sm text-slate-300'
  heading.textContent = `${series.name} · PID ${series.pid} · Current PSS ${formatPss(latest.pssKb)} · ${samples.length} samples`
  const width = 800
  const height = 320
  const left = 64
  const right = 20
  const top = 20
  const bottom = 36
  const minPss = Math.min(...samples.map((sample) => sample.pssKb))
  const maxPss = Math.max(...samples.map((sample) => sample.pssKb))
  const padding = Math.max(1, (maxPss - minPss) * 0.1)
  const yMin = Math.max(0, minPss - padding)
  const yMax = maxPss + padding
  const firstTime = samples[0].at
  const lastTime = latest.at
  const x = (at: number) =>
    left +
    ((at - firstTime) / Math.max(1, lastTime - firstTime)) *
      (width - left - right)
  const y = (pss: number) =>
    height - bottom - ((pss - yMin) / (yMax - yMin)) * (height - top - bottom)
  const svg = document.createElementNS('http://www.w3.org/2000/svg', 'svg')
  svg.setAttribute('viewBox', `0 0 ${width} ${height}`)
  svg.setAttribute('role', 'img')
  svg.setAttribute(
    'aria-label',
    `PSS over time for ${series.name}, from ${formatPss(samples[0].pssKb)} to ${formatPss(latest.pssKb)}`,
  )
  svg.classList.add('w-full', 'rounded-lg', 'bg-slate-950')
  const add = (tag: string, attributes: Record<string, string>) => {
    const node = document.createElementNS('http://www.w3.org/2000/svg', tag)
    for (const [key, value] of Object.entries(attributes))
      node.setAttribute(key, value)
    svg.append(node)
    return node
  }
  for (const fraction of [0, 0.5, 1]) {
    const level = yMin + (yMax - yMin) * fraction
    const position = y(level)
    add('line', {
      x1: String(left),
      y1: String(position),
      x2: String(width - right),
      y2: String(position),
      stroke: '#475569',
    })
    const label = add('text', {
      x: String(left - 8),
      y: String(position + 4),
      'text-anchor': 'end',
      fill: '#94a3b8',
      'font-size': '12',
    })
    label.textContent = formatPss(level)
  }
  const path = samples
    .map(
      (sample, index) =>
        `${index === 0 ? 'M' : 'L'} ${x(sample.at).toFixed(1)} ${y(sample.pssKb).toFixed(1)}`,
    )
    .join(' ')
  add('path', {
    d: path,
    fill: 'none',
    stroke: '#5eead4',
    'stroke-width': '3',
    'stroke-linejoin': 'round',
  })
  for (const sample of samples) {
    const point = add('circle', {
      cx: String(x(sample.at)),
      cy: String(y(sample.pssKb)),
      r: samples.length === 1 ? '4' : '6',
      fill: samples.length === 1 ? '#5eead4' : 'transparent',
    })
    const title = document.createElementNS(
      'http://www.w3.org/2000/svg',
      'title',
    )
    title.textContent = `${new Date(sample.at).toLocaleString()} · ${formatPss(sample.pssKb)}`
    point.append(title)
  }
  for (const [at, position, anchor] of [
    [firstTime, left, 'start'],
    [lastTime, width - right, 'end'],
  ] as const) {
    const label = add('text', {
      x: String(position),
      y: String(height - 10),
      'text-anchor': anchor,
      fill: '#94a3b8',
      'font-size': '12',
    })
    label.textContent = new Date(at).toLocaleTimeString()
  }
  const note = document.createElement('p')
  note.className = 'mt-3 text-xs text-slate-400'
  note.textContent = `Latest sample: ${new Date(latest.at).toLocaleString()}. Up to 720 recent samples are shown.`
  host.append(heading, svg, note)
}

// Lines tabs up with their stops, as Word does: docx-preview leaves them one wide space each.
export interface Stop {
  position: string
  leader: string | null
  style: string | null
}

export interface Tab {
  span: HTMLElement
  stops?: Stop[]
}

const PX = 96 / 72

export interface Place {
  at: number
  style: string
  leader: string | null
}

/** Every stop of a line, in pixels from the margin. `start` is where the paragraph's text begins. */
export function placesOf(stops: Stop[] | undefined, every: number, start: number, width: number): Place[] {
  const own = (stops ?? []).filter(({ style }) => style !== 'clear' && style !== 'bar').map(({ position, leader, style }) => ({ at: parseFloat(position) * PX, style: style ?? 'left', leader }))
  if (start > 0) own.push({ at: start, style: 'left', leader: null })
  const last = Math.max(0, ...(stops ?? []).filter(({ style }) => style !== 'clear').map(({ position }) => parseFloat(position) * PX))
  if (every > 4) for (let n = Math.floor(last / every) + 1; n * every < width && n < 200; n++) own.push({ at: n * every, style: 'left', leader: null })
  return own.sort((a, b) => a.at - b.at)
}

/** How wide a tab at `from` is, when `following` is what stands between it and the next one. */
export function widthOf(places: Place[], from: number, following: number, width: number): { width: number; leader: string | null } {
  for (const { at, style, leader } of places) {
    if (at <= from + 0.5) continue
    const back = style === 'right' || style === 'end' || style === 'decimal' ? following : style === 'center' ? following / 2 : 0
    // A stop past the margin still holds what fits before the margin.
    const room = Math.min(at, Math.max(width, from)) - back - from
    if (back && room < 1) continue
    return { width: Math.max(1, back ? room : at - from), leader }
  }
  return { width: 8, leader: null }
}

export function layoutTabs(tabs: Tab[], every: number): void {
  for (const { span, stops } of tabs) {
    const p = span.closest('p')
    if (!p || !span.getClientRects().length) continue
    const zoom = (p as unknown as { currentCSSZoom?: number }).currentCSSZoom || 1
    const style = getComputedStyle(p)
    const box = p.getBoundingClientRect()
    const margin = parseFloat(style.marginLeft) || 0
    const width = box.width / zoom + margin
    const from = (span.getBoundingClientRect().left - box.left) / zoom + margin
    const range = document.createRange()
    range.setStartAfter(span)
    const all = [...p.querySelectorAll('.docx-tab-stop, br')]
    const after = all[all.indexOf(span) + 1]
    if (after) range.setEndBefore(after)
    else range.setEnd(p, p.childNodes.length)
    const following = Math.min(range.getBoundingClientRect().width / zoom, width)
    const { width: wide, leader } = widthOf(placesOf(stops, every, margin, width), from, following, width)
    span.style.width = `${wide.toFixed(2)}px`
    if (leader && leader !== 'none') span.dataset.leader = /dot/i.test(leader) ? 'dots' : 'line'
  }
}

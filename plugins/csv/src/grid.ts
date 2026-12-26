// The table on a canvas: only the cells in view are read and drawn, so a file's length costs nothing.
import { Axis } from './axis.ts'

const ROW = 24
const HEADER = 24
/** Browsers cannot scroll further than this; longer tables scroll in larger steps. */
const MAX_SCROLL = 16_000_000
/** The part of a column's letter that sorts by it. */
const SORT = 22

export interface Range {
  r0: number
  c0: number
  r1: number
  c1: number
}

export interface Hit {
  area: 'cell' | 'row' | 'col' | 'corner' | 'none'
  r: number
  c: number
  /** The column whose right edge is under the pointer. */
  edge?: number
  sort?: boolean
}

/** What the grid draws, with rows as they are shown. */
export interface Source {
  rows: number
  cols: number
  /** An empty row and column after the last ones, to type new ones into. */
  spare: { row: boolean; col: boolean }
  header: boolean
  sort: { c: number; down: boolean } | null
  cell(r: number, c: number): string
  /** The number of a row in the file. */
  label(r: number): string
  isNumber(r: number, c: number): boolean
}

export function colName(c: number): string {
  let name = ''
  for (let n = c + 1; n > 0; n = Math.floor((n - 1) / 26)) name = String.fromCharCode(65 + ((n - 1) % 26)) + name
  return name
}

export const contains = (range: Range, r: number, c: number): boolean => r >= range.r0 && r <= range.r1 && c >= range.c0 && c <= range.c1

export class Grid {
  scroller: HTMLElement
  canvas: HTMLCanvasElement
  spacer: HTMLElement
  source: Source | null = null
  active = { r: 0, c: 0 }
  range: Range = { r0: 0, c0: 0, r1: 0, c1: 0 }
  /** Cells on the clipboard. */
  marked: Range | null = null
  /** The match found last is the active cell; the others are tinted. */
  query: ((text: string) => boolean) | null = null
  hover: number | null = null
  zoom = 1
  cols = new Axis(120, [], 0)
  onDraw: () => void = () => {}
  #widths: number[] = []
  #frame = 0
  #colors = { ground: '#ffffff', ink: '#000000', muted: '#888888', line: '#dddddd', accent: '#2563eb', header: '#f5f5f5', found: '#f5c84266' }
  #font = 'system-ui, sans-serif'

  constructor(scroller: HTMLElement, canvas: HTMLCanvasElement, spacer: HTMLElement) {
    this.scroller = scroller
    this.canvas = canvas
    this.spacer = spacer
    scroller.addEventListener('scroll', () => this.draw())
    new ResizeObserver(() => this.draw()).observe(scroller)
    // The app changes the page's classes and colours in place.
    const observer = new MutationObserver(() => this.theme())
    observer.observe(document.documentElement, { attributes: true })
    observer.observe(document.head, { childList: true, subtree: true, characterData: true })
    this.theme()
  }

  theme(): void {
    const style = getComputedStyle(document.documentElement)
    const color = (name: string, missing: string) => style.getPropertyValue(`--${name}`).trim() || missing
    this.#colors = {
      ground: color('sheet', '#ffffff'),
      ink: color('ink', '#111111'),
      muted: color('muted', '#777777'),
      line: color('line', '#e2e2e2'),
      accent: color('accent', '#2563eb'),
      header: color('bar', '#f6f6f6'),
      found: color('found', '#f5c84266')
    }
    this.#font = style.getPropertyValue('--font').trim() || this.#font
    this.draw()
  }

  // --- Sizes ----------------------------------------------------------------------------------------

  get rowCount(): number {
    return this.source ? this.source.rows + Number(this.source.spare.row) : 0
  }

  get colCount(): number {
    return this.source ? this.source.cols + Number(this.source.spare.col) : 0
  }

  /** Columns as wide as their first rows need. */
  fitColumns(only?: number): void {
    const { source } = this
    if (!source) return
    const ctx = this.canvas.getContext('2d', { alpha: false })!
    const rows = Math.min(source.rows, 300)
    if (only === undefined) this.#widths = []
    for (let c = only ?? 0; c < (only === undefined ? source.cols : only + 1); c++) {
      let width = 0
      for (let r = 0; r < rows; r++) {
        ctx.font = `${r === 0 && source.header ? '600 ' : ''}13px ${this.#font}`
        width = Math.max(width, ctx.measureText(source.cell(r, c).slice(0, 120)).width)
      }
      this.#widths[c] = Math.round(Math.min(Math.max(width + 22, 64), only === undefined ? 340 : 900))
    }
    this.measure()
  }

  /** Keeps widths with their columns when some are inserted (or deleted, below zero). */
  shiftColumns(at: number, count: number): void {
    if (count > 0) this.#widths.splice(at, 0, ...Array<number>(count).fill(120))
    else this.#widths.splice(at, -count)
  }

  resizeColumn(c: number, width: number): void {
    this.#widths[c] = Math.max(28, Math.round(width / this.zoom))
    this.measure()
  }

  measure(): void {
    const own = Array.from({ length: this.source?.cols ?? 0 }, (_, c): [number, number] => [c, this.#widths[c] ?? 120])
    this.cols = new Axis(100, own, this.colCount)
    this.spacer.style.width = `${this.headerWidth + this.cols.total * this.zoom + 40}px`
    this.spacer.style.height = `${Math.min(this.#full, MAX_SCROLL)}px`
    this.draw()
  }

  setZoom(zoom: number): void {
    const top = this.#top / this.#row
    const left = this.#left / this.zoom
    this.zoom = Math.min(3, Math.max(0.5, Math.round(zoom * 100) / 100))
    this.measure()
    this.scroller.scrollLeft = left * this.zoom
    this.scroller.scrollTop = (top * this.#row) / this.#ratio
  }

  get #row(): number {
    return Math.round(ROW * this.zoom)
  }
  get headerWidth(): number {
    return Math.max(40, (this.source?.label(this.source.rows - 1).length ?? 1) * 8 + 16, String(this.rowCount).length * 8 + 16)
  }
  get #full(): number {
    return HEADER + this.rowCount * this.#row + 40
  }
  /** How many pixels of the table one scrolled pixel is. */
  get #ratio(): number {
    return this.#full <= MAX_SCROLL ? 1 : (this.#full - this.scroller.clientHeight) / (MAX_SCROLL - this.scroller.clientHeight)
  }
  get #top(): number {
    return Math.max(0, this.scroller.scrollTop * this.#ratio)
  }
  get #left(): number {
    return Math.max(0, this.scroller.scrollLeft)
  }
  /** The header row stays in view. */
  get #frozen(): number {
    return this.source?.header && this.source.rows ? 1 : 0
  }
  get page(): number {
    return Math.max(1, Math.floor((this.scroller.clientHeight - HEADER) / this.#row) - 1 - this.#frozen)
  }

  #x = (c: number) => this.headerWidth + this.cols.start(c) * this.zoom - this.#left
  #y = (r: number) => HEADER + r * this.#row - (r < this.#frozen ? 0 : this.#top)

  rect({ r0, c0, r1, c1 }: Range): { x: number; y: number; width: number; height: number } {
    return { x: this.#x(c0), y: this.#y(r0), width: (this.cols.start(c1 + 1) - this.cols.start(c0)) * this.zoom, height: (r1 - r0 + 1) * this.#row }
  }

  hit(x: number, y: number): Hit {
    const inX = (x - this.headerWidth + this.#left) / this.zoom
    const inY = y - HEADER
    const c = Math.max(0, this.cols.at(Math.max(0, inX)))
    const top = Math.floor(inY / this.#row)
    const r = Math.max(0, Math.min(this.rowCount - 1, top < this.#frozen ? top : Math.floor((inY + this.#top) / this.#row)))
    if (y < HEADER) {
      if (x < this.headerWidth) return { area: 'corner', r, c }
      if (inX > this.cols.total + 5) return { area: 'none', r, c }
      const right = this.#x(c) + this.cols.size(c) * this.zoom
      const edge = right - x < 5 ? c : x - this.#x(c) < 4 && c > 0 ? c - 1 : undefined
      const real = (one: number | undefined) => (one !== undefined && one < (this.source?.cols ?? 0) ? one : undefined)
      return { area: 'col', r, c, edge: real(edge), sort: real(c) !== undefined && edge === undefined && right - x < SORT }
    }
    if (x < this.headerWidth) return { area: 'row', r, c }
    return { area: inX > this.cols.total || inY + this.#top > this.rowCount * this.#row ? 'none' : 'cell', r, c }
  }

  reveal(r: number, c: number): void {
    const { scroller, zoom } = this
    const [width, height] = [scroller.clientWidth - this.headerWidth, scroller.clientHeight - HEADER]
    const from = this.cols.start(c) * zoom
    const to = from + Math.min(this.cols.size(c) * zoom, width)
    if (from < this.#left) scroller.scrollLeft = from
    else if (to > this.#left + width) scroller.scrollLeft = to - width
    if (r >= this.#frozen) {
      const kept = this.#frozen * this.#row
      const y = r * this.#row
      if (y < this.#top + kept) scroller.scrollTop = (y - kept) / this.#ratio
      else if (y + this.#row > this.#top + height) scroller.scrollTop = Math.ceil((y + this.#row - height) / this.#ratio)
    }
    this.draw()
  }

  // --- Drawing ----------------------------------------------------------------------------------------

  draw(): void {
    this.#frame ||= requestAnimationFrame(() => {
      this.#frame = 0
      this.#paint()
    })
  }

  #paint(): void {
    const { scroller, canvas, source } = this
    const [width, height] = [scroller.clientWidth, scroller.clientHeight]
    if (!source || !width || !height) return
    const scale = devicePixelRatio || 1
    if (canvas.width !== Math.round(width * scale) || canvas.height !== Math.round(height * scale)) {
      canvas.width = Math.round(width * scale)
      canvas.height = Math.round(height * scale)
      canvas.style.width = `${width}px`
      canvas.style.height = `${height}px`
    }
    const ctx = canvas.getContext('2d', { alpha: false })!
    ctx.setTransform(scale, 0, 0, scale, 0, 0)
    ctx.fillStyle = this.#colors.ground
    ctx.fillRect(0, 0, width, height)
    const frozen = this.#frozen
    const kept = HEADER + frozen * this.#row
    const first = { r: Math.max(frozen, Math.floor((this.#top + frozen * this.#row) / this.#row)), c: this.cols.at(this.#left / this.zoom) }
    const last = {
      r: Math.min(this.rowCount - 1, Math.floor((this.#top + height - HEADER) / this.#row)),
      c: Math.min(this.colCount - 1, this.cols.at((this.#left + width - this.headerWidth) / this.zoom))
    }
    this.#part(ctx, first.r, last.r, first.c, last.c, kept, width, height)
    if (frozen) {
      ctx.fillStyle = this.#colors.header
      ctx.fillRect(this.headerWidth, HEADER, Math.min(width, this.#x(source.cols)) - this.headerWidth, this.#row)
      this.#part(ctx, 0, 0, first.c, last.c, HEADER, width, kept)
      ctx.fillStyle = this.#colors.muted
      ctx.globalAlpha = 0.45
      ctx.fillRect(0, kept - 1, Math.min(width, this.#x(this.colCount)), 1)
      ctx.globalAlpha = 1
    }
    this.#headers(ctx, width, height, first, last)
    this.onDraw()
  }

  #part(ctx: CanvasRenderingContext2D, r0: number, r1: number, c0: number, c1: number, top: number, width: number, bottom: number): void {
    const source = this.source!
    const colors = this.#colors
    ctx.save()
    ctx.beginPath()
    ctx.rect(this.headerWidth, top, width - this.headerWidth, bottom - top)
    ctx.clip()
    const size = 13 * this.zoom
    const pad = 8 * this.zoom
    const right = this.#x(this.colCount)
    for (let r = r0; r <= r1; r++) {
      const y = Math.round(this.#y(r))
      ctx.fillStyle = colors.line
      ctx.fillRect(this.headerWidth, y + this.#row - 1, right - this.headerWidth, 1)
      if (r >= source.rows) continue
      const head = source.header && r === 0
      ctx.font = `${head ? '600 ' : ''}${size}px ${this.#font}`
      for (let c = c0; c <= Math.min(c1, source.cols - 1); c++) {
        const text = source.cell(r, c)
        if (!text) continue
        const x = Math.round(this.#x(c))
        const w = Math.round(this.cols.size(c) * this.zoom)
        if (this.query?.(text)) {
          ctx.fillStyle = colors.found
          ctx.fillRect(x, y, w - 1, this.#row - 1)
        }
        ctx.fillStyle = colors.ink
        const room = w - pad * 2
        // No cell shows more than this many letters, however long its text is.
        let line = text.length > 400 ? text.slice(0, 400) : text
        if (/[\r\n]/.test(line)) line = line.replace(/\r\n|\r|\n/g, ' \u21b5 ')
        line = fitted(ctx, line, room)
        const number = !head && source.isNumber(r, c)
        ctx.textAlign = number ? 'right' : 'left'
        ctx.fillText(line, number ? x + w - pad : x + pad, y + this.#row / 2 + size * 0.35)
      }
    }
    ctx.fillStyle = colors.line
    const end = Math.min(bottom, this.#y(this.rowCount - 1) + this.#row)
    for (let c = c0; c <= c1; c++) ctx.fillRect(Math.round(this.#x(c + 1)) - 1, top, 1, end - top)
    this.#selection(ctx)
    ctx.restore()
  }

  #selection(ctx: CanvasRenderingContext2D): void {
    const { active, range } = this
    const all = this.rect(range)
    const one = this.rect({ r0: active.r, c0: active.c, r1: active.r, c1: active.c })
    if (all.width > one.width + 1 || all.height > one.height + 1) {
      ctx.save()
      ctx.globalAlpha = 0.14
      ctx.fillStyle = this.#colors.accent
      ctx.beginPath()
      ctx.rect(all.x, all.y, all.width, all.height)
      ctx.rect(one.x + one.width, one.y, -one.width, one.height)
      ctx.fill('evenodd')
      ctx.restore()
    }
    ctx.strokeStyle = this.#colors.accent
    ctx.lineWidth = 2
    ctx.strokeRect(Math.round(all.x), Math.round(all.y), Math.round(all.width) - 1, all.height - 1)
    if (!this.marked) return
    const marked = this.rect(this.marked)
    ctx.setLineDash([5, 3])
    ctx.strokeRect(Math.round(marked.x) + 1, Math.round(marked.y) + 1, Math.round(marked.width) - 3, marked.height - 3)
    ctx.setLineDash([])
  }

  #headers(ctx: CanvasRenderingContext2D, width: number, height: number, first: { r: number; c: number }, last: { r: number; c: number }): void {
    const { range, zoom } = this
    const source = this.source!
    const colors = this.#colors
    const left = this.headerWidth
    ctx.font = `11px ${this.#font}`
    ctx.textAlign = 'center'
    const label = (text: string, x: number, y: number, w: number, h: number, on: boolean) => {
      ctx.fillStyle = colors.header
      ctx.fillRect(x, y, w, h)
      if (on) {
        ctx.globalAlpha = 0.2
        ctx.fillStyle = colors.accent
        ctx.fillRect(x, y, w, h)
        ctx.globalAlpha = 1
      }
      ctx.fillStyle = colors.line
      ctx.fillRect(x + w - 1, y, 1, h)
      ctx.fillRect(x, y + h - 1, w, 1)
      ctx.fillStyle = on ? colors.ink : colors.muted
      ctx.fillText(text, x + w / 2, y + h / 2 + 4)
    }
    ctx.fillStyle = colors.header
    ctx.fillRect(0, 0, width, HEADER)
    ctx.fillRect(0, 0, left, height)
    for (let c = first.c; c <= last.c; c++) {
      const x = Math.round(this.#x(c))
      const w = Math.round(this.cols.size(c) * zoom)
      label(c < source.cols ? colName(c) : '+', x, 0, w, HEADER, c >= range.c0 && c <= range.c1)
      const sorted = source.sort?.c === c
      if (c < source.cols && (sorted || this.hover === c)) this.#arrow(ctx, x + w - 13, HEADER / 2, sorted, sorted && source.sort!.down)
    }
    const row = (r: number) => label(r < source.rows ? source.label(r) : '+', 0, Math.round(this.#y(r)), left, this.#row, r >= range.r0 && r <= range.r1)
    for (let r = first.r; r <= last.r; r++) row(r)
    if (this.#frozen) row(0)
    label('', 0, 0, left, HEADER, false)
  }

  #arrow(ctx: CanvasRenderingContext2D, x: number, y: number, on: boolean, down: boolean): void {
    ctx.strokeStyle = on ? this.#colors.accent : this.#colors.muted
    ctx.lineWidth = 1.6
    ctx.beginPath()
    const tip = down ? 2 : -2
    ctx.moveTo(x - 3.5, y - tip)
    ctx.lineTo(x, y + tip)
    ctx.lineTo(x + 3.5, y - tip)
    ctx.stroke()
  }
}

/** The text, or as much of its start as fits before three dots. */
function fitted(ctx: CanvasRenderingContext2D, text: string, room: number): string {
  if (ctx.measureText(text).width <= room) return text
  let [low, high] = [0, text.length]
  while (low < high) {
    const middle = (low + high + 1) >> 1
    if (ctx.measureText(`${text.slice(0, middle)}\u2026`).width <= room) low = middle
    else high = middle - 1
  }
  return `${text.slice(0, low)}\u2026`
}

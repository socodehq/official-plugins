// The sheet on a canvas. Only what is in view is asked of the engine and drawn, in blocks that stay
// on screen until newer ones arrive, so scrolling and editing never flash.
import { MAX_COLS, MAX_ROWS, colName, contains, intersects, type Range } from '../core/address.ts'
import type { Border, Style } from '../core/model.ts'
import type { CellView, Layout } from '../engine.ts'
import { Axis } from './axis.ts'
import { isDark, readable } from './colors.ts'

const KIND_TEXT = 0
const KIND_NUMBER = 1
const KIND_ERROR = 3
const FLAG_STALE = 2
const BLOCK_ROWS = 128
const BLOCK_COLS = 32
const HEADER = 24
/** Browsers cannot scroll further than this; taller sheets scroll in larger steps. */
const MAX_SCROLL = 16_000_000

export interface Selection {
  /** The cell typed into; ranges grow from it. */
  active: { r: number; c: number }
  range: Range
}

interface Block {
  cells: Map<number, CellView>
  fresh: boolean
  asked: boolean
}

export interface Hit {
  area: 'cell' | 'row' | 'col' | 'corner'
  r: number
  c: number
  /** The column whose right edge is under the pointer. */
  edge?: number
}

const at = (r: number, c: number) => r * MAX_COLS + c

export class Grid {
  scroller: HTMLElement
  canvas: HTMLCanvasElement
  spacer: HTMLElement
  rows = new Axis(20, [], 100)
  cols = new Axis(64, [], 26)
  layout: Layout = { rows: 0, cols: 0, heights: { base: 20, own: [] }, widths: { base: 64, own: [] }, merges: [], frozen: { rows: 0, cols: 0 }, gridlines: true }
  styles: Style[] = [{ format: 'General' }]
  selection: Selection = { active: { r: 0, c: 0 }, range: { r0: 0, c0: 0, r1: 0, c1: 0 } }
  /** Cells on the clipboard, or pointed at while a formula is typed. */
  marked: Range | null = null
  zoom = 1
  /** Nothing is drawn, or asked for, until a sheet is open. */
  ready = false
  onDraw: () => void = () => {}
  #load: (range: Range) => Promise<CellView[]>
  #blocks = new Map<number, Block>()
  #version = 0
  #frame = 0
  #resized = new Map<number, number>()
  #colors = { ground: '#ffffff', ink: '#000000', muted: '#888888', line: '#dddddd', accent: '#2563eb', header: '#f5f5f5', error: '#c0392b', dark: false }
  #font = 'system-ui, sans-serif'

  constructor(scroller: HTMLElement, canvas: HTMLCanvasElement, spacer: HTMLElement, load: (range: Range) => Promise<CellView[]>) {
    this.scroller = scroller
    this.canvas = canvas
    this.spacer = spacer
    this.#load = load
    scroller.addEventListener('scroll', () => this.draw())
    new ResizeObserver(() => {
      this.#measure()
      this.draw()
    }).observe(scroller)
    // The app changes the page's classes and colours in place.
    const observer = new MutationObserver(() => this.theme())
    observer.observe(document.documentElement, { attributes: true })
    observer.observe(document.head, { childList: true, subtree: true, characterData: true })
    this.theme()
  }

  theme(): void {
    const style = getComputedStyle(document.documentElement)
    const color = (name: string, missing: string) => style.getPropertyValue(`--${name}`).trim() || missing
    const ground = color('sheet', '#ffffff')
    this.#colors = {
      ground,
      ink: color('ink', '#111111'),
      muted: color('muted', '#777777'),
      line: color('line', '#e2e2e2'),
      accent: color('accent', '#2563eb'),
      header: color('bar', '#f6f6f6'),
      error: color('error', '#c0392b'),
      dark: isDark(ground)
    }
    this.#font = style.getPropertyValue('--font').trim() || this.#font
    this.draw()
  }

  // --- Where things are ----------------------------------------------------------------------------------

  setLayout(layout: Layout, fresh = false): void {
    this.layout = layout
    if (fresh) this.#resized.clear()
    this.#measure()
    this.draw()
  }

  /** The sheet as shown: some way past its cells, and past the selection. */
  #measure(): void {
    const { layout, selection } = this
    const far = (used: number, more: number, least: number, now: number, max: number) => Math.min(Math.max(used + more, least, now), max)
    const lastRow = selection.range.r1 < MAX_ROWS - 1 ? selection.range.r1 : selection.active.r
    const lastCol = selection.range.c1 < MAX_COLS - 1 ? selection.range.c1 : selection.active.c
    const widths = this.#resized.size ? [...new Map([...layout.widths.own, ...this.#resized])].sort((a, b) => a[0] - b[0]) : layout.widths.own
    // At least as many as fill the view, however wide the window or small the zoom.
    const fill = (pixels: number, size: number) => Math.ceil(pixels / this.zoom / Math.max(size, 4)) + 2
    const { clientWidth, clientHeight } = this.scroller
    this.rows = new Axis(layout.heights.base, layout.heights.own, far(layout.rows, 60, Math.max(100, fill(clientHeight, layout.heights.base)), lastRow + 30, MAX_ROWS))
    this.cols = new Axis(layout.widths.base, widths, far(layout.cols, 12, Math.max(26, fill(clientWidth, layout.widths.base)), lastCol + 6, MAX_COLS))
    const width = `${this.headerWidth + this.cols.total * this.zoom + 40}px`
    const height = `${Math.min(HEADER + this.rows.total * this.zoom + 40, MAX_SCROLL)}px`
    if (this.spacer.style.width !== width) this.spacer.style.width = width
    if (this.spacer.style.height !== height) this.spacer.style.height = height
  }

  resizeColumn(c: number, width: number): void {
    this.#resized.set(c, Math.max(12, Math.round(width / this.zoom)))
    this.#measure()
    this.draw()
  }

  setZoom(zoom: number): void {
    const top = this.rows.at(this.#top / this.zoom)
    const left = this.cols.at(this.#left / this.zoom)
    this.zoom = Math.min(3, Math.max(0.4, Math.round(zoom * 100) / 100))
    this.#measure()
    this.scroller.scrollLeft = this.cols.start(left) * this.zoom
    this.scroller.scrollTop = (this.rows.start(top) * this.zoom) / this.#ratio
    this.draw()
  }

  get headerWidth(): number {
    return Math.max(36, String(this.rows.count).length * 8 + 14)
  }

  /** How many pixels of the sheet one scrolled pixel is. */
  get #ratio(): number {
    const full = HEADER + this.rows.total * this.zoom + 40
    return full <= MAX_SCROLL ? 1 : (full - this.scroller.clientHeight) / (MAX_SCROLL - this.scroller.clientHeight)
  }

  get #top(): number {
    return Math.max(0, this.scroller.scrollTop * this.#ratio)
  }

  get #left(): number {
    return Math.max(0, this.scroller.scrollLeft)
  }

  /** Frozen rows and columns, unless they would leave no room for the others. */
  get frozen(): { rows: number; cols: number; height: number; width: number } {
    const { rows, cols } = this.layout.frozen
    const height = this.rows.start(rows) * this.zoom
    const width = this.cols.start(cols) * this.zoom
    const [tall, wide] = [height > (this.scroller.clientHeight - HEADER) * 0.7, width > (this.scroller.clientWidth - this.headerWidth) * 0.7]
    return { rows: tall ? 0 : rows, cols: wide ? 0 : cols, height: tall ? 0 : height, width: wide ? 0 : width }
  }

  #x = (c: number) => this.headerWidth + this.cols.start(c) * this.zoom - (c < this.frozen.cols ? 0 : this.#left)
  #y = (r: number) => HEADER + this.rows.start(r) * this.zoom - (r < this.frozen.rows ? 0 : this.#top)

  /** A range's place in the viewport. */
  rect(range: Range): { x: number; y: number; width: number; height: number } {
    const [x, y] = [this.#x(range.c0), this.#y(range.r0)]
    const width = (this.cols.start(Math.min(range.c1 + 1, this.cols.count)) - this.cols.start(range.c0)) * this.zoom
    const height = (this.rows.start(Math.min(range.r1 + 1, this.rows.count)) - this.rows.start(range.r0)) * this.zoom
    return { x, y, width, height }
  }

  hit(x: number, y: number): Hit {
    const { frozen } = this
    const inX = x - this.headerWidth
    const inY = y - HEADER
    const c = this.cols.at((inX < frozen.width ? Math.max(0, inX) : inX + this.#left) / this.zoom)
    const r = this.rows.at((inY < frozen.height ? Math.max(0, inY) : inY + this.#top) / this.zoom)
    if (inY < 0) {
      if (inX < 0) return { area: 'corner', r, c }
      const right = this.#x(c) + this.cols.size(c) * this.zoom
      const edge = right - x < 5 ? c : x - this.#x(c) < 4 && c > 0 ? c - 1 : undefined
      return { area: 'col', r, c, edge }
    }
    return { area: inX < 0 ? 'row' : 'cell', r, c }
  }

  mergeAt(r: number, c: number): Range | undefined {
    return this.layout.merges.find((merge) => contains(merge, r, c))
  }

  /** The range with every merge it touches taken in whole. */
  whole(range: Range): Range {
    let grown = range
    for (let again = true; again; ) {
      again = false
      for (const merge of this.layout.merges) {
        if (!intersects(merge, grown)) continue
        const next = { r0: Math.min(merge.r0, grown.r0), c0: Math.min(merge.c0, grown.c0), r1: Math.max(merge.r1, grown.r1), c1: Math.max(merge.c1, grown.c1) }
        if (next.r0 !== grown.r0 || next.c0 !== grown.c0 || next.r1 !== grown.r1 || next.c1 !== grown.c1) {
          grown = next
          again = true
        }
      }
    }
    return grown
  }

  /** Scrolls a cell into view and makes room when it is past the end. */
  reveal(r: number, c: number): void {
    this.#measure()
    const { scroller, zoom, frozen } = this
    const [width, height] = [scroller.clientWidth - this.headerWidth, scroller.clientHeight - HEADER]
    if (c >= frozen.cols) {
      const from = this.cols.start(c) * zoom
      const to = from + Math.min(this.cols.size(c) * zoom, width - frozen.width)
      if (from < this.#left + frozen.width) scroller.scrollLeft = from - frozen.width
      else if (to > this.#left + width) scroller.scrollLeft = to - width
    }
    if (r >= frozen.rows) {
      const from = this.rows.start(r) * zoom
      const to = from + Math.min(this.rows.size(r) * zoom, height - frozen.height)
      if (from < this.#top + frozen.height) scroller.scrollTop = (from - frozen.height) / this.#ratio
      else if (to > this.#top + height) scroller.scrollTop = Math.ceil((to - height) / this.#ratio)
    }
    this.draw()
  }

  /** How many rows fit, for Page Up and Page Down. */
  get page(): number {
    return Math.max(1, Math.floor((this.scroller.clientHeight - HEADER - this.frozen.height) / (this.rows.base || 20) / this.zoom) - 1)
  }

  // --- What cells hold ---------------------------------------------------------------------------------------

  /** Cells changed: what is drawn stays until the new ones are here. */
  refresh(): void {
    this.#version++
    for (const block of this.#blocks.values()) {
      block.fresh = false
      block.asked = false
    }
    this.draw()
  }

  /** Another sheet: nothing drawn is of use. */
  reset(): void {
    this.#version++
    this.#blocks.clear()
  }

  #cell(r: number, c: number): CellView | undefined {
    return this.#blocks.get(at(r >> 7, c >> 5))?.cells.get(at(r, c))
  }

  #ask(range: Range): void {
    for (let i = range.r0 >> 7; i <= range.r1 >> 7; i++) {
      for (let j = range.c0 >> 5; j <= range.c1 >> 5; j++) {
        const key = at(i, j)
        let block = this.#blocks.get(key)
        if (block) {
          // Last used goes last, so the first ones are the ones to let go.
          this.#blocks.delete(key)
          this.#blocks.set(key, block)
        } else this.#blocks.set(key, (block = { cells: new Map(), fresh: false, asked: false }))
        if (block.fresh || block.asked) continue
        block.asked = true
        const version = this.#version
        const place = { r0: i * BLOCK_ROWS, c0: j * BLOCK_COLS, r1: (i + 1) * BLOCK_ROWS - 1, c1: (j + 1) * BLOCK_COLS - 1 }
        this.#load(place).then((cells) => {
          if (version !== this.#version) return
          block.cells = new Map(cells.map((cell) => [at(cell[0], cell[1]), cell]))
          block.fresh = true
          this.draw()
        }, () => {})
      }
    }
    for (const key of this.#blocks.keys()) {
      if (this.#blocks.size <= 96) break
      this.#blocks.delete(key)
    }
  }

  // --- Drawing ------------------------------------------------------------------------------------------------

  draw(): void {
    this.#frame ||= requestAnimationFrame(() => {
      this.#frame = 0
      this.#paint()
    })
  }

  #paint(): void {
    const { scroller, canvas, frozen, zoom } = this
    const [width, height] = [scroller.clientWidth, scroller.clientHeight]
    if (!this.ready || !width || !height) return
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
    const left = this.headerWidth
    const first = { r: Math.max(frozen.rows, this.rows.at((this.#top + frozen.height) / zoom)), c: Math.max(frozen.cols, this.cols.at((this.#left + frozen.width) / zoom)) }
    const last = { r: this.rows.at((this.#top + height - HEADER) / zoom), c: this.cols.at((this.#left + width - left) / zoom) }
    const [edgeX, edgeY] = [left + frozen.width, HEADER + frozen.height]
    const parts: [Range, number, number, number, number][] = [[{ r0: first.r, c0: first.c, r1: last.r, c1: last.c }, edgeX, edgeY, width, height]]
    if (frozen.rows) parts.push([{ r0: 0, c0: first.c, r1: frozen.rows - 1, c1: last.c }, edgeX, HEADER, width, edgeY])
    if (frozen.cols) parts.push([{ r0: first.r, c0: 0, r1: last.r, c1: frozen.cols - 1 }, left, edgeY, edgeX, height])
    if (frozen.rows && frozen.cols) parts.push([{ r0: 0, c0: 0, r1: frozen.rows - 1, c1: frozen.cols - 1 }, left, HEADER, edgeX, edgeY])
    for (const [range, x0, y0, x1, y1] of parts) {
      if (range.r1 < range.r0 || range.c1 < range.c0) continue
      this.#ask(range)
      ctx.save()
      ctx.beginPath()
      ctx.rect(x0, y0, x1 - x0, y1 - y0)
      ctx.clip()
      this.#paintCells(ctx, range)
      this.#paintSelection(ctx)
      ctx.restore()
    }
    ctx.fillStyle = this.#colors.muted
    ctx.globalAlpha = 0.45
    if (frozen.rows) ctx.fillRect(left, edgeY - 1, width, 1)
    if (frozen.cols) ctx.fillRect(edgeX - 1, HEADER, 1, height)
    ctx.globalAlpha = 1
    this.#paintHeaders(ctx, width, height, first, last)
    this.onDraw()
  }

  #paintCells(ctx: CanvasRenderingContext2D, range: Range): void {
    const { zoom, styles } = this
    const colors = this.#colors
    const merges = this.layout.merges.filter((merge) => intersects(merge, range))
    const covered = new Set<number>()
    for (const merge of merges) {
      for (let r = Math.max(merge.r0, range.r0); r <= Math.min(merge.r1, range.r1); r++) {
        for (let c = Math.max(merge.c0, range.c0); c <= Math.min(merge.c1, range.c1); c++) covered.add(at(r, c))
      }
    }
    const xs: number[] = []
    const ys: number[] = []
    for (let c = range.c0; c <= range.c1 + 1; c++) xs.push(Math.round(this.#x(range.c0) + (this.cols.start(c) - this.cols.start(range.c0)) * zoom))
    for (let r = range.r0; r <= range.r1 + 1; r++) ys.push(Math.round(this.#y(range.r0) + (this.rows.start(r) - this.rows.start(range.r0)) * zoom))

    if (this.layout.gridlines) {
      ctx.fillStyle = colors.line
      for (const x of xs.slice(1)) ctx.fillRect(x - 1, ys[0], 1, ys[ys.length - 1] - ys[0])
      for (const y of ys.slice(1)) ctx.fillRect(xs[0], y - 1, xs[xs.length - 1] - xs[0], 1)
    }
    const drawn: { cell: CellView | undefined; style: Style; x: number; y: number; w: number; h: number; r: number; c: number }[] = []
    const add = (r: number, c: number, x: number, y: number, w: number, h: number, merged: boolean) => {
      const cell = this.#cell(r, c)
      if (!cell && !merged) return
      const style = styles[cell?.[4] ?? 0] ?? styles[0]
      if (style.fill || merged) {
        ctx.fillStyle = style.fill ?? colors.ground
        ctx.fillRect(x - (style.fill ? 1 : 0), y - (style.fill ? 1 : 0), w - (style.fill ? 0 : 1), h - (style.fill ? 0 : 1))
      }
      drawn.push({ cell, style, x, y, w, h, r, c })
    }
    for (let i = 0; i < ys.length - 1; i++) {
      if (ys[i] === ys[i + 1]) continue
      for (let j = 0; j < xs.length - 1; j++) {
        if (xs[j] === xs[j + 1] || covered.has(at(range.r0 + i, range.c0 + j))) continue
        add(range.r0 + i, range.c0 + j, xs[j], ys[i], xs[j + 1] - xs[j], ys[i + 1] - ys[i], false)
      }
    }
    for (const merge of merges) {
      const { x, y, width, height } = this.rect(merge)
      this.#ask({ r0: merge.r0, c0: merge.c0, r1: merge.r0, c1: merge.c0 })
      if (width && height) add(merge.r0, merge.c0, Math.round(x), Math.round(y), Math.round(width), Math.round(height), true)
    }
    for (const { style, x, y, w, h } of drawn) {
      if (style.top) this.#line(ctx, style.top, x - 1, y - 1, w + 1, false)
      if (style.bottom) this.#line(ctx, style.bottom, x - 1, y + h - 1, w + 1, false)
      if (style.left) this.#line(ctx, style.left, x - 1, y - 1, h + 1, true)
      if (style.right) this.#line(ctx, style.right, x + w - 1, y - 1, h + 1, true)
    }
    // Text that began left of the view can still reach into it.
    for (let r = range.r0; r <= range.r1; r++) {
      if (ys[r - range.r0] === ys[r - range.r0 + 1] || this.#cell(r, range.c0)?.[2]) continue
      for (let c = range.c0 - 1; c >= Math.max(0, range.c0 - 12); c--) {
        const cell = this.#cell(r, c)
        if (!cell?.[2]) continue
        const { x, width } = this.rect({ r0: r, c0: c, r1: r, c1: c })
        if (cell[3] === KIND_TEXT && !this.mergeAt(r, c)) drawn.push({ cell, style: styles[cell[4]], x: Math.round(x), y: ys[r - range.r0], w: Math.round(width), h: ys[r - range.r0 + 1] - ys[r - range.r0], r, c })
        break
      }
    }
    for (const { cell, style, x, y, w, h, r, c } of drawn) if (cell?.[2]) this.#text(ctx, cell, style, x, y, w, h, r, c, covered)
  }

  #line(ctx: CanvasRenderingContext2D, border: Border, x: number, y: number, length: number, down: boolean): void {
    const colors = this.#colors
    const color = border.color ?? colors.ink
    ctx.fillStyle = colors.dark ? readable(color, colors.ground, colors.ink) : color
    const thick = border.dash === 3 ? 1 : border.width
    const part = (from: number, size: number, off: number) => (down ? ctx.fillRect(x + off, y + from, thick, size) : ctx.fillRect(x + from, y + off, size, thick))
    if (border.dash === 1 || border.dash === 2) {
      const dash = border.dash === 1 ? 1 : 4
      for (let i = 0; i < length; i += dash * 2) part(i, Math.min(dash, length - i), 0)
    } else if (border.dash === 3) {
      part(0, length, -1)
      part(0, length, 1)
    } else part(0, length, thick > 1 ? -1 : 0)
  }

  #text(ctx: CanvasRenderingContext2D, cell: CellView, style: Style, x: number, y: number, w: number, h: number, r: number, c: number, covered: Set<number>): void {
    const { zoom } = this
    const colors = this.#colors
    const [, , , kind, , flags, special, value] = cell
    let text = cell[2]
    const size = (style.size ?? 14.67) * zoom * 0.92
    ctx.font = `${style.italic ? 'italic ' : ''}${style.bold ? '600 ' : ''}${size}px ${style.font ? `"${style.font.replace(/["\\]/g, '')}", ` : ''}${this.#font}`
    const ground = style.fill ?? colors.ground
    const chosen = special ?? style.color
    let color = style.fill ? (isDark(style.fill) ? '#ffffff' : '#111111') : colors.ink
    if (chosen) color = colors.dark && !style.fill ? readable(chosen, ground, colors.ink) : chosen
    else if (kind === KIND_ERROR) color = colors.error
    ctx.fillStyle = color

    const pad = 4 * zoom
    const indent = (style.indent ?? 0) * 9 * zoom
    const given = style.align?.replace(/^center.*/, 'center')
    const align = given === 'left' || given === 'right' || given === 'center' ? given : kind === KIND_NUMBER ? 'right' : kind === KIND_TEXT ? 'left' : 'center'
    const room = w - pad * 2 - indent
    let lines = [text]
    if (style.wrap || (text.includes('\n') && style.wrap)) lines = wrap(ctx, text, room)
    else if (text.includes('\n')) text = lines[0] = text.replace(/\n/g, ' ')
    let [clipFrom, clipTo] = [x, x + w - 1]
    if (!style.wrap) {
      const width = ctx.measureText(text).width
      if (width > room + 1) {
        if (kind === KIND_NUMBER) lines[0] = shorten(ctx, text, value, room)
        else if (!covered.has(at(r, c))) {
          // Long text runs on over empty neighbours, as on paper.
          const over = width - room
          if (align !== 'right') for (let n = c + 1, need = align === 'center' ? over / 2 : over; need > 0 && this.#free(r, n, covered); n++) {
            const size = this.cols.size(n) * zoom
            clipTo += size
            need -= size
          }
          if (align !== 'left') for (let n = c - 1, need = align === 'center' ? over / 2 : over; need > 0 && this.#free(r, n, covered); n--) {
            const size = this.cols.size(n) * zoom
            clipFrom -= size
            need -= size
          }
        }
      }
    }
    ctx.save()
    ctx.beginPath()
    ctx.rect(clipFrom, y, clipTo - clipFrom, h - 1)
    ctx.clip()
    ctx.textAlign = align
    const tx = align === 'left' ? x + pad + indent : align === 'right' ? x + w - pad - indent - 1 : x + w / 2
    const step = size * 1.25
    const block = step * lines.length
    const space = h - 1 - block
    // A row too low for its text centres it, so both edges lose the same little.
    const place = space < 0 && lines.length === 1 ? 0.5 : style.valign === 'top' ? 0 : style.valign === 'center' ? 0.5 : 1
    let ty = y + Math.max(space, lines.length === 1 ? space : 0) * place + size * 0.99
    for (const line of lines) {
      if (ty - step > y + h) break
      ctx.fillText(line, tx, ty)
      if (style.underline || style.strike) {
        const width = ctx.measureText(line).width
        const from = align === 'left' ? tx : align === 'right' ? tx - width : tx - width / 2
        const thick = Math.max(1, size / 14)
        if (style.underline) ctx.fillRect(from, ty + size * 0.12, width, thick)
        if (style.strike) ctx.fillRect(from, ty - size * 0.3, width, thick)
      }
      ty += step
    }
    ctx.restore()
    if (flags & FLAG_STALE) {
      ctx.fillStyle = colors.muted
      ctx.beginPath()
      ctx.moveTo(x + w - 8, y)
      ctx.lineTo(x + w - 1, y)
      ctx.lineTo(x + w - 1, y + 7)
      ctx.fill()
    }
  }

  #free(r: number, c: number, covered: Set<number>): boolean {
    return c >= 0 && c < this.cols.count && !covered.has(at(r, c)) && !this.#cell(r, c)?.[2]
  }

  #paintSelection(ctx: CanvasRenderingContext2D): void {
    const { active, range } = this.selection
    const { accent } = this.#colors
    const all = this.rect(range)
    const one = this.rect(this.mergeAt(active.r, active.c) ?? { r0: active.r, c0: active.c, r1: active.r, c1: active.c })
    if (all.width > one.width + 1 || all.height > one.height + 1) {
      ctx.save()
      ctx.globalAlpha = 0.14
      ctx.fillStyle = accent
      ctx.beginPath()
      ctx.rect(all.x, all.y, all.width, all.height)
      ctx.rect(one.x + one.width, one.y, -one.width, one.height)
      ctx.fill('evenodd')
      ctx.restore()
    }
    ctx.strokeStyle = accent
    ctx.lineWidth = 2
    ctx.strokeRect(Math.round(all.x), Math.round(all.y), Math.round(all.width) - 1, Math.round(all.height) - 1)
    if (!this.marked) return
    const marked = this.rect(this.marked)
    ctx.setLineDash([5, 3])
    ctx.strokeRect(Math.round(marked.x) + 1, Math.round(marked.y) + 1, Math.round(marked.width) - 3, Math.round(marked.height) - 3)
    ctx.setLineDash([])
  }

  #paintHeaders(ctx: CanvasRenderingContext2D, width: number, height: number, first: { r: number; c: number }, last: { r: number; c: number }): void {
    const { frozen, zoom, selection } = this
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
      if (w < 8 || h < 9) return
      ctx.fillStyle = on ? colors.ink : colors.muted
      ctx.fillText(text, x + w / 2, y + h / 2 + 4)
    }
    const { range } = selection
    ctx.fillStyle = colors.header
    ctx.fillRect(0, 0, width, HEADER)
    ctx.fillRect(0, 0, left, height)
    const columns = (from: number, to: number) => {
      for (let c = from; c <= to; c++) if (this.cols.size(c)) label(colName(c), Math.round(this.#x(c)), 0, Math.round(this.cols.size(c) * zoom), HEADER, c >= range.c0 && c <= range.c1)
    }
    const rows = (from: number, to: number) => {
      for (let r = from; r <= to; r++) if (this.rows.size(r)) label(String(r + 1), 0, Math.round(this.#y(r)), left, Math.round(this.rows.size(r) * zoom), r >= range.r0 && r <= range.r1)
    }
    // Frozen headers go over the ones that scrolled under them.
    columns(first.c, last.c)
    if (frozen.cols) columns(0, frozen.cols - 1)
    rows(first.r, last.r)
    if (frozen.rows) rows(0, frozen.rows - 1)
    label('', 0, 0, left, HEADER, false)
  }
}

function wrap(ctx: CanvasRenderingContext2D, text: string, room: number): string[] {
  const lines: string[] = []
  for (const paragraph of text.split('\n')) {
    let line = ''
    for (const word of paragraph.split(/(?<=[ -])/)) {
      if (line && ctx.measureText((line + word).trimEnd()).width > room) {
        lines.push(line.trimEnd())
        line = ''
      }
      line += word
      // A word wider than the cell breaks where it must.
      while (line.length > 1 && ctx.measureText(line.trimEnd()).width > room) {
        let fits = line.length - 1
        while (fits > 1 && ctx.measureText(line.slice(0, fits)).width > room) fits--
        lines.push(line.slice(0, fits))
        line = line.slice(fits)
      }
    }
    lines.push(line)
    if (lines.length > 200) break
  }
  return lines
}

/** A number too wide for its cell: fewer decimals where its format leaves that open, else `###`. */
function shorten(ctx: CanvasRenderingContext2D, text: string, value: number | undefined, room: number): string {
  if (value !== undefined) {
    for (let digits = 10; digits > 0; digits--) {
      const shorter = String(Number(value.toPrecision(digits)))
      if (Math.abs(value) >= 1 && !shorter.includes('e') && Math.round(Number(shorter)) !== Math.round(value)) break
      if (ctx.measureText(shorter).width <= room) return shorter
    }
    for (let digits = 4; digits >= 0; digits--) {
      const shorter = value.toExponential(digits).toUpperCase()
      if (ctx.measureText(shorter).width <= room) return shorter
    }
  }
  const one = ctx.measureText('#').width
  return text ? '#'.repeat(Math.max(1, Math.floor(room / one))) : ''
}

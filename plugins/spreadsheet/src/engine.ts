// One open workbook: everything the page can ask of it. It lives in a worker, so none of this can
// make the page stutter.
import { MAX_COLS, MAX_ROWS, cellName, contains, moveRange, moveSpan, rangeName, type Change, type Range } from './core/address.ts'
import { displayText, editText, formatColor, formatKind, parseInput } from './core/format.ts'
import {
  CellError, findSheet, getCell, isBlank, putCell, usedSize,
  type Book, type Cell, type Sheet, type Sizes, type Style
} from './core/model.ts'
import { FileError, type FileProblem, type Zip } from './core/zip.ts'
import { openBook } from './files/open.ts'
import { odsObstacle, writeOds } from './files/write-ods.ts'
import { writeXlsx, xlsxObstacle } from './files/write-xlsx.ts'
import { Calculator, type Spot } from './formula/calc.ts'
import { POSITIONAL } from './formula/functions.ts'
import { copyFormula, lex, moveFormula } from './formula/lex.ts'
import { SyntaxProblem, normalizeTyped, parse } from './formula/parse.ts'

export interface Layout {
  rows: number
  cols: number
  heights: { base: number; own: [number, number][] }
  widths: { base: number; own: [number, number][] }
  merges: Range[]
  frozen: { rows: number; cols: number }
  gridlines: boolean
}

export interface Opened {
  format: Book['format']
  editable: boolean
  sheets: { name: string; hidden: boolean }[]
  active: number
  styles: Style[]
}

/** row, column, text, kind, style, flags, colour, value (for numbers without a format) */
export type CellView = [number, number, string, 0 | 1 | 2 | 3, number, number, string?, number?]
export const KIND = { text: 0, number: 1, boolean: 2, error: 3 } as const
export const FLAG = { formula: 1, stale: 2 }

export interface Done {
  /** Said to the user when the edit was refused, or done with a remark. */
  message?: string
  ok: boolean
  sheet: number
  select?: Range
  /** Rows, columns or merges changed, not only cells. */
  layout: boolean
}

export interface HeldEdit {
  sheet: string
  r: number
  c: number
  text: string
}

interface Entry {
  sheet: number
  select: Range
  layout: boolean
  apply(): () => void
}

const LIMIT_PASTE = 1_000_000
const LIMIT_COPY = 2_000_000
const refuse = (message: string): never => {
  throw new Refusal(message)
}
class Refusal extends Error {}

export class Engine {
  #book!: Book
  #zip: Zip | null = null
  #original: Uint8Array = new Uint8Array()
  #calc: Calculator | null = null
  #undo: { entry: Entry; revert: () => void }[] = []
  #redo: Entry[] = []
  /** The oldest edits can no longer be undone, so the file as opened cannot come back. */
  #forgot = false
  #clip: { sheet: number; range: Range; text: string; cut: boolean } | null = null
  #found: { key: string; list: { r: number; c: number }[] } | null = null
  /** Cells changed since the page last handed bytes to SOCode, with what they held then. */
  #unsent = new Map<string, { was: HeldEdit; stamp: number }>()
  /** When rows or columns last moved; 0 once SOCode has it. */
  #unsentLayout = 0
  #stamp = 0
  #held: HeldEdit[] = []

  open(bytes: Uint8Array): Opened | { problem: FileProblem } {
    try {
      const { book, zip } = openBook(bytes)
      this.#book = book
      this.#zip = zip
    } catch (error) {
      return { problem: error instanceof FileError ? error.problem : 'corrupt' }
    }
    this.#original = bytes
    this.#calc = null
    this.#undo = []
    this.#redo = []
    this.#forgot = false
    this.#clip = null
    this.#found = null
    this.#unsent.clear()
    this.#unsentLayout = 0
    this.#calculateBare()
    const { format, sheets, active, styles } = this.#book
    return { format, editable: this.#zip !== null, sheets: sheets.map(({ name, hidden }) => ({ name, hidden })), active, styles }
  }

  /** Scripts often write formulas without results; those are calculated at once, not left blank. */
  #calculateBare(): void {
    const spots: Spot[] = []
    this.#book.sheets.forEach((sheet, index) => sheet.rows.forEach((row, r) => row?.forEach((cell, c) => cell?.bare && spots.push({ sheet: index, r, c }))))
    if (spots.length) this.#calculator().run(spots, { asEdit: false })
  }

  #calculator(): Calculator {
    return (this.#calc ??= new Calculator(this.#book))
  }

  // --- Looking ------------------------------------------------------------------------------------

  layout(index: number): Layout {
    const sheet = this.#book.sheets[index]
    const list = (sizes: Sizes) => ({ base: sizes.base, own: [...sizes.own].sort((a, b) => a[0] - b[0]) })
    return { ...usedSize(sheet), heights: list(sheet.heights), widths: list(sheet.widths), merges: sheet.merges, frozen: sheet.frozen, gridlines: sheet.gridlines }
  }

  #text(cell: Cell | undefined): string {
    if (!cell) return ''
    // Nothing known to show for it: the formula says more than an empty cell.
    if (cell.v === null && cell.f !== undefined) return `=${cell.f}`
    return displayText(cell, this.#book.styles[cell.s], this.#book.date1904)
  }

  cells(index: number, range: Range): CellView[] {
    const { sheets, styles } = this.#book
    const out: CellView[] = []
    const { rows } = sheets[index]
    for (let r = range.r0; r <= range.r1 && r < rows.length; r++) {
      const row = rows[r]
      if (!row) continue
      for (let c = range.c0; c <= range.c1 && c < row.length; c++) {
        const cell = row[c]
        if (!cell || (cell.s === 0 && isBlank(cell))) continue
        const { v, s } = cell
        const { format } = styles[s]
        const kind = typeof v === 'number' ? KIND.number : typeof v === 'boolean' ? KIND.boolean : v instanceof CellError ? KIND.error : KIND.text
        const flags = (cell.f !== undefined ? FLAG.formula : 0) | (cell.stale ? FLAG.stale : 0)
        const view: CellView = [r, c, this.#text(cell).slice(0, 4000), kind, s, flags]
        const color = formatColor(format, v)
        const free = kind === KIND.number && formatKind(format) === 'general'
        if (color || free) view[6] = color
        if (free) view[7] = v as number
        out.push(view)
      }
    }
    return out
  }

  /** What the formula bar shows of a cell. */
  cell(index: number, r: number, c: number): { edit: string; formula: boolean; note: string } {
    const sheet = this.#book.sheets[index]
    const cell = getCell(sheet, r, c)
    const lock = sheet.locks.find(({ range }) => contains(range, r, c))
    let note = ''
    if (cell?.stale) note = 'SOCode cannot calculate this formula. A spreadsheet app will when it opens the file.'
    else if (lock) note = `Part of ${lock.why}, which cannot be edited here.`
    const edit = cell ? editText(cell, this.#book.styles[cell.s], this.#book.date1904) : ''
    return { edit: cell?.array ? `{${edit}}` : edit, formula: cell?.f !== undefined, note }
  }

  stats(index: number, range: Range): { count: number; numbers: number; sum: number; min: number; max: number } {
    const result = { count: 0, numbers: 0, sum: 0, min: Infinity, max: -Infinity }
    this.#visit(index, range, (cell) => {
      if (isBlank(cell)) return
      result.count++
      if (typeof cell.v !== 'number') return
      result.numbers++
      result.sum += cell.v
      result.min = Math.min(result.min, cell.v)
      result.max = Math.max(result.max, cell.v)
    })
    result.sum = Number(result.sum.toPrecision(14))
    return result
  }

  #visit(index: number, range: Range, visit: (cell: Cell, r: number, c: number) => void): void {
    const { rows } = this.#book.sheets[index]
    for (let r = range.r0; r <= range.r1 && r < rows.length; r++) {
      const row = rows[r]
      if (row) for (let c = range.c0; c <= range.c1 && c < row.length; c++) if (row[c]) visit(row[c]!, r, c)
    }
  }

  /** Where Ctrl+arrow lands: the edge of the block of filled cells, or the next one. */
  jump(index: number, r: number, c: number, dr: number, dc: number): { r: number; c: number } {
    const sheet = this.#book.sheets[index]
    const filled = (r: number, c: number) => !isBlank(getCell(sheet, r, c))
    const shown = (r: number, c: number) => sheet.heights.own.get(r) !== 0 && sheet.widths.own.get(c) !== 0
    const used = usedSize(sheet)
    const last = { r: Math.max(used.rows, r + 1, 1) - 1, c: Math.max(used.cols, c + 1, 1) - 1 }
    const inside = (r: number, c: number) => r >= 0 && c >= 0 && r <= last.r && c <= last.c
    const step = (r: number, c: number) => {
      do {
        r += dr
        c += dc
      } while (inside(r, c) && !shown(r, c))
      return { r, c }
    }
    let at = { r, c }
    let next = step(r, c)
    if (!inside(next.r, next.c)) return at
    if (filled(r, c) && filled(next.r, next.c)) {
      while (inside(next.r, next.c) && filled(next.r, next.c)) {
        at = next
        next = step(at.r, at.c)
      }
      return at
    }
    while (inside(next.r, next.c)) {
      at = next
      if (filled(at.r, at.c)) return at
      next = step(at.r, at.c)
    }
    return at
  }

  /** Finds text as shown, from a cell onward; row by row, and around the end. */
  find(index: number, query: string, r: number, c: number, step: -1 | 0 | 1): { total: number; at: number; r: number; c: number } | null {
    const needle = query.toLowerCase()
    if (!needle) return null
    const key = `${index}\n${needle}`
    if (this.#found?.key !== key) {
      const list: { r: number; c: number }[] = []
      const { heights, widths } = this.#book.sheets[index]
      this.#visit(index, { r0: 0, c0: 0, r1: MAX_ROWS, c1: MAX_COLS }, (cell, r, c) => {
        if (heights.own.get(r) !== 0 && widths.own.get(c) !== 0 && this.#text(cell).toLowerCase().includes(needle)) list.push({ r, c })
      })
      this.#found = { key, list }
    }
    const { list } = this.#found
    if (!list.length) return { total: 0, at: -1, r, c }
    const order = (spot: { r: number; c: number }) => (spot.r - r) * MAX_COLS + spot.c - c
    let at: number
    if (step < 0) {
      at = list.length - 1
      while (at >= 0 && order(list[at]) >= 0) at--
      if (at < 0) at = list.length - 1
    } else {
      at = list.findIndex((spot) => (step ? order(spot) > 0 : order(spot) >= 0))
      if (at < 0) at = 0
    }
    return { total: list.length, at, ...list[at] }
  }

  // --- Clipboard ------------------------------------------------------------------------------------

  copy(index: number, range: Range, cut = false): { text: string; html: string } | { message: string } {
    const sheet = this.#book.sheets[index]
    const text = this.#copyText(index, range)
    if (text === null) return { message: 'Too many cells to copy at once.' }
    const { rows, cols } = usedSize(sheet)
    const [r1, c1] = [Math.min(range.r1, Math.max(range.r0, rows - 1)), Math.min(range.c1, Math.max(range.c0, cols - 1))]
    let html = ''
    if ((r1 - range.r0 + 1) * (c1 - range.c0 + 1) <= 100_000) {
      const escape = (value: string) => value.replace(/[&<>]/g, (x) => (x === '&' ? '&amp;' : x === '<' ? '&lt;' : '&gt;')).replace(/\n/g, '<br>')
      const lines: string[] = []
      for (let r = range.r0; r <= r1; r++) {
        let line = ''
        for (let c = range.c0; c <= c1; c++) {
          const merge = sheet.merges.find((one) => contains(one, r, c))
          if (merge && (merge.r0 !== r || merge.c0 !== c) && contains(range, merge.r0, merge.c0)) continue
          const span = merge && merge.r0 === r && merge.c0 === c ? ` rowspan="${Math.min(merge.r1, r1) - r + 1}" colspan="${Math.min(merge.c1, c1) - c + 1}"` : ''
          line += `<td${span}>${escape(this.#text(getCell(sheet, r, c)))}</td>`
        }
        lines.push(`<tr>${line}</tr>`)
      }
      html = `<table>${lines.join('')}</table>`
    }
    this.#clip = { sheet: index, range: { ...range, r1, c1 }, text, cut }
    return { text, html }
  }

  #copyText(index: number, range: Range): string | null {
    const sheet = this.#book.sheets[index]
    const { rows, cols } = usedSize(sheet)
    const [r1, c1] = [Math.min(range.r1, Math.max(range.r0, rows - 1)), Math.min(range.c1, Math.max(range.c0, cols - 1))]
    if ((r1 - range.r0 + 1) * (c1 - range.c0 + 1) > LIMIT_COPY) return null
    const lines: string[] = []
    for (let r = range.r0; r <= r1; r++) {
      const line: string[] = []
      for (let c = range.c0; c <= c1; c++) {
        const text = this.#text(getCell(sheet, r, c))
        line.push(/[\t\n\r]|^"/.test(text) ? `"${text.replace(/"/g, '""')}"` : text)
      }
      lines.push(line.join('\t'))
    }
    return lines.join('\n')
  }

  // --- Changing ---------------------------------------------------------------------------------------

  #run(index: number, prepare: () => Entry | null): Done {
    try {
      if (!this.#zip) refuse('This file is read-only.')
      const entry = prepare()
      if (!entry) return { ok: true, sheet: index, layout: false }
      this.#undo.push({ entry, revert: entry.apply() })
      if (this.#undo.length > 200) {
        this.#undo.shift()
        this.#forgot = true
      }
      this.#redo = []
      this.#found = null
      return { ok: true, sheet: entry.sheet, select: entry.select, layout: entry.layout }
    } catch (error) {
      if (error instanceof Refusal) return { ok: false, message: error.message, sheet: index, layout: false }
      throw error
    }
  }

  undo(): Done | null {
    const last = this.#undo.pop()
    if (!last) return null
    last.revert()
    this.#redo.push(last.entry)
    this.#found = null
    return { ok: true, sheet: last.entry.sheet, select: last.entry.select, layout: last.entry.layout }
  }

  redo(): Done | null {
    const entry = this.#redo.pop()
    if (!entry) return null
    this.#undo.push({ entry, revert: entry.apply() })
    this.#found = null
    return { ok: true, sheet: entry.sheet, select: entry.select, layout: entry.layout }
  }

  get canUndo(): boolean {
    return this.#undo.length > 0
  }

  get canRedo(): boolean {
    return this.#redo.length > 0
  }

  #styleAt(sheet: Sheet, r: number, c: number): number {
    return getCell(sheet, r, c)?.s ?? sheet.rowStyles.get(r) ?? sheet.colStyles.get(c) ?? 0
  }

  #parse(text: string, s: number): Cell {
    if (text.startsWith('=') && text.length > 1 && formatKind(this.#book.styles[s].format) !== 'text') {
      const f = normalizeTyped(text.slice(1))
      try {
        parse(f)
      } catch (error) {
        if (error instanceof SyntaxProblem) refuse(`${error.message} To keep it as text, start with '.`)
      }
      if (f.length > 8192) refuse('This formula is too long.')
      return { v: null, s, f, changed: true }
    }
    const v = parseInput(text, this.#book.styles[s].format, this.#book.date1904)
    if (typeof v === 'string' && v.length > 32767) refuse('A cell holds at most 32,767 characters.')
    return { v, s, changed: true }
  }

  #cellsEntry(index: number, edits: { r: number; c: number; cell: Cell | undefined }[], select: Range): Entry | null {
    const sheet = this.#book.sheets[index]
    const { locks } = sheet
    if (locks.length) {
      for (const { r, c } of edits) {
        const lock = locks.find(({ range }) => contains(range, r, c))
        if (lock) refuse(`${cellName(r, c)} is part of ${lock.why}, which cannot be edited here.`)
      }
    }
    if (!edits.length) return null
    return {
      sheet: index,
      select,
      layout: false,
      apply: () => {
        const calc = this.#calculator()
        const spots = edits.map(({ r, c }) => ({ sheet: index, r, c }))
        for (const spot of spots) this.#remember(spot)
        const before = edits.map(({ r, c, cell }) => {
          const old = getCell(sheet, r, c)
          putCell(sheet, r, c, cell)
          return old
        })
        for (const spot of spots) calc.update(spot)
        const results = calc.run(spots)
        return () => {
          for (const { sheet, r, c, before } of results.reverse()) putCell(this.#book.sheets[sheet], r, c, before)
          for (const spot of spots) this.#remember(spot)
          for (let i = edits.length - 1; i >= 0; i--) putCell(sheet, edits[i].r, edits[i].c, before[i])
          if (this.#calc) for (const spot of spots) this.#calc.update(spot)
        }
      }
    }
  }

  #remember({ sheet, r, c }: Spot): void {
    const { name } = this.#book.sheets[sheet]
    const key = `${sheet},${r},${c}`
    const stamp = ++this.#stamp
    const known = this.#unsent.get(key)
    if (known) known.stamp = stamp
    else this.#unsent.set(key, { was: { sheet: name, r, c, text: this.cell(sheet, r, c).edit }, stamp })
  }

  #covered(sheet: Sheet, r: number, c: number): boolean {
    return sheet.merges.some((merge) => contains(merge, r, c) && (merge.r0 !== r || merge.c0 !== c))
  }

  /** Typed text for one cell, or for every cell of a selection with formulas following along. */
  type(index: number, r: number, c: number, text: string, fill?: Range): Done {
    return this.#run(index, () => {
      const sheet = this.#book.sheets[index]
      const at = getCell(sheet, r, c)
      if (!fill && (at ? this.cell(index, r, c).edit : '') === text) return null
      const typed = this.#parse(text, this.#styleAt(sheet, r, c))
      const target = fill ?? { r0: r, c0: c, r1: r, c1: c }
      if ((target.r1 - target.r0 + 1) * (target.c1 - target.c0 + 1) > LIMIT_PASTE) refuse('Too many cells to fill at once.')
      const edits: { r: number; c: number; cell: Cell | undefined }[] = []
      for (let i = target.r0; i <= target.r1; i++) {
        for (let j = target.c0; j <= target.c1; j++) {
          if (this.#covered(sheet, i, j)) continue
          const s = this.#styleAt(sheet, i, j)
          const cell = typed.f !== undefined ? { ...typed, s, f: copyFormula(typed.f, i - r, j - c) } : this.#parse(text, s)
          edits.push({ r: i, c: j, cell })
        }
      }
      return this.#cellsEntry(index, edits, target)
    })
  }

  clear(index: number, range: Range): Done {
    return this.#run(index, () => {
      const edits: { r: number; c: number; cell: Cell | undefined }[] = []
      this.#visit(index, range, (cell, r, c) => {
        if (!isBlank(cell)) edits.push({ r, c, cell: { v: null, s: cell.s, changed: true } })
      })
      return this.#cellsEntry(index, edits, range)
    })
  }

  /** Fills a selection from its first row (`down`) or first column. */
  fill(index: number, range: Range, down: boolean): Done {
    return this.#run(index, () => {
      const source = down ? { ...range, r1: range.r0 } : { ...range, c1: range.c0 }
      const alone = down ? range.r0 === range.r1 : range.c0 === range.c1
      // A single row takes the one above, a single column the one on its left.
      if (alone && (down ? range.r0 : range.c0) === 0) return null
      if (alone && down) source.r0 = source.r1 = range.r0 - 1
      if (alone && !down) source.c0 = source.c1 = range.c0 - 1
      return this.#copyCells(index, index, source, range, false)
    })
  }

  paste(index: number, target: Range, text: string): Done {
    return this.#run(index, () => {
      const clip = this.#clip
      if (clip && clip.text === text.replace(/\r\n?/g, '\n').replace(/\n$/, '') && this.#copyText(clip.sheet, clip.range) === clip.text) {
        const entry = this.#copyCells(clip.sheet, index, clip.range, target, clip.cut)
        if (clip.cut) this.#clip = null
        return entry
      }
      const lines = parseTsv(text)
      const cols = lines.reduce((most, line) => Math.max(most, line.length), 0)
      if (!cols) return null
      const { range, copiesDown, copiesRight } = tiled(target, lines.length, cols)
      const sheet = this.#book.sheets[index]
      const edits: { r: number; c: number; cell: Cell | undefined }[] = []
      for (let i = 0; i < lines.length * copiesDown; i++) {
        for (let j = 0; j < cols * copiesRight; j++) {
          const [r, c] = [range.r0 + i, range.c0 + j]
          if (this.#covered(sheet, r, c)) continue
          const value = lines[i % lines.length][j % cols]
          if (value === undefined) continue
          edits.push({ r, c, cell: this.#pasted(value, this.#styleAt(sheet, r, c)) })
        }
      }
      return this.#cellsEntry(index, edits, range)
    })
  }

  /** Pasted text that only looks like a formula stays text instead of stopping the whole paste. */
  #pasted(text: string, s: number): Cell {
    try {
      return this.#parse(text, s)
    } catch (error) {
      if (error instanceof Refusal && text.length <= 32767) return { v: text, s, changed: true }
      throw error
    }
  }

  #copyCells(from: number, to: number, source: Range, target: Range, cut: boolean): Entry | null {
    const [rows, cols] = [source.r1 - source.r0 + 1, source.c1 - source.c0 + 1]
    const { range, copiesDown, copiesRight } = cut ? tiled({ ...target, r1: target.r0, c1: target.c0 }, rows, cols) : tiled(target, rows, cols)
    const [origin, sheet] = [this.#book.sheets[from], this.#book.sheets[to]]
    if (cut && from !== to) refuse('Cut cells can only be pasted on the same sheet. Copy them instead.')
    const edits = new Map<string, { r: number; c: number; cell: Cell | undefined }>()
    if (cut) {
      this.#visit(from, source, (cell, r, c) => {
        if (!isBlank(cell)) edits.set(`${r},${c}`, { r, c, cell: { v: null, s: cell.s, changed: true } })
      })
    }
    for (let i = 0; i < rows * copiesDown; i++) {
      for (let j = 0; j < cols * copiesRight; j++) {
        const [r, c] = [range.r0 + i, range.c0 + j]
        if (this.#covered(sheet, r, c)) continue
        const [r0, c0] = [source.r0 + (i % rows), source.c0 + (j % cols)]
        const cell = getCell(origin, r0, c0)
        if (cell?.array) refuse('An array formula cannot be copied here.')
        const next: Cell = { v: cell?.v ?? null, s: cell ? cell.s : this.#styleAt(sheet, r, c), changed: true }
        if (cell?.f !== undefined) next.f = cut ? cell.f : copyFormula(cell.f, r - r0, c - c0)
        else if (cell?.text !== undefined) next.text = cell.text
        edits.set(`${r},${c}`, { r, c, cell: next })
      }
    }
    return this.#cellsEntry(to, [...edits.values()], range)
  }

  /** Inserts (`count` > 0) or deletes rows or columns. */
  shift(index: number, axis: 'row' | 'col', at: number, count: number): Done {
    return this.#run(index, () => {
      const { sheets } = this.#book
      const sheet = sheets[index]
      const change: Change = { sheet: sheet.name, axis, at, count }
      const what = axis === 'row' ? 'Rows' : 'Columns'
      const zip = this.#zip!
      const obstacle = this.#book.format === 'ods' ? odsObstacle(this.#book, zip, sheet, change) : xlsxObstacle(this.#book, zip, sheet)
      if (obstacle) refuse(`${what} cannot be inserted or deleted: ${obstacle}.`)
      for (const { range, why } of sheet.locks) {
        const [low, high] = axis === 'row' ? [range.r0, range.r1] : [range.c0, range.c1]
        const cuts = count > 0 ? at > low && at <= high : at <= high && at - count > low && !(at <= low && at - count > high)
        if (cuts) refuse(`${what} cannot be inserted or deleted through ${why}.`)
      }
      const used = usedSize(sheet)
      const size = axis === 'row' ? sheet.rows.length : used.cols
      if (count > 0 && (count > LIMIT_PASTE / 10 || size + count > (axis === 'row' ? MAX_ROWS : MAX_COLS))) refuse('There is no room for that many.')
      const select =
        axis === 'row'
          ? { r0: at, r1: at + Math.max(count, 1) - 1, c0: 0, c1: MAX_COLS - 1 }
          : { c0: at, c1: at + Math.max(count, 1) - 1, r0: 0, r1: MAX_ROWS - 1 }
      return { sheet: index, select, layout: true, apply: () => this.#shift(index, change) }
    })
  }

  #shift(index: number, change: Change): () => void {
    const book = this.#book
    const sheet = book.sheets[index]
    const { axis, at, count } = change
    const byRow = axis === 'row'
    const { rows, rowFrom, colFrom, heights, widths, rowStyles, colStyles, merges, locks, frozen } = sheet
    const { names } = book
    this.#unsentLayout = ++this.#stamp

    const spliced = <T,>(list: T[], blank: T): T[] =>
      count > 0
        ? at >= list.length ? list : [...list.slice(0, at), ...Array<T>(count).fill(blank), ...list.slice(at)]
        : [...list.slice(0, at), ...list.slice(at - count)]
    const removed = new Map<number, (Cell | undefined)[]>()
    if (byRow) {
      sheet.rows = spliced<Sheet['rows'][number]>(rows, undefined)
      sheet.rowFrom = spliced(rowFrom, -1)
    } else {
      sheet.colFrom = spliced(colFrom, -1)
      rows.forEach((row, r) => {
        if (!row || row.length <= at) return
        if (count > 0) row.splice(at, 0, ...Array<undefined>(count).fill(undefined))
        else removed.set(r, row.splice(at, -count))
      })
    }
    // Keys are rows or columns; a new column is as wide as the one on its left.
    const keyed = (map: Map<number, number>, inherit: boolean) => {
      const next = new Map<number, number>()
      for (const [key, value] of map) {
        const span = moveSpan(key, key, change)
        if (span) next.set(span[0], value)
      }
      const left = inherit && count > 0 && at > 0 ? map.get(at - 1) : undefined
      if (left) for (let i = 0; i < count; i++) next.set(at + i, left)
      return next
    }
    if (byRow) {
      sheet.heights = { ...heights, own: keyed(heights.own, false) }
      sheet.rowStyles = keyed(rowStyles, false)
    } else {
      sheet.widths = { ...widths, own: keyed(widths.own, true) }
      sheet.colStyles = keyed(colStyles, true)
    }
    sheet.merges = merges.flatMap((merge) => {
      const range = moveRange(merge, change)
      return range && (range.r0 !== range.r1 || range.c0 !== range.c1) ? [range] : []
    })
    sheet.locks = locks.flatMap((lock) => {
      const range = moveRange(lock.range, change)
      return range ? [{ ...lock, range }] : []
    })
    const frozenLines = byRow ? frozen.rows : frozen.cols
    if (at < frozenLines) {
      const lines = Math.max(0, count > 0 ? frozenLines + count : frozenLines - Math.min(-count, frozenLines - at))
      sheet.frozen = byRow ? { ...frozen, rows: lines } : { ...frozen, cols: lines }
    }
    const movedNames = new Set<string>()
    book.names = names.map((name) => {
      const f = moveFormula(name.f, name.scope ?? '', change)
      if (f !== name.f) movedNames.add(name.name.toUpperCase())
      return f === name.f ? name : { ...name, f }
    })
    book.changes.push(change)

    const rewritten: (Spot & { before: Cell })[] = []
    const again: Spot[] = []
    book.sheets.forEach((home, sheetIndex) => {
      home.rows.forEach((row, r) =>
        row?.forEach((cell, c) => {
          if (cell?.f === undefined) return
          const f = moveFormula(cell.f, home.name, change)
          const array = cell.array && home === sheet ? (moveRange(cell.array, change) ?? cell.array) : cell.array
          const same = f === cell.f && (!array || rangeName(array) === rangeName(cell.array!))
          if (!same) {
            putCell(home, r, c, { ...cell, f, array, odf: undefined, changed: true })
            rewritten.push({ sheet: sheetIndex, r, c, before: cell })
          }
          const byName = movedNames.size > 0 && lex(f).some((token) => token.kind === 'name' && movedNames.has(token.text.toUpperCase()))
          if (f !== cell.f || byName || POSITIONAL.test(f)) again.push({ sheet: sheetIndex, r, c })
        })
      )
    })
    this.#calc = null
    const results = again.length ? this.#calculator().run(again) : []

    return () => {
      for (const { sheet, r, c, before } of results.reverse()) putCell(book.sheets[sheet], r, c, before)
      for (const { sheet, r, c, before } of rewritten) putCell(book.sheets[sheet], r, c, before)
      if (!byRow) {
        rows.forEach((row, r) => {
          if (!row) return
          if (count > 0) {
            if (row.length > at) row.splice(at, count)
          } else {
            const cells = removed.get(r)
            if (cells) row.splice(at, 0, ...cells)
          }
        })
      }
      Object.assign(sheet, { rows, rowFrom, colFrom, heights, widths, rowStyles, colStyles, merges, locks, frozen })
      book.names = names
      book.changes.pop()
      this.#calc = null
      this.#unsentLayout = ++this.#stamp
    }
  }

  // --- Files ----------------------------------------------------------------------------------------------

  /** The file with every change in it. With nothing to undo it is the file as it was opened. */
  save(): { bytes: Uint8Array; stamp: number } {
    const bytes = !this.#zip || (!this.#undo.length && !this.#forgot) ? this.#original : this.#book.format === 'ods' ? writeOds(this.#book, this.#zip) : writeXlsx(this.#book, this.#zip)
    return { bytes, stamp: this.#stamp }
  }

  /** SOCode has the bytes `save` gave with this stamp. */
  sent(stamp: number): void {
    for (const [key, edit] of this.#unsent) if (edit.stamp <= stamp) this.#unsent.delete(key)
    if (this.#unsentLayout <= stamp) this.#unsentLayout = 0
  }

  /**
   * Opens a version of the file someone else wrote. Edits SOCode did not have yet are put into it
   * when nothing around them moved; otherwise they are held for the user to decide.
   */
  replace(bytes: Uint8Array): { opened: Opened | { problem: FileProblem }; applied: number; held: HeldEdit[]; lostLayout: boolean } {
    const old = this.#book as Book | undefined
    const lostLayout = this.#unsentLayout > 0
    const mine = [...this.#unsent.values()].map(({ was }) => {
      const sheet = old!.sheets.findIndex((one) => one.name === was.sheet)
      return { was, now: { ...was, text: this.cell(sheet, was.r, was.c).edit } }
    }).filter(({ was, now }) => was.text !== now.text)
    const opened = this.open(bytes)
    if ('problem' in opened || !mine.length || !old) {
      this.#held.push(...mine.map(({ now }) => now))
      return { opened, applied: 0, held: this.#held, lostLayout }
    }
    const safe = !lostLayout && this.#zip !== null && mine.every(({ was }) => this.#unmoved(old, was, mine.map((one) => one.was)))
    if (safe && this.#put(mine.map(({ now }) => now)) === mine.length) return { opened, applied: mine.length, held: this.#held, lostLayout }
    while (this.canUndo) this.undo()
    this.#redo = []
    this.#held.push(...mine.map(({ now }) => now))
    return { opened, applied: 0, held: this.#held, lostLayout }
  }

  /** Whether the row of an edit is where it was, holding what it held. */
  #unmoved(old: Book, edit: HeldEdit, edits: HeldEdit[]): boolean {
    const before = findSheet(old, edit.sheet)
    const after = findSheet(this.#book, edit.sheet)
    if (!before || !after || before.fileRows !== after.fileRows || before.fileCols !== after.fileCols) return false
    if (JSON.stringify(before.merges) !== JSON.stringify(after.merges)) return false
    const mine = new Map(edits.filter((one) => one.sheet === edit.sheet && one.r === edit.r).map((one) => [one.c, one.text]))
    const index = this.#book.sheets.indexOf(after)
    const width = Math.max(before.rows[edit.r]?.length ?? 0, after.rows[edit.r]?.length ?? 0)
    for (let c = 0; c < width; c++) {
      const cell = getCell(before, edit.r, c)
      const was = mine.get(c) ?? (cell ? editText(cell, old.styles[cell.s], old.date1904) : '')
      if (was.replace(/^\{|\}$/g, '') !== this.cell(index, edit.r, c).edit.replace(/^\{|\}$/g, '')) return false
    }
    return true
  }

  #put(edits: HeldEdit[]): number {
    let done = 0
    for (const { sheet, r, c, text } of edits) {
      const index = this.#book.sheets.findIndex((one) => one.name.toUpperCase() === sheet.toUpperCase())
      if (index >= 0 && this.type(index, r, c, text).ok) done++
    }
    return done
  }

  /** Puts held edits back at their addresses, one by one as if typed, or forgets them. */
  settle(apply: boolean): { done: number; failed: HeldEdit[] } {
    const held = this.#held
    this.#held = []
    if (!apply) return { done: 0, failed: [] }
    const failed = held.filter((edit) => this.#put([edit]) === 0)
    return { done: held.length - failed.length, failed }
  }
}

/** The area a paste covers: a selection that fits whole copies of the source is filled with them. */
function tiled(target: Range, rows: number, cols: number): { range: Range; copiesDown: number; copiesRight: number } {
  const [height, width] = [target.r1 - target.r0 + 1, target.c1 - target.c0 + 1]
  const fits = height % rows === 0 && width % cols === 0
  const copiesDown = fits ? height / rows : 1
  const copiesRight = fits ? width / cols : 1
  const range = { r0: target.r0, c0: target.c0, r1: target.r0 + rows * copiesDown - 1, c1: target.c0 + cols * copiesRight - 1 }
  if (range.r1 >= MAX_ROWS || range.c1 >= MAX_COLS) refuse('The cells do not fit on the sheet from here.')
  if ((range.r1 - range.r0 + 1) * (range.c1 - range.c0 + 1) > LIMIT_PASTE) refuse('Too many cells to paste at once.')
  return { range, copiesDown, copiesRight }
}

/** Tab-separated text as spreadsheets write it: a quoted field may hold tabs, lines and "" quotes. */
export function parseTsv(text: string): string[][] {
  const lines: string[][] = [[]]
  text = text.replace(/\r\n?/g, '\n').replace(/\n$/, '')
  let i = 0
  for (;;) {
    let value = ''
    const quoted = text[i] === '"' ? /"((?:[^"]|"")*)"(?=[\t\n]|$)/y : null
    if (quoted) quoted.lastIndex = i
    const match = quoted?.exec(text)
    if (match) {
      value = match[1].replace(/""/g, '"')
      i += match[0].length
    } else {
      let end = i
      while (end < text.length && text[end] !== '\t' && text[end] !== '\n') end++
      value = text.slice(i, end)
      i = end
    }
    lines[lines.length - 1].push(value)
    if (i >= text.length) return lines
    if (text[i] === '\n') lines.push([])
    i++
  }
}


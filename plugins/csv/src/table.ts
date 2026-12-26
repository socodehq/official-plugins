// A CSV file as rows and cells. The file's own text is kept, and a row is only a place in it until
// it is edited, so whatever was not touched is written back exactly: quotes, spaces, line ends.
import Papa from 'papaparse'

const QUOTE = 34
const LF = 10
const CR = 13

/** A line of the file as it was read, or the text of a new or edited one with its line end. */
type Row = number | string

/** `insert` takes the place of `remove` rows from `at`, counted before any of a change's patches. */
interface Patch {
  at: number
  remove: Row[]
  insert: Row[]
}
interface Step {
  patches: Patch[]
  before: number
  after: number
}
export interface Spot {
  r: number
  c: number
}

export interface CellEdit extends Spot {
  value: string
}

/** The quote that ends a field begun before `from`, or -1. A doubled quote is one in the text. */
function closing(text: string, from: number, end: number): number {
  for (let at = from; ; at += 2) {
    at = text.indexOf('"', at)
    if (at < 0 || at >= end) return -1
    if (at + 1 >= end || text.charCodeAt(at + 1) !== QUOTE) return at
  }
}

/** The delimiter that splits the most lines into the same number of cells. PapaParse's own guess takes
 *  the comma in "1,5;2,5", which half of Europe writes for two decimals. */
export function guessDelimiter(text: string): string {
  let sample = text.slice(0, 65536)
  const last = Math.max(sample.lastIndexOf('\n'), sample.lastIndexOf('\r'))
  if (sample.length < text.length && last > 0) sample = sample.slice(0, last)
  let best = { delimiter: ',', share: 0, cells: 0 }
  for (const delimiter of [',', ';', '\t', '|']) {
    if (!sample.includes(delimiter)) continue
    const counts = new Map<number, number>()
    const rows = Papa.parse(sample, { delimiter, preview: 100 }).data.filter((row) => row.length > 1 || row[0])
    for (const { length } of rows) counts.set(length, (counts.get(length) ?? 0) + 1)
    const [cells, lines] = [...counts].sort((a, b) => b[1] - a[1] || b[0] - a[0])[0] ?? [1, 0]
    const share = lines / rows.length
    if (cells > 1 && (share > best.share || (share === best.share && cells > best.cells))) best = { delimiter, share, cells }
  }
  return best.delimiter
}

/** Text as it is compared: without case, and with the Turkish dotted and dotless i as one letter. */
export const fold = (text: string): string => text.toLowerCase().replace(/\u0307/g, '').replace(/\u0131/g, 'i')

export class Table {
  delimiter: string
  /** The most cells any row has. */
  cols = 0
  /** Quotes that are opened and never closed; they are read as plain text. */
  unclosed = 0
  /** Goes up with every change. */
  version = 0
  #text: string
  #starts: Uint32Array
  #ends: Uint32Array
  #rows: Row[]
  #eol = '\n'
  #endsWithEol = true
  #cache = new Map<Row, string[]>()
  #undo: { steps: Step[]; spot: Spot }[] = []
  #redo: { steps: Step[]; spot: Spot }[] = []
  #open: Step[] | null = null

  constructor(text: string, delimiter = guessDelimiter(text)) {
    this.#text = text
    this.delimiter = delimiter
    let starts = new Uint32Array(Math.max(16, text.length >> 5))
    let ends = new Uint32Array(starts.length)
    let count = 0
    const split = delimiter.charCodeAt(0)
    // A lone carriage return ends a line only in files that have no other line ends.
    const old = !text.includes('\n')
    const firstLf = text.indexOf('\n')
    this.#eol = old ? (text.includes('\r') ? '\r' : '\n') : text[firstLf - 1] === '\r' ? '\r\n' : '\n'
    let start = 0
    let cells = 1
    let fresh = true
    const push = (end: number) => {
      if (count === starts.length) {
        const [a, b] = [new Uint32Array(count * 2), new Uint32Array(count * 2)]
        a.set(starts)
        b.set(ends)
        ;[starts, ends] = [a, b]
      }
      starts[count] = start
      ends[count++] = end
      if (cells > this.cols) this.cols = cells
      cells = 1
      fresh = true
    }
    const size = text.length
    for (let i = 0; i < size; ) {
      const code = text.charCodeAt(i)
      if (code === QUOTE && fresh) {
        fresh = false
        // Each failed look goes to the end of the file, so there is a limit to them.
        const close = this.unclosed < 50 ? closing(text, i + 1, size) : -1
        if (close < 0) this.unclosed++
        i = close < 0 ? i + 1 : close + 1
      } else if (code === split) {
        cells++
        fresh = true
        i++
      } else if (code === LF || (code === CR && (old || text.charCodeAt(i + 1) === LF))) {
        push(i)
        i += code === CR && !old ? 2 : 1
        start = i
      } else {
        fresh = false
        i++
      }
    }
    if (start < size) {
      push(size)
      this.#endsWithEol = false
    }
    this.#starts = starts.slice(0, count)
    this.#ends = ends.slice(0, count)
    this.#rows = Array.from({ length: count }, (_, i) => i)
  }

  get length(): number {
    return this.#rows.length
  }

  // --- Reading -----------------------------------------------------------------------------------

  /** A row's text without its line end. */
  raw(r: number): string {
    const row = this.#rows[r]
    if (row === undefined) return ''
    return typeof row === 'number' ? this.#text.slice(this.#starts[row], this.#ends[row]) : row.replace(/(\r\n|\n|\r)$/, '')
  }

  #eolOf(r: number): string {
    const row = this.#rows[r]
    if (typeof row !== 'number') return /(\r\n|\n|\r)$/.exec(row)?.[0] ?? ''
    return this.#text.slice(this.#ends[row], this.#starts[row + 1] ?? this.#text.length)
  }

  row(r: number): string[] {
    const key = this.#rows[r]
    if (key === undefined) return []
    let cells = this.#cache.get(key)
    if (!cells) {
      const raw = this.raw(r)
      cells = this.#spans(raw).map(([from, to]) => value(raw, from, to))
      if (this.#cache.size > 4000) this.#cache.clear()
      this.#cache.set(key, cells)
    }
    return cells
  }

  cell(r: number, c: number): string {
    return this.row(r)[c] ?? ''
  }

  /** Where each cell of a row is in its text. */
  #spans(raw: string): [number, number][] {
    const spans: [number, number][] = []
    for (let from = 0; ; ) {
      let look = from
      if (raw.charCodeAt(from) === QUOTE) {
        const close = closing(raw, from + 1, raw.length)
        if (close >= 0) look = close + 1
      }
      const to = raw.indexOf(this.delimiter, look)
      spans.push([from, to < 0 ? raw.length : to])
      if (to < 0) return spans
      from = to + 1
    }
  }

  /** Whether any cell of the row holds `folded`; most rows are answered without reading their cells. */
  has(r: number, folded: string): boolean {
    const plain = !/["\r\n]/.test(folded)
    if (plain && !fold(this.raw(r)).includes(folded)) return false
    if (plain && !folded.includes(this.delimiter)) return true
    return this.row(r).some((cell) => fold(cell).includes(folded))
  }

  text(): string {
    const parts: string[] = []
    const last = this.#rows.length - 1
    for (let i = 0; i < last; ) {
      const row = this.#rows[i]
      if (typeof row === 'number') {
        // Lines still in their old order are written as one piece.
        let to = i + 1
        while (to < last && this.#rows[to] === row + (to - i)) to++
        parts.push(this.#text.slice(this.#starts[row], this.#starts[row + (to - i)] ?? this.#text.length))
        i = to
      } else {
        parts.push(row)
        i++
      }
      if (!this.#eolOf(i - 1)) parts.push(this.#eol)
    }
    if (last >= 0) parts.push(this.raw(last), this.#endsWithEol ? this.#eolOf(last) || this.#eol : '')
    return parts.join('')
  }

  // --- Changing ----------------------------------------------------------------------------------

  /** Everything done inside is undone as one. */
  batch(spot: Spot, run: () => void): void {
    this.#open = []
    try {
      run()
    } finally {
      const steps = this.#open
      this.#open = null
      if (steps.length) {
        this.#undo.push({ steps, spot })
        if (this.#undo.length > 500) this.#undo.shift()
        this.#redo = []
      }
    }
  }

  #change(patches: Patch[], cols: number): void {
    if (!patches.length) return
    const step = { patches, before: this.cols, after: cols }
    this.#apply(patches)
    this.cols = cols
    if (!this.#open) throw new Error('A change outside a batch')
    this.#open.push(step)
  }

  #apply(patches: Patch[]): void {
    this.version++
    const [only] = patches
    if (patches.length === 1 && only.insert.length < 1000) {
      this.#rows.splice(only.at, only.remove.length, ...only.insert)
      return
    }
    const parts: Row[][] = []
    let from = 0
    for (const { at, remove, insert } of patches) {
      parts.push(this.#rows.slice(from, at), insert)
      from = at + remove.length
    }
    parts.push(this.#rows.slice(from))
    this.#rows = parts.flat()
  }

  #back({ patches, before, after }: Step): Step {
    let moved = 0
    const turned = patches.map(({ at, remove, insert }) => {
      const patch = { at: at + moved, remove: insert, insert: remove }
      moved += insert.length - remove.length
      return patch
    })
    return { patches: turned, before: after, after: before }
  }

  undo(): Spot | null {
    const entry = this.#undo.pop()
    if (!entry) return null
    for (const step of [...entry.steps].reverse()) {
      this.#apply(this.#back(step).patches)
      this.cols = step.before
    }
    this.#redo.push(entry)
    return entry.spot
  }

  redo(): Spot | null {
    const entry = this.#redo.pop()
    if (!entry) return null
    for (const step of entry.steps) {
      this.#apply(step.patches)
      this.cols = step.after
    }
    this.#undo.push(entry)
    return entry.spot
  }

  #write(value: string, quoted = false): string {
    return quoted || /["\r\n]/.test(value) || value.includes(this.delimiter) ? `"${value.replaceAll('"', '""')}"` : value
  }

  /** Sets cells of rows there are; rows too short for one grow. Only the cells named are rewritten. */
  set(edits: CellEdit[]): void {
    const rows = new Map<number, CellEdit[]>()
    let { cols } = this
    for (const edit of edits) {
      if (edit.r >= this.length || this.cell(edit.r, edit.c) === edit.value) continue
      const row = rows.get(edit.r)
      if (row) row.push(edit)
      else rows.set(edit.r, [edit])
      cols = Math.max(cols, edit.c + 1)
    }
    const patches: Patch[] = []
    for (const r of [...rows.keys()].sort((a, b) => a - b)) {
      const raw = this.raw(r)
      const cells = this.#spans(raw).map(([from, to]) => raw.slice(from, to))
      for (const { c, value } of rows.get(r)!) {
        while (cells.length <= c) cells.push('')
        cells[c] = this.#write(value, cells[c].length > 1 && cells[c].startsWith('"') && cells[c].endsWith('"'))
      }
      const made = cells.join(this.delimiter) + this.#eolOf(r)
      const before = patches.at(-1)
      if (before && before.at + before.remove.length === r) {
        before.remove.push(this.#rows[r])
        before.insert.push(made)
      } else patches.push({ at: r, remove: [this.#rows[r]], insert: [made] })
    }
    this.#change(patches, cols)
  }

  insertRows(at: number, count: number): void {
    const width = Math.max(1, this.cols)
    const blank = this.delimiter.repeat(width - 1) + this.#eol
    this.#change([{ at, remove: [], insert: Array<Row>(count).fill(blank) }], width)
  }

  /** `list` in rising order. */
  deleteRows(list: number[]): void {
    const patches: Patch[] = []
    for (const r of list) {
      const before = patches.at(-1)
      if (before && before.at + before.remove.length === r) before.remove.push(this.#rows[r])
      else patches.push({ at: r, remove: [this.#rows[r]], insert: [] })
    }
    this.#change(patches, this.length === list.length ? 0 : this.cols)
  }

  /** Every row: a cell more or fewer. Rows that end before the place stay as they are. */
  #reshape(make: (cells: string[]) => string[] | null, cols: number): void {
    const insert = this.#rows.map((row, r) => {
      const raw = this.raw(r)
      if (!raw) return row
      const cells = make(this.#spans(raw).map(([from, to]) => raw.slice(from, to)))
      return cells ? cells.join(this.delimiter) + this.#eolOf(r) : row
    })
    this.#change([{ at: 0, remove: this.#rows.slice(), insert }], cols)
  }

  insertCols(at: number, count: number): void {
    const blank = Array<string>(count).fill('')
    this.#reshape((cells) => (cells.length < at ? null : cells.toSpliced(at, 0, ...blank)), this.cols + count)
  }

  deleteCols(at: number, count: number): void {
    this.#reshape((cells) => (cells.length <= at ? null : cells.toSpliced(at, count)), Math.max(0, this.cols - count))
  }

  // --- Looking -----------------------------------------------------------------------------------

  /** Whether the first row names the columns: all filled in, no two alike and none a number. */
  guessHeader(): boolean {
    if (this.length < 2) return false
    const first = this.row(0)
    return first.length === this.cols && first.every((name) => name.trim() && number(name, this.delimiter) === null) && new Set(first).size === first.length
  }

  /** The rows to show, in order; null for all as they are. The first row stays first when it is a header. */
  arrange({ header, text, only, sort }: Arrangement): number[] | null {
    const folded = fold(text)
    if (!folded && !only.length && !sort) return null
    let rows: number[] = []
    for (let r = header ? 1 : 0; r < this.length; r++) {
      if (folded && !this.has(r, folded)) continue
      if (only.every(({ c, value }) => this.cell(r, c) === value)) rows.push(r)
    }
    if (sort) {
      const { c, down } = sort
      const compare = new Intl.Collator(undefined, { numeric: true }).compare
      const keyed = rows.map((r) => {
        const cell = this.cell(r, c).trim()
        return { r, cell, number: number(cell, this.delimiter) }
      })
      keyed.sort((a, b) => {
        // Empty cells go last either way.
        if (!a.cell || !b.cell) return a.cell ? -1 : b.cell ? 1 : a.r - b.r
        const order = a.number !== null && b.number !== null ? a.number - b.number : a.number !== null ? -1 : b.number !== null ? 1 : compare(a.cell, b.cell)
        return (down ? -order : order) || a.r - b.r
      })
      rows = keyed.map(({ r }) => r)
    }
    return header && this.length ? [0, ...rows] : rows
  }
}

export interface Arrangement {
  header: boolean
  text: string
  only: { c: number; value: string }[]
  sort: { c: number; down: boolean } | null
}

function value(raw: string, from: number, to: number): string {
  if (raw.charCodeAt(from) !== QUOTE) return raw.slice(from, to)
  const close = closing(raw, from + 1, to)
  if (close < 0) return raw.slice(from, to)
  return raw.slice(from + 1, close).replaceAll('""', '"') + raw.slice(close + 1, to)
}

/** What a cell counts as in sums and sorting. Files split by semicolons write decimals with a comma. */
export function number(cell: string, delimiter: string): number | null {
  const text = cell.trim()
  if (!text || !/^[-+]?[\d.,]/.test(text)) return null
  if (/^[-+]?(\d+\.?\d*|\.\d+)(e[-+]?\d+)?$/i.test(text) && !(delimiter === ';' && /^[-+]?\d{1,3}(\.\d{3}){2,}$/.test(text))) return Number(text)
  if (delimiter === ';' && /^[-+]?(\d+|\d{1,3}(\.\d{3})+)(,\d+)?$/.test(text)) return Number(text.replaceAll('.', '').replace(',', '.'))
  if (/^[-+]?\d{1,3}(,\d{3})+(\.\d+)?$/.test(text)) return Number(text.replaceAll(',', ''))
  return null
}

/** Cells for other programs, which take tabs and quotes as spreadsheets write them. */
export const toClipboard = (rows: string[][]): string => (rows.length === 1 && rows[0].length === 1 ? rows[0][0] : Papa.unparse(rows, { delimiter: '\t', newline: '\n' }))

export function fromClipboard(text: string): string[][] {
  const trimmed = text.replace(/\r\n?/g, '\n').replace(/\n$/, '')
  if (!/[\t\n]/.test(trimmed)) return [[trimmed]]
  return Papa.parse(trimmed, { delimiter: '\t' }).data
}

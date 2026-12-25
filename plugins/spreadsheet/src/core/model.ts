// The workbook as the editor holds it, whatever format it came from. Cells are never changed in
// place: an edit puts a new cell there, so undo is putting the old one back, and a cell that is
// still the one read from the file is written back exactly as the file had it.
import type { Range, Change } from './address.ts'

export class CellError {
  code: string
  constructor(code: string) {
    this.code = code
  }
}

const errors = new Map<string, CellError>()
/** One object per error code, so errors compare with `===`. */
export function errorOf(code: string): CellError {
  let error = errors.get(code)
  if (!error) errors.set(code, (error = new CellError(code)))
  return error
}

export type Scalar = number | string | boolean | CellError | null

export interface Cell {
  v: Scalar
  /** Index into `Book.styles`. */
  s: number
  /** The formula, without its `=`, as Excel shows it. */
  f?: string
  /** The text the file shows for the value, for formats that store it. */
  text?: string
  /** Not as the file has it: write it anew. */
  changed?: boolean
  /** The formula could not be calculated after its inputs changed; `v` is its last known result. */
  stale?: boolean
  /** The file has the formula without a result. */
  bare?: boolean
  /** The range an array formula fills, on the cell that holds the formula. */
  array?: Range
  /** Cell metadata of a dynamic array formula. */
  cm?: string
  /** The formula as an OpenDocument file spells it, while unchanged. */
  odf?: string
}

export type Row = (Cell | undefined)[]

export interface Border {
  width: number
  dash: 0 | 1 | 2 | 3
  color?: string
}

export interface Style {
  format: string
  bold?: boolean
  italic?: boolean
  underline?: boolean
  strike?: boolean
  color?: string
  /** Pixels at 100 %. */
  size?: number
  font?: string
  fill?: string
  top?: Border
  right?: Border
  bottom?: Border
  left?: Border
  align?: string
  valign?: string
  wrap?: boolean
  indent?: number
}

/** Rows or columns with their size where it is not the default; 0 is hidden. */
export interface Sizes {
  base: number
  own: Map<number, number>
}

export interface Lock {
  range: Range
  why: string
}

export interface Sheet {
  name: string
  hidden: boolean
  rows: (Row | undefined)[]
  /** Which row and column of the file each one was; -1 for new ones. Past the end they follow on. */
  rowFrom: number[]
  colFrom: number[]
  /** How many rows and columns of the file `rowFrom` and `colFrom` started with. */
  fileRows: number
  fileCols: number
  heights: Sizes
  widths: Sizes
  colStyles: Map<number, number>
  rowStyles: Map<number, number>
  merges: Range[]
  frozen: { rows: number; cols: number }
  gridlines: boolean
  /** Cells that must not be edited, and why. */
  locks: Lock[]
  /** Where the sheet is in the package. */
  part: string
}

export interface Name {
  name: string
  /** The sheet the name belongs to, or null for the whole workbook. */
  scope: string | null
  f: string
}

export interface Book {
  format: 'xlsx' | 'ods' | 'xls' | 'xlsb'
  sheets: Sheet[]
  active: number
  styles: Style[]
  names: Name[]
  date1904: boolean
  /** Row and column changes since the file was read, for the parts that are not cells. */
  changes: Change[]
}

export function newSheet(name: string, part = ''): Sheet {
  return {
    name,
    part,
    hidden: false,
    rows: [],
    rowFrom: [],
    colFrom: [],
    fileRows: 0,
    fileCols: 0,
    heights: { base: 20, own: new Map() },
    widths: { base: 64, own: new Map() },
    colStyles: new Map(),
    rowStyles: new Map(),
    merges: [],
    frozen: { rows: 0, cols: 0 },
    gridlines: true,
    locks: []
  }
}

/** Fixes what the file's rows and columns are, once every cell is in. */
export function sealSheet(sheet: Sheet, rows = sheet.rows.length, cols = 0): void {
  for (const row of sheet.rows) if (row && row.length > cols) cols = row.length
  for (const c of sheet.widths.own.keys()) if (c < 1024 && c >= cols) cols = c + 1
  sheet.fileRows = rows
  sheet.fileCols = cols
  sheet.rowFrom = Array.from({ length: rows }, (_, i) => i)
  sheet.colFrom = Array.from({ length: cols }, (_, i) => i)
}

export const originOf = (from: number[], fileCount: number, index: number): number =>
  index < from.length ? from[index] : fileCount + index - from.length

export const getCell = (sheet: Sheet, r: number, c: number): Cell | undefined => sheet.rows[r]?.[c]

export function putCell(sheet: Sheet, r: number, c: number, cell: Cell | undefined): void {
  let row = sheet.rows[r]
  if (!row) {
    if (!cell) return
    while (sheet.rows.length < r) sheet.rows.push(undefined)
    row = sheet.rows[r] = []
  }
  while (row.length < c) row.push(undefined)
  row[c] = cell
}

export const isBlank = (cell: Cell | undefined): boolean => !cell || (cell.v === null && cell.f === undefined)

/** The rows and columns that hold something. */
export function usedSize(sheet: Sheet): { rows: number; cols: number } {
  let rows = 0
  let cols = 0
  for (let r = 0; r < sheet.rows.length; r++) {
    const row = sheet.rows[r]
    if (!row) continue
    for (let c = row.length - 1; c >= 0; c--) {
      if (isBlank(row[c])) continue
      rows = r + 1
      if (c >= cols) cols = c + 1
      break
    }
  }
  for (const merge of sheet.merges) {
    if (isBlank(getCell(sheet, merge.r0, merge.c0))) continue
    rows = Math.max(rows, merge.r1 + 1)
    cols = Math.max(cols, merge.c1 + 1)
  }
  return { rows, cols }
}

export const findSheet = (book: Book, name: string): Sheet | undefined => {
  const key = name.toUpperCase()
  return book.sheets.find((sheet) => sheet.name.toUpperCase() === key)
}

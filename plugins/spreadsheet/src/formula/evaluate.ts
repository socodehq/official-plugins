// Calculates a parsed formula. Errors a formula produces are values, as in Excel; `Unsupported`
// means the calculator cannot tell, and the cell keeps the result it had.
import type { Range } from '../core/address.ts'
import { CellError, errorOf, type Scalar } from '../core/model.ts'
import { formatNumber, parseDate } from '../core/format.ts'
import { Unsupported, type Node } from './parse.ts'
import { FUNCTIONS } from './functions.ts'

export const VALUE = errorOf('#VALUE!')
export const DIV0 = errorOf('#DIV/0!')
export const NUM = errorOf('#NUM!')
export const NA = errorOf('#N/A')
export const REF = errorOf('#REF!')
export const NAME = errorOf('#NAME?')

/** Values in a rectangle: a range of cells, an array constant, or a calculated array. */
export interface Area {
  rows: number
  cols: number
  get(i: number, j: number): Scalar
  /** Calls back for every cell that may hold something, blanks at the end of the sheet left out. */
  each(visit: (value: Scalar, i: number, j: number) => void): void
  /** Set when the area is cells of a sheet. */
  sheet?: number
  range?: Range
}

export type Result = Scalar | Area
export const isArea = (value: Result): value is Area => typeof value === 'object' && value !== null && !(value instanceof CellError)

/** What the calculator needs to know about the workbook. */
export interface World {
  date1904: boolean
  sheetIndex(name: string): number
  value(sheet: number, r: number, c: number): Scalar
  size(sheet: number): { rows: number; cols: number }
  name(name: string, sheet: number): { node: Node; sheet: number } | null
  isHiddenRow(sheet: number, r: number): boolean
  formula(sheet: number, r: number, c: number): string | undefined
}

export function matrix(values: Scalar[][]): Area {
  return {
    rows: values.length,
    cols: values[0]?.length ?? 0,
    get: (i, j) => values[i]?.[j] ?? null,
    each: (visit) => values.forEach((row, i) => row.forEach((value, j) => visit(value, i, j)))
  }
}

/** Thrown by the helpers below and caught where a formula's value is asked for. */
export class Failure extends Error {
  error: CellError
  constructor(error: CellError) {
    super(error.code)
    this.error = error
  }
}

export const fail = (error: CellError): never => {
  throw new Failure(error)
}

export function toNumber(value: Scalar, date1904 = false): number {
  if (typeof value === 'number') return value
  if (value === null) return 0
  if (typeof value === 'boolean') return value ? 1 : 0
  if (value instanceof CellError) return fail(value)
  const text = value.trim()
  if (/^[+-]?(?:\d+\.?\d*|\.\d+)(?:e[+-]?\d+)?%?$/i.test(text)) return text.endsWith('%') ? Number(text.slice(0, -1)) / 100 : Number(text)
  if (/^\d{1,3}(?:,\d{3})+(?:\.\d+)?$/.test(text)) return Number(text.replace(/,/g, ''))
  return parseDate(text, date1904) ?? fail(VALUE)
}

export function toText(value: Scalar): string {
  if (typeof value === 'string') return value
  if (value === null) return ''
  if (typeof value === 'boolean') return value ? 'TRUE' : 'FALSE'
  if (value instanceof CellError) return fail(value)
  return formatNumber(value, 'General', false)
}

export function toBoolean(value: Scalar): boolean {
  if (typeof value === 'boolean') return value
  if (typeof value === 'number') return value !== 0
  if (value === null) return false
  if (value instanceof CellError) return fail(value)
  if (/^true$/i.test(value)) return true
  if (/^false$/i.test(value)) return false
  return fail(VALUE)
}

const rank = (value: Scalar) => (typeof value === 'number' ? 0 : typeof value === 'string' ? 1 : 2)

/** Excel's order: numbers, then text without case, then FALSE and TRUE. A blank is 0, "" or FALSE. */
export function compare(a: Scalar, b: Scalar): number {
  if (a instanceof CellError) return fail(a)
  if (b instanceof CellError) return fail(b)
  if (a === null) a = typeof b === 'string' ? '' : typeof b === 'boolean' ? false : 0
  if (b === null) b = typeof a === 'string' ? '' : typeof a === 'boolean' ? false : 0
  if (rank(a) !== rank(b)) return rank(a) - rank(b)
  if (typeof a === 'string') {
    const [x, y] = [a.toLowerCase(), (b as string).toLowerCase()]
    return x === y ? 0 : x < y ? -1 : 1
  }
  return Number(a) - Number(b)
}

export const finite = (n: number): number => (Number.isFinite(n) ? n : fail(NUM))

function binary(op: string, a: Scalar, b: Scalar, date1904: boolean): Scalar {
  switch (op) {
    case '&':
      return toText(a) + toText(b)
    case '=':
      return compare(a, b) === 0
    case '<>':
      return compare(a, b) !== 0
    case '<':
      return compare(a, b) < 0
    case '>':
      return compare(a, b) > 0
    case '<=':
      return compare(a, b) <= 0
    case '>=':
      return compare(a, b) >= 0
  }
  const x = toNumber(a, date1904)
  const y = toNumber(b, date1904)
  switch (op) {
    case '+':
    case '-': {
      const sum = op === '+' ? x + y : x - y
      // As Excel does, a difference that is only rounding noise is zero.
      return Math.abs(sum) < Math.abs(x) * 1e-15 ? 0 : finite(sum)
    }
    case '*':
      return finite(x * y)
    case '/':
      return y === 0 ? fail(DIV0) : finite(x / y)
    default:
      if (x === 0 && y <= 0) return fail(y === 0 ? NUM : DIV0)
      return finite(x ** y)
  }
}

const attempt = (run: () => Scalar): Scalar => {
  try {
    return run()
  } catch (error) {
    if (error instanceof Failure) return error.error
    throw error
  }
}

export class Evaluator {
  world: World
  sheet: number
  r: number
  c: number
  /** Inside an argument that takes arrays, operators work cell by cell. */
  arrays = false
  #depth = 0

  constructor(world: World, sheet: number, r: number, c: number) {
    this.world = world
    this.sheet = sheet
    this.r = r
    this.c = c
  }

  /** The formula's value, errors included. */
  run(node: Node): Scalar {
    const value = attempt(() => this.scalar(node))
    return value === null ? 0 : value
  }

  area(sheet: number, range: Range): Area {
    const { world } = this
    const rows = range.r1 - range.r0 + 1
    const cols = range.c1 - range.c0 + 1
    return {
      rows,
      cols,
      sheet,
      range,
      get: (i, j) => world.value(sheet, range.r0 + i, range.c0 + j),
      each: (visit) => {
        const size = world.size(sheet)
        const lastRow = Math.min(rows, size.rows - range.r0)
        const lastCol = Math.min(cols, size.cols - range.c0)
        for (let i = 0; i < lastRow; i++) for (let j = 0; j < lastCol; j++) visit(world.value(sheet, range.r0 + i, range.c0 + j), i, j)
      }
    }
  }

  compute(node: Node | null | undefined): Result {
    if (!node) return null
    if (++this.#depth > 400) throw new Unsupported('too deep')
    try {
      return this.#compute(node)
    } finally {
      this.#depth--
    }
  }

  #compute(node: Node): Result {
    switch (node.k) {
      case 'value':
        return node.value
      case 'array':
        return matrix(node.rows)
      case 'range': {
        const sheet = node.sheet === null ? this.sheet : this.world.sheetIndex(node.sheet)
        if (sheet < 0) return REF
        const { range } = node
        if (range.r0 === range.r1 && range.c0 === range.c1 && !this.arrays) return this.world.value(sheet, range.r0, range.c0)
        return this.area(sheet, range)
      }
      case 'name': {
        const found = this.world.name(node.name, this.sheet)
        if (!found) return NAME
        const home = this.sheet
        this.sheet = found.sheet
        try {
          return this.compute(found.node)
        } finally {
          this.sheet = home
        }
      }
      case 'negate':
        return this.#map(this.compute(node.a), (value) => -toNumber(value, this.world.date1904))
      case 'plus':
        return this.compute(node.a)
      case 'percent':
        return this.#map(this.compute(node.a), (value) => toNumber(value, this.world.date1904) / 100)
      case 'binary': {
        const a = this.compute(node.a)
        const b = this.compute(node.b)
        const { op } = node
        if (!this.arrays || (!isArea(a) && !isArea(b))) return binary(op, this.single(a), this.single(b), this.world.date1904)
        const [rows, cols] = [Math.max(isArea(a) ? a.rows : 1, isArea(b) ? b.rows : 1), Math.max(isArea(a) ? a.cols : 1, isArea(b) ? b.cols : 1)]
        return this.#build(rows, cols, (i, j) => binary(op, pick(a, i, j), pick(b, i, j), this.world.date1904))
      }
      case 'call': {
        const run = FUNCTIONS[node.name]
        if (!run) throw new Unsupported(node.name)
        return run(node.args, this)
      }
    }
  }

  #map(value: Result, change: (value: Scalar) => Scalar): Result {
    if (!isArea(value)) return change(value)
    if (!this.arrays) return change(this.single(value))
    return this.#build(value.rows, value.cols, (i, j) => change(value.get(i, j)))
  }

  #build(rows: number, cols: number, at: (i: number, j: number) => Scalar): Area {
    if (rows * cols > 2_000_000) throw new Unsupported('array too large')
    return matrix(Array.from({ length: rows }, (_, i) => Array.from({ length: cols }, (_, j) => attempt(() => at(i, j)))))
  }

  /** One value from a result: of a row or column, the cell beside the formula. */
  single(value: Result): Scalar {
    if (!isArea(value)) return value
    if (value.rows === 1 && value.cols === 1) return value.get(0, 0)
    const { range } = value
    if (range && range.c0 === range.c1 && this.r >= range.r0 && this.r <= range.r1) return value.get(this.r - range.r0, 0)
    if (range && range.r0 === range.r1 && this.c >= range.c0 && this.c <= range.c1) return value.get(0, this.c - range.c0)
    // Newer Excel would spill this over the cells beside it.
    throw new Unsupported('spills')
  }

  scalar(node: Node | null | undefined): Scalar {
    return this.single(this.compute(node))
  }

  number(node: Node | null | undefined): number {
    return toNumber(this.scalar(node), this.world.date1904)
  }

  text(node: Node | null | undefined): string {
    return toText(this.scalar(node))
  }

  boolean(node: Node | null | undefined): boolean {
    return toBoolean(this.scalar(node))
  }

  /** The value or the error it gives, for the functions that look at errors. */
  caught(node: Node | null | undefined): Scalar {
    return attempt(() => this.scalar(node))
  }

  /** An argument as an area, calculated cell by cell when it is an expression. */
  toArea(node: Node | null | undefined): Area {
    const before = this.arrays
    this.arrays = true
    try {
      const value = this.compute(node)
      return isArea(value) ? value : matrix([[value]])
    } finally {
      this.arrays = before
    }
  }

  /** Every number of the arguments: text and logical values count only when written directly. */
  numbers(args: (Node | null)[]): number[] {
    const out: number[] = []
    for (const arg of args) {
      if (arg && (arg.k === 'range' || arg.k === 'name' || arg.k === 'array' || arg.k === 'call')) {
        const area = this.toArea(arg)
        const direct = !area.range && area.rows === 1 && area.cols === 1
        area.each((value) => {
          if (typeof value === 'number') out.push(value)
          else if (value instanceof CellError) fail(value)
          else if (direct && value !== null) out.push(toNumber(value, this.world.date1904))
        })
      } else out.push(this.number(arg))
    }
    return out
  }
}

/** A value of an area, with single rows and columns repeated to fit. */
function pick(value: Result, i: number, j: number): Scalar {
  if (!isArea(value)) return value
  const row = value.rows === 1 ? 0 : i
  const col = value.cols === 1 ? 0 : j
  return row < value.rows && col < value.cols ? value.get(row, col) : NA
}

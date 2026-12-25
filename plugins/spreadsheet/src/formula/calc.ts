// Which formulas read which cells, and recalculating the ones an edit reaches.
import { MAX_COLS, MAX_ROWS, contains, type Range } from '../core/address.ts'
import { getCell, putCell, type Book, type Cell, type Scalar } from '../core/model.ts'
import { Evaluator, type World } from './evaluate.ts'
import { VOLATILE } from './functions.ts'
import { lex } from './lex.ts'
import { Unsupported, parse, type Node } from './parse.ts'

interface Formula {
  key: number
  sheet: number
  r: number
  c: number
  f: string
  /** Null when the calculator cannot do this formula. */
  tree: Node | null
  reads: { sheet: number; range: Range }[]
}

interface Reader {
  sheet: number
  range: Range
  formulas: Set<Formula>
}

export interface Spot {
  sheet: number
  r: number
  c: number
}

const SHEET_SPAN = MAX_ROWS * MAX_COLS
const BLOCK = 256
/** Ranges over more blocks of rows than this are looked at for every changed cell. */
const WIDE = 64

const keyOf = (sheet: number, r: number, c: number) => sheet * SHEET_SPAN + r * MAX_COLS + c

export class Calculator {
  book: Book
  #formulas = new Map<number, Formula>()
  #readers = new Map<string, Reader>()
  #cells = new Map<number, Set<Formula>>()
  #blocks = new Map<number, Set<Reader>>()
  #wide: Set<Reader>[] = []
  #volatile = new Set<Formula>()
  #sheets = new Map<string, number>()
  #names = new Map<string, { node: Node; sheet: number } | null>()
  #widths: number[] = []
  #results = new Map<number, Scalar>()
  #stale = new Set<number>()
  #pending = new Map<number, Formula>()

  constructor(book: Book) {
    this.book = book
    book.sheets.forEach((sheet, index) => {
      this.#sheets.set(sheet.name.toUpperCase(), index)
      this.#wide.push(new Set())
    })
    this.measure()
    book.sheets.forEach((sheet, index) => {
      sheet.rows.forEach((row, r) => row?.forEach((cell, c) => cell?.f !== undefined && this.#add(index, r, c, cell)))
    })
  }

  measure(): void {
    this.#widths = this.book.sheets.map((sheet) => sheet.rows.reduce((most, row) => Math.max(most, row?.length ?? 0), 0))
  }

  #name(name: string, sheet: number): { node: Node; sheet: number } | null {
    const key = `${sheet}!${name.toUpperCase()}`
    let found = this.#names.get(key)
    if (found !== undefined) return found
    const here = this.book.sheets[sheet]?.name
    const matches = this.book.names.filter((entry) => entry.name.toUpperCase() === name.toUpperCase())
    const entry = matches.find((one) => one.scope === here) ?? matches.find((one) => one.scope === null)
    found = null
    if (entry) {
      this.#names.set(key, null)
      found = { node: parse(entry.f), sheet: entry.scope === null ? sheet : (this.#sheets.get(entry.scope.toUpperCase()) ?? sheet) }
    }
    this.#names.set(key, found)
    return found
  }

  #reads(f: string, home: number, depth = 0): Formula['reads'] {
    const reads: Formula['reads'] = []
    for (const token of lex(f)) {
      if (token.ref && !token.ref.foreign) {
        const { sheet: name, a, b } = token.ref
        const sheet = name === null ? home : (this.#sheets.get(name.toUpperCase()) ?? -1)
        if (sheet < 0) continue
        reads.push({ sheet, range: { r0: Math.min(a.r, b.r), r1: Math.max(a.r, b.r), c0: Math.min(a.c, b.c), c1: Math.max(a.c, b.c) } })
      } else if (token.kind === 'name' && depth < 8) {
        const entry = this.book.names.find((one) => one.name.toUpperCase() === token.text.toUpperCase())
        if (entry) reads.push(...this.#reads(entry.f, home, depth + 1))
      }
    }
    return reads
  }

  #add(sheet: number, r: number, c: number, cell: Cell): void {
    const f = cell.f!
    let tree: Node | null = null
    try {
      if (!cell.array) tree = parse(f)
    } catch {
      // Unsupported, or something only the file's own app understands: it keeps its result.
    }
    const formula: Formula = { key: keyOf(sheet, r, c), sheet, r, c, f, tree, reads: this.#reads(f, sheet) }
    this.#formulas.set(formula.key, formula)
    if (VOLATILE.test(f)) this.#volatile.add(formula)
    for (const read of formula.reads) {
      const { range } = read
      if (range.r0 === range.r1 && range.c0 === range.c1) {
        const key = keyOf(read.sheet, range.r0, range.c0)
        const set = this.#cells.get(key)
        if (set) set.add(formula)
        else this.#cells.set(key, new Set([formula]))
        continue
      }
      const id = this.#id(read)
      let reader = this.#readers.get(id)
      if (!reader) {
        this.#readers.set(id, (reader = { ...read, formulas: new Set() }))
        for (const set of this.#places(reader)) set.add(reader)
      }
      reader.formulas.add(formula)
    }
  }

  #id = ({ sheet, range }: Formula['reads'][number]) => `${sheet},${range.r0},${range.c0},${range.r1},${range.c1}`

  #places({ sheet, range }: Reader): Set<Reader>[] {
    const first = Math.floor(range.r0 / BLOCK)
    const last = Math.floor(range.r1 / BLOCK)
    if (last - first >= WIDE) return [this.#wide[sheet]]
    return Array.from({ length: last - first + 1 }, (_, i) => {
      const key = sheet * MAX_ROWS + first + i
      let set = this.#blocks.get(key)
      if (!set) this.#blocks.set(key, (set = new Set()))
      return set
    })
  }

  #remove(formula: Formula): void {
    this.#formulas.delete(formula.key)
    this.#volatile.delete(formula)
    for (const read of formula.reads) {
      const { range } = read
      if (range.r0 === range.r1 && range.c0 === range.c1) this.#cells.get(keyOf(read.sheet, range.r0, range.c0))?.delete(formula)
      const reader = this.#readers.get(this.#id(read))
      if (!reader?.formulas.delete(formula) || reader.formulas.size) continue
      this.#readers.delete(this.#id(read))
      for (const set of this.#places(reader)) set.delete(reader)
    }
  }

  /** Tells the calculator what a cell holds now. */
  update({ sheet, r, c }: Spot): void {
    const old = this.#formulas.get(keyOf(sheet, r, c))
    if (old) this.#remove(old)
    const cell = getCell(this.book.sheets[sheet], r, c)
    if (cell?.f !== undefined) this.#add(sheet, r, c, cell)
    this.#widths[sheet] = Math.max(this.#widths[sheet], c + 1)
  }

  *#readersOf(sheet: number, r: number, c: number): Generator<Formula> {
    const direct = this.#cells.get(keyOf(sheet, r, c))
    if (direct) yield* direct
    for (const set of [this.#blocks.get(sheet * MAX_ROWS + Math.floor(r / BLOCK)), this.#wide[sheet]]) {
      if (set) for (const reader of set) if (contains(reader.range, r, c)) yield* reader.formulas
    }
  }

  /**
   * Recalculates what `changed` cells reach, themselves included, and puts the new results in the
   * book. Returns the cells it replaced with what was there before.
   */
  run(changed: Iterable<Spot>, { asEdit = true } = {}): (Spot & { before: Cell })[] {
    const pending = (this.#pending = new Map())
    this.#results = new Map()
    this.#stale = new Set()
    const queue: Spot[] = [...changed, ...this.#volatile]
    for (const spot of queue) {
      const own = this.#formulas.get(keyOf(spot.sheet, spot.r, spot.c))
      if (own) pending.set(own.key, own)
    }
    for (let i = 0; i < queue.length; i++) {
      const { sheet, r, c } = queue[i]
      for (const formula of this.#readersOf(sheet, r, c)) {
        if (pending.has(formula.key)) continue
        pending.set(formula.key, formula)
        queue.push(formula)
      }
    }
    if (!pending.size) return []
    this.#calculate(pending)

    const replaced: (Spot & { before: Cell })[] = []
    for (const formula of pending.values()) {
      const { sheet, r, c, key } = formula
      const before = getCell(this.book.sheets[sheet], r, c)!
      const stale = this.#stale.has(key)
      const v = stale ? before.v : this.#results.get(key)!
      if (v === before.v && stale === Boolean(before.stale) && !(asEdit && before.bare)) continue
      const { text: _text, bare: _bare, ...rest } = before
      const cell: Cell = { ...rest, v, stale: stale || undefined }
      if (stale && before.text !== undefined) cell.text = before.text
      if (asEdit) cell.changed = true
      else if (before.bare) cell.bare = true
      putCell(this.book.sheets[sheet], r, c, cell)
      replaced.push({ sheet, r, c, before })
    }
    return replaced
  }

  /** Calculates in order of need, with its own stack: a long chain of formulas is no recursion. */
  #calculate(pending: Map<number, Formula>): void {
    const open = new Set<number>()
    const world = this.#world()
    for (const start of pending.values()) {
      const stack = [start]
      while (stack.length) {
        const formula = stack[stack.length - 1]
        const { key } = formula
        if (this.#results.has(key) || this.#stale.has(key)) {
          stack.pop()
          continue
        }
        if (!open.has(key)) {
          open.add(key)
          const needs: Formula[] = []
          let cycle = false
          for (const other of this.#needs(formula, pending)) {
            if (this.#results.has(other.key) || this.#stale.has(other.key)) continue
            if (open.has(other.key)) cycle = true
            else needs.push(other)
          }
          if (cycle) this.#stale.add(key)
          else if (needs.length) {
            for (const need of needs) stack.push(need)
            continue
          }
        }
        stack.pop()
        open.delete(key)
        if (this.#stale.has(key)) continue
        try {
          if (!formula.tree) throw new Unsupported(formula.f)
          this.#results.set(key, new Evaluator(world, formula.sheet, formula.r, formula.c).run(formula.tree))
        } catch {
          this.#stale.add(key)
        }
      }
    }
  }

  *#needs(formula: Formula, pending: Map<number, Formula>): Generator<Formula> {
    for (const { sheet, range } of formula.reads) {
      const rows = Math.min(range.r1, this.book.sheets[sheet].rows.length - 1) - range.r0 + 1
      const cols = Math.min(range.c1, this.#widths[sheet] - 1) - range.c0 + 1
      if (rows <= 0 || cols <= 0) continue
      if (rows * cols > pending.size) {
        for (const other of pending.values()) if (other.sheet === sheet && contains(range, other.r, other.c)) yield other
        continue
      }
      for (let r = range.r0; r < range.r0 + rows; r++) {
        for (let c = range.c0; c < range.c0 + cols; c++) {
          const other = pending.get(keyOf(sheet, r, c))
          if (other) yield other
        }
      }
    }
  }

  #world(): World {
    const { sheets } = this.book
    return {
      date1904: this.book.date1904,
      sheetIndex: (name) => this.#sheets.get(name.toUpperCase()) ?? -1,
      size: (sheet) => ({ rows: sheets[sheet].rows.length, cols: this.#widths[sheet] }),
      name: (name, sheet) => this.#name(name, sheet),
      isHiddenRow: (sheet, r) => sheets[sheet].heights.own.get(r) === 0,
      formula: (sheet, r, c) => getCell(sheets[sheet], r, c)?.f,
      value: (sheet, r, c) => {
        const cell = getCell(sheets[sheet], r, c)
        if (!cell) return null
        if (cell.f === undefined) return cell.v
        const key = keyOf(sheet, r, c)
        const result = this.#results.get(key)
        if (result !== undefined) return result
        // A result that is out of date would make this one wrong too.
        if (this.#stale.has(key) || this.#pending.has(key) || cell.stale) throw new Unsupported('reads an unknown result')
        return cell.v
      }
    }
  }
}

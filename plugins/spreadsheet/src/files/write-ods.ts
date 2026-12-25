// Saves into the .ods that was opened. OpenDocument writes equal neighbours once with a count, so a
// change splits such a run; runs without a change are copied as they were.
import { MAX_COLS, MAX_ROWS, type Change } from '../core/address.ts'
import { displayText, formatKind, isoDate } from '../core/format.ts'
import { CellError, originOf, type Book, type Cell, type Row, type Sheet } from '../core/model.ts'
import { Cursor, attr, elements, endTag, escapeAttr, escapeText, rewrite, withAttr } from '../core/xml.ts'
import type { Zip } from '../core/zip.ts'
import { fromOdf, moveFormula, toOdf } from '../formula/lex.ts'
import { ODS, repeat } from './read-ods.ts'

interface Run {
  from: number
  to: number
  tag: string
  inner: string
  /** The first row or column of the file it stands for, and how many. */
  start: number
  count: number
}

const ROWS = 'table:number-rows-repeated'
const COLS = 'table:number-columns-repeated'

export function writeOds(book: Book, zip: Zip): Uint8Array {
  let xml = zip.text('content.xml')!
  const tables = elements(xml, 'table')
  let out = ''
  let at = 0
  tables.forEach((table, i) => {
    const sheet = book.sheets[i]
    const own = book.changes.filter((change) => change.sheet === sheet.name)
    if (!own.length && !sheet.rows.some((row) => row?.some((cell) => cell?.changed))) return
    out += xml.slice(at, table.from) + table.tag + writeTable(table.inner, book, sheet, own) + endTag(xml, table)
    at = table.to
  })
  xml = out + xml.slice(at)
  if (book.changes.length) xml = rewrite(xml, 'named-range', ({ tag }) => moveNamed(tag, book.changes))
  return zip.write(new Map([['content.xml', xml]]))
}

function moveNamed(tag: string, changes: Change[]): string | null {
  for (const name of ['table:cell-range-address', 'table:base-cell-address']) {
    const before = attr(tag, name)
    if (before === null) continue
    const f = fromOdf(`[${before}]`)
    const after = changes.reduce((text, change) => moveFormula(text, '', change), f)
    if (after === f) continue
    if (after.includes('#REF!')) {
      if (name === 'table:cell-range-address') return null
      continue
    }
    tag = withAttr(tag, name, toOdf(after).slice('of:=['.length, -1))
  }
  return tag.endsWith('/>') ? tag : `${tag}</table:named-range>`
}

function runs(xml: string, names: string[], count: string): Run[] {
  const found: Run[] = []
  const cursor = new Cursor(xml)
  let start = 0
  while (cursor.next()) {
    if (cursor.closing || !names.includes(cursor.name)) {
      if (cursor.name === 'shapes' && !cursor.closing) cursor.skip()
      continue
    }
    const { from, tag, to } = cursor
    const n = repeat(tag, count)
    const inner = xml.slice(to, cursor.skip())
    found.push({ from, to: cursor.to, tag, inner: tag.endsWith('/>') ? '' : inner, start, count: n })
    start += n
  }
  return found
}

const copies = (xml: string, run: Run, count: number, attribute: string): string =>
  count <= 0 ? '' : withAttr(run.tag, attribute, count > 1 ? String(count) : null) + xml.slice(run.from + run.tag.length, run.to)

/**
 * Lays rows, columns or cells out again. `length` positions are looked at one by one: `from` says
 * where each came from and `make` writes it anew, or returns null to copy it. What follows them in
 * the file is copied.
 */
function relay(xml: string, list: Run[], attribute: string, length: number, max: number, from: (i: number) => number, make: (i: number, run: Run | undefined) => string | null): string {
  let out = ''
  let copied = 0
  let index = 0
  let open = null as { run: Run; count: number } | null
  const close = () => {
    if (open) out += copies(xml, open.run, open.count, attribute)
    open = null
  }
  const last = list[list.length - 1]
  const total = last ? last.start + last.count : 0
  /** Text between runs, such as the ends of groups, stays where it was. */
  const reach = (run: Run) => {
    if (run.from < copied) return
    close()
    out += xml.slice(copied, run.from)
    copied = run.to
  }
  const locate = (origin: number) => {
    while (index < list.length && list[index].start + list[index].count <= origin) {
      reach(list[index])
      index++
    }
    return index < list.length ? list[index] : undefined
  }
  for (let i = 0; i < length; i++) {
    const origin = from(i)
    const run = origin < 0 ? undefined : locate(origin)
    if (run) reach(run)
    const made = make(i, run)
    if (made === null && run) {
      if (open?.run === run) open.count++
      else {
        close()
        open = { run, count: 1 }
      }
      continue
    }
    if (!run && list[0]) reach(list[Math.min(index, list.length - 1)])
    close()
    out += made ?? ''
  }
  const next = from(length)
  // The sheet cannot grow past its limit: empty rows at its end make room.
  let room = Math.max(0, max - length)
  for (const run of list) {
    const left = Math.min(run.start + run.count - Math.max(run.start, next), run.count)
    if (left <= 0) {
      reach(run)
      continue
    }
    reach(run)
    const count = Math.min(left, room)
    room -= count
    if (open?.run === run) open.count += count
    else {
      close()
      open = { run, count }
    }
  }
  close()
  return total ? out + xml.slice(copied) : xml + out
}

function writeTable(xml: string, book: Book, sheet: Sheet, own: Change[]): string {
  const colsMoved = own.some((change) => change.axis === 'col')
  if (colsMoved) {
    const list = runs(xml, ['table-column'], COLS)
    xml = relay(xml, list, COLS, sheet.colFrom.length, MAX_COLS, (c) => originOf(sheet.colFrom, sheet.fileCols, c), (c, run) => {
      if (run) return null
      let left = c
      while (left > 0 && originOf(sheet.colFrom, sheet.fileCols, left) < 0) left--
      const origin = originOf(sheet.colFrom, sheet.fileCols, left)
      const like = list.find((one) => origin >= one.start && origin < one.start + one.count) ?? list[0]
      return like ? copies(xml, like, 1, COLS) : null
    })
  }
  const list = runs(xml, ['table-row'], ROWS)
  const length = Math.max(sheet.rowFrom.length, sheet.rows.length)
  return relay(xml, list, ROWS, length, MAX_ROWS, (r) => originOf(sheet.rowFrom, sheet.fileRows, r), (r, run) => {
    const row = sheet.rows[r]
    if (run && !colsMoved && !row?.some((cell) => cell && ours(cell))) return null
    const tag = run ? withAttr(run.tag, ROWS, null).replace(/\s*\/>$/, '>') : '<table:table-row>'
    return `${tag}${writeCells(run?.inner ?? '', book, sheet, row, colsMoved) || '<table:table-cell/>'}</table:table-row>`
  })
}

function writeCells(xml: string, book: Book, sheet: Sheet, row: Row | undefined, colsMoved: boolean): string {
  const list = runs(xml, ['table-cell', 'covered-table-cell'], COLS)
  const length = Math.max(colsMoved ? sheet.colFrom.length : 0, row?.length ?? 0)
  return relay(xml, list, COLS, length, MAX_COLS, (c) => originOf(sheet.colFrom, sheet.fileCols, c), (c, run) => {
    const cell = row?.[c]
    if (cell ? !ours(cell) && run : run) return null
    return writeCell(cell, run, book)
  })
}

/** Cells whose text comes from us: edited ones, and formulas that came without a result and have one now. */
const ours = (cell: Cell) => cell.changed || (cell.bare && cell.v !== null && !cell.stale)

const KEPT = ['table:style-name', 'table:content-validation-name', 'table:number-columns-spanned', 'table:number-rows-spanned']

function writeCell(cell: Cell | undefined, run: Run | undefined, book: Book): string {
  let tag = '<table:table-cell'
  if (run) for (const name of KEPT) if (attr(run.tag, name) !== null) tag += ` ${name}="${escapeAttr(attr(run.tag, name)!)}"`
  const notes = run ? elements(run.inner, 'annotation').map((note) => run.inner.slice(note.from, note.to)).join('') : ''
  let text = ''
  if (cell && (cell.v !== null || cell.f !== undefined)) {
    const { v } = cell
    if (cell.array) {
      tag += ` table:number-matrix-columns-spanned="${cell.array.c1 - cell.array.c0 + 1}" table:number-matrix-rows-spanned="${cell.array.r1 - cell.array.r0 + 1}"`
    }
    if (cell.f !== undefined) tag += ` table:formula="${escapeAttr(cell.odf ?? toOdf(cell.f))}"`
    if (!cell.stale && v !== null) {
      text = displayText(cell, book.styles[cell.s], false)
      if (typeof v === 'number') tag += numberValue(v, cell.s, book)
      else if (typeof v === 'boolean') tag += ` office:value-type="boolean" office:boolean-value="${v}"`
      else if (v instanceof CellError) tag += ' office:value-type="string" office:string-value="" calcext:value-type="error"'
      else tag += ' office:value-type="string"'
    }
  }
  const body = notes + (text ? text.split('\n').map((line) => `<text:p>${paragraph(line)}</text:p>`).join('') : '')
  return body ? `${tag}>${body}</table:table-cell>` : `${tag}/>`
}

function numberValue(v: number, s: number, book: Book): string {
  if (s === ODS.time && v >= 0) {
    const seconds = Math.round(v * 86400)
    return ` office:value-type="time" office:time-value="PT${Math.floor(seconds / 3600)}H${Math.floor(seconds / 60) % 60}M${seconds % 60}S"`
  }
  const date = formatKind(book.styles[s].format) === 'date' ? isoDate(v, false) : null
  if (date) return ` office:value-type="date" office:date-value="${date.replace(' ', 'T')}"`
  if (s === ODS.percent) return ` office:value-type="percentage" office:value="${v}"`
  // Which currency it was is in the cell's style; the value's type alone keeps it a number.
  return ` office:value-type="float" office:value="${v}"`
}

/** Spaces in a row and tabs have elements of their own: XML apps fold them otherwise. */
const paragraph = (line: string) =>
  escapeText(line)
    .replace(/^ | {2,}/g, (spaces) => `<text:s text:c="${spaces.length}"/>`)
    .replace(/\t/g, '<text:tab/>')

export function odsObstacle(book: Book, zip: Zip, sheet: Sheet, change: Change): string | null {
  const xml = zip.text('content.xml')!
  const table = elements(xml, 'table')[book.sheets.indexOf(sheet)]
  if (/<draw:/.test(table.inner)) return 'this sheet has pictures, charts or shapes'
  if (/<office:annotation[\s>]/.test(table.inner)) return 'this sheet has comments'
  if (/<calcext:conditional-format[\s>]/.test(table.inner)) return 'this sheet has conditional formatting'
  if (/table:content-validation-name=/.test(table.inner)) return 'this sheet has validation rules'
  if (/<table:(?:table-row-group|table-column-group|table-header-rows|table-header-columns)[\s>]/.test(table.inner)) return 'this sheet has grouped or repeated rows'
  if (/<table:(?:database-range|data-pilot-table)[\s>]/.test(xml)) return 'the file has filters or pivot tables'
  // A chart sits in its own part and names the ranges it reads.
  for (const name of zip.parts.keys()) {
    if (/^Object [^/]*\/content\.xml$/.test(name) && zip.text(name)!.includes(escapeAttr(sheet.name))) return 'a chart reads this sheet'
  }
  // Merged cells are spelled out one by one; a change through one would tear it.
  const [low, high] = change.axis === 'row' ? (['r0', 'r1'] as const) : (['c0', 'c1'] as const)
  const end = change.at - change.count - 1
  const torn = sheet.merges.some((merge) => (change.count > 0 ? change.at > merge[low] && change.at <= merge[high] : change.at <= merge[high] && end >= merge[low]))
  return torn ? 'merged cells are in the way' : null
}

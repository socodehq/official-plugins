// Reads OpenDocument spreadsheets. The file already holds the text each cell shows, so its styles
// are needed only for kinds of values: percent, money, dates.
import { MAX_COLS, MAX_ROWS } from '../core/address.ts'
import { newSheet, putCell, sealSheet, errorOf, type Book, type Cell, type Sheet, type Style } from '../core/model.ts'
import { toSerial } from '../core/format.ts'
import { Cursor, attr, textOf, unescapeXml } from '../core/xml.ts'
import { FileError, type Zip } from '../core/zip.ts'
import { fromOdf } from '../formula/lex.ts'

export const ODS_STYLES: Style[] = [
  { format: 'General' },
  { format: '0.00%' },
  { format: '#,##0.00' },
  { format: 'yyyy-mm-dd' },
  { format: 'yyyy-mm-dd hh:mm:ss' },
  { format: '[h]:mm:ss' }
]
export const ODS = { plain: 0, percent: 1, money: 2, date: 3, moment: 4, time: 5 }
/** A file can claim a million copies of a full row; past this it is refused. */
const MAX_CELLS = 4_000_000

export const repeat = (tag: string, name: string): number => Math.max(1, Math.trunc(Number(attr(tag, name) ?? 1)) || 1)

export function readOds(zip: Zip): Book {
  const xml = zip.text('content.xml')
  if (!xml) throw new FileError('corrupt')
  if (/<manifest:encryption-data/.test(zip.text('META-INF/manifest.xml') ?? '')) throw new FileError('encrypted')
  const sheets: Sheet[] = []
  const book: Book = { format: 'ods', sheets, active: 0, styles: ODS_STYLES, names: [], date1904: false, changes: [] }
  const hiddenStyles = new Set<string>()
  const sizes = new Map<string, number>()
  const cursor = new Cursor(xml)
  let style = ''
  let total = 0
  while (cursor.next()) {
    if (cursor.closing) continue
    const { name } = cursor
    if (name === 'style') style = attr(cursor.tag, 'style:name') ?? ''
    else if (name === 'table-properties' && attr(cursor.tag, 'table:display') === 'false') hiddenStyles.add(style)
    else if (name === 'table-column-properties') sizes.set(style, pixels(attr(cursor.tag, 'style:column-width')))
    else if (name === 'table-row-properties') sizes.set(style, pixels(attr(cursor.tag, 'style:row-height')))
    else if (name === 'named-range') {
      book.names.push({ name: attr(cursor.tag, 'table:name') ?? '', scope: null, f: fromOdf(`[${attr(cursor.tag, 'table:cell-range-address') ?? ''}]`) })
    } else if (name === 'table') {
      const sheet = newSheet(attr(cursor.tag, 'table:name') ?? '')
      sheet.hidden = hiddenStyles.has(attr(cursor.tag, 'table:style-name') ?? '')
      const from = cursor.to
      const end = cursor.skip()
      total += readTable(xml, from, end, sheet, sizes, MAX_CELLS - total)
      sheets.push(sheet)
    }
  }
  if (!sheets.length) throw new FileError('corrupt')
  book.active = Math.max(0, sheets.findIndex((sheet) => !sheet.hidden))
  return book
}

function pixels(length: string | null): number {
  const match = /^([\d.]+)(cm|mm|in|pt|px)$/.exec(length ?? '')
  if (!match) return 0
  return Math.round(Number(match[1]) * { cm: 96 / 2.54, mm: 96 / 25.4, in: 96, pt: 96 / 72, px: 1 }[match[2]]!)
}

function readTable(xml: string, from: number, end: number, sheet: Sheet, sizes: Map<string, number>, budget: number): number {
  const cursor = new Cursor(xml, from, end)
  let r = 0
  let columns = 0
  let count = 0
  let copies = 0
  let row: { c: number; cell: Cell }[] = []
  let c = 0
  const hidden = (tag: string) => /^(?:collapse|filter)$/.test(attr(tag, 'table:visibility') ?? '')
  const finish = () => {
    if (row.length) {
      count += row.length * copies
      if (count > budget || r + copies > MAX_ROWS) throw new FileError('too-large')
      for (let i = 0; i < copies; i++) for (const { c, cell } of row) putCell(sheet, r + i, c, i ? { ...cell } : cell)
    }
    r += copies
    copies = 0
    row = []
  }
  while (cursor.next()) {
    const { name, closing } = cursor
    if (name === 'table-row') {
      if (closing) finish()
      else {
        const { tag } = cursor
        copies = repeat(tag, 'table:number-rows-repeated')
        c = 0
        const size = hidden(tag) ? 0 : sizes.get(attr(tag, 'table:style-name') ?? '') || sheet.heights.base
        // Rows to the sheet's end share one entry; only near ones can matter to what is shown.
        if (size !== sheet.heights.base) for (let i = 0; i < Math.min(copies, 100_000); i++) sheet.heights.own.set(r + i, size)
        if (cursor.empty) finish()
      }
    } else if (closing) continue
    else if (name === 'table-column') {
      const { tag } = cursor
      const n = repeat(tag, 'table:number-columns-repeated')
      const size = hidden(tag) ? 0 : sizes.get(attr(tag, 'table:style-name') ?? '') || sheet.widths.base
      if (size !== sheet.widths.base) for (let i = 0; i < n && columns + i < MAX_COLS; i++) sheet.widths.own.set(columns + i, size)
      columns += n
    } else if (name === 'table-cell' || name === 'covered-table-cell') {
      const { tag } = cursor
      const n = repeat(tag, 'table:number-columns-repeated')
      const inside = cursor.to
      const inner = cursor.empty ? '' : xml.slice(inside, cursor.skip())
      const [cols, rows] = [repeat(tag, 'table:number-columns-spanned'), repeat(tag, 'table:number-rows-spanned')]
      if (cols > 1 || rows > 1) sheet.merges.push({ r0: r, c0: c, r1: r + rows - 1, c1: c + cols - 1 })
      const cell = readCell(tag, inner)
      if (cell) {
        if (c + n > MAX_COLS || row.length + n > budget) throw new FileError('too-large')
        for (let i = 0; i < n; i++) row.push({ c: c + i, cell: i ? { ...cell } : cell })
        const [arrayCols, arrayRows] = [attr(tag, 'table:number-matrix-columns-spanned'), attr(tag, 'table:number-matrix-rows-spanned')]
        if (arrayCols || arrayRows) {
          cell.array = { r0: r, c0: c, r1: r + Number(arrayRows ?? 1) - 1, c1: c + Number(arrayCols ?? 1) - 1 }
          sheet.locks.push({ range: cell.array, why: 'an array formula' })
        }
      }
      c += n
    } else if (name === 'shapes') cursor.skip()
  }
  if (r > MAX_ROWS * 2) throw new FileError('corrupt')
  sealSheet(sheet)
  return count
}

/** The paragraphs of a cell; comments and drawings in it are not its text. */
export function cellText(inner: string): string {
  const cursor = new Cursor(inner)
  const lines: string[] = []
  while (cursor.next()) {
    if (cursor.closing) continue
    if (cursor.name === 'annotation' || cursor.name === 'frame') cursor.skip()
    else if (cursor.name === 'p') {
      const from = cursor.to
      const text = inner
        .slice(from, cursor.skip())
        .replace(/<text:s(?:\s+text:c="(\d+)")?\s*\/>/g, (_, n) => ' '.repeat(Math.min(Number(n ?? 1), 1000)))
        .replace(/<text:tab\s*\/>/g, '\t')
        .replace(/<text:line-break\s*\/>/g, '\n')
      lines.push(textOf(text))
    }
  }
  return lines.join('\n')
}

function readCell(tag: string, inner: string): Cell | null {
  const type = attr(tag, 'office:value-type')
  const formula = /\stable:formula="([^"]*)"/.exec(tag)
  if (!type && !formula) return null
  const text = inner ? cellText(inner) : ''
  const cell: Cell = { v: null, s: ODS.plain }
  if (formula) {
    cell.odf = unescapeXml(formula[1])
    cell.f = fromOdf(cell.odf)
  }
  const value = attr(tag, 'office:value')
  if (attr(tag, 'calcext:value-type') === 'error' || (formula && /^(?:#[A-Z/0!?]+|Err:\d+)$/.test(text))) {
    cell.v = errorOf(text.startsWith('#') ? text : '#VALUE!')
    return cell
  }
  if (type === 'float' || type === 'percentage' || type === 'currency') {
    cell.v = Number(value)
    cell.s = type === 'percentage' ? ODS.percent : type === 'currency' ? ODS.money : ODS.plain
  } else if (type === 'boolean') cell.v = attr(tag, 'office:boolean-value') === 'true'
  else if (type === 'date') {
    const match = /^(\d{4})-(\d\d)-(\d\d)(?:T(\d\d):(\d\d):(\d\d(?:\.\d+)?))?/.exec(attr(tag, 'office:date-value') ?? '')
    if (match) {
      const time = match[4] ? (Number(match[4]) * 3600 + Number(match[5]) * 60 + Number(match[6])) / 86400 : 0
      cell.v = toSerial(Number(match[1]), Number(match[2]) - 1, Number(match[3]), false) + time
      cell.s = match[4] ? ODS.moment : ODS.date
    } else cell.v = text
  } else if (type === 'time') {
    const match = /^(-?)PT(?:(\d+)H)?(?:(\d+)M)?(?:([\d.]+)S)?$/.exec(attr(tag, 'office:time-value') ?? '')
    cell.v = match ? ((match[1] ? -1 : 1) * (Number(match[2] ?? 0) * 3600 + Number(match[3] ?? 0) * 60 + Number(match[4] ?? 0))) / 86400 : text
    if (match) cell.s = ODS.time
  } else if (type === 'string') cell.v = attr(tag, 'office:string-value') ?? text
  else cell.bare = true
  if (typeof cell.v === 'number' && Number.isNaN(cell.v)) cell.v = null
  if (typeof cell.v === 'number' && text) cell.text = text
  return cell
}

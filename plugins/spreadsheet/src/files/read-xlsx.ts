// Reads .xlsx and .xlsm.
import { MAX_COLS, MAX_ROWS, colIndex, parseRange } from '../core/address.ts'
import { errorOf, newSheet, putCell, sealSheet, type Book, type Cell, type Sheet } from '../core/model.ts'
import { parseDate } from '../core/format.ts'
import { Cursor, attr, elements, isOn, textOf } from '../core/xml.ts'
import { FileError, type Zip } from '../core/zip.ts'
import { copyFormula, fromFile } from '../formula/lex.ts'
import { decode, readStrings, readStyles } from './styles.ts'

export interface Relation {
  id: string
  /** The last word of the type's address: `worksheet`, `table`… */
  type: string
  part: string
  external: boolean
}

export function resolve(base: string, target: string): string {
  if (target.startsWith('/')) return target.slice(1)
  const path = base.split('/').slice(0, -1)
  for (const step of target.split('/')) {
    if (step === '..') path.pop()
    else if (step !== '.') path.push(step)
  }
  return path.join('/')
}

export const relationsPart = (part: string): string => part.replace(/([^/]*)$/, '_rels/$1.rels')

export function relations(zip: Zip, part: string): Relation[] {
  const xml = zip.text(relationsPart(part))
  if (!xml) return []
  return elements(xml, 'Relationship').map(({ tag }) => ({
    id: attr(tag, 'Id') ?? '',
    type: (attr(tag, 'Type') ?? '').split('/').pop()!,
    part: resolve(part, attr(tag, 'Target') ?? ''),
    external: attr(tag, 'TargetMode') === 'External'
  }))
}

export const workbookPart = (zip: Zip): string | null =>
  zip.find(relations(zip, '').find((one) => one.type === 'officeDocument')?.part ?? 'xl/workbook.xml')

/** An attribute with any namespace prefix, as the `r:id` of a sheet. */
const prefixed = (tag: string, name: string) => new RegExp(`\\s[\\w.-]+:${name}\\s*=\\s*["']([^"']*)`).exec(tag)?.[1] ?? null

/** Widths are in characters of the default font, whose digits are 7 pixels wide, padding included. */
const widthPixels = (chars: number) => Math.min(Math.round(Math.trunc((256 * chars + 18) / 256 * 7)), 2000)
const heightPixels = (points: number) => Math.round((points * 4) / 3)

export function readXlsx(zip: Zip): Book {
  const root = workbookPart(zip)
  const xml = root && zip.text(root)
  if (!root || !xml) throw new FileError('corrupt')
  const links = relations(zip, root)
  const partOf = (type: string) => links.find((one) => one.type === type)?.part ?? null
  const text = (part: string | null) => (part === null ? null : zip.text(part))
  const styles = readStyles(text(partOf('styles')), text(partOf('theme')))
  const strings = readStrings(text(partOf('sharedStrings')))
  const date1904 = isOn(attr(elements(xml, 'workbookPr')[0]?.tag ?? '', 'date1904'))
  const listed = elements(elements(xml, 'sheets')[0]?.inner ?? '', 'sheet')
  const sheets: Sheet[] = []
  const active = Number(attr(elements(xml, 'workbookView')[0]?.tag ?? '', 'activeTab') ?? 0)
  const names = listed.map(({ tag }) => attr(tag, 'name') ?? '')
  for (const { tag } of listed) {
    const id = attr(tag, 'r:id') ?? prefixed(tag, 'id')
    const link = links.find((one) => one.id === id)
    // Chart sheets and dialogs hold no cells; they stay in the file.
    if (!link || link.type !== 'worksheet') continue
    const part = zip.find(link.part)
    const source = part && zip.text(part)
    if (!part || !source) throw new FileError('corrupt')
    const sheet = readSheet(source, newSheet(attr(tag, 'name') ?? '', part), strings, styles.length, date1904)
    sheet.hidden = /hidden/i.test(attr(tag, 'state') ?? '')
    for (const table of relations(zip, part).filter((one) => one.type === 'table')) lockTable(sheet, zip.text(table.part))
    sheets.push(sheet)
  }
  if (!sheets.length) throw new FileError('corrupt')
  const shown = sheets.findIndex((sheet) => sheet.name === names[active] && !sheet.hidden)
  return {
    format: 'xlsx',
    sheets,
    active: shown >= 0 ? shown : Math.max(0, sheets.findIndex((sheet) => !sheet.hidden)),
    styles,
    date1904,
    changes: [],
    names: elements(elements(xml, 'definedNames')[0]?.inner ?? '', 'definedName').map(({ tag, inner }) => {
      const scope = attr(tag, 'localSheetId')
      return { name: attr(tag, 'name') ?? '', scope: scope === null ? null : (names[Number(scope)] ?? null), f: fromFile(textOf(inner)) }
    })
  }
}

/** A table keeps its header and totals texts itself; changing only the cells would break the file. */
function lockTable(sheet: Sheet, xml: string | null): void {
  const tag = xml && elements(xml, 'table')[0]?.tag
  const range = tag && parseRange(attr(tag, 'ref') ?? '')
  if (!tag || !range) return
  const head = Number(attr(tag, 'headerRowCount') ?? 1)
  const totals = Number(attr(tag, 'totalsRowCount') ?? 0)
  if (head) sheet.locks.push({ range: { ...range, r1: range.r0 + head - 1 }, why: 'the header of a table' })
  if (totals) sheet.locks.push({ range: { ...range, r0: range.r1 - totals + 1 }, why: 'the totals of a table' })
}

/** Reads `AB12` into the two fields; much of a large sheet's time would go to a regular expression. */
const place = { r: 0, c: 0 }
function readPlace(ref: string): boolean {
  let i = 0
  let c = 0
  for (; i < ref.length; i++) {
    const letter = ref.charCodeAt(i) & 0xdf
    if (letter < 65 || letter > 90) break
    c = c * 26 + letter - 64
  }
  let r = 0
  for (; i < ref.length; i++) r = r * 10 + ref.charCodeAt(i) - 48
  place.r = r - 1
  place.c = c - 1
  return r > 0 && c > 0 && r <= MAX_ROWS && c <= MAX_COLS
}

/** The three attributes of a `c` tag that matter, read letter by letter for the same reason. */
const head = { ref: '', style: 0, type: 'n' }
function readHead(xml: string, from: number, to: number): void {
  head.ref = ''
  head.style = 0
  head.type = 'n'
  for (let i = from + 2; i < to; i++) {
    if (xml.charCodeAt(i) !== 61) continue
    const quote = xml[i + 1] === '"' || xml[i + 1] === "'" ? i + 1 : xml.slice(i, to).search(/["']/) + i
    const stop = xml.indexOf(xml[quote], quote + 1)
    let nameEnd = i
    while (xml.charCodeAt(nameEnd - 1) <= 32) nameEnd--
    if (xml.charCodeAt(nameEnd - 2) <= 32) {
      const name = xml.charCodeAt(nameEnd - 1)
      if (name === 114) head.ref = xml.slice(quote + 1, stop)
      else if (name === 115) head.style = Number(xml.slice(quote + 1, stop)) || 0
      else if (name === 116) head.type = xml.slice(quote + 1, stop)
    }
    i = stop
  }
}

function readSheet(xml: string, sheet: Sheet, strings: string[], styleCount: number, date1904: boolean): Sheet {
  const cursor = new Cursor(xml)
  while (cursor.next()) {
    if (cursor.closing) continue
    const { name, tag } = cursor
    if (name === 'sheetData') {
      const from = cursor.to
      if (!cursor.empty) {
        const end = xml.lastIndexOf('</', xml.indexOf('sheetData>', from))
        if (end < from) throw new FileError('corrupt')
        readCells(xml, from, end, sheet, strings, styleCount, date1904)
        cursor.to = end
      }
    } else if (name === 'sheetFormatPr') {
      const height = Number(attr(tag, 'defaultRowHeight') ?? 15)
      if (height > 0) sheet.heights.base = heightPixels(height)
      const width = attr(tag, 'defaultColWidth')
      if (width !== null) sheet.widths.base = widthPixels(Number(width))
      else sheet.widths.base = Math.ceil((Number(attr(tag, 'baseColWidth') ?? 8) * 7 + 5) / 8) * 8
      if (isOn(attr(tag, 'zeroHeight'))) sheet.heights.base = 0
    } else if (name === 'col') {
      const from = Number(attr(tag, 'min') ?? 1) - 1
      const to = Math.min(Number(attr(tag, 'max') ?? from + 1), MAX_COLS) - 1
      const width = attr(tag, 'width')
      const size = isOn(attr(tag, 'hidden')) ? 0 : width !== null ? widthPixels(Number(width)) : sheet.widths.base
      const style = Number(attr(tag, 'style') ?? 0)
      for (let c = from; c <= to; c++) {
        if (size !== sheet.widths.base) sheet.widths.own.set(c, size)
        if (style && style < styleCount) sheet.colStyles.set(c, style)
      }
    } else if (name === 'sheetView') {
      if (attr(tag, 'showGridLines') === '0' || attr(tag, 'showGridLines') === 'false') sheet.gridlines = false
    } else if (name === 'pane' && /^frozen/.test(attr(tag, 'state') ?? '')) {
      sheet.frozen = { rows: Number(attr(tag, 'ySplit') ?? 0) | 0, cols: Number(attr(tag, 'xSplit') ?? 0) | 0 }
    } else if (name === 'mergeCell') {
      const range = parseRange(attr(tag, 'ref') ?? '')
      if (range) sheet.merges.push(range)
    }
  }
  sealSheet(sheet)
  return sheet
}

interface Shared {
  f: string
  r: number
  c: number
}

function readCells(xml: string, from: number, end: number, sheet: Sheet, strings: string[], styleCount: number, date1904: boolean): void {
  const cursor = new Cursor(xml, from, end)
  const shared = new Map<string, Shared>()
  const waiting: { cell: Cell; id: string; r: number; c: number }[] = []
  const closer = `</${/<((?:\w+:)?)sheetData/.exec(xml.slice(Math.max(0, from - 200), from))?.[1] ?? ''}c>`
  let r = -1
  let c = -1
  while (cursor.next()) {
    if (cursor.closing) continue
    if (cursor.name === 'row') {
      const { tag } = cursor
      r = Number(attr(tag, 'r') ?? r + 2) - 1
      if (!(r >= 0 && r < MAX_ROWS)) throw new FileError('corrupt')
      c = -1
      while (sheet.rows.length <= r) sheet.rows.push(undefined)
      const height = attr(tag, 'ht')
      if (isOn(attr(tag, 'hidden'))) sheet.heights.own.set(r, 0)
      else if (height !== null) sheet.heights.own.set(r, heightPixels(Number(height)))
      const style = Number(attr(tag, 's') ?? 0)
      if (style && style < styleCount) sheet.rowStyles.set(r, style)
      continue
    }
    if (cursor.name !== 'c') continue
    const { from: start, to: inside, empty } = cursor
    readHead(xml, start, inside)
    if (head.ref === '') c++
    else if (readPlace(head.ref)) {
      r = place.r
      c = place.c
    } else throw new FileError('corrupt')
    const cell: Cell = { v: null, s: head.style < styleCount ? head.style : 0 }
    if (!empty) {
      // Nothing inside a cell is called `c`, so the next closing tag of that name is this one's.
      let stop = xml.indexOf(closer, inside)
      if (stop < 0 || stop > end) stop = cursor.skip()
      else cursor.to = stop + closer.length
      const plain = xml.startsWith('<v>', inside) ? xml.indexOf('<', inside + 3) : -1
      if (plain > 0 && plain + 4 === stop) readText(xml.slice(inside + 3, plain), head.type, cell, strings, date1904)
      else {
        const inner = xml.slice(inside, stop)
        const { type } = head
        readValue(inner, type, cell, strings, date1904)
        if (type !== 'inlineStr') readFormula(inner, cell, r, c, sheet, shared, waiting)
        if (cell.array) {
          const cm = attr(xml.slice(start, inside), 'cm')
          if (cm) cell.cm = cm
        }
      }
    }
    putCell(sheet, r, c, cell)
  }
  for (const { cell, id, r, c } of waiting) {
    const master = shared.get(id)
    if (master) cell.f = copyFormula(master.f, r - master.r, c - master.c)
  }
}

function readValue(inner: string, type: string, cell: Cell, strings: string[], date1904: boolean): void {
  if (type === 'inlineStr') {
    const cursor = new Cursor(inner)
    let text = ''
    while (cursor.next()) {
      if (cursor.closing) continue
      if (cursor.name === 'rPh') cursor.skip()
      else if (cursor.name === 't') {
        const from = cursor.to
        text += decode(inner.slice(from, cursor.skip()))
      }
    }
    cell.v = text
    return
  }
  const match = /<(?:\w+:)?v(?:\s[^>]*)?>([^<]*)</.exec(inner)
  if (match) readText(match[1], type, cell, strings, date1904)
}

function readText(text: string, type: string, cell: Cell, strings: string[], date1904: boolean): void {
  if (type === 's') cell.v = strings[Number(text)] ?? ''
  else if (type === 'b') cell.v = isOn(text.trim())
  else if (type === 'e') cell.v = errorOf(text.trim())
  else if (type === 'str') cell.v = decode(text)
  else if (type === 'd') cell.v = parseDate(text.trim().replace(/\.\d+Z?$|Z$/, ''), date1904) ?? text
  else {
    const number = Number(text)
    cell.v = text.trim() === '' || Number.isNaN(number) ? null : number
  }
}

const FORMULA = /<(?:\w+:)?f(\s(?:[^>"']|"[^"]*"|'[^']*')*?)?(?:\/>|>([\s\S]*?)<\/(?:\w+:)?f>)/

function readFormula(inner: string, cell: Cell, r: number, c: number, sheet: Sheet, shared: Map<string, Shared>, waiting: { cell: Cell; id: string; r: number; c: number }[]): void {
  const match = FORMULA.exec(inner)
  if (!match) return
  const tag = match[1] ? `<f${match[1]}>` : ''
  const f = fromFile(textOf(match[2] ?? ''))
  const type = tag && attr(tag, 't')
  if (cell.v === null) cell.bare = true
  if (type === 'shared') {
    const id = attr(tag, 'si') ?? ''
    if (f) {
      cell.f = f
      if (!shared.has(id)) shared.set(id, { f, r, c })
    } else waiting.push({ cell, id, r, c })
    return
  }
  if (type === 'array' || type === 'dataTable') {
    const range = parseRange(attr(tag, 'ref') ?? '') ?? { r0: r, c0: c, r1: r, c1: c }
    if (type === 'array') {
      cell.f = f
      cell.array = range
    }
    sheet.locks.push({ range, why: type === 'array' ? 'an array formula' : 'a data table' })
    return
  }
  if (f) cell.f = f
  else delete cell.bare
}


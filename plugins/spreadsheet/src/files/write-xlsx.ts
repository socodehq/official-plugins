// Saves into the .xlsx or .xlsm that was opened. Only sheets with changes are written again, and in
// them only the changed cells: everything else, in the sheets and beside them, is copied as it was.
import { cellName, moveRange, moveSpan, parseRange, rangeName, type Change } from '../core/address.ts'
import { CellError, originOf, usedSize, type Book, type Cell, type Sheet } from '../core/model.ts'
import { Cursor, attr, elements, escapeAttr, escapeText, retag, rewrite, textOf, withAttr, type Element } from '../core/xml.ts'
import type { Zip } from '../core/zip.ts'
import { moveFormula, toFile } from '../formula/lex.ts'
import { relations, relationsPart, workbookPart } from './read-xlsx.ts'

export function writeXlsx(book: Book, zip: Zip): Uint8Array {
  const replaced = new Map<string, string>()
  const removed = new Set<string>()
  for (const sheet of book.sheets) {
    const before = zip.text(sheet.part)!
    const after = writeSheet(before, sheet, book.changes)
    if (after !== before) replaced.set(sheet.part, after)
  }
  const root = workbookPart(zip)!
  replaced.set(root, writeWorkbook(zip.text(root)!, book))
  // The order formulas were last calculated in; a wrong one makes Excel repair the file.
  const chain = relations(zip, root).find((one) => one.type === 'calcChain')
  const chainPart = chain && zip.find(chain.part)
  if (chain && chainPart) {
    removed.add(chainPart)
    const rels = zip.find(relationsPart(root))!
    replaced.set(rels, rewrite(zip.text(rels)!, 'Relationship', keep((element) => attr(element.tag, 'Id') !== chain.id)))
    const types = zip.find('[Content_Types].xml')
    if (types) {
      const same = (element: Element) => (attr(element.tag, 'PartName') ?? '').toLowerCase() === `/${chainPart}`.toLowerCase()
      replaced.set(types, rewrite(zip.text(types)!, 'Override', keep((element) => !same(element))))
    }
  }
  return zip.write(replaced, removed)
}

const keep = (test: (element: Element) => boolean) => (element: Element) =>
  test(element) ? (element.tag.endsWith('/>') ? element.tag : `${element.tag}${element.inner}</${/^<([^\s/>]+)/.exec(element.tag)![1]}>`) : null

const moved = (f: string, home: string, changes: Change[]) => changes.reduce((text, change) => moveFormula(text, home, change), f)

function writeWorkbook(xml: string, book: Book): string {
  if (book.changes.length) {
    const names = elements(xml, 'sheet').map(({ tag }) => attr(tag, 'name') ?? '')
    xml = rewrite(xml, 'definedName', (element) => {
      const before = textOf(element.inner)
      const after = moved(before, names[Number(attr(element.tag, 'localSheetId') ?? -1)] ?? '', book.changes)
      return after === before ? xml.slice(element.from, element.to) : retag(xml, element, element.tag, escapeText(after))
    })
  }
  // Excel calculates everything again when it opens the file.
  const calc = elements(xml, 'calcPr')[0]
  if (calc) return xml.slice(0, calc.from) + withAttr(calc.tag, 'fullCalcOnLoad', '1') + xml.slice(calc.from + calc.tag.length)
  const before = ['definedNames', 'externalReferences', 'functionGroups', 'sheets'].map((name) => elements(xml, name)[0]).find(Boolean)!
  const prefix = /^<([\w.-]+:)?/.exec(before.tag)![1] ?? ''
  return `${xml.slice(0, before.to)}<${prefix}calcPr fullCalcOnLoad="1"/>${xml.slice(before.to)}`
}

// --- One sheet ----------------------------------------------------------------------------------------

function writeSheet(xml: string, sheet: Sheet, changes: Change[]): string {
  const own = changes.filter((change) => change.sheet === sheet.name)
  const edited = own.length > 0 || sheet.rows.some((row) => row?.some((cell) => cell?.changed))
  const cursor = new Cursor(xml)
  while (cursor.next()) if (cursor.name === 'sheetData' && !cursor.closing) break
  const { from, to, tag } = cursor
  const inner = cursor.skip()
  const end = cursor.to
  const p = /^<([\w.-]+:)?/.exec(tag)![1] ?? ''
  let head = xml.slice(0, from)
  let tail = xml.slice(end)
  if (changes.length) {
    head = moveParts(head, sheet, own, changes)
    tail = moveParts(tail, sheet, own, changes)
  }
  if (own.length) {
    if (own.some((change) => change.axis === 'col')) head = moveCols(head, sheet)
    tail = writeMerges(tail, sheet, p)
  }
  if (!edited) return head + xml.slice(from, end) + tail
  const { rows, cols } = usedSize(sheet)
  const used = rangeName({ r0: 0, c0: 0, r1: Math.max(0, rows - 1), c1: Math.max(0, cols - 1) })
  head = rewrite(head, 'dimension', (element) => retag(head, element, withAttr(element.tag, 'ref', used)))
  const open = tag.endsWith('/>') ? `${tag.slice(0, -2)}>` : tag
  return `${head}${open}${writeRows(xml, to, tag.endsWith('/>') ? to : inner, sheet, p, own)}</${p}sheetData>${tail}`
}

/** Cells whose text comes from us: edited ones, and formulas that came without a result and have one now. */
const ours = (cell: Cell) => cell.changed || (cell.bare && cell.v !== null && !cell.stale)

interface Piece {
  tag: string
  from: number
  /** Where what is inside begins and ends. */
  inner: number
  innerEnd: number
  to: number
}

function pieces(xml: string, from: number, end: number, name: string, axis: 'row' | 'col'): Map<number, Piece> {
  const found = new Map<number, Piece>()
  const cursor = new Cursor(xml, from, end)
  let index = -1
  while (cursor.next()) {
    if (cursor.closing || cursor.name !== name) continue
    const { tag } = cursor
    const start = cursor.from
    const inner = cursor.to
    const ref = attr(tag, 'r')
    index = ref === null ? index + 1 : axis === 'row' ? Number(ref) - 1 : (parseRange(ref)?.c0 ?? index + 1)
    const innerEnd = cursor.skip()
    found.set(index, { tag, from: start, inner, innerEnd, to: cursor.to })
  }
  return found
}

function writeRows(xml: string, from: number, end: number, sheet: Sheet, p: string, own: Change[]): string {
  const source = pieces(xml, from, end, 'row', 'row')
  const colsMoved = own.some((change) => change.axis === 'col')
  // Cells of a shared formula lean on its first cell; written apart, each one stands alone.
  const shared = /\st\s*=\s*["']shared["']/.test(xml.slice(from, end))
  const out: string[] = []
  for (let r = 0; r < sheet.rows.length; r++) {
    const row = sheet.rows[r]
    const origin = originOf(sheet.rowFrom, sheet.fileRows, r)
    const piece = origin < 0 ? undefined : source.get(origin)
    const raw = piece ? xml.slice(piece.from, piece.to) : ''
    const same = piece && !colsMoved && !row?.some((cell) => cell && ours(cell)) && !(shared && raw.includes('shared'))
    if (same && (origin === r || !row)) {
      out.push(origin === r ? raw : withAttr(piece.tag, 'r', String(r + 1)) + raw.slice(piece.tag.length))
      continue
    }
    const cells = piece ? pieces(xml, piece.inner, piece.innerEnd, 'c', 'col') : new Map<number, Piece>()
    const written: string[] = []
    row?.forEach((cell, c) => {
      if (!cell) return
      const at = originOf(sheet.colFrom, sheet.fileCols, c)
      const was = at < 0 ? undefined : cells.get(at)
      const text = was ? xml.slice(was.from, was.to) : ''
      if (was && !ours(cell) && !(shared && /\st\s*=\s*["']shared["']/.test(text))) {
        written.push(origin === r && at === c ? text : withAttr(was.tag, 'r', cellName(r, c)) + text.slice(was.tag.length))
      } else written.push(writeCell(cell, r, c, p))
    })
    if (!piece && !written.some(Boolean)) continue
    let tag = piece ? withAttr(withAttr(piece.tag, 'r', String(r + 1)), 'spans', null) : `<${p}row r="${r + 1}">`
    if (tag.endsWith('/>')) tag = `${tag.slice(0, -2)}>`
    out.push(`${tag}${written.join('')}</${p}row>`)
  }
  return out.join('')
}

/** Text as cells store it: `_x0041_` would be read as a letter, so its underscore is written so. */
const encode = (text: string) =>
  escapeText(
    text
      .replace(/_(?=x[0-9A-Fa-f]{4}_)/g, '_x005F_')
      .replace(/[\u0000-\u0008\u000b\u000c\u000e-\u001f\r]/g, (c) => `_x${c.charCodeAt(0).toString(16).toUpperCase().padStart(4, '0')}_`)
  )

function writeCell(cell: Cell, r: number, c: number, p: string): string {
  const { v } = cell
  let tag = `<${p}c r="${cellName(r, c)}"`
  if (cell.s) tag += ` s="${cell.s}"`
  if (v === null && cell.f === undefined) return cell.s ? `${tag}/>` : ''
  let formula = ''
  if (cell.f !== undefined) {
    const array = cell.array ? ` t="array" ref="${rangeName(cell.array)}"` : ''
    formula = `<${p}f${array}>${escapeText(toFile(cell.f))}</${p}f>`
    if (cell.cm) tag += ` cm="${escapeAttr(cell.cm)}"`
    // A result that may be wrong is left out: the next app calculates it instead of showing it.
    if (cell.stale || v === null) return `${tag}>${formula}</${p}c>`
  }
  const value = (type: string, text: string) => `${tag}${type}>${formula}<${p}v>${text}</${p}v></${p}c>`
  if (typeof v === 'number') return value('', String(v))
  if (typeof v === 'boolean') return value(' t="b"', v ? '1' : '0')
  if (v instanceof CellError) return value(' t="e"', escapeText(v.code))
  if (formula) return value(' t="str"', encode(v!))
  return `${tag} t="inlineStr"><${p}is><${p}t xml:space="preserve">${encode(v!)}</${p}t></${p}is></${p}c>`
}

function writeMerges(tail: string, sheet: Sheet, p: string): string {
  const list = sheet.merges.map((merge) => `<${p}mergeCell ref="${rangeName(merge)}"/>`).join('')
  return rewrite(tail, 'mergeCells', () => (list ? `<${p}mergeCells count="${sheet.merges.length}">${list}</${p}mergeCells>` : null))
}

/** The column list after columns moved: new ones look like the column on their left. */
function moveCols(head: string, sheet: Sheet): string {
  return rewrite(head, 'cols', (cols) => {
    const spans = elements(cols.inner, 'col').map(({ tag }) => ({ tag, min: Number(attr(tag, 'min')) - 1, max: Number(attr(tag, 'max')) - 1 }))
    const runs: { tag: string; from: number; to: number }[] = []
    const add = (tag: string | undefined, from: number, to: number) => {
      const last = runs[runs.length - 1]
      if (!tag || to < from) return
      if (last && last.tag === tag && last.to === from - 1) last.to = to
      else runs.push({ tag, from, to })
    }
    let left: string | undefined
    sheet.colFrom.forEach((origin, c) => {
      if (origin >= 0) left = spans.find((span) => origin >= span.min && origin <= span.max)?.tag
      add(left, c, c)
    })
    const shift = sheet.colFrom.length - sheet.fileCols
    for (const span of spans) add(span.tag, Math.max(span.min, sheet.fileCols) + shift, Math.min(span.max + (span.max === 16383 ? 0 : shift), 16383))
    if (!runs.length) return null
    const inner = runs.map((run) => withAttr(withAttr(run.tag, 'min', String(run.from + 1)), 'max', String(run.to + 1)))
    return cols.tag + inner.join('') + cols.tag.replace(/^<([^\s>]+).*$/s, '</$1>')
  })
}

export function moveSqref(sqref: string, changes: Change[]): string {
  const parts: string[] = []
  for (const text of sqref.split(/\s+/)) {
    let range = parseRange(text)
    if (!range) {
      if (text) parts.push(text)
      continue
    }
    for (const change of changes) range = range && moveRange(range, change)
    if (range) parts.push(/^\$?[A-Z]+:/i.test(text) || /^\$?\d+:/.test(text) ? keepShape(text, range) : rangeName(range))
  }
  return parts.join(' ')
}

const keepShape = (text: string, range: { r0: number; c0: number; r1: number; c1: number }) =>
  /\d/.test(text) ? `${range.r0 + 1}:${range.r1 + 1}` : rangeName({ ...range, r0: 0, r1: 1 }).replace(/\d+/g, '')

/** Everything around the cells that points at cells. */
function moveParts(xml: string, sheet: Sheet, own: Change[], all: Change[]): string {
  for (const name of ['formula', 'formula1', 'formula2', 'f']) {
    xml = rewrite(xml, name, (element) => {
      const before = textOf(element.inner)
      const after = moved(before, sheet.name, all)
      return after === before ? xml.slice(element.from, element.to) : retag(xml, element, element.tag, escapeText(after))
    })
  }
  if (!own.length) return xml
  const byAttribute: [string, string][] = [
    ['conditionalFormatting', 'sqref'], ['dataValidation', 'sqref'], ['ignoredError', 'sqref'],
    ['hyperlink', 'ref'], ['autoFilter', 'ref']
  ]
  for (const [name, attribute] of byAttribute) {
    xml = rewrite(xml, name, (element) => {
      const before = attr(element.tag, attribute)
      if (before === null) return xml.slice(element.from, element.to)
      const after = moveSqref(before, own)
      return after ? retag(xml, element, withAttr(element.tag, attribute, after)) : null
    })
  }
  for (const [name, child] of [['dataValidations', 'dataValidation'], ['hyperlinks', 'hyperlink'], ['ignoredErrors', 'ignoredError']]) {
    xml = rewrite(xml, name, (element) => {
      const count = elements(element.inner, child).length
      if (!count) return null
      return retag(xml, element, attr(element.tag, 'count') === null ? element.tag : withAttr(element.tag, 'count', String(count)))
    })
  }
  xml = rewrite(xml, 'selection', (element) => {
    let tag = element.tag
    for (const name of ['activeCell', 'sqref']) if (attr(tag, name) !== null) tag = withAttr(tag, name, moveSqref(attr(tag, name)!, own).split(' ')[0] || 'A1')
    return retag(xml, element, withAttr(tag, 'activeCellId', null))
  })
  for (const [name, axis] of [['rowBreaks', 'row'], ['colBreaks', 'col']] as const) {
    xml = rewrite(xml, name, (element) => {
      const list = rewrite(element.inner, 'brk', (one) => {
        const { tag } = one
        let at: number | undefined = Number(attr(tag, 'id'))
        for (const change of own) if (change.axis === axis && at !== undefined) at = moveSpan(at, at, change)?.[0]
        return at === undefined ? null : retag(element.inner, one, withAttr(tag, 'id', String(at)))
      })
      const count = String(elements(list, 'brk').length)
      return count === '0' ? null : retag(xml, element, withAttr(withAttr(element.tag, 'count', count), 'manualBreakCount', count), list)
    })
  }
  return xml
}

// --- What stops row and column changes ---------------------------------------------------------------------

const MOVABLE = new Set(
  ('sheetPr dimension sheetViews sheetFormatPr cols sheetData sheetCalcPr sheetProtection autoFilter mergeCells phoneticPr ' +
    'conditionalFormatting dataValidations hyperlinks printOptions pageMargins pageSetup headerFooter rowBreaks colBreaks ignoredErrors picture').split(' ')
)
const REASONS: Record<string, string> = {
  drawing: 'pictures, charts or shapes', legacyDrawing: 'comments', legacyDrawingHF: 'pictures in its header', tableParts: 'tables',
  extLst: 'newer kinds of formatting', oleObjects: 'embedded objects', controls: 'form controls', protectedRanges: 'protected ranges',
  scenarios: 'scenarios', customSheetViews: 'custom views', sortState: 'a saved sort', dataConsolidate: 'a consolidation'
}

/** Why rows and columns of a sheet cannot move, as "this sheet has …", or null when they can. */
export function xlsxObstacle(book: Book, zip: Zip, sheet: Sheet): string | null {
  const cursor = new Cursor(zip.text(sheet.part)!)
  cursor.next()
  while (cursor.next()) {
    if (cursor.closing) break
    if (!MOVABLE.has(cursor.name)) return `this sheet has ${REASONS[cursor.name] ?? cursor.name}`
    cursor.skip()
  }
  if (sheet.locks.some((lock) => lock.why === 'a data table')) return 'this sheet has a data table'
  for (const link of relations(zip, sheet.part)) {
    if (!['hyperlink', 'printerSettings', 'image'].includes(link.type)) return `this sheet has ${REASONS[link.type] ?? `a linked ${link.type}`}`
  }
  // Charts, pivot tables, table formulas and sparklines elsewhere may read this sheet.
  const plain = escapeText(sheet.name)
  const spellings = [`${plain}!`, `'${escapeText(sheet.name.replace(/'/g, "''"))}'!`, `sheet="${escapeAttr(sheet.name)}"`]
  for (const name of zip.parts.keys()) {
    if (!/^xl\/(?:charts|chartsheets|pivotCache|pivotTables|tables|queryTables|drawings|slicers|timelines|model)\/[^_].*\.xml$/i.test(name)) continue
    if (/pivotCacheRecords/i.test(name)) continue
    const text = zip.text(name)!
    if (spellings.some((spelling) => text.includes(spelling))) return 'a chart, table or pivot table reads this sheet'
  }
  for (const other of book.sheets) {
    if (other === sheet) continue
    const text = zip.text(other.part)!
    const at = text.lastIndexOf('<extLst')
    if (at >= 0 && spellings.some((spelling) => text.includes(spelling, at))) return `the formatting of "${other.name}" reads this sheet`
  }
  return null
}

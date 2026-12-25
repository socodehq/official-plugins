// .xls and .xlsb, through SheetJS and only to look at: nothing here could write them back whole.
import { read, type WorkSheet } from 'xlsx'
import { CellError, errorOf, newSheet, putCell, sealSheet, type Book, type Cell, type Style } from '../core/model.ts'
import { FileError } from '../core/zip.ts'

const ERRORS: Record<number, string> = { 0: '#NULL!', 7: '#DIV/0!', 15: '#VALUE!', 23: '#REF!', 29: '#NAME?', 36: '#NUM!', 42: '#N/A', 43: '#GETTING_DATA' }

export function readLegacy(bytes: Uint8Array, format: 'xls' | 'xlsb'): Book {
  let source
  try {
    source = read(bytes, { type: 'array', dense: true, cellNF: true, cellText: true, cellFormula: true, cellHTML: false, cellStyles: true })
  } catch (error) {
    throw new FileError(/password|encrypt/i.test(String(error)) ? 'encrypted' : 'corrupt')
  }
  const styles: Style[] = [{ format: 'General' }]
  const byFormat = new Map([['General', 0]])
  const sheets = source.SheetNames.map((name, index) => {
    const from = source.Sheets[name] as WorkSheet & { '!data'?: Record<string, unknown>[][] }
    const sheet = newSheet(name)
    sheet.hidden = Boolean(source.Workbook?.Sheets?.[index]?.Hidden)
    from['!data']?.forEach((row, r) =>
      row?.forEach((raw, c) => {
        if (!raw || raw.t === 'z') return
        const cell: Cell = { v: null, s: 0 }
        cell.v = raw.t === 'e' ? errorOf(ERRORS[raw.v as number] ?? '#VALUE!') : ((raw.v ?? null) as Cell['v'])
        if (typeof raw.w === 'string' && !(cell.v instanceof CellError)) cell.text = raw.w
        if (typeof raw.f === 'string' && raw.f) cell.f = raw.f
        const code = typeof raw.z === 'string' ? raw.z : 'General'
        if (!byFormat.has(code)) byFormat.set(code, styles.push({ format: code }) - 1)
        cell.s = byFormat.get(code)!
        putCell(sheet, r, c, cell)
      })
    )
    from['!merges']?.forEach(({ s, e }) => sheet.merges.push({ r0: s.r, c0: s.c, r1: e.r, c1: e.c }))
    from['!cols']?.forEach((col, c) => {
      if (col?.hidden) sheet.widths.own.set(c, 0)
      else if (col?.wpx) sheet.widths.own.set(c, Math.round(col.wpx))
    })
    from['!rows']?.forEach((row, r) => {
      if (row?.hidden) sheet.heights.own.set(r, 0)
      else if (row?.hpt) sheet.heights.own.set(r, Math.round((row.hpt * 4) / 3))
    })
    sealSheet(sheet)
    return sheet
  })
  if (!sheets.length) throw new FileError('corrupt')
  const date1904 = Boolean(source.Workbook?.WBProps?.date1904)
  return { format, sheets, active: Math.max(0, sheets.findIndex((sheet) => !sheet.hidden)), styles, names: [], date1904, changes: [] }
}

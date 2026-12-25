// Values as people read and type them. SheetJS's SSF does Excel's number formats.
import { SSF } from 'xlsx'
import { CellError, type Cell, type Scalar, type Style } from './model.ts'

const DATE = /[ymdhs]/i

/** A format without its literals, colours and conditions: what is left says what it formats. */
const bare = (format: string): string => format.replace(/"[^"]*"|\\.|_.|\*.|\[(?!h+\]|m+\]|s+\])[^\]]*\]/gi, '')

const kinds = new Map<string, 'general' | 'text' | 'date' | 'time' | 'percent' | 'number'>()

export function formatKind(format: string) {
  let kind = kinds.get(format)
  if (kind) return kind
  const first = bare(format.split(';')[0])
  if (/^general$/i.test(first)) kind = 'general'
  else if (first === '@') kind = 'text'
  else if (DATE.test(first.replace(/general/gi, ''))) kind = /[yd]/i.test(first) ? 'date' : 'time'
  else kind = first.includes('%') ? 'percent' : 'number'
  kinds.set(format, kind)
  return kind
}

export function formatNumber(value: number, format: string, date1904: boolean): string {
  const kind = formatKind(format)
  // Excel cannot show dates before its calendar starts.
  if ((kind === 'date' || kind === 'time') && value < 0 && !date1904) return '#######'
  try {
    return SSF.format(format, value, { date1904 })
  } catch {
    return String(value)
  }
}

export function displayText(cell: Cell | undefined, style: Style, date1904: boolean): string {
  if (!cell || cell.v === null) return ''
  if (cell.text !== undefined) return cell.text
  const { v } = cell
  if (v instanceof CellError) return v.code
  if (typeof v === 'boolean') return v ? 'TRUE' : 'FALSE'
  if (typeof v === 'number') return formatNumber(v, style.format, date1904)
  if (style.format.includes('@') && style.format !== '@') {
    try {
      return SSF.format(style.format, v)
    } catch {
      return v
    }
  }
  return v
}

const COLORS: Record<string, string> = {
  black: '#000000', blue: '#0000ff', cyan: '#00ffff', green: '#00ff00',
  magenta: '#ff00ff', red: '#ff0000', white: '#ffffff', yellow: '#ffff00'
}

/** The colour a format gives a number, as `[Red]` for negatives. */
export function formatColor(format: string, value: Scalar): string | undefined {
  if (typeof value !== 'number' || !format.includes('[')) return undefined
  const sections = format.match(/(?:"[^"]*"|\\.|[^;"\\])+/g) ?? []
  const section = sections[value < 0 ? 1 : value === 0 ? 2 : 0] ?? sections[0] ?? ''
  const name = /\[(black|blue|cyan|green|magenta|red|white|yellow)\]/i.exec(section)
  return name ? COLORS[name[1].toLowerCase()] : undefined
}

const DAY = 86_400_000

/** Excel's day number for a date; its calendar has a 29 February 1900 that never was. */
export function toSerial(y: number, m: number, d: number, date1904: boolean): number {
  const time = new Date(0)
  time.setUTCFullYear(y, m, d)
  const days = Math.floor(time.getTime() / DAY)
  if (date1904) return days + 24107
  const serial = days + 25569
  return serial < 61 ? serial - 1 : serial
}

export interface DateParts {
  y: number
  m: number
  d: number
  H: number
  M: number
  S: number
  weekday: number
}

export function fromSerial(value: number, date1904: boolean): DateParts | null {
  if (value < 0 || value > 2_958_465.999_999) return null
  const date = SSF.parse_date_code(value, { date1904 })
  return date ? { y: date.y, m: date.m, d: date.d, H: date.H, M: date.M, S: date.S, weekday: date.q } : null
}

const two = (n: number) => String(n).padStart(2, '0')

export function isoDate(value: number, date1904: boolean): string | null {
  const p = fromSerial(value, date1904)
  if (!p) return null
  const time = `${two(p.H)}:${two(p.M)}:${two(p.S)}`
  const day = `${String(p.y).padStart(4, '0')}-${two(p.m)}-${two(p.d)}`
  return value % 1 === 0 ? day : `${day} ${time}`
}

/** `2026-01-31`, `1/31/2026` or `31.1.2026`, with or without a time; a time alone is a part of a day. */
export function parseDate(text: string, date1904: boolean): number | null {
  const match = /^(?:(\d{4})-(\d{1,2})-(\d{1,2})|(\d{1,2})\/(\d{1,2})\/(\d{4})|(\d{1,2})\.(\d{1,2})\.(\d{4}))?(?:(?:^|[ T]+)(\d{1,2}):(\d{2})(?::(\d{2}(?:\.\d+)?))?)?Z?$/.exec(text)
  if (!match || !text) return null
  let day = 0
  const [y, m, d] = match[1] ? [match[1], match[2], match[3]] : match[4] ? [match[6], match[4], match[5]] : [match[9], match[8], match[7]]
  if (y) {
    if (Number(m) < 1 || Number(m) > 12 || Number(d) < 1 || Number(d) > new Date(Date.UTC(Number(y), Number(m), 0)).getUTCDate()) return null
    day = toSerial(Number(y), Number(m) - 1, Number(d), date1904)
    if (day < 0) return null
  }
  if (match[10] === undefined) return y ? day : null
  if (Number(match[11]) > 59 || Number(match[12] ?? 0) >= 60 || (y && Number(match[10]) > 23)) return null
  return day + (Number(match[10]) * 3600 + Number(match[11]) * 60 + Number(match[12] ?? 0)) / 86400
}

const NUMBER = /^([+-]?)\s*([$€£¥₺₹]?)\s*([+-]?)((?:\d{1,3}(?:,\d{3})+|\d+)?(?:\.\d*)?)(?:[eE]([+-]?\d{1,3}))?\s*(%?)$/

/** What typed text means in a cell with this format. Formulas are not for here. */
export function parseInput(text: string, format: string, date1904: boolean): Scalar {
  if (text === '') return null
  if (text.startsWith("'")) return text.slice(1)
  const kind = formatKind(format)
  if (kind === 'text') return text
  const trimmed = text.trim()
  if (/^true$/i.test(trimmed)) return true
  if (/^false$/i.test(trimmed)) return false
  const match = NUMBER.exec(trimmed)
  if (match && /\d/.test(match[4]) && !(match[1] && match[3])) {
    let value = Number(match[4].replace(/,/g, '') + (match[5] ? `e${match[5]}` : ''))
    if (match[1] === '-' || match[3] === '-') value = -value
    // In a percent cell a plain 12 is 12 %, as in Excel.
    if (match[6] || (kind === 'percent' && !match[5])) value = Number((value / 100).toPrecision(15))
    if (Number.isFinite(value)) return value
  }
  if (kind === 'date' || kind === 'time') {
    const date = parseDate(trimmed, date1904)
    if (date !== null) return date
  }
  return text
}

/** What the cell editor opens with: typed back unchanged, it gives the same cell. */
export function editText(cell: Cell | undefined, style: Style, date1904: boolean): string {
  if (!cell) return ''
  if (cell.f !== undefined) return `=${cell.f}`
  const { v } = cell
  if (v === null) return ''
  if (v instanceof CellError) return v.code
  if (typeof v === 'boolean') return v ? 'TRUE' : 'FALSE'
  if (typeof v === 'number') {
    const kind = formatKind(style.format)
    if (kind === 'percent') return `${Number((v * 100).toPrecision(15))}%`
    if (kind === 'date' || kind === 'time') {
      const text = kind === 'time' && v >= 0 && v < 1 ? isoDate(v + 1, date1904)?.slice(11) || '00:00:00' : isoDate(v, date1904)
      const back = text && parseDate(text, date1904)
      if (typeof back === 'number' && Math.abs(back - v) < 1e-9) return text!
    }
    return String(v)
  }
  const plain = !v.startsWith("'") && !v.startsWith('=') && parseInput(v, style.format, date1904) === v
  return plain ? v : `'${v}`
}

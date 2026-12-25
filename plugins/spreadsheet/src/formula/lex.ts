// Formulas as tokens that remember their place in the text, so moving references changes only the
// references. The same tokens feed the parser and the OpenDocument spelling.
import { MAX_COLS, MAX_ROWS, colIndex, colName, moveSpan, type Change } from '../core/address.ts'

export interface Corner {
  r: number
  c: number
  /** `$` before the row or the column. */
  fixedRow: boolean
  fixedCol: boolean
}

export interface Token {
  kind: 'num' | 'str' | 'err' | 'op' | 'open' | 'close' | 'comma' | 'brace' | 'semi' | 'space' | 'ref' | 'name' | 'func' | 'other'
  text: string
  ref?: Ref
}

export interface Ref {
  /** The sheet as written, unquoted; null for the formula's own sheet. */
  sheet: string | null
  /** Another workbook, or a span of sheets: never moved or calculated. */
  foreign: boolean
  shape: 'cell' | 'range' | 'cols' | 'rows'
  a: Corner
  b: Corner
}

const WORD = 'A-Za-z0-9_.\\\\\\u0080-\\uffff'
const SPACE = /[ \t\r\n]+/y
const STRING = /"(?:[^"]|"")*"/y
const ERROR = /#(?:NULL!|DIV\/0!|VALUE!|REF!|NAME\?|NUM!|N\/A|SPILL!|CALC!|GETTING_DATA)/iy
const SHEET = new RegExp(`(?:'((?:[^']|'')+)'|((?:\\[[^\\]]*\\])?[${WORD}]+(?::[${WORD}]+)?))!`, 'y')
const CELL = /(\$?)([A-Za-z]{1,3})(\$?)([1-9]\d{0,6})(?![\w.\\\u0080-\uffff(!])/y
const COLS = /(\$?)([A-Za-z]{1,3}):(\$?)([A-Za-z]{1,3})(?![\w.\\\u0080-\uffff(!])/y
const ROWS = /(\$?)([1-9]\d{0,6}):(\$?)([1-9]\d{0,6})(?![\w.])/y
const NUMBER = /(?:\d+\.?\d*|\.\d+)(?:[eE][+-]?\d+)?/y
const NAME = new RegExp(`[A-Za-z_\\\\\\u0080-\\uffff][${WORD}?]*`, 'y')
const OPERATOR = /<>|<=|>=|[-+*/^&=<>%:@#]/y

const at = (pattern: RegExp, text: string, index: number): RegExpExecArray | null => {
  pattern.lastIndex = index
  return pattern.exec(text)
}

function corner(match: RegExpExecArray): Corner | null {
  const c = colIndex(match[2])
  const r = Number(match[4]) - 1
  return c < MAX_COLS && r < MAX_ROWS ? { r, c, fixedCol: match[1] === '$', fixedRow: match[3] === '$' } : null
}

function reference(text: string, index: number): { end: number; ref: Omit<Ref, 'sheet' | 'foreign'> } | null {
  const first = at(CELL, text, index)
  if (first) {
    const a = corner(first)
    if (!a) return null
    let end = index + first[0].length
    if (text[end] === ':') {
      const second = at(CELL, text, end + 1)
      const b = second && corner(second)
      if (b) return { end: end + 1 + second[0].length, ref: { shape: 'range', a, b } }
    }
    return { end, ref: { shape: 'cell', a, b: a } }
  }
  const cols = at(COLS, text, index)
  if (cols) {
    const [c0, c1] = [colIndex(cols[2]), colIndex(cols[4])]
    if (c0 >= MAX_COLS || c1 >= MAX_COLS) return null
    const make = (c: number, fixed: string, r: number) => ({ r, c, fixedCol: fixed === '$', fixedRow: true })
    return { end: index + cols[0].length, ref: { shape: 'cols', a: make(c0, cols[1], 0), b: make(c1, cols[3], MAX_ROWS - 1) } }
  }
  const rows = at(ROWS, text, index)
  if (rows) {
    const [r0, r1] = [Number(rows[2]) - 1, Number(rows[4]) - 1]
    if (r0 >= MAX_ROWS || r1 >= MAX_ROWS) return null
    const make = (r: number, fixed: string, c: number) => ({ r, c, fixedCol: true, fixedRow: fixed === '$' })
    return { end: index + rows[0].length, ref: { shape: 'rows', a: make(r0, rows[1], 0), b: make(r1, rows[3], MAX_COLS - 1) } }
  }
  return null
}

export function lex(f: string): Token[] {
  const tokens: Token[] = []
  let i = 0
  const push = (kind: Token['kind'], length: number, ref?: Ref) => {
    tokens.push({ kind, text: f.slice(i, i + length), ref })
    i += length
  }
  while (i < f.length) {
    let match = at(SPACE, f, i)
    if (match) {
      push('space', match[0].length)
      continue
    }
    if ((match = at(STRING, f, i))) {
      push('str', match[0].length)
      continue
    }
    if ((match = at(ERROR, f, i))) {
      push('err', match[0].length)
      continue
    }
    if ((match = at(SHEET, f, i))) {
      const sheet = match[1] !== undefined ? match[1].replace(/''/g, "'") : match[2]
      const start = i + match[0].length
      const found = reference(f, start)
      if (found) {
        const foreign = /[[\]:]/.test(sheet)
        push('ref', found.end - i, { sheet, foreign, ...found.ref })
        continue
      }
      if ((match = at(ERROR, f, start))) {
        push('err', start + match[0].length - i)
        continue
      }
      const name = at(NAME, f, start)
      push('other', start - i + (name ? name[0].length : 0))
      continue
    }
    const found = reference(f, i)
    if (found) {
      push('ref', found.end - i, { sheet: null, foreign: false, ...found.ref })
      continue
    }
    if ((match = at(NUMBER, f, i))) {
      push('num', match[0].length)
      continue
    }
    const name = at(NAME, f, i)
    if (name || f[i] === '[') {
      let end = i + (name ? name[0].length : 0)
      if (f[end] === '(') {
        push('func', end - i)
        continue
      }
      if (f[end] !== '[') {
        push('name', end - i)
        continue
      }
      // Table[[#Headers],[Name]]: brackets nest, and ' escapes the next character.
      let depth = 0
      for (; end < f.length; end++) {
        if (f[end] === "'") end++
        else if (f[end] === '[') depth++
        else if (f[end] === ']' && --depth === 0) break
      }
      push('other', Math.min(end + 1, f.length) - i)
      continue
    }
    const c = f[i]
    if (c === '(') push('open', 1)
    else if (c === ')') push('close', 1)
    else if (c === ',') push('comma', 1)
    else if (c === ';') push('semi', 1)
    else if (c === '{' || c === '}') push('brace', 1)
    else if ((match = at(OPERATOR, f, i))) push('op', match[0].length)
    else push('other', 1)
  }
  return tokens
}

const quoteSheet = (sheet: string): string => `'${sheet.replace(/'/g, "''")}'`

function cornerText(corner: Corner, shape: Ref['shape']): string {
  const col = (corner.fixedCol ? '$' : '') + colName(corner.c)
  const row = (corner.fixedRow ? '$' : '') + (corner.r + 1)
  return shape === 'cols' ? col : shape === 'rows' ? row : col + row
}

export const refText = (ref: Ref): string =>
  ref.shape === 'cell' ? cornerText(ref.a, 'cell') : `${cornerText(ref.a, ref.shape)}:${cornerText(ref.b, ref.shape)}`

/** The part of a reference's text that names its sheet, `!` included. */
const sheetPrefix = (token: Token): string => (token.ref!.sheet === null ? '' : token.text.slice(0, token.text.lastIndexOf('!') + 1))

const mapRefs = (f: string, change: (ref: Ref) => Ref | null | undefined): string => {
  let touched = false
  const out = lex(f).map((token) => {
    if (!token.ref || token.ref.foreign) return token.text
    const next = change(token.ref)
    if (next === undefined) return token.text
    touched = true
    return sheetPrefix(token) + (next ? refText(next) : '#REF!')
  })
  return touched ? out.join('') : f
}

/** The formula after rows or columns were put in or taken out; `home` is the formula's sheet. */
export function moveFormula(f: string, home: string, change: Change): string {
  const target = change.sheet.toUpperCase()
  return mapRefs(f, (ref) => {
    if ((ref.sheet ?? home).toUpperCase() !== target) return undefined
    if (ref.shape === (change.axis === 'row' ? 'cols' : 'rows')) return undefined
    const key = change.axis === 'row' ? 'r' : 'c'
    const low = Math.min(ref.a[key], ref.b[key])
    const high = Math.max(ref.a[key], ref.b[key])
    const span = moveSpan(low, high, change)
    if (!span) return null
    if (span[0] === low && span[1] === high) return undefined
    const swapped = ref.a[key] > ref.b[key]
    return { ...ref, a: { ...ref.a, [key]: span[swapped ? 1 : 0] }, b: { ...ref.b, [key]: span[swapped ? 0 : 1] } }
  })
}

/** The formula as if copied `dr` rows down and `dc` columns right: relative references follow. */
export function copyFormula(f: string, dr: number, dc: number): string {
  if (dr === 0 && dc === 0) return f
  const move = (corner: Corner): Corner => ({
    ...corner,
    r: corner.fixedRow ? corner.r : corner.r + dr,
    c: corner.fixedCol ? corner.c : corner.c + dc
  })
  const inside = ({ r, c }: Corner) => r >= 0 && c >= 0 && r < MAX_ROWS && c < MAX_COLS
  return mapRefs(f, (ref) => {
    const a = move(ref.a)
    const b = move(ref.b)
    return inside(a) && inside(b) ? { ...ref, a, b } : null
  })
}

// Functions newer than the file format: files spell them with a prefix, people never see it.
const NEWER = new Set(
  ('ACOT ARABIC BASE BITAND BITOR BITXOR CEILING.MATH COMBINA CONCAT COT CSC DAYS DECIMAL FLOOR.MATH FORECAST.LINEAR FORMULATEXT ' +
    'IFNA IFS ISFORMULA ISOWEEKNUM MAXIFS MINIFS MODE.MULT MODE.SNGL NUMBERVALUE PDURATION PERCENTILE.EXC PERCENTILE.INC ' +
    'PERCENTRANK.EXC PERCENTRANK.INC QUARTILE.EXC QUARTILE.INC RANK.AVG RANK.EQ RRI SEC SHEET SHEETS STDEV.P STDEV.S SWITCH ' +
    'TEXTJOIN UNICHAR UNICODE VAR.P VAR.S XLOOKUP XMATCH XOR SEQUENCE UNIQUE SORTBY RANDARRAY LET LAMBDA TEXTSPLIT TEXTBEFORE ' +
    'TEXTAFTER VSTACK HSTACK TOCOL TOROW TAKE DROP CHOOSECOLS CHOOSEROWS EXPAND WRAPROWS WRAPCOLS').split(' ')
)

export function fromFile(f: string): string {
  // LET and LAMBDA mark their parameters too; such a formula is kept as the file spells it.
  if (!f.includes('_xl') || f.includes('_xlpm.')) return f
  return lex(f)
    .map((token) => (token.kind === 'func' ? token.text.replace(/^_xlfn\.(_xlws\.)?/i, '') : token.text))
    .join('')
}

export function toFile(f: string): string {
  if (f.includes('_xlpm.')) return f
  return lex(f)
    .map((token) => {
      if (token.kind !== 'func') return token.text
      const name = token.text.toUpperCase()
      if (name === 'FILTER' || name === 'SORT') return `_xlfn._xlws.${name}`
      return NEWER.has(name) ? `_xlfn.${name}` : token.text
    })
    .join('')
}

/** OpenDocument's spelling: `[.A1]`, `[$Sheet.A1:.B2]`, `;` between arguments. */
export function toOdf(f: string): string {
  let braces = 0
  const body = lex(f).map((token) => {
    if (token.text === '{') braces++
    if (token.text === '}') braces--
    if (token.kind === 'comma') return ';'
    if (token.kind === 'semi' && braces) return '|'
    if (!token.ref || token.ref.foreign) return token.text
    const { ref } = token
    const sheet = ref.sheet === null ? '' : `$${/^[A-Za-z_]\w*$/.test(ref.sheet) ? ref.sheet : quoteSheet(ref.sheet)}`
    const a = cornerText(ref.a, ref.shape)
    return ref.shape === 'cell' ? `[${sheet}.${a}]` : `[${sheet}.${a}:.${cornerText(ref.b, ref.shape)}]`
  })
  return `of:=${body.join('')}`
}

const ODF_CORNER = String.raw`(?:(\$?(?:'(?:[^']|'')*'|[^'.\]:#]*))?\.)?((?:\$?[A-Za-z]{1,3})?(?:\$?\d{1,7})?)`
const ODF_REF = new RegExp(`^${ODF_CORNER}(?::${ODF_CORNER})?$`)

/** A bracketed OpenDocument reference as Excel writes it, or null when it has no such spelling. */
export function odfRef(text: string): string | null {
  const match = ODF_REF.exec(text)
  if (!match || !match[2] || (match[4] === '' && match[3] !== undefined)) return null
  const first = (match[1] ?? '').replace(/^\$/, '')
  const second = (match[3] ?? '').replace(/^\$/, '')
  if (second && second !== first) return null
  const sheet = first.startsWith("'") ? first.slice(1, -1).replace(/''/g, "'") : first
  const prefix = sheet ? `${/^[A-Za-z_]\w*$/.test(sheet) && !parseable(sheet) ? sheet : quoteSheet(sheet)}!` : ''
  return prefix + match[2] + (match[4] ? `:${match[4]}` : '')
}

/** A sheet name that reads as a cell (`AB12`) must be quoted. */
const parseable = (name: string): boolean => /^[A-Za-z]{1,3}\d+$/.test(name) || /^(?:R|C|RC)$/i.test(name)

export function fromOdf(odf: string): string {
  const body = odf.replace(/^(?:of|oooc|msoxl):/, '').replace(/^=/, '')
  let braces = 0
  let out = ''
  for (let i = 0; i < body.length; i++) {
    const c = body[i]
    if (c === '"') {
      let end = i + 1
      while (end < body.length && (body[end] !== '"' || body[end + 1] === '"')) end += body[end] === '"' ? 2 : 1
      out += body.slice(i, end + 1)
      i = end
    } else if (c === '[') {
      let end = i + 1
      for (let quoted = false; end < body.length && (quoted || body[end] !== ']'); end++) if (body[end] === "'") quoted = !quoted
      out += odfRef(body.slice(i + 1, end)) ?? body.slice(i, end + 1)
      i = end
    } else if (c === '{' || c === '}') {
      braces += c === '{' ? 1 : -1
      out += c
    } else if (c === ';') out += ','
    else if (c === '|' && braces) out += ';'
    else out += c
  }
  return out
}

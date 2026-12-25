import { CellError, errorOf, type Scalar } from '../core/model.ts'
import { formatNumber, fromSerial, toSerial, type DateParts } from '../core/format.ts'
import { Unsupported, type Node } from './parse.ts'
import { DIV0, NA, NUM, REF, VALUE, compare, fail, finite, isArea, toNumber, toText, type Area, type Evaluator, type Result } from './evaluate.ts'

type Args = (Node | null)[]
type Fn = (args: Args, ev: Evaluator) => Result

/** Checks how many arguments there are; Excel would not accept the formula otherwise. */
const takes = (low: number, high: number, run: Fn): Fn => (args, ev) => (args.length < low || args.length > high ? fail(VALUE) : run(args, ev))
const math = (run: (x: number) => number): Fn => takes(1, 1, (args, ev) => finite(run(ev.number(args[0]))))
const over = (run: (values: number[]) => Scalar): Fn => takes(1, 255, (args, ev) => run(ev.numbers(args)))
const sum = (values: number[]) => {
  let total = 0
  for (const value of values) total += value
  return finite(total)
}
const mean = (values: number[]) => (values.length ? sum(values) / values.length : fail(DIV0))

/** Rounds half away from zero on the decimal digits people see, not on the binary ones. */
export function round(x: number, digits: number, how: 'round' | 'floor' | 'ceil' = 'round'): number {
  digits = Math.trunc(digits)
  if (x === 0 || digits > 15) return x
  const shown = Math.abs(Number(x.toPrecision(15)))
  const [mantissa, exponent = '0'] = String(shown).split('e')
  const scaled = Number(`${mantissa}e${Number(exponent) + digits}`)
  const [m, e = '0'] = String(Math[how](scaled)).split('e')
  return Math.sign(x) * Number(`${m}e${Number(e) - digits}`)
}

function variance(values: number[], sample: boolean): number {
  const n = values.length - (sample ? 1 : 0)
  if (n <= 0) return fail(DIV0)
  const average = mean(values)
  return values.reduce((total, x) => total + (x - average) ** 2, 0) / n
}

function percentile(values: number[], k: number): number {
  if (!values.length || k < 0 || k > 1) return fail(NUM)
  const sorted = values.slice().sort((a, b) => a - b)
  const at = k * (sorted.length - 1)
  const low = Math.floor(at)
  return sorted[low] + (at - low) * ((sorted[low + 1] ?? sorted[low]) - sorted[low])
}

// --- Criteria: the "<5", "a*" and "<>" of the *IF functions ---------------------------------------

function wildcard(pattern: string): RegExp {
  const source = pattern.replace(/~([*?~])|([*?])|[.+^${}()|[\]\\]/g, (whole, escaped, wild) =>
    escaped ? `\\${escaped}`.replace('\\~', '~') : wild ? (wild === '*' ? '[\\s\\S]*' : '[\\s\\S]') : `\\${whole}`
  )
  return new RegExp(`^${source}$`, 'i')
}

export function criterion(value: Scalar): (cell: Scalar) => boolean {
  if (typeof value !== 'string') {
    const wanted = value ?? 0
    return (cell) => cell === wanted || (typeof wanted === 'number' && typeof cell === 'string' && cell.trim() !== '' && Number(cell) === wanted)
  }
  const [, op, rest] = /^(<>|<=|>=|=|<|>)?([\s\S]*)$/.exec(value)!
  let operand: Scalar = rest
  if (rest.trim() !== '') {
    try {
      operand = toNumber(rest)
    } catch {
      operand = /^true$/i.test(rest) ? true : /^false$/i.test(rest) ? false : /^#[A-Z/0!?]+$/.test(rest) ? errorOf(rest) : rest
    }
  }
  if (!op || op === '=' || op === '<>') {
    let equal: (cell: Scalar) => boolean
    if (rest === '') equal = op ? (cell) => cell === null : (cell) => cell === null || cell === ''
    else if (typeof operand === 'string') {
      const pattern = wildcard(operand)
      equal = (cell) => typeof cell === 'string' && pattern.test(cell)
    } else equal = criterion(operand)
    return op === '<>' ? (cell) => !equal(cell) : equal
  }
  return (cell) => {
    if (cell === null || cell instanceof CellError || typeof cell !== typeof operand) return false
    const order = compare(cell, operand)
    return op === '<' ? order < 0 : op === '>' ? order > 0 : op === '<=' ? order <= 0 : order >= 0
  }
}

/** Which cells pass every (range, criterion) pair, as a visitor over positions. */
function filtered(args: Args, ev: Evaluator, visit: (i: number, j: number) => void): void {
  if (!args.length || args.length % 2) fail(VALUE)
  const areas: Area[] = []
  const tests: ((cell: Scalar) => boolean)[] = []
  for (let i = 0; i < args.length; i += 2) {
    areas.push(ev.toArea(args[i]))
    tests.push(criterion(ev.scalar(args[i + 1])))
  }
  const [first] = areas
  if (areas.some((area) => area.rows !== first.rows || area.cols !== first.cols)) fail(VALUE)
  // A blank cell can pass too, so rows past the sheet's end count unless the test refuses blanks.
  if (tests.every((test) => test(null))) {
    if (first.rows * first.cols > 3_000_000) throw new Unsupported('blank criterion on whole columns')
    for (let i = 0; i < first.rows; i++) for (let j = 0; j < first.cols; j++) if (tests.every((test, n) => test(areas[n].get(i, j)))) visit(i, j)
    return
  }
  const strict = tests.findIndex((test) => !test(null))
  areas[strict].each((value, i, j) => {
    if (tests[strict](value) && tests.every((test, n) => n === strict || test(areas[n].get(i, j)))) visit(i, j)
  })
}

function matching(values: Node | null, args: Args, ev: Evaluator): number[] {
  const area = ev.toArea(values)
  const out: number[] = []
  filtered(args, ev, (i, j) => {
    // As in Excel, the summed range is as large as the tested one, from its own first cell.
    const value = area.range && area.sheet !== undefined ? ev.world.value(area.sheet, area.range.r0 + i, area.range.c0 + j) : area.get(i, j)
    if (typeof value === 'number') out.push(value)
    else if (value instanceof CellError) fail(value)
  })
  return out
}

const oneIf = (run: (values: number[]) => Scalar): Fn => takes(2, 3, (args, ev) => run(matching(args[2] ?? args[0], [args[0], args[1]], ev)))
const manyIfs = (run: (values: number[]) => Scalar): Fn => takes(3, 255, (args, ev) => run(matching(args[0], args.slice(1), ev)))

// --- Lookup -----------------------------------------------------------------------------------------

const line = (area: Area) => {
  if (area.rows > 1 && area.cols > 1) fail(NA)
  const down = area.cols === 1
  // Only as far as the sheet goes: a whole column has a million rows.
  let length = 0
  area.each((_, i, j) => {
    length = Math.max(length, (down ? i : j) + 1)
  })
  return { length, at: (n: number) => (down ? area.get(n, 0) : area.get(0, n)) }
}

const same = (a: Scalar, b: Scalar) => a !== null && !(a instanceof CellError) && typeof a === typeof b && compare(a, b) === 0

/** Position of `wanted`: 0 exact, 1 the last not above it, -1 the last not below it. */
function position(wanted: Scalar, values: { length: number; at(n: number): Scalar }, mode: number): number {
  if (wanted instanceof CellError) fail(wanted)
  if (wanted === null) wanted = 0
  if (mode === 0) {
    const pattern = typeof wanted === 'string' && /[*?~]/.test(wanted) ? wildcard(wanted) : null
    for (let n = 0; n < values.length; n++) {
      const value = values.at(n)
      if (pattern ? typeof value === 'string' && pattern.test(value) : same(value, wanted)) return n
    }
    return -1
  }
  if (mode > 0) {
    // Sorted data, searched by halves as Excel does; cells of another type are stepped over.
    let low = 0
    let high = values.length - 1
    let found = -1
    while (low <= high) {
      const middle = (low + high) >> 1
      let probe = middle
      while (probe >= low && (values.at(probe) === null || typeof values.at(probe) !== typeof wanted)) probe--
      if (probe < low) low = middle + 1
      else if (compare(values.at(probe), wanted) <= 0) {
        found = probe
        low = middle + 1
      } else high = probe - 1
    }
    return found
  }
  let found = -1
  for (let n = 0; n < values.length; n++) {
    const value = values.at(n)
    if (value === null || typeof value !== typeof wanted) continue
    if (compare(value, wanted) < 0) break
    found = n
  }
  return found
}

function table(vertical: boolean): Fn {
  return takes(3, 4, (args, ev) => {
    const wanted = ev.scalar(args[0])
    const area = ev.toArea(args[1])
    const index = Math.trunc(ev.number(args[2]))
    const near = args.length < 4 || ev.boolean(args[3])
    if (index < 1) return VALUE
    if (index > (vertical ? area.cols : area.rows)) return REF
    const keys = line(vertical ? sub(area, 0, 0, area.rows, 1, ev) : sub(area, 0, 0, 1, area.cols, ev))
    const n = position(wanted, keys, near ? 1 : 0)
    return n < 0 ? NA : vertical ? area.get(n, index - 1) : area.get(index - 1, n)
  })
}

function sub(area: Area, i: number, j: number, rows: number, cols: number, ev: Evaluator): Area {
  if (area.range && area.sheet !== undefined) {
    const r0 = area.range.r0 + i
    const c0 = area.range.c0 + j
    return ev.area(area.sheet, { r0, c0, r1: r0 + rows - 1, c1: c0 + cols - 1 })
  }
  return {
    rows,
    cols,
    get: (x, y) => area.get(i + x, j + y),
    each: (visit) => {
      for (let x = 0; x < rows; x++) for (let y = 0; y < cols; y++) visit(area.get(i + x, j + y), x, y)
    }
  }
}

// --- Dates --------------------------------------------------------------------------------------------

const dateOf = (args: Args, ev: Evaluator): DateParts => fromSerial(ev.number(args[0]), ev.world.date1904) ?? fail(NUM)
const part = (pick: (date: DateParts) => number): Fn => takes(1, 1, (args, ev) => pick(dateOf(args, ev)))
const today = (ev: Evaluator, now = new Date()) => toSerial(now.getFullYear(), now.getMonth(), now.getDate(), ev.world.date1904)

function monthsLater(args: Args, ev: Evaluator, end: boolean): number {
  const date = dateOf(args, ev)
  const month = date.m - 1 + Math.trunc(ev.number(args[1]))
  const last = new Date(Date.UTC(date.y, month + 1, 0)).getUTCDate()
  const serial = toSerial(date.y, month, end ? last : Math.min(date.d, last), ev.world.date1904)
  return serial < 0 ? fail(NUM) : serial
}

/** 0 is Saturday and 1 Sunday, in both of Excel's calendars. */
const weekday = (serial: number, date1904: boolean) => (Math.floor(serial) + (date1904 ? 6 : 0)) % 7

const holidays = (node: Node | null | undefined, ev: Evaluator) => new Set(node ? ev.numbers([node]).map(Math.floor) : [])

const text = (run: (value: string) => Scalar): Fn => takes(1, 1, (args, ev) => run(ev.text(args[0])))
const is = (test: (value: Scalar) => boolean): Fn => takes(1, 1, (args, ev) => test(ev.caught(args[0])))

function count(node: Node | null | undefined, ev: Evaluator, missing: number): number {
  const n = node ? Math.trunc(ev.number(node)) : missing
  return n < 0 ? fail(VALUE) : n
}

function find(args: Args, ev: Evaluator, wild: boolean): Scalar {
  const [needle, hay] = [ev.text(args[0]), ev.text(args[1])]
  const from = args[2] ? Math.trunc(ev.number(args[2])) : 1
  if (from < 1 || from > hay.length + 1) return VALUE
  if (!wild) {
    const at = hay.indexOf(needle, from - 1)
    return at < 0 ? VALUE : at + 1
  }
  const at = hay.slice(from - 1).search(new RegExp(wildcard(needle).source.slice(1, -1), 'i'))
  return at < 0 ? VALUE : at + from
}

const conditions = (args: Args, ev: Evaluator): boolean[] => {
  const out: boolean[] = []
  for (const arg of args) {
    const value = ev.compute(arg)
    if (!isArea(value)) {
      if (value instanceof CellError) fail(value)
      out.push(typeof value === 'string' ? (/^true$/i.test(value) ? true : /^false$/i.test(value) ? false : fail(VALUE)) : Boolean(value))
      continue
    }
    value.each((cell) => {
      if (cell instanceof CellError) fail(cell)
      if (typeof cell === 'number' || typeof cell === 'boolean') out.push(Boolean(cell))
    })
  }
  return out.length ? out : fail(VALUE)
}

const annuity = (rate: number, n: number) => (rate === 0 ? n : (1 - (1 + rate) ** -n) / rate)

function floorTo(up: boolean): Fn {
  return takes(1, 2, (args, ev) => {
    const x = ev.number(args[0])
    const step = args.length > 1 ? ev.number(args[1]) : 1
    if (step === 0) return up ? 0 : x === 0 ? 0 : DIV0
    if (x > 0 && step < 0) return NUM
    return Number((Math[up ? 'ceil' : 'floor'](Number((x / step).toPrecision(15))) * step).toPrecision(15))
  })
}

const SUBTOTALS: Record<number, string> = { 1: 'AVERAGE', 2: 'COUNT', 3: 'COUNTA', 4: 'MAX', 5: 'MIN', 6: 'PRODUCT', 7: 'STDEV', 8: 'STDEVP', 9: 'SUM', 10: 'VAR', 11: 'VARP' }

export const FUNCTIONS: Record<string, Fn> = {
  // Sums and statistics
  SUM: over(sum),
  PRODUCT: over((values) => finite(values.reduce((total, x) => total * x, values.length ? 1 : 0))),
  SUMSQ: over((values) => sum(values.map((x) => x * x))),
  AVERAGE: over(mean),
  MIN: over((values) => values.reduce((a, b) => Math.min(a, b), values.length ? Infinity : 0)),
  MAX: over((values) => values.reduce((a, b) => Math.max(a, b), values.length ? -Infinity : 0)),
  MEDIAN: over((values) => percentile(values, 0.5)),
  'MODE.SNGL': over((values) => {
    const counts = new Map<number, number>()
    for (const x of values) counts.set(x, (counts.get(x) ?? 0) + 1)
    const most = [...counts.values()].reduce((a, b) => Math.max(a, b), 0)
    return most < 2 ? NA : [...counts].find(([, n]) => n === most)![0]
  }),
  'STDEV.S': over((values) => Math.sqrt(variance(values, true))),
  'STDEV.P': over((values) => Math.sqrt(variance(values, false))),
  'VAR.S': over((values) => variance(values, true)),
  'VAR.P': over((values) => variance(values, false)),
  LARGE: takes(2, 2, (args, ev) => ev.numbers([args[0]]).sort((a, b) => b - a)[Math.ceil(ev.number(args[1])) - 1] ?? NUM),
  SMALL: takes(2, 2, (args, ev) => ev.numbers([args[0]]).sort((a, b) => a - b)[Math.ceil(ev.number(args[1])) - 1] ?? NUM),
  'PERCENTILE.INC': takes(2, 2, (args, ev) => percentile(ev.numbers([args[0]]), ev.number(args[1]))),
  'QUARTILE.INC': takes(2, 2, (args, ev) => percentile(ev.numbers([args[0]]), Math.trunc(ev.number(args[1])) / 4)),
  'RANK.EQ': takes(2, 3, (args, ev) => {
    const x = ev.number(args[0])
    const values = ev.numbers([args[1]])
    if (!values.includes(x)) return NA
    const up = args.length > 2 && ev.boolean(args[2])
    return 1 + values.filter((value) => (up ? value < x : value > x)).length
  }),
  COUNT: takes(1, 255, (args, ev) => {
    let n = 0
    for (const arg of args) {
      const area = ev.toArea(arg)
      if (area.range) area.each((value) => (n += typeof value === 'number' ? 1 : 0))
      else {
        area.each((value) => {
          if (typeof value === 'number' || typeof value === 'boolean') n++
          else if (typeof value === 'string' && value.trim() !== '' && !Number.isNaN(Number(value))) n++
        })
      }
    }
    return n
  }),
  COUNTA: takes(1, 255, (args, ev) => {
    let n = 0
    for (const arg of args) ev.toArea(arg).each((value) => (n += value === null ? 0 : 1))
    return n
  }),
  COUNTBLANK: takes(1, 1, (args, ev) => {
    const area = ev.toArea(args[0])
    let filled = 0
    area.each((value) => (filled += value === null || value === '' ? 0 : 1))
    return area.rows * area.cols - filled
  }),
  COUNTIF: takes(2, 2, (args, ev) => {
    let n = 0
    filtered(args, ev, () => n++)
    return n
  }),
  COUNTIFS: takes(2, 254, (args, ev) => {
    let n = 0
    filtered(args, ev, () => n++)
    return n
  }),
  SUMIF: oneIf(sum),
  SUMIFS: manyIfs(sum),
  AVERAGEIF: oneIf(mean),
  AVERAGEIFS: manyIfs(mean),
  MINIFS: manyIfs((values) => values.reduce((a, b) => Math.min(a, b), values.length ? Infinity : 0)),
  MAXIFS: manyIfs((values) => values.reduce((a, b) => Math.max(a, b), values.length ? -Infinity : 0)),
  SUMPRODUCT: takes(1, 255, (args, ev) => {
    const areas = args.map((arg) => ev.toArea(arg))
    const [first] = areas
    if (areas.some((area) => area.rows !== first.rows || area.cols !== first.cols)) return VALUE
    let total = 0
    first.each((value, i, j) => {
      let product = 1
      areas.forEach((area, n) => {
        const x = n ? area.get(i, j) : value
        if (x instanceof CellError) fail(x)
        product *= typeof x === 'number' ? x : 0
      })
      total += product
    })
    return finite(total)
  }),
  SUBTOTAL: takes(2, 255, (args, ev) => {
    const code = ev.number(args[0])
    const name = SUBTOTALS[code > 100 ? code - 100 : code]
    if (!name) return VALUE
    for (const arg of args.slice(1)) {
      const { range, sheet } = ev.toArea(arg)
      if (!range || sheet === undefined) return VALUE
      const last = Math.min(range.r1, ev.world.size(sheet).rows - 1)
      for (let r = range.r0; r <= last; r++) {
        // Which hidden rows a filter hid, the calculator cannot tell.
        if (ev.world.isHiddenRow(sheet, r)) throw new Unsupported('SUBTOTAL over hidden rows')
        for (let c = range.c0; c <= range.c1; c++) if (/SUBTOTAL\(/i.test(ev.world.formula(sheet, r, c) ?? '')) throw new Unsupported('nested SUBTOTAL')
      }
    }
    return FUNCTIONS[name](args.slice(1), ev)
  }),

  // Arithmetic
  ABS: math(Math.abs),
  SIGN: math(Math.sign),
  INT: math((x) => Math.floor(Number(x.toPrecision(15)))),
  SQRT: math((x) => (x < 0 ? fail(NUM) : Math.sqrt(x))),
  EXP: math(Math.exp),
  LN: math((x) => (x <= 0 ? fail(NUM) : Math.log(x))),
  LOG10: math((x) => (x <= 0 ? fail(NUM) : Math.log10(x))),
  LOG: takes(1, 2, (args, ev) => {
    const x = ev.number(args[0])
    const base = args.length > 1 ? ev.number(args[1]) : 10
    if (x <= 0 || base <= 0) return NUM
    return base === 1 ? DIV0 : base === 10 ? Math.log10(x) : Math.log(x) / Math.log(base)
  }),
  SIN: math(Math.sin),
  COS: math(Math.cos),
  TAN: math(Math.tan),
  ASIN: math(Math.asin),
  ACOS: math(Math.acos),
  ATAN: math(Math.atan),
  ATAN2: takes(2, 2, (args, ev) => {
    const [x, y] = [ev.number(args[0]), ev.number(args[1])]
    return x === 0 && y === 0 ? DIV0 : Math.atan2(y, x)
  }),
  DEGREES: math((x) => (x * 180) / Math.PI),
  RADIANS: math((x) => (x * Math.PI) / 180),
  PI: takes(0, 0, () => Math.PI),
  FACT: math((x) => {
    if (x < 0) return fail(NUM)
    let total = 1
    for (let n = 2; n <= Math.min(Math.trunc(x), 171); n++) total *= n
    return total
  }),
  EVEN: math((x) => Math.sign(x) * Math.ceil(Math.abs(x) / 2) * 2),
  ODD: math((x) => (x === 0 ? 1 : Math.sign(x) * (Math.ceil((Math.abs(x) + 1) / 2) * 2 - 1))),
  POWER: takes(2, 2, (args, ev) => {
    const [x, y] = [ev.number(args[0]), ev.number(args[1])]
    return x === 0 && y <= 0 ? (y === 0 ? NUM : DIV0) : finite(x ** y)
  }),
  MOD: takes(2, 2, (args, ev) => {
    const [x, y] = [ev.number(args[0]), ev.number(args[1])]
    return y === 0 ? DIV0 : Number((x - y * Math.floor(Number((x / y).toPrecision(15)))).toPrecision(15))
  }),
  QUOTIENT: takes(2, 2, (args, ev) => {
    const y = ev.number(args[1])
    return y === 0 ? DIV0 : Math.trunc(ev.number(args[0]) / y)
  }),
  ROUND: takes(2, 2, (args, ev) => round(ev.number(args[0]), ev.number(args[1]))),
  ROUNDUP: takes(2, 2, (args, ev) => round(ev.number(args[0]), ev.number(args[1]), 'ceil')),
  ROUNDDOWN: takes(2, 2, (args, ev) => round(ev.number(args[0]), ev.number(args[1]), 'floor')),
  TRUNC: takes(1, 2, (args, ev) => round(ev.number(args[0]), args.length > 1 ? ev.number(args[1]) : 0, 'floor')),
  MROUND: takes(2, 2, (args, ev) => {
    const [x, step] = [ev.number(args[0]), ev.number(args[1])]
    return step === 0 ? 0 : x * step < 0 ? NUM : round(x / step, 0) * step
  }),
  CEILING: floorTo(true),
  FLOOR: floorTo(false),
  GCD: over((values) => values.map((x) => Math.trunc(x)).reduce((a, b) => {
    if (a < 0 || b < 0) fail(NUM)
    while (b) [a, b] = [b, a % b]
    return a
  }, 0)),

  // Logic
  IF: takes(1, 3, (args, ev) => {
    const yes = ev.boolean(args[0])
    const branch = yes ? args[1] : args[2]
    if (branch) return ev.compute(branch)
    return args.length > (yes ? 1 : 2) ? 0 : yes
  }),
  IFS: takes(2, 254, (args, ev) => {
    for (let i = 0; i + 1 < args.length; i += 2) if (ev.boolean(args[i])) return ev.compute(args[i + 1])
    return NA
  }),
  IFERROR: takes(2, 2, (args, ev) => {
    const value = ev.caught(args[0])
    return value instanceof CellError ? (ev.compute(args[1]) ?? '') : value
  }),
  IFNA: takes(2, 2, (args, ev) => {
    const value = ev.caught(args[0])
    return value === NA ? (ev.compute(args[1]) ?? '') : value
  }),
  AND: takes(1, 255, (args, ev) => conditions(args, ev).every(Boolean)),
  OR: takes(1, 255, (args, ev) => conditions(args, ev).some(Boolean)),
  XOR: takes(1, 255, (args, ev) => conditions(args, ev).filter(Boolean).length % 2 === 1),
  NOT: takes(1, 1, (args, ev) => !ev.boolean(args[0])),
  TRUE: takes(0, 0, () => true),
  FALSE: takes(0, 0, () => false),
  SWITCH: takes(3, 254, (args, ev) => {
    const value = ev.scalar(args[0])
    let i = 1
    for (; i + 1 < args.length; i += 2) if (compare(value, ev.scalar(args[i])) === 0) return ev.compute(args[i + 1])
    return i < args.length ? ev.compute(args[i]) : NA
  }),
  CHOOSE: takes(2, 255, (args, ev) => {
    const n = Math.trunc(ev.number(args[0]))
    return n < 1 || n >= args.length ? VALUE : ev.compute(args[n])
  }),

  // Text
  CONCATENATE: takes(1, 255, (args, ev) => args.map((arg) => ev.text(arg)).join('')),
  CONCAT: takes(1, 255, (args, ev) => {
    let out = ''
    for (const arg of args) ev.toArea(arg).each((value) => (out += toText(value)))
    return out.length > 32767 ? VALUE : out
  }),
  TEXTJOIN: takes(3, 255, (args, ev) => {
    const glue = ev.text(args[0])
    const skip = ev.boolean(args[1])
    const parts: string[] = []
    for (const arg of args.slice(2)) ev.toArea(arg).each((value) => (skip && toText(value) === '' ? 0 : parts.push(toText(value))))
    const out = parts.join(glue)
    return out.length > 32767 ? VALUE : out
  }),
  LEN: text((value) => value.length),
  UPPER: text((value) => value.toUpperCase()),
  LOWER: text((value) => value.toLowerCase()),
  PROPER: text((value) => value.toLowerCase().replace(/(^|[^\p{L}])(\p{L})/gu, (_, before, letter) => before + letter.toUpperCase())),
  TRIM: text((value) => value.replace(/ +/g, ' ').replace(/^ | $/g, '')),
  CLEAN: text((value) => value.replace(/[\u0000-\u001f]/g, '')),
  LEFT: takes(1, 2, (args, ev) => ev.text(args[0]).slice(0, count(args[1], ev, 1))),
  RIGHT: takes(1, 2, (args, ev) => {
    const value = ev.text(args[0])
    return value.slice(Math.max(0, value.length - count(args[1], ev, 1)))
  }),
  MID: takes(3, 3, (args, ev) => {
    const from = Math.trunc(ev.number(args[1]))
    return from < 1 ? VALUE : ev.text(args[0]).slice(from - 1, from - 1 + count(args[2], ev, 0))
  }),
  FIND: takes(2, 3, (args, ev) => find(args, ev, false)),
  SEARCH: takes(2, 3, (args, ev) => find(args, ev, true)),
  SUBSTITUTE: takes(3, 4, (args, ev) => {
    const [value, old, next] = [ev.text(args[0]), ev.text(args[1]), ev.text(args[2])]
    if (!old) return value
    if (args.length < 4) return value.split(old).join(next)
    const which = Math.trunc(ev.number(args[3]))
    if (which < 1) return VALUE
    let at = -1
    for (let n = 0; n < which; n++) if ((at = value.indexOf(old, at < 0 ? 0 : at + old.length)) < 0) return value
    return value.slice(0, at) + next + value.slice(at + old.length)
  }),
  REPLACE: takes(4, 4, (args, ev) => {
    const value = ev.text(args[0])
    const from = Math.trunc(ev.number(args[1])) - 1
    return from < 0 ? VALUE : value.slice(0, from) + ev.text(args[3]) + value.slice(from + count(args[2], ev, 0))
  }),
  REPT: takes(2, 2, (args, ev) => {
    const value = ev.text(args[0])
    const n = count(args[1], ev, 0)
    return value.length * n > 32767 ? VALUE : value.repeat(n)
  }),
  EXACT: takes(2, 2, (args, ev) => ev.text(args[0]) === ev.text(args[1])),
  VALUE: takes(1, 1, (args, ev) => ev.number(args[0])),
  T: takes(1, 1, (args, ev) => {
    const value = ev.scalar(args[0])
    return typeof value === 'string' || value instanceof CellError ? value : ''
  }),
  N: takes(1, 1, (args, ev) => {
    const value = ev.scalar(args[0])
    return typeof value === 'string' ? 0 : value instanceof CellError ? value : Number(value)
  }),
  CHAR: takes(1, 1, (args, ev) => {
    const code = Math.trunc(ev.number(args[0]))
    return code < 1 || code > 255 ? VALUE : new TextDecoder('windows-1252').decode(new Uint8Array([code]))
  }),
  UNICHAR: takes(1, 1, (args, ev) => {
    const code = Math.trunc(ev.number(args[0]))
    return code < 1 || code > 0x10ffff ? VALUE : String.fromCodePoint(code)
  }),
  UNICODE: text((value) => value.codePointAt(0) ?? VALUE),
  TEXT: takes(2, 2, (args, ev) => {
    const value = ev.scalar(args[0])
    const format = ev.text(args[1])
    if (value instanceof CellError) return value
    if (typeof value === 'boolean') return toText(value)
    let x: number
    try {
      x = toNumber(value, ev.world.date1904)
    } catch {
      return value
    }
    return format ? formatNumber(x, format, ev.world.date1904) : ''
  }),

  // Dates and times
  DATE: takes(3, 3, (args, ev) => {
    const y = Math.trunc(ev.number(args[0]))
    const serial = toSerial(y < 1900 ? y + 1900 : y, Math.trunc(ev.number(args[1])) - 1, Math.trunc(ev.number(args[2])), ev.world.date1904)
    return serial < 0 || serial > 2_958_465 ? NUM : serial
  }),
  TIME: takes(3, 3, (args, ev) => {
    const seconds = Math.trunc(ev.number(args[0])) * 3600 + Math.trunc(ev.number(args[1])) * 60 + Math.trunc(ev.number(args[2]))
    return seconds < 0 ? NUM : (seconds % 86400) / 86400
  }),
  TODAY: takes(0, 0, (_, ev) => today(ev)),
  NOW: takes(0, 0, (_, ev) => {
    const now = new Date()
    return today(ev, now) + (now.getHours() * 3600 + now.getMinutes() * 60 + now.getSeconds()) / 86400
  }),
  YEAR: part((date) => date.y),
  MONTH: part((date) => date.m),
  DAY: part((date) => date.d),
  HOUR: part((date) => date.H),
  MINUTE: part((date) => date.M),
  SECOND: part((date) => date.S),
  DATEVALUE: takes(1, 1, (args, ev) => Math.floor(toNumber(ev.text(args[0]), ev.world.date1904))),
  WEEKDAY: takes(1, 2, (args, ev) => {
    const serial = ev.number(args[0])
    const type = args.length > 1 ? Math.trunc(ev.number(args[1])) : 1
    if (serial < 0) return NUM
    // Days since Monday.
    const day = (weekday(serial, ev.world.date1904) + 5) % 7
    if (type === 1) return ((day + 1) % 7) + 1
    if (type === 2) return day + 1
    if (type === 3) return day
    return type >= 11 && type <= 17 ? ((day - (type - 11) + 7) % 7) + 1 : NUM
  }),
  ISOWEEKNUM: takes(1, 1, (args, ev) => {
    const date = dateOf(args, ev)
    const day = new Date(Date.UTC(date.y, date.m - 1, date.d))
    day.setUTCDate(day.getUTCDate() + 4 - (day.getUTCDay() || 7))
    return Math.ceil(((day.getTime() - Date.UTC(day.getUTCFullYear(), 0, 1)) / 86_400_000 + 1) / 7)
  }),
  EDATE: takes(2, 2, (args, ev) => monthsLater(args, ev, false)),
  EOMONTH: takes(2, 2, (args, ev) => monthsLater(args, ev, true)),
  DAYS: takes(2, 2, (args, ev) => Math.floor(ev.number(args[0])) - Math.floor(ev.number(args[1]))),
  DATEDIF: takes(3, 3, (args, ev) => {
    const [from, to] = [Math.floor(ev.number(args[0])), Math.floor(ev.number(args[1]))]
    if (from > to) return NUM
    const a = fromSerial(from, ev.world.date1904) ?? fail(NUM)
    const b = fromSerial(to, ev.world.date1904) ?? fail(NUM)
    const months = (b.y - a.y) * 12 + b.m - a.m - (b.d < a.d ? 1 : 0)
    const unit = ev.text(args[2]).toUpperCase()
    if (unit === 'D') return to - from
    if (unit === 'M') return months
    if (unit === 'Y') return Math.floor(months / 12)
    if (unit === 'YM') return months % 12
    throw new Unsupported(`DATEDIF ${unit}`)
  }),
  NETWORKDAYS: takes(2, 3, (args, ev) => {
    let [from, to] = [Math.floor(ev.number(args[0])), Math.floor(ev.number(args[1]))]
    const sign = from > to ? -1 : 1
    if (sign < 0) [from, to] = [to, from]
    const off = holidays(args[2], ev)
    let n = 0
    for (let day = from; day <= to; day++) if (weekday(day, ev.world.date1904) > 1 && !off.has(day)) n++
    return n * sign
  }),
  WORKDAY: takes(2, 3, (args, ev) => {
    let day = Math.floor(ev.number(args[0]))
    let left = Math.trunc(ev.number(args[1]))
    if (Math.abs(left) > 2_000_000) return NUM
    const step = Math.sign(left)
    const off = holidays(args[2], ev)
    while (left !== 0) {
      day += step
      if (day < 0) return NUM
      if (weekday(day, ev.world.date1904) > 1 && !off.has(day)) left -= step
    }
    return day
  }),

  // Lookup
  VLOOKUP: table(true),
  HLOOKUP: table(false),
  MATCH: takes(2, 3, (args, ev) => {
    const mode = args.length > 2 ? ev.number(args[2]) : 1
    const n = position(ev.scalar(args[0]), line(ev.toArea(args[1])), Math.sign(mode))
    return n < 0 ? NA : n + 1
  }),
  XLOOKUP: takes(3, 6, (args, ev) => {
    const mode = args[4] ? ev.number(args[4]) : 0
    if ((mode !== 0 && mode !== 2) || (args[5] && ev.number(args[5]) !== 1)) throw new Unsupported('XLOOKUP mode')
    const wanted = ev.scalar(args[0])
    const keys = ev.toArea(args[1])
    const values = ev.toArea(args[2])
    const down = keys.cols === 1
    const list = line(keys)
    let n = -1
    if (mode === 2) n = position(wanted, list, 0)
    else for (let i = 0; i < list.length && n < 0; i++) if (same(list.at(i), wanted ?? 0)) n = i
    if (wanted instanceof CellError) return wanted
    if (n < 0) return args[3] ? ev.compute(args[3]) : NA
    return down ? sub(values, n, 0, 1, values.cols, ev) : sub(values, 0, n, values.rows, 1, ev)
  }),
  INDEX: takes(2, 3, (args, ev) => {
    const area = ev.toArea(args[0])
    let i = Math.trunc(ev.number(args[1]))
    let j = args.length > 2 ? Math.trunc(ev.number(args[2])) : 0
    if (args.length === 2 && area.rows === 1) [i, j] = [1, i]
    if (i < 0 || j < 0) return VALUE
    if (i > area.rows || j > area.cols) return REF
    if (args.length === 2 && area.cols === 1) j = 1
    return sub(area, i ? i - 1 : 0, j ? j - 1 : 0, i ? 1 : area.rows, j ? 1 : area.cols, ev)
  }),
  ROW: takes(0, 1, (args, ev) => (args.length ? (ev.toArea(args[0]).range?.r0 ?? fail(VALUE)) + 1 : ev.r + 1)),
  COLUMN: takes(0, 1, (args, ev) => (args.length ? (ev.toArea(args[0]).range?.c0 ?? fail(VALUE)) + 1 : ev.c + 1)),
  ROWS: takes(1, 1, (args, ev) => ev.toArea(args[0]).rows),
  COLUMNS: takes(1, 1, (args, ev) => ev.toArea(args[0]).cols),

  // What a value is
  ISBLANK: is((value) => value === null),
  ISNUMBER: is((value) => typeof value === 'number'),
  ISTEXT: is((value) => typeof value === 'string'),
  ISNONTEXT: is((value) => typeof value !== 'string'),
  ISLOGICAL: is((value) => typeof value === 'boolean'),
  ISERROR: is((value) => value instanceof CellError),
  ISERR: is((value) => value instanceof CellError && value !== NA),
  ISNA: is((value) => value === NA),
  ISEVEN: takes(1, 1, (args, ev) => Math.trunc(ev.number(args[0])) % 2 === 0),
  ISODD: takes(1, 1, (args, ev) => Math.trunc(ev.number(args[0])) % 2 !== 0),
  NA: takes(0, 0, () => NA),

  // Money
  PMT: takes(3, 5, (args, ev) => {
    const [rate, n, pv] = [ev.number(args[0]), ev.number(args[1]), ev.number(args[2])]
    const [fv, type] = [ev.number(args[3]), ev.number(args[4])]
    if (n === 0) return NUM
    return finite(-(pv + fv * (1 + rate) ** -n) / annuity(rate, n) / (type ? 1 + rate : 1))
  }),
  PV: takes(3, 5, (args, ev) => {
    const [rate, n, pay] = [ev.number(args[0]), ev.number(args[1]), ev.number(args[2])]
    const [fv, type] = [ev.number(args[3]), ev.number(args[4])]
    return finite(-(pay * (type ? 1 + rate : 1) * annuity(rate, n) + fv * (1 + rate) ** -n))
  }),
  FV: takes(3, 5, (args, ev) => {
    const [rate, n, pay] = [ev.number(args[0]), ev.number(args[1]), ev.number(args[2])]
    const [pv, type] = [ev.number(args[3]), ev.number(args[4])]
    const grown = rate === 0 ? n : ((1 + rate) ** n - 1) / rate
    return finite(-(pv * (1 + rate) ** n + pay * (type ? 1 + rate : 1) * grown))
  }),
  NPV: takes(2, 255, (args, ev) => {
    const rate = ev.number(args[0])
    if (rate === -1) return DIV0
    return finite(ev.numbers(args.slice(1)).reduce((total, x, i) => total + x / (1 + rate) ** (i + 1), 0))
  })
}

for (const [old, name] of [
  ['STDEV', 'STDEV.S'], ['STDEVP', 'STDEV.P'], ['VAR', 'VAR.S'], ['VARP', 'VAR.P'], ['MODE', 'MODE.SNGL'],
  ['PERCENTILE', 'PERCENTILE.INC'], ['QUARTILE', 'QUARTILE.INC'], ['RANK', 'RANK.EQ']
]) {
  FUNCTIONS[old] = FUNCTIONS[name]
}

export const VOLATILE = /\b(?:TODAY|NOW)\(/i
/** Functions whose result depends on where cells are, not only on what they hold. */
export const POSITIONAL = /\b(?:ROWS?|COLUMNS?|COUNTBLANK|INDEX|MATCH)\(/i

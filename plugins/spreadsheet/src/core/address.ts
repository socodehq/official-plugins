// Cell addresses. Rows and columns count from 0 everywhere except in text.
export const MAX_ROWS = 1_048_576
export const MAX_COLS = 16_384

export interface Range {
  r0: number
  c0: number
  r1: number
  c1: number
}

export function colName(c: number): string {
  let name = ''
  for (let n = c + 1; n > 0; n = Math.floor((n - 1) / 26)) name = String.fromCharCode(65 + ((n - 1) % 26)) + name
  return name
}

export function colIndex(name: string): number {
  let n = 0
  for (let i = 0; i < name.length; i++) n = n * 26 + (name.charCodeAt(i) & 31)
  return n - 1
}

export const cellName = (r: number, c: number): string => colName(c) + (r + 1)

export function rangeName(range: Range): string {
  const a = cellName(range.r0, range.c0)
  return range.r0 === range.r1 && range.c0 === range.c1 ? a : `${a}:${cellName(range.r1, range.c1)}`
}

/** `A1`, `A1:C3`, `A:C` or `1:3`, `$` allowed; null for anything else. */
export function parseRange(text: string): Range | null {
  const [a, b = a, extra] = text.replace(/\$/g, '').split(':')
  if (extra !== undefined) return null
  const p = /^([A-Za-z]{0,3})(\d{0,7})$/.exec(a)
  const q = /^([A-Za-z]{0,3})(\d{0,7})$/.exec(b)
  if (!p || !q || !a || !b) return null
  if (!p[1] !== !q[1] || !p[2] !== !q[2]) return null
  if (a === b && (!p[1] || !p[2])) return null
  const rows = p[2] ? [Number(p[2]) - 1, Number(q[2]) - 1] : [0, MAX_ROWS - 1]
  const cols = p[1] ? [colIndex(p[1]), colIndex(q[1])] : [0, MAX_COLS - 1]
  const range = {
    r0: Math.min(...rows),
    r1: Math.max(...rows),
    c0: Math.min(...cols),
    c1: Math.max(...cols)
  }
  return range.r0 < 0 || range.c0 < 0 || range.r1 >= MAX_ROWS || range.c1 >= MAX_COLS ? null : range
}

export const contains = (range: Range, r: number, c: number): boolean =>
  r >= range.r0 && r <= range.r1 && c >= range.c0 && c <= range.c1

export const intersects = (a: Range, b: Range): boolean =>
  a.r0 <= b.r1 && b.r0 <= a.r1 && a.c0 <= b.c1 && b.c0 <= a.c1

/** Rows or columns put in (`count` > 0) or taken out (`count` < 0) at `at`. */
export interface Change {
  sheet: string
  axis: 'row' | 'col'
  at: number
  count: number
}

/** Where the span `from`..`to` is after a change, or null when all of it was taken out. */
export function moveSpan(from: number, to: number, change: Change): [number, number] | null {
  const { at, count, axis } = change
  const max = axis === 'row' ? MAX_ROWS : MAX_COLS
  if (count >= 0) {
    const a = from >= at ? from + count : from
    // A span that already reaches the sheet's end stays there.
    const b = to >= at ? Math.min(to + count, max - 1) : to
    return a >= max ? null : [a, b]
  }
  const end = at - count
  const a = from >= end ? from + count : Math.min(from, at)
  const b = to >= end ? (to === max - 1 ? to : to + count) : to >= at ? at - 1 : to
  return a > b ? null : [a, b]
}

export function moveRange(range: Range, change: Change): Range | null {
  if (change.axis === 'row') {
    const span = moveSpan(range.r0, range.r1, change)
    return span && { ...range, r0: span[0], r1: span[1] }
  }
  const span = moveSpan(range.c0, range.c1, change)
  return span && { ...range, c0: span[0], c1: span[1] }
}

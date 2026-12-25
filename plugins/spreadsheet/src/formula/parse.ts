// Tokens to a tree. A formula with something the calculator does not know is `Unsupported`, which
// is no fault of the formula; one that is not a formula at all is a `SyntaxProblem`.
import type { Range } from '../core/address.ts'
import { errorOf, type Scalar } from '../core/model.ts'
import { lex, type Token } from './lex.ts'

export class Unsupported extends Error {}
export class SyntaxProblem extends Error {}

export type Node =
  | { k: 'value'; value: Scalar }
  | { k: 'range'; sheet: string | null; range: Range }
  | { k: 'name'; name: string }
  | { k: 'array'; rows: Scalar[][] }
  | { k: 'call'; name: string; args: (Node | null)[] }
  | { k: 'binary'; op: string; a: Node; b: Node }
  | { k: 'negate' | 'plus' | 'percent'; a: Node }

const POWER: Record<string, number> = { '=': 1, '<>': 1, '<': 1, '>': 1, '<=': 1, '>=': 1, '&': 2, '+': 3, '-': 3, '*': 4, '/': 4, '^': 5 }

export function parse(f: string): Node {
  const all = lex(f)
  const tokens: Token[] = []
  let unsupported = false
  const ends = (token: Token | undefined) => token !== undefined && /^(?:ref|close|name)$/.test(token.kind)
  const starts = (token: Token | undefined) => token !== undefined && /^(?:ref|open|name|func)$/.test(token.kind)
  all.forEach((token, i) => {
    // A space between two references means where they cross.
    if (token.kind !== 'space') tokens.push(token)
    else if (ends(all[i - 1]) && starts(all[i + 1])) unsupported = true
  })
  let at = 0
  const peek = () => tokens[at]
  const fail = (): never => {
    throw new SyntaxProblem('This formula is not complete, or has a mistake.')
  }
  const expect = (kind: Token['kind'], text?: string) => {
    const token = tokens[at++]
    return token && token.kind === kind && (text === undefined || token.text === text) ? token : fail()
  }

  const constant = (): Scalar => {
    const sign = peek()?.text === '-' ? (at++, -1) : peek()?.text === '+' ? (at++, 1) : 0
    const token = tokens[at++] ?? fail()
    if (token.kind === 'num') return Number(token.text) * (sign || 1)
    if (sign) fail()
    if (token.kind === 'str') return token.text.slice(1, -1).replace(/""/g, '"')
    if (token.kind === 'err') return errorOf(token.text.toUpperCase())
    if (/^true$/i.test(token.text)) return true
    if (/^false$/i.test(token.text)) return false
    return fail()
  }

  const primary = (): Node => {
    const token = tokens[at++] ?? fail()
    switch (token.kind) {
      case 'num':
        return { k: 'value', value: Number(token.text) }
      case 'str':
        return { k: 'value', value: token.text.slice(1, -1).replace(/""/g, '"') }
      case 'err':
        return { k: 'value', value: errorOf(token.text.slice(token.text.lastIndexOf('#')).toUpperCase()) }
      case 'ref': {
        const { sheet, foreign, a, b } = token.ref!
        if (foreign) unsupported = true
        const range = { r0: Math.min(a.r, b.r), r1: Math.max(a.r, b.r), c0: Math.min(a.c, b.c), c1: Math.max(a.c, b.c) }
        return { k: 'range', sheet, range }
      }
      case 'name':
        if (/^true$/i.test(token.text)) return { k: 'value', value: true }
        if (/^false$/i.test(token.text)) return { k: 'value', value: false }
        return { k: 'name', name: token.text }
      case 'open': {
        const node = expression(0)
        if (peek()?.kind === 'comma') {
          unsupported = true
          while (peek()?.kind === 'comma') {
            at++
            expression(0)
          }
        }
        expect('close')
        return node
      }
      case 'func': {
        expect('open')
        const args: (Node | null)[] = []
        if (peek()?.kind === 'close') {
          at++
          return { k: 'call', name: token.text.toUpperCase(), args }
        }
        for (;;) {
          const next = peek() ?? fail()
          args.push(next.kind === 'comma' || next.kind === 'close' ? null : expression(0))
          const after = tokens[at++] ?? fail()
          if (after.kind === 'close') break
          if (after.kind !== 'comma') fail()
        }
        return { k: 'call', name: token.text.toUpperCase(), args }
      }
      case 'brace': {
        if (token.text !== '{') fail()
        const rows: Scalar[][] = [[]]
        for (;;) {
          rows[rows.length - 1].push(constant())
          const after = tokens[at++] ?? fail()
          if (after.text === '}') break
          if (after.kind === 'semi') rows.push([])
          else if (after.kind !== 'comma') fail()
        }
        if (rows.some((row) => row.length !== rows[0].length)) fail()
        return { k: 'array', rows }
      }
      case 'op':
        // The sign binds tighter than `^` in Excel: -2^2 is 4.
        if (token.text === '-') return { k: 'negate', a: postfix() }
        if (token.text === '+') return { k: 'plus', a: postfix() }
        if (token.text === '@') {
          unsupported = true
          return postfix()
        }
        return fail()
      case 'other':
        if (token.text.length < 2) fail()
        unsupported = true
        return { k: 'value', value: null }
      default:
        return fail()
    }
  }

  const postfix = (): Node => {
    let node = primary()
    for (;;) {
      const text = peek()?.kind === 'op' ? peek().text : ''
      if (text === '%') {
        at++
        node = { k: 'percent', a: node }
      } else if (text === '#') {
        at++
        unsupported = true
      } else if (text === ':') {
        at++
        unsupported = true
        primary()
      } else return node
    }
  }

  const expression = (floor: number): Node => {
    let a = postfix()
    for (;;) {
      const token = peek()
      const power = token?.kind === 'op' ? POWER[token.text] : undefined
      if (power === undefined || power <= floor) return a
      at++
      a = { k: 'binary', op: token.text, a, b: expression(power) }
    }
  }

  const tree = expression(0)
  if (at < tokens.length) {
    if (!unsupported) fail()
  }
  if (unsupported) throw new Unsupported(f)
  return tree
}

/** A typed formula with `;` between its arguments, as some locales write them, with commas. */
export function normalizeTyped(f: string): string {
  const tokens = lex(f)
  let braces = 0
  let semis = 0
  let commas = 0
  for (const token of tokens) {
    if (token.text === '{') braces++
    else if (token.text === '}') braces--
    else if (token.kind === 'semi' && !braces) semis++
    else if (token.kind === 'comma' && !braces) commas++
  }
  const swap = semis > 0 && commas === 0
  braces = 0
  let depth = 0
  const out = tokens.map((token) => {
    if (token.text === '{') braces++
    if (token.text === '}') braces--
    if (token.kind === 'open') depth++
    if (token.kind === 'close') depth--
    if (token.kind === 'func') return token.text.toUpperCase()
    if (token.ref) {
      const cut = token.text.lastIndexOf('!') + 1
      return token.text.slice(0, cut) + token.text.slice(cut).toUpperCase()
    }
    return swap && token.kind === 'semi' && !braces ? ',' : token.text
  })
  // Excel closes what was left open at the end.
  return out.join('').trim() + ')'.repeat(Math.max(0, depth))
}

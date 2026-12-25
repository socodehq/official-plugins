/** Text for searching, one character for one: without case, and with any space as a space. */
export const fold = (text: string): string => {
  let out = ''
  for (let i = 0; i < text.length; i++) {
    const c = text[i]
    // Dotted and dotless i are one letter to someone searching.
    if (c === '\u0130' || c === '\u0131') out += 'i'
    else if (/\s/.test(c)) out += ' '
    else {
      const low = c.toLowerCase()
      out += low.length === 1 ? low : c
    }
  }
  return out
}

/** Where `query` stands in a text cut into pieces, as piece and offset of both ends. */
export function matches(pieces: string[], query: string): { from: [number, number]; to: [number, number] }[] {
  const wanted = fold(query)
  if (!wanted.trim()) return []
  const text = fold(pieces.join(''))
  const starts: number[] = []
  let length = 0
  for (const piece of pieces) {
    starts.push(length)
    length += piece.length
  }
  const found: { from: [number, number]; to: [number, number] }[] = []
  let piece = 0
  const place = (at: number, end: boolean): [number, number] => {
    while (piece + 1 < pieces.length && (end ? starts[piece + 1] < at : starts[piece + 1] <= at)) piece++
    return [piece, at - starts[piece]]
  }
  for (let at = text.indexOf(wanted); at >= 0; at = text.indexOf(wanted, at + wanted.length)) {
    found.push({ from: place(at, false), to: place(at + wanted.length, true) })
  }
  return found
}

// Between a file's bytes and text, both ways, without losing a byte that was not edited.

export interface Encoding {
  /** A name TextDecoder knows. */
  name: string
  bom: boolean
}

/** The old one-byte encodings offered, by the languages whose spreadsheets write them. */
export const LEGACY: Record<string, { title: string; locales: string[] }> = {
  'windows-1252': { title: 'Western (Windows-1252)', locales: [] },
  'windows-1254': { title: 'Turkish (Windows-1254)', locales: ['tr', 'az'] },
  'windows-1250': { title: 'Central European (Windows-1250)', locales: ['pl', 'cs', 'sk', 'hu', 'sl', 'hr', 'ro', 'bs', 'sq'] },
  'windows-1251': { title: 'Cyrillic (Windows-1251)', locales: ['ru', 'uk', 'bg', 'be', 'sr', 'mk'] },
  'windows-1253': { title: 'Greek (Windows-1253)', locales: ['el'] },
  'windows-1257': { title: 'Baltic (Windows-1257)', locales: ['lt', 'lv', 'et'] }
}

const starts = (bytes: Uint8Array, ...mark: number[]) => mark.every((byte, i) => bytes[i] === byte)

const TURKISH = new Set([0xd0, 0xdd, 0xde, 0xf0, 0xfd, 0xfe])

/** Null when the bytes are not text at all. */
export function detect(bytes: Uint8Array, locale = 'en'): Encoding | null {
  if (starts(bytes, 0xef, 0xbb, 0xbf)) return { name: 'utf-8', bom: true }
  if (starts(bytes, 0xff, 0xfe)) return { name: 'utf-16le', bom: true }
  if (starts(bytes, 0xfe, 0xff)) return { name: 'utf-16be', bom: true }
  if (bytes.subarray(0, 4096).includes(0)) return null
  try {
    new TextDecoder('utf-8', { fatal: true }).decode(bytes)
    return { name: 'utf-8', bom: false }
  } catch {
    const language = locale.toLowerCase().split(/[-_]/)[0]
    const known = Object.keys(LEGACY).find((name) => LEGACY[name].locales.includes(language))
    // Western and Turkish differ in these six letters only, and Western ones are used in Icelandic alone.
    const turkish = language !== 'is' && language !== 'fo' && bytes.some((byte) => TURKISH.has(byte))
    return { name: known ?? (turkish ? 'windows-1254' : 'windows-1252'), bom: false }
  }
}

export function decode(bytes: Uint8Array, { name, bom }: Encoding): string {
  const text = new TextDecoder(name, { ignoreBOM: true }).decode(bom ? bytes.subarray(name === 'utf-8' ? 3 : 2) : bytes)
  // Some of these encodings have bytes without a character; they stand in private ones until written.
  return name in LEGACY && text.includes(HOLE) ? text.replaceAll(HOLE, (_, at: number) => String.fromCharCode(PRIVATE + bytes[at])) : text
}

const HOLE = '\ufffd'
const PRIVATE = 0xf700

const tables = new Map<string, Map<string, number>>()
function table(name: string): Map<string, number> {
  let known = tables.get(name)
  if (!known) {
    const all = decode(Uint8Array.from({ length: 256 }, (_, i) => i), { name, bom: false })
    tables.set(name, (known = new Map([...all].map((char, byte) => [char, byte]))))
  }
  return known
}

/** The first character the encoding has no place for. */
export function unwritable(text: string, { name }: Encoding): string | null {
  if (!(name in LEGACY)) return null
  const known = table(name)
  for (const char of text) if (!known.has(char)) return char
  return null
}

export function encode(text: string, { name, bom }: Encoding): Uint8Array<ArrayBuffer> {
  if (name === 'utf-8') return new TextEncoder().encode(bom ? `\ufeff${text}` : text) as Uint8Array<ArrayBuffer>
  if (name in LEGACY) {
    const known = table(name)
    const bytes = new Uint8Array(text.length)
    for (let i = 0; i < text.length; i++) bytes[i] = known.get(text[i]) ?? 0x3f
    return bytes
  }
  const from = bom ? 1 : 0
  const bytes = new Uint8Array((text.length + from) * 2)
  const view = new DataView(bytes.buffer)
  const little = name === 'utf-16le'
  if (bom) view.setUint16(0, 0xfeff, little)
  for (let i = 0; i < text.length; i++) view.setUint16((i + from) * 2, text.charCodeAt(i), little)
  return bytes
}

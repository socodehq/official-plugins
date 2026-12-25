// Zip packages: read lazily, with a hard cap on what is really inflated, and written back so that
// every part nobody changed keeps its exact compressed bytes.
import { Inflate, deflateSync } from 'fflate'

/** Larger parts are packed quickly: SOCode waits a second for the page before it saves. */
const FAST = 8 << 20

export type FileProblem = 'corrupt' | 'encrypted' | 'too-large'

export class FileError extends Error {
  problem: FileProblem
  constructor(problem: FileProblem) {
    super(problem)
    this.problem = problem
  }
}

const LOCAL = 0x04034b50
const CENTRAL = 0x02014b50
const END = 0x06054b50
const END64 = 0x06064b50
const LOCATOR64 = 0x07064b50
const MAX_PARTS = 10_000
const MAX_PART = 256 * 1024 * 1024
const MAX_TOTAL = 384 * 1024 * 1024
const PIECE = 32 * 1024

interface Part {
  name: string
  method: number
  flags: number
  time: number
  crc: number
  size: number
  raw: Uint8Array
}

const crcTable = Uint32Array.from({ length: 256 }, (_, n) => {
  for (let k = 0; k < 8; k++) n = n & 1 ? 0xedb88320 ^ (n >>> 1) : n >>> 1
  return n
})

export function crc32(bytes: Uint8Array): number {
  let crc = -1
  for (let i = 0; i < bytes.length; i++) crc = crcTable[(crc ^ bytes[i]) & 255] ^ (crc >>> 8)
  return ~crc >>> 0
}

const corrupt = (): never => {
  throw new FileError('corrupt')
}

export class Zip {
  parts = new Map<string, Part>()
  #folded = new Map<string, string>()
  #inflated = 0

  constructor(bytes: Uint8Array) {
    const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength)
    // The end record whose comment reaches exactly to the end; a signature inside a comment is not it.
    let end = bytes.length - 22
    const floor = Math.max(0, end - 0xffff)
    while (end >= floor && !(view.getUint32(end, true) === END && end + 22 + view.getUint16(end + 20, true) === bytes.length)) end--
    if (end < floor || end < 0) corrupt()
    const u64 = (at: number) => {
      if (at + 8 > bytes.length) corrupt()
      const value = Number(view.getBigUint64(at, true))
      return Number.isSafeInteger(value) ? value : corrupt()
    }
    let count = view.getUint16(end + 10, true)
    let at = view.getUint32(end + 16, true)
    if ((count === 0xffff || at === 0xffffffff) && end >= 20 && view.getUint32(end - 20, true) === LOCATOR64) {
      const record = u64(end - 12)
      if (record + 56 > bytes.length || view.getUint32(record, true) !== END64) corrupt()
      count = u64(record + 32)
      at = u64(record + 48)
    }
    if (count > MAX_PARTS) throw new FileError('too-large')
    const names = new TextDecoder()
    let declared = 0
    for (let i = 0; i < count; i++) {
      if (at + 46 > bytes.length || view.getUint32(at, true) !== CENTRAL) corrupt()
      const flags = view.getUint16(at + 8, true)
      const nameLength = view.getUint16(at + 28, true)
      const extraLength = view.getUint16(at + 30, true)
      let packed = view.getUint32(at + 20, true)
      let size = view.getUint32(at + 24, true)
      let local = view.getUint32(at + 42, true)
      const name = names.decode(bytes.subarray(at + 46, at + 46 + nameLength))
      const extraEnd = at + 46 + nameLength + extraLength
      if (extraEnd > bytes.length) corrupt()
      for (let x = at + 46 + nameLength; x + 4 <= extraEnd; x += 4 + view.getUint16(x + 2, true)) {
        if (view.getUint16(x, true) !== 1) continue
        let field = x + 4
        const next = () => u64((field += 8) - 8)
        if (size === 0xffffffff) size = next()
        if (packed === 0xffffffff) packed = next()
        if (local === 0xffffffff) local = next()
      }
      if (flags & 1) throw new FileError('encrypted')
      if (local + 30 > bytes.length || view.getUint32(local, true) !== LOCAL) corrupt()
      const start = local + 30 + view.getUint16(local + 26, true) + view.getUint16(local + 28, true)
      if (start + packed > bytes.length) corrupt()
      declared += size
      if (this.parts.has(name)) corrupt()
      this.parts.set(name, {
        name,
        flags: flags & 0x0800,
        method: view.getUint16(at + 10, true),
        time: view.getUint32(at + 12, true),
        crc: view.getUint32(at + 16, true),
        size,
        raw: bytes.subarray(start, start + packed)
      })
      this.#folded.set(name.toLowerCase(), name)
      at = extraEnd + view.getUint16(at + 32, true)
    }
    if (declared > MAX_TOTAL * 4) throw new FileError('too-large')
  }

  /** The part's name as the package spells it; Office matches names without case. */
  find(name: string): string | null {
    const clean = name.replace(/^\/+/, '')
    return this.parts.has(clean) ? clean : (this.#folded.get(clean.toLowerCase()) ?? null)
  }

  bytes(name: string): Uint8Array | null {
    const key = this.find(name)
    if (key === null) return null
    const part = this.parts.get(key)!
    if (part.size > MAX_PART || this.#inflated + part.size > MAX_TOTAL) throw new FileError('too-large')
    this.#inflated += part.size
    if (part.method === 0) return part.raw.length === part.size ? part.raw : corrupt()
    if (part.method !== 8) corrupt()
    // Only bytes that really come out count: more than the declared size is a lie, and refused.
    const out = new Uint8Array(part.size)
    let length = 0
    try {
      const inflate = new Inflate((chunk) => {
        if (length + chunk.length > out.length) throw new FileError('corrupt')
        out.set(chunk, length)
        length += chunk.length
      })
      for (let i = 0; i < part.raw.length; i += PIECE) {
        inflate.push(part.raw.subarray(i, i + PIECE), i + PIECE >= part.raw.length)
      }
    } catch (error) {
      if (error instanceof FileError) throw error
      corrupt()
    }
    return length === part.size ? out : corrupt()
  }

  text(name: string): string | null {
    const bytes = this.bytes(name)
    if (!bytes) return null
    const code = bytes[0] === 0xff && bytes[1] === 0xfe ? 'utf-16le' : bytes[0] === 0xfe && bytes[1] === 0xff ? 'utf-16be' : 'utf-8'
    return new TextDecoder(code).decode(bytes)
  }

  /** The package with some parts replaced and some left out, in the same order. */
  write(replaced: Map<string, string>, removed: Set<string> = new Set()): Uint8Array {
    const encoder = new TextEncoder()
    const list: Part[] = []
    for (const part of this.parts.values()) {
      if (removed.has(part.name)) continue
      const text = replaced.get(part.name)
      if (text === undefined) list.push(part)
      else {
        const data = encoder.encode(text.replace(/^(<\?xml[^>]*encoding=["'])utf-16[^"']*/i, '$1UTF-8'))
        list.push({ ...part, method: 8, crc: crc32(data), size: data.length, raw: deflateSync(data, { level: data.length > FAST ? 1 : 6 }) })
      }
    }
    const names = list.map((part) => encoder.encode(part.name))
    const total = list.reduce((sum, part, i) => sum + 76 + names[i].length * 2 + part.raw.length, 22)
    const out = new Uint8Array(total)
    const view = new DataView(out.buffer)
    const offsets: number[] = []
    let at = 0
    const shared = (part: Part, nameLength: number) => {
      view.setUint16(at, 20, true)
      view.setUint16(at + 2, part.flags, true)
      view.setUint16(at + 4, part.method, true)
      view.setUint32(at + 6, part.time, true)
      view.setUint32(at + 10, part.crc, true)
      view.setUint32(at + 14, part.raw.length, true)
      view.setUint32(at + 18, part.size, true)
      view.setUint16(at + 22, nameLength, true)
    }
    list.forEach((part, i) => {
      offsets.push(at)
      view.setUint32(at, LOCAL, true)
      at += 4
      shared(part, names[i].length)
      at += 26
      out.set(names[i], at)
      out.set(part.raw, at + names[i].length)
      at += names[i].length + part.raw.length
    })
    const directory = at
    list.forEach((part, i) => {
      view.setUint32(at, CENTRAL, true)
      view.setUint16(at + 4, 20, true)
      at += 6
      shared(part, names[i].length)
      view.setUint32(at + 36, offsets[i], true)
      at += 40
      out.set(names[i], at)
      at += names[i].length
    })
    view.setUint32(at, END, true)
    view.setUint16(at + 8, list.length, true)
    view.setUint16(at + 10, list.length, true)
    view.setUint32(at + 12, at - directory, true)
    view.setUint32(at + 16, directory, true)
    return out
  }
}

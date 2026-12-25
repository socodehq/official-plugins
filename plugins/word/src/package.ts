// The checked parts of a .docx, and the small face of JSZip that docx-preview reads them through.
import { FileError, Zip } from './zip.ts'

export type Parts = Map<string, Uint8Array>

/** Turned into a page this is many times larger, so text has a lower limit than pictures. */
const MAX_XML = 64 * 1024 * 1024
const SIGNATURE = [0xd0, 0xcf, 0x11, 0xe0]

/** Every part, inflated for real. Refuses what is no Word document. */
export function unpack(bytes: Uint8Array): Parts {
  // Office wraps files with a password in its old container.
  if (SIGNATURE.every((byte, i) => bytes[i] === byte)) throw new FileError('encrypted')
  const zip = new Zip(bytes)
  const parts: Parts = new Map()
  for (const { name, size } of zip.parts.values()) {
    if (name.endsWith('/')) continue
    if (/\.(xml|rels)$/i.test(name) && size > MAX_XML) throw new FileError('too-large')
    // Macros and embedded files are never shown.
    if (/\.(bin|exe|dll)$/i.test(name) || /\/embeddings\//i.test(name)) continue
    parts.set(name.replace(/^\/+/, ''), zip.bytes(name)!)
  }
  const has = (name: string) => [...parts.keys()].some((key) => key.toLowerCase() === name)
  if (!has('_rels/.rels') || !has('[content_types].xml')) throw new FileError('corrupt')
  return parts
}

export function decode(bytes: Uint8Array): string {
  const code = bytes[0] === 0xff && bytes[1] === 0xfe ? 'utf-16le' : bytes[0] === 0xfe && bytes[1] === 0xff ? 'utf-16be' : 'utf-8'
  return new TextDecoder(code).decode(bytes)
}

export default class PartsAsZip {
  static async loadAsync(parts: Parts): Promise<PartsAsZip> {
    return new PartsAsZip(parts)
  }

  files: Record<string, { async(type: string): Promise<unknown> } | undefined>

  constructor(parts: Parts) {
    const folded = new Map([...parts].map(([name, bytes]) => [name.toLowerCase(), bytes]))
    this.files = new Proxy({}, {
      get(_, name) {
        const bytes = parts.get(String(name)) ?? folded.get(String(name).toLowerCase())
        return bytes && { async: async (type: string) => (type === 'string' ? decode(bytes) : type === 'blob' ? new Blob([bytes as BlobPart]) : bytes) }
      }
    })
  }
}

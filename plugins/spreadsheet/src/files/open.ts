import type { Book } from '../core/model.ts'
import { FileError, Zip } from '../core/zip.ts'
import { readLegacy } from './read-legacy.ts'
import { readOds } from './read-ods.ts'
import { readXlsx, workbookPart } from './read-xlsx.ts'

export interface Opened {
  book: Book
  /** The package, for formats that can be saved. */
  zip: Zip | null
}

/** Opens a workbook by what its bytes are; the file's name may say something else. */
export function openBook(bytes: Uint8Array): Opened {
  const starts = (...head: number[]) => head.every((byte, i) => bytes[i] === byte)
  if (starts(0x50, 0x4b)) {
    const zip = new Zip(bytes)
    if (zip.find('content.xml')) return { book: readOds(zip), zip }
    if (/\.bin$/i.test(workbookPart(zip) ?? '') || zip.find('xl/workbook.bin')) {
      // SheetJS inflates by itself; checking every part first keeps a bomb out.
      for (const name of zip.parts.keys()) if (/\.(?:bin|xml|rels)$/i.test(name)) zip.bytes(name)
      return { book: readLegacy(bytes, 'xlsb'), zip: null }
    }
    return { book: readXlsx(zip), zip }
  }
  if (starts(0xd0, 0xcf, 0x11, 0xe0)) {
    // An encrypted .xlsx is a compound file with a stream of this name, in UTF-16.
    if (includes(bytes, 'EncryptedPackage')) throw new FileError('encrypted')
    return { book: readLegacy(bytes, 'xls'), zip: null }
  }
  // Workbooks older than compound files begin with a BOF record; others are really XML or HTML.
  const biff = bytes[0] === 0x09 && [0, 2, 4, 8].includes(bytes[1])
  const head = new TextDecoder(bytes[1] === 0 || starts(0xff, 0xfe) ? 'utf-16le' : 'utf-8').decode(bytes.subarray(0, 4096)).trimStart()
  if (biff || /^<(?:\?xml|html|table|!doctype|\w+:?workbook)/i.test(head)) return { book: readLegacy(bytes, 'xls'), zip: null }
  throw new FileError('corrupt')
}

function includes(bytes: Uint8Array, name: string): boolean {
  const wanted = Uint8Array.from([...name].flatMap((letter) => [letter.charCodeAt(0), 0]))
  // Names of streams are in the directory, on 128-byte steps.
  for (let at = 0; at + wanted.length <= bytes.length; at += 128) if (wanted.every((byte, i) => bytes[at + i] === byte)) return true
  return false
}

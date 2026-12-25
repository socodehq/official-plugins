import assert from 'node:assert/strict'
import { test } from 'node:test'
import { strToU8, zipSync } from 'fflate'
import { matches } from '../src/match.ts'
import PartsAsZip, { decode, unpack } from '../src/package.ts'
import { placesOf, widthOf } from '../src/tabs.ts'

const file = (parts: Record<string, string>) => zipSync(Object.fromEntries(Object.entries({ '[Content_Types].xml': '<Types/>', '_rels/.rels': '<Relationships/>', ...parts }).map(([name, text]) => [name, strToU8(text)])))

test('unpacks a document and leaves programs in it alone', async () => {
  const parts = unpack(file({ 'word/document.xml': 'x', 'word/vbaProject.bin': 'macro', 'word/embeddings/a.xlsx': 'y' }))
  assert.deepEqual([...parts.keys()], ['[Content_Types].xml', '_rels/.rels', 'word/document.xml'])
  const zip = await PartsAsZip.loadAsync(parts)
  assert.equal(await zip.files['Word/Document.xml']!.async('string'), 'x')
  assert.equal(zip.files['nothing'], undefined)
})

test('refuses what is no document', () => {
  assert.throws(() => unpack(strToU8('hello')), { problem: 'corrupt' })
  assert.throws(() => unpack(zipSync({ a: strToU8('b') })), { problem: 'corrupt' })
  assert.throws(() => unpack(Uint8Array.from([0xd0, 0xcf, 0x11, 0xe0, 0xa1, 0xb1])), { problem: 'encrypted' })
  // A part that says it is smaller than it is.
  const lie = file({ 'word/document.xml': 'x'.repeat(5000) })
  const view = new DataView(lie.buffer)
  for (let i = 0; i < lie.length - 46; i++) if (view.getUint32(i, true) === 0x02014b50 && view.getUint32(i + 24, true) === 5000) view.setUint32(i + 24, 10, true)
  assert.throws(() => unpack(lie), { problem: 'corrupt' })
})

test('reads UTF-16 parts', () => {
  assert.equal(decode(Uint8Array.from([0xff, 0xfe, 0x41, 0, 0x5f, 1])), 'A\u015f')
})

test('finds text across runs, without case, any space', () => {
  assert.deepEqual(matches(['He', 'llo w', 'orld'], 'LO W'), [{ from: [1, 1], to: [1, 5] }])
  assert.deepEqual(matches(['a\u00a0b', 'ab a b'], 'a b'), [{ from: [0, 0], to: [0, 3] }, { from: [1, 3], to: [1, 6] }])
  assert.deepEqual(matches(['ab', 'cd'], 'bc'), [{ from: [0, 1], to: [1, 1] }])
  assert.equal(matches(['\u0130stanbul'], 'istanbul').length, 1)
  assert.deepEqual(matches(['abc'], ' '), [])
})

test('tabs reach their stops', () => {
  const right = placesOf([{ position: '468pt', style: 'right', leader: 'dot' }], 48, 0, 624)
  assert.deepEqual(widthOf(right, 100, 24, 624), { width: 500, leader: 'dot' })
  // Text already past the custom stop goes to the next even one.
  assert.deepEqual(widthOf(placesOf([{ position: '36pt', style: 'left', leader: null }], 48, 0, 624), 60, 0, 624), { width: 36, leader: null })
  assert.equal(widthOf(placesOf(undefined, 48, 30, 624), 10, 0, 624).width, 20)
})

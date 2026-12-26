import assert from 'node:assert/strict'
import { test } from 'node:test'
import { decode, detect, encode, LEGACY, unwritable } from '../src/encoding.ts'

const text = 'name,city\nAy\u015fe,\u0130zmir\n'

test('every encoding is found and written back byte for byte', () => {
  for (const [encoding, locale] of [
    [{ name: 'utf-8', bom: false }, 'en'], [{ name: 'utf-8', bom: true }, 'en'], [{ name: 'utf-16le', bom: true }, 'en'],
    [{ name: 'utf-16be', bom: true }, 'en'], [{ name: 'windows-1254', bom: false }, 'tr-TR']
  ] as const) {
    const bytes = encode(text, encoding)
    assert.deepEqual(detect(bytes, locale), encoding)
    assert.equal(decode(bytes, encoding), text)
  }
})

test('Turkish letters are told from Western ones', () => {
  const bytes = encode(text, { name: 'windows-1254', bom: false })
  assert.equal(detect(bytes, 'en')?.name, 'windows-1254')
  assert.equal(detect(bytes, 'is')?.name, 'windows-1252')
  assert.equal(detect(encode('caf\u00e9', { name: 'windows-1252', bom: false }), 'en')?.name, 'windows-1252')
})

test('one-byte encodings lose no byte', () => {
  const all = Uint8Array.from({ length: 256 }, (_, i) => i)
  for (const name of Object.keys(LEGACY)) {
    const encoding = { name, bom: false }
    assert.deepEqual(encode(decode(all, encoding), encoding), all, name)
  }
})

test('characters without a place are named', () => {
  assert.equal(unwritable('caf\u00e9', { name: 'windows-1252', bom: false }), null)
  assert.equal(unwritable('Ay\u015fe', { name: 'windows-1252', bom: false }), '\u015f')
  assert.equal(unwritable('\u015f', { name: 'utf-8', bom: false }), null)
})

test('bytes that are not text are refused', () => {
  assert.equal(detect(Uint8Array.of(80, 75, 3, 4, 0, 0)), null)
})

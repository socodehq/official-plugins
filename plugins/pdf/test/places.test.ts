import assert from 'node:assert/strict'
import { test } from 'node:test'
import { pageFor, recall, remember } from '../src/places.ts'

const store = () => {
  const held = new Map<string, string>()
  return { getItem: (key: string) => held.get(key) ?? null, setItem: (key: string, value: string) => void held.set(key, value) }
}
const place = (page: number) => ({ page, left: 0, top: 700, scale: 'page-width', rotation: 0 })

test('a document opens where it was left', () => {
  const kept = store()
  remember(kept, 'a', place(3))
  remember(kept, 'b', place(9))
  remember(kept, 'a', place(4))
  assert.deepEqual(recall(kept, 'a'), place(4))
  assert.deepEqual(recall(kept, 'b'), place(9))
  assert.equal(recall(kept, 'c'), undefined)
})

test('only the last hundred documents are kept', () => {
  const kept = store()
  for (let i = 0; i < 130; i++) remember(kept, `d${i}`, place(i))
  assert.equal(recall(kept, 'd29'), undefined)
  assert.equal(recall(kept, 'd30')?.page, 30)
})

test('damaged storage is an empty one', () => {
  const kept = store()
  kept.setItem('places', '{nope')
  assert.equal(recall(kept, 'a'), undefined)
  kept.setItem('places', '{}')
  assert.equal(recall(kept, 'a'), undefined)
})

test('a typed page is a printed label first, then a number in bounds', () => {
  assert.equal(pageFor('IV', ['i', 'ii', 'iii', 'iv', '1'], 5), 4)
  assert.equal(pageFor('1', ['i', 'ii', 'iii', 'iv', '1'], 5), 5)
  assert.equal(pageFor(' 3 ', null, 5), 3)
  assert.equal(pageFor('99', null, 5), 5)
  assert.equal(pageFor('0', null, 5), 1)
  assert.equal(pageFor('x', null, 5), null)
  assert.equal(pageFor('', ['', ''], 2), null)
})

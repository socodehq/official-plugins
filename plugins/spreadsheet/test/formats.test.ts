import assert from 'node:assert/strict'
import { test } from 'node:test'
import { zipSync } from 'fflate'
import { utils, write, type BookType } from 'xlsx'
import { Zip } from '../src/core/zip.ts'
import { Engine } from '../src/engine.ts'
import { grid, ods, pack, partText, xlsx } from './files.ts'

const problem = (bytes: Uint8Array) => (new Engine().open(bytes) as { problem?: string }).problem
const text = (engine: Engine, r: number, c: number, sheet = 0) => engine.cells(sheet, { r0: r, c0: c, r1: r, c1: c })[0]?.[2] ?? ''
const open = (bytes: Uint8Array) => {
  const engine = new Engine()
  assert.equal((engine.open(bytes) as { problem?: string }).problem, undefined)
  return engine
}

test('damaged, encrypted and hostile files are refused by name', () => {
  assert.equal(problem(new Uint8Array()), 'corrupt')
  assert.equal(problem(new TextEncoder().encode('a,b\n1,2')), 'corrupt')
  const good = xlsx({ sheets: { S: grid([[1]]) } })
  assert.equal(problem(good.slice(0, good.length - 30)), 'corrupt')
  assert.equal(problem(pack({ 'word/document.xml': 'x' })), 'corrupt')
  const secret = new Uint8Array(1024)
  secret.set([0xd0, 0xcf, 0x11, 0xe0])
  secret.set([...'EncryptedPackage'].flatMap((c) => [c.charCodeAt(0), 0]), 640)
  assert.equal(problem(secret), 'encrypted')
  assert.equal(problem(ods('<table:table/>', { 'META-INF/manifest.xml': '<manifest:encryption-data/>' })), 'encrypted')
})

test('sizes a zip declares are not trusted', () => {
  const bytes = zipSync({ 'a.xml': new Uint8Array(100_000) })
  const view = new DataView(bytes.buffer)
  const directory = view.getUint32(bytes.length - 6, true)
  view.setUint32(directory + 24, 10, true)
  assert.throws(() => new Zip(bytes).bytes('a.xml'), { problem: 'corrupt' })
  view.setUint32(directory + 24, 0x7fffffff, true)
  assert.throws(() => new Zip(bytes).bytes('a.xml'), { problem: 'too-large' })
  const rows = `<table:table table:name="S"><table:table-row table:number-rows-repeated="1000000"><table:table-cell table:number-columns-repeated="1000" office:value-type="float" office:value="1"/></table:table-row></table:table>`
  assert.equal(problem(ods(rows)), 'too-large')
})

test('old and binary formats open, but only to look at', () => {
  const sheet = utils.aoa_to_sheet([['a', 1.5], ['b', 2]])
  sheet['!merges'] = [{ s: { r: 2, c: 0 }, e: { r: 2, c: 1 } }]
  const book = utils.book_new()
  utils.book_append_sheet(book, sheet, 'S')
  for (const type of ['xls', 'xlsb', 'biff5', 'xlml'] as BookType[]) {
    const engine = new Engine()
    const opened = engine.open(new Uint8Array(write(book, { type: 'array', bookType: type })))
    assert.equal('editable' in opened && opened.editable, false, type)
    assert.equal(text(engine, 0, 1), '1.5', type)
    assert.match(engine.type(0, 0, 0, 'x').message!, /read-only/)
  }
})

const cell = (value: number, more = '') => `<table:table-cell office:value-type="float" office:value="${value}"${more}><text:p>${value}</text:p></table:table-cell>`
const SHEET = `<table:table table:name="One" table:style-name="ta1"><table:table-column table:style-name="co1"/><table:table-column table:style-name="co2" table:number-columns-repeated="1023"/>` +
  `<table:table-row table:style-name="ro1">${cell(1)}${cell(2, ' table:number-columns-repeated="3"')}<table:table-cell table:number-columns-repeated="1020"/></table:table-row>` +
  `<table:table-row table:number-rows-repeated="3">${cell(7)}<table:table-cell table:number-columns-repeated="1023"/></table:table-row>` +
  `<table:table-row><table:table-cell table:formula="of:=SUM([.A1:.A4])" office:value-type="float" office:value="22"><text:p>22</text:p></table:table-cell><table:table-cell office:value-type="percentage" office:value="0.5"><text:p>50 %</text:p></table:table-cell><table:table-cell office:value-type="date" office:date-value="2026-01-31"><office:annotation><text:p>note</text:p></office:annotation><text:p>31 Jan</text:p></table:table-cell><table:table-cell office:value-type="string"><text:p>two<text:s text:c="2"/>words</text:p><text:p>line</text:p></table:table-cell><table:table-cell table:number-columns-repeated="1020"/></table:table-row>` +
  `<table:table-row table:number-rows-repeated="1048571"><table:table-cell table:number-columns-repeated="1024"/></table:table-row></table:table>`

test('.ods: repeats, spans and the text the file shows', () => {
  const engine = open(ods(SHEET))
  assert.deepEqual([text(engine, 0, 3), text(engine, 3, 0), text(engine, 4, 1), text(engine, 4, 2), text(engine, 4, 3)], ['2', '7', '50 %', '31 Jan', 'two  words\nline'])
  assert.equal(engine.cell(0, 4, 0).edit, '=SUM(A1:A4)')
})

test('.ods: an edit splits a run and leaves the rest', () => {
  const bytes = ods(SHEET, { 'styles.xml': 'styles' })
  const engine = open(bytes)
  engine.type(0, 2, 0, '10')
  engine.type(0, 0, 2, 'a  b')
  engine.type(0, 4, 2, '2026-02-01')
  const xml = partText(engine.save().bytes, 'content.xml')
  assert.match(xml, /<table:table-row>.{0,120}office:value="7".{0,250}<table:table-row><table:table-cell office:value-type="float" office:value="10"><text:p>10</s)
  assert.match(xml, /office:value="2"><text:p>2<\/text:p><\/table:table-cell><table:table-cell office:value-type="string"><text:p>a<text:s text:c="2"\/>b/)
  assert.match(xml, /table:formula="of:=SUM\(\[.A1:.A4\]\)" office:value-type="float" office:value="25"/)
  assert.match(xml, /office:date-value="2026-02-01"><office:annotation><text:p>note<\/text:p><\/office:annotation><text:p>/)
  assert.match(xml, /number-rows-repeated="1048571"/)
  const again = open(engine.save().bytes)
  assert.deepEqual([text(again, 1, 0), text(again, 2, 0), text(again, 3, 0), text(again, 4, 0), text(again, 0, 2), text(again, 0, 3)], ['7', '10', '7', '25', 'a  b', '2'])
  while (engine.undo());
  assert.equal(engine.save().bytes, bytes)
})

const total = (xml: string, name: string, count: string) =>
  [...xml.matchAll(new RegExp(`<table:${name}\\b[^>]*>`, 'g'))].reduce((sum, [tag]) => sum + Number(new RegExp(`${count}="(\\d+)"`).exec(tag)?.[1] ?? 1), 0)

test('.ods: rows and columns move, and the sheet stays within its limits', () => {
  const names = '<table:named-expressions><table:named-range table:name="n" table:base-cell-address="$One.$A$1" table:cell-range-address="$One.$A$5"/></table:named-expressions>'
  const plain = SHEET.replace(/<office:annotation>.*?<\/office:annotation>/, '')
  const engine = open(ods(`${plain}<table:table table:name="Two"><table:table-row><table:table-cell table:formula="of:=[$One.A5]" office:value-type="float" office:value="22"/></table:table-row></table:table>`, {}, names))
  assert.ok(engine.shift(0, 'row', 2, 2).ok)
  engine.type(0, 2, 0, '100')
  assert.ok(engine.shift(0, 'col', 0, 1).ok)
  const saved = engine.save().bytes
  const xml = partText(saved, 'content.xml')
  assert.match(xml, /table:formula="of:=\[\$One.B7\]" office:value-type="float" office:value="122"/)
  assert.match(xml, /table:cell-range-address="\$One.\$B\$7"/)
  assert.equal(total(xml.split('table:name="Two"')[0], 'table-row', 'number-rows-repeated'), 1048576)
  const again = open(saved)
  assert.deepEqual([text(again, 0, 0), text(again, 0, 1), text(again, 1, 1), text(again, 2, 1), text(again, 3, 1), text(again, 4, 1), text(again, 6, 1)], ['', '1', '7', '100', '', '7', '122'])
  assert.ok(engine.shift(0, 'row', 6, -1).ok)
  assert.equal(text(engine, 0, 0, 1), '#REF!')
})

test('.ods: what stops row changes', () => {
  assert.match(open(ods(SHEET)).shift(0, 'row', 0, 1).message!, /comments/)
  const merged = `<table:table table:name="S"><table:table-row>${cell(1, ' table:number-rows-spanned="2" table:number-columns-spanned="1"')}</table:table-row><table:table-row><table:covered-table-cell/></table:table-row></table:table>`
  const engine = open(ods(merged))
  assert.match(engine.shift(0, 'row', 1, 1).message!, /merged/)
  assert.ok(engine.shift(0, 'row', 0, 1).ok)
})

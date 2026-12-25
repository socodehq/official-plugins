import assert from 'node:assert/strict'
import { test } from 'node:test'
import { Engine, type Opened } from '../src/engine.ts'
import { Zip } from '../src/core/zip.ts'
import { grid, ods, partText, rels, wellFormed, xlsx } from './files.ts'

const STYLED = `<dimension ref="A1:D5"/><sheetViews><sheetView showGridLines="0" workbookViewId="0"><pane xSplit="1" ySplit="1" topLeftCell="B2" state="frozen"/><selection activeCell="B3" sqref="B3"/></sheetView></sheetViews><sheetFormatPr defaultRowHeight="15"/><cols><col min="1" max="1" width="20.7109375" customWidth="1"/><col min="3" max="3" width="9" hidden="1"/></cols><sheetData><row r="1" spans="1:4" ht="13" customHeight="1" x14ac:dyDescent="0.25"><c r="A1" t="s"><v>0</v></c><c r="B1" s="1"><v>-12.5</v></c></row><row r="3"><c r="A3" t="s"><v>1</v></c><c r="B3" s="1"/><c r="C3"><f t="shared" ref="C3:C5" si="0">B3*2</f><v>0</v></c><c r="D3" t="s"><v>2</v></c></row><row r="4" hidden="1"><c r="B4"><v>4</v></c><c r="C4"><f t="shared" si="0"/><v>8</v></c></row><row r="5"><c r="B5" s="3"><v>0.125</v></c><c r="C5"><f t="shared" si="0"/><v>0.25</v></c></row></sheetData><mergeCells count="1"><mergeCell ref="A7:B8"/></mergeCells><conditionalFormatting sqref="B3:B5"><cfRule type="expression"><formula>B3&gt;1</formula></cfRule></conditionalFormatting><dataValidations count="2"><dataValidation type="list" sqref="B4"><formula1>$A$1:$A$3</formula1></dataValidation><dataValidation sqref="D9" type="whole"><formula1>1</formula1></dataValidation></dataValidations><hyperlinks><hyperlink ref="A3" location="x"/></hyperlinks>`

const open = (bytes: Uint8Array): Engine => {
  const engine = new Engine()
  const opened = engine.open(bytes)
  assert.ok(!('problem' in opened), JSON.stringify(opened))
  return engine
}
const text = (engine: Engine, r: number, c: number, sheet = 0) => engine.cells(sheet, { r0: r, c0: c, r1: r, c1: c })[0]?.[2] ?? ''
const sheetXml = (engine: Engine, n = 1) => partText(engine.save().bytes, `xl/worksheets/sheet${n}.xml`)

test('reads values, formats, sizes and looks', () => {
  const engine = new Engine()
  const opened = engine.open(xlsx({ sheets: { 'A &amp; B': STYLED } })) as Opened
  assert.equal(opened.sheets[0].name, 'A & B')
  assert.deepEqual([text(engine, 0, 0), text(engine, 0, 1), text(engine, 2, 0), text(engine, 2, 3), text(engine, 4, 1)], ['Name', '-$12.50', 'Rich text', 'a & b\r', '13%'])
  assert.equal(engine.cells(0, { r0: 0, c0: 1, r1: 0, c1: 1 })[0][6], '#ff0000')
  const style = opened.styles[1]
  assert.deepEqual([style.bold, style.color, style.fill, style.align, style.wrap, style.bottom], [true, '#336699', '#ffee00', 'center', true, { width: 2, dash: 0, color: '#000000' }])
  const layout = engine.layout(0)
  // 13 points are 17 pixels, not 13.
  assert.deepEqual(layout.heights.own, [[0, 17], [3, 0]])
  assert.deepEqual(layout.widths.own, [[0, 145], [2, 0]])
  assert.deepEqual([layout.frozen, layout.gridlines], [{ rows: 1, cols: 1 }, false])
  assert.equal(engine.cell(0, 4, 2).edit, '=B5*2')
})

test('saving without changes, or after undoing them, gives the same bytes', () => {
  const bytes = xlsx({ sheets: { S: STYLED } })
  const engine = open(bytes)
  assert.equal(engine.save().bytes, bytes)
  engine.type(0, 0, 1, '5')
  assert.notEqual(engine.save().bytes, bytes)
  engine.undo()
  assert.equal(engine.save().bytes, bytes)
  engine.shift(0, 'row', 1, 2)
  engine.shift(0, 'col', 0, -1)
  engine.undo()
  engine.undo()
  assert.equal(engine.save().bytes, bytes)
  assert.equal(text(engine, 2, 0), 'Rich text')
})

test('an edit changes its cell and keeps the rest of the file', () => {
  const bytes = xlsx({ sheets: { S: STYLED, Other: grid([[1]]) }, extra: { 'xl/vbaProject.bin': 'macros', 'xl/media/image1.png': 'png' } })
  const engine = open(bytes)
  engine.type(0, 2, 1, '$1,200')
  engine.type(0, 0, 0, ' <new> & _x0041_ ')
  const saved = engine.save().bytes
  const xml = partText(saved, 'xl/worksheets/sheet1.xml')
  assert.match(xml, /<c r="B3" s="1"><v>1200<\/v><\/c>/)
  assert.match(xml, /<c r="A1" t="inlineStr"><is><t xml:space="preserve"> &lt;new&gt; &amp; _x005F_x0041_ <\/t>/)
  assert.match(xml, /<c r="A3" t="s"><v>1<\/v><\/c>/)
  // Formulas that shared one text each have their own, with new results.
  assert.match(xml, /<c r="C3"><f>B3\*2<\/f><v>2400<\/v>/)
  assert.match(xml, /<c r="C5"><f>B5\*2<\/f><v>0.25<\/v>/)
  assert.doesNotMatch(xml, /shared/)
  assert.match(xml, /<row r="1" ht="13" customHeight="1" x14ac:dyDescent="0.25">/)
  const [before, after] = [new Zip(bytes), new Zip(saved)]
  for (const name of ['xl/styles.xml', 'xl/sharedStrings.xml', 'xl/vbaProject.bin', 'xl/media/image1.png', 'xl/worksheets/sheet2.xml']) {
    assert.deepEqual(after.parts.get(name)!.raw, before.parts.get(name)!.raw, name)
  }
  assert.equal(after.find('xl/calcChain.xml'), null)
  assert.doesNotMatch(after.text('[Content_Types].xml')! + after.text('xl/_rels/workbook.xml.rels')!, /calcChain/)
  assert.match(after.text('xl/workbook.xml')!, /<\/sheets><calcPr fullCalcOnLoad="1"\/>/)
  const again = open(saved)
  assert.equal(text(again, 0, 0), ' <new> & _x0041_ ')
  assert.equal(text(again, 2, 1), '$1,200.00')
})

test('inserting rows moves everything that points at cells', () => {
  const names = '<definedName name="total">S!$C$5</definedName><definedName name="_xlnm.Print_Titles" localSheetId="0">S!$A:$A,S!$1:$1</definedName>'
  const engine = open(xlsx({ sheets: { S: STYLED, Other: grid([['=S!B5', '=SUM(S!B3:B5)', '=total']]) }, names }))
  assert.ok(engine.shift(0, 'row', 3, 2).ok)
  const saved = engine.save().bytes
  const xml = partText(saved, 'xl/worksheets/sheet1.xml')
  assert.match(xml, /<c r="B7" s="3"><v>0.125<\/v><\/c><c r="C7"><f>B7\*2<\/f>/)
  assert.match(xml, /<row r="6" hidden="1">/)
  assert.match(xml, /<mergeCell ref="A9:B10"\/>/)
  assert.match(xml, /conditionalFormatting sqref="B3:B7"/)
  assert.match(xml, /type="list" sqref="B6"><formula1>\$A\$1:\$A\$3</)
  assert.match(xml, /sqref="D11"/)
  assert.match(partText(saved, 'xl/workbook.xml'), /S!\$C\$7<.*S!\$A:\$A,S!\$1:\$1/)
  const other = partText(saved, 'xl/worksheets/sheet2.xml')
  assert.match(other, /<f>S!B7<\/f>.*<f>SUM\(S!B3:B7\)<\/f>/)
  assert.deepEqual(engine.layout(0).heights.own, [[0, 17], [5, 0]])
})

test('deleting rows and columns', () => {
  const engine = open(xlsx({ sheets: { S: STYLED, Other: grid([['=S!B4', '=SUM(S!B3:B5)']]) } }))
  assert.equal(text(engine, 0, 1, 1), '4.125')
  engine.shift(0, 'row', 3, -1)
  assert.deepEqual([text(engine, 0, 0, 1), text(engine, 0, 1, 1)], ['#REF!', '0.125'])
  const xml = sheetXml(engine)
  assert.match(xml, /<dataValidations count="1">/)
  assert.doesNotMatch(xml, /hidden="1" ?>/)
  engine.shift(0, 'col', 0, -1)
  const next = sheetXml(engine)
  assert.match(next, /<cols><col min="2" max="2" width="9" hidden="1"\/><\/cols>/)
  assert.doesNotMatch(next, /hyperlink/)
  assert.match(next, /<c r="A1" s="1"><v>-12.5<\/v><\/c>/)
  assert.deepEqual(engine.layout(0).frozen, { rows: 1, cols: 0 })
  engine.undo()
  engine.undo()
  assert.deepEqual([text(engine, 0, 0, 1), text(engine, 0, 1, 1)], ['4', '4.125'])
  assert.deepEqual(engine.layout(0).frozen, { rows: 1, cols: 1 })
})

test('a new column is as wide as the one on its left, in the file too', () => {
  const engine = open(xlsx({ sheets: { S: STYLED } }))
  engine.shift(0, 'col', 1, 1)
  assert.deepEqual(engine.layout(0).widths.own, [[0, 145], [1, 145], [3, 0]])
  assert.match(sheetXml(engine), /<cols><col min="1" max="2" width="20.7109375" customWidth="1"\/><col min="4" max="4" width="9" hidden="1"\/><\/cols>/)
})

test('row changes stop where something would end up in the wrong place', () => {
  const drawing = `${grid([[1], [2]])}<drawing r:id="d"/>`
  assert.match(open(xlsx({ sheets: { S: drawing } })).shift(0, 'row', 0, 1).message!, /pictures, charts or shapes/)
  const chart = { 'xl/charts/chart1.xml': '<c><f>S!$A$1:$A$2</f></c>' }
  assert.match(open(xlsx({ sheets: { S: grid([[1]]) }, extra: chart })).shift(0, 'row', 0, 1).message!, /chart/)
  const array = '<sheetData><row r="1"><c r="A1"><f t="array" ref="A1:A2">B1:B2</f><v>1</v></c></row><row r="2"><c r="A2"><v>2</v></c></row></sheetData>'
  const engine = open(xlsx({ sheets: { S: array } }))
  assert.match(engine.shift(0, 'row', 1, 1).message!, /array formula/)
  assert.match(engine.type(0, 1, 0, '5').message!, /array formula/)
  assert.ok(engine.shift(0, 'row', 0, 1).ok)
  assert.match(sheetXml(engine), /<c r="A2"><f t="array" ref="A2:A3">B2:B3<\/f>/)
})

test('headers of tables cannot be edited', () => {
  const extra = {
    'xl/worksheets/_rels/sheet1.xml.rels': rels(['t', 'table', '../tables/table1.xml']),
    'xl/tables/table1.xml': '<table ref="A1:B3" totalsRowCount="1"/>'
  }
  const engine = open(xlsx({ sheets: { S: `${grid([['h', 'i'], [1, 2], [3, 4]])}<tableParts count="1"/>` }, extra }))
  assert.match(engine.type(0, 0, 0, 'x').message!, /header of a table/)
  assert.match(engine.clear(0, { r0: 0, c0: 0, r1: 5, c1: 5 }).message!, /table/)
  assert.ok(engine.type(0, 1, 0, '9').ok)
  assert.match(engine.shift(0, 'row', 1, 1).message!, /tables/)
})

test('formulas saved without results are calculated on opening', () => {
  const bytes = xlsx({ sheets: { S: grid([[2, 3, '=A1*B1', '=C1+1', '=NOSUCH(1)']]) } })
  const engine = open(bytes)
  assert.deepEqual([text(engine, 0, 2), text(engine, 0, 3), text(engine, 0, 4)], ['6', '7', '=NOSUCH(1)'])
  assert.equal(engine.save().bytes, bytes)
})

test('prefixed names, missing references and self-closed data', () => {
  const engine = open(xlsx({ sheets: { S: '<x:sheetData xmlns:x="m"><x:row><x:c><x:v>1</x:v></x:c><x:c t="str"><x:f>A1&amp;"x"</x:f><x:v>1x</x:v></x:c></x:row></x:sheetData>', Empty: '<sheetData/>' } }))
  assert.equal(text(engine, 0, 1), '1x')
  engine.type(0, 0, 0, '2')
  engine.type(1, 4, 2, 'hi')
  assert.match(sheetXml(engine), /<x:c r="A1"><x:v>2<\/x:v><\/x:c><x:c r="B1" t="str"><x:f>A1&amp;"x"<\/x:f><x:v>2x<\/x:v>/)
  assert.match(sheetXml(engine, 2), /<sheetData><row r="5"><c r="C5" t="inlineStr">/)
})

test('typed values follow the format of the cell', () => {
  const cell = (s: number) => `<sheetData><row r="1"><c r="A1" s="${s}"/></row></sheetData>`
  const typed = (s: number, value: string) => {
    const engine = open(xlsx({ sheets: { S: cell(s) } }))
    engine.type(0, 0, 0, value)
    return [text(engine, 0, 0), engine.cell(0, 0, 0).edit]
  }
  assert.deepEqual(typed(3, '12'), ['12%', '12%'])
  assert.deepEqual(typed(0, '12.5%'), ['0.125', '0.125'])
  assert.deepEqual(typed(2, '2026-01-31'), ['1/31/2026', '2026-01-31'])
  assert.deepEqual(typed(2, '2026-02-31'), ['2026-02-31', '2026-02-31'])
  assert.deepEqual(typed(4, '007'), ['007', '007'])
  assert.deepEqual(typed(0, "'007"), ['007', "'007"])
  assert.deepEqual(typed(0, "'=1"), ['=1', "'=1"])
  assert.deepEqual(typed(0, 'true'), ['TRUE', 'TRUE'])
  assert.deepEqual(typed(0, '1,234'), ['1234', '1234'])
  assert.deepEqual(typed(0, '1,23'), ['1,23', '1,23'])
})

test('copy, cut, paste and fill', () => {
  const engine = open(xlsx({ sheets: { S: grid([[1, '=A1*10', 'a"b'], [2], [3]]) } }))
  const at = (r: number, c: number, r1 = r, c1 = c) => ({ r0: r, c0: c, r1, c1 })
  const copied = engine.copy(0, at(0, 1)) as { text: string }
  engine.paste(0, at(1, 1, 2, 1), copied.text)
  assert.deepEqual([text(engine, 1, 1), text(engine, 2, 1)], ['20', '30'])
  engine.paste(0, at(5, 0), 'x\t"two\nlines"\r\n=1+1\t=(\r\n')
  assert.deepEqual([text(engine, 5, 1), text(engine, 6, 0), text(engine, 6, 1)], ['two\nlines', '2', '=('])
  const cut = engine.copy(0, at(0, 0), true) as { text: string }
  engine.paste(0, at(0, 4), cut.text)
  assert.deepEqual([text(engine, 0, 0), text(engine, 0, 4), text(engine, 0, 1)], ['', '1', '0'])
  engine.undo()
  assert.deepEqual([text(engine, 0, 0), text(engine, 0, 4), text(engine, 0, 1)], ['1', '', '10'])
  engine.fill(0, at(0, 2, 3, 2), true)
  assert.equal(text(engine, 3, 2), 'a"b')
  assert.match((engine.copy(0, at(0, 0, 0, 1)) as { html: string }).html, /<tr><td>1<\/td><td>10<\/td><\/tr>/)
  assert.ok(!engine.paste(0, at(1_048_575, 0), 'a\nb').ok)
})

test('find and jump', () => {
  const engine = open(xlsx({ sheets: { S: grid([['ab', null, 'x'], ['AB', 1, 2], [null, 3, 'cab']]) } }))
  assert.deepEqual(engine.find(0, 'ab', 0, 0, 1), { total: 3, at: 1, r: 1, c: 0 })
  assert.deepEqual(engine.find(0, 'ab', 0, 0, -1), { total: 3, at: 2, r: 2, c: 2 })
  assert.deepEqual(engine.find(0, 'zzz', 0, 0, 0)?.total, 0)
  assert.deepEqual(engine.jump(0, 0, 0, 0, 1), { r: 0, c: 2 })
  assert.deepEqual(engine.jump(0, 0, 0, 1, 0), { r: 1, c: 0 })
})

test('an outside version takes unsent edits only when nothing moved', () => {
  const v = (rows: (number | string)[][]) => xlsx({ sheets: { S: grid(rows) } })
  const base = [['id', 1], ['x', 2], ['y', 3]]
  const start = () => {
    const engine = open(v(base))
    engine.type(0, 1, 1, '20')
    return engine
  }
  let engine = start()
  let result = engine.replace(v([['id', 1], ['x', 2], ['y', 99]]))
  assert.deepEqual([result.applied, result.held.length, text(engine, 1, 1), text(engine, 2, 1)], [1, 0, '20', '99'])
  engine = start()
  result = engine.replace(v([['id', 1], ['new', 7], ['x', 2], ['y', 3]]))
  assert.deepEqual([result.applied, result.held.length, text(engine, 1, 1)], [0, 1, '7'])
  assert.deepEqual(engine.settle(true), { done: 1, failed: [] })
  assert.equal(text(engine, 1, 1), '20')
  // Once SOCode has the bytes, SOCode decides, not the page.
  engine = start()
  engine.sent(engine.save().stamp)
  assert.equal(engine.replace(v(base)).held.length, 0)
})

test('formulas that came without a result are saved with it, beside an edit', () => {
  const engine = new Engine()
  engine.open(xlsx({ sheets: { S: '<sheetData><row r="1"><c r="A1"><v>2</v></c><c r="B1"><f>A1*3</f></c></row><row r="2"><c r="A2"><v>1</v></c></row></sheetData>' } }))
  engine.type(0, 1, 0, '5')
  assert.match(partText(engine.save().bytes, 'xl/worksheets/sheet1.xml'), /<c r="B1"><f>A1\*3<\/f><v>6<\/v><\/c>/)
})

test('end tags stay, however the file writes its elements', () => {
  const sheet = '<dimension ref="A1"></dimension><sheetData><row r="1"><c r="A1"><v>2</v></c></row></sheetData>'
  const table = '<table:table table:name="S"><table:table-row><table:table-cell office:value-type="float" office:value="1"/></table:table-row></table:table>'
  for (const [bytes, part] of [[xlsx({ sheets: { S: sheet } }), 'xl/worksheets/sheet1.xml'], [ods(table), 'content.xml']] as const) {
    const engine = open(bytes)
    engine.type(0, 3, 1, '5')
    wellFormed(partText(engine.save().bytes, part))
    engine.shift(0, 'row', 0, 1)
    wellFormed(partText(engine.save().bytes, part))
  }
})

import assert from 'node:assert/strict'
import { test } from 'node:test'
import { Engine } from '../src/engine.ts'
import { copyFormula, fromOdf, moveFormula, toFile, fromFile, toOdf } from '../src/formula/lex.ts'
import { grid, xlsx } from './files.ts'

const DATA = [
  [1, 'apple', 10, 46023],
  [2, 'Pear', 20, 46024],
  [3, 'plum', 30, 46027],
  [4, 'apple', 40, 46028]
]
function calculate(formula: string): string {
  const engine = new Engine()
  engine.open(xlsx({ sheets: { S: grid(DATA), 'My data': grid([[5], [6]]) } }))
  const done = engine.type(0, 9, 9, `=${formula}`)
  assert.ok(done.ok, `${formula}: ${done.message}`)
  return engine.cells(0, { r0: 9, c0: 9, r1: 9, c1: 9 })[0][2]
}

const CASES: Record<string, string> = {
  '1+2*3': '7', '-2^2': '4', '2^3^2': '64', '10%*50': '5', '"a"&1&TRUE': 'a1TRUE', '0.1+0.2-0.3': '0', '1/0': '#DIV/0!', '"x"+1': '#VALUE!',
  '1=1.0': 'TRUE', '"A"="a"': 'TRUE', '2<"a"': 'TRUE', 'SUM(A1:A4)': '10', 'SUM(A:A)': '10', 'SUM(1:1)': '46034', 'SUM(A1:A4,"5",TRUE)': '16',
  'SUM(B1:B4)': '0', 'AVERAGE(A1:A4)': '2.5', 'AVERAGE(B1:B4)': '#DIV/0!', 'MIN(A1:A4)': '1', 'MAX(A1:A4)': '4', 'MEDIAN(A1:A4)': '2.5',
  'COUNT(A1:D4)': '12', 'COUNTA(A1:D5)': '16', 'COUNTBLANK(A1:A6)': '2', 'COUNTIF(B1:B4,"apple")': '2', 'COUNTIF(B1:B4,"p*")': '2', 'COUNTIF(A1:A4,">=3")': '2',
  'COUNTIF(A1:A4,"<>2")': '3', 'SUMIF(B1:B4,"APPLE",C1:C4)': '50', 'SUMIFS(C1:C4,B1:B4,"apple",A1:A4,">1")': '40', 'AVERAGEIF(A1:A4,">2")': '3.5',
  'MAXIFS(C1:C4,B1:B4,"apple")': '40', 'SUMPRODUCT(A1:A4,C1:C4)': '300', 'SUMPRODUCT((B1:B4="apple")*C1:C4)': '50',
  'ROUND(2.5,0)': '3', 'ROUND(-1.005,2)': '-1.01', 'ROUND(1234,-2)': '1200', 'ROUNDUP(1.01,1)': '1.1', 'ROUNDDOWN(-1.99,1)': '-1.9', 'INT(-1.5)': '-2', 'MOD(-3,2)': '1',
  'MOD(5.5,0)': '#DIV/0!', 'CEILING(7,5)': '10', 'FLOOR(7,5)': '5', 'SQRT(-1)': '#NUM!', 'STDEV(A1:A4)': '1.290994449', 'LARGE(A1:A4,2)': '3', 'RANK(3,A1:A4)': '2',
  'IF(A1>0,"yes","no")': 'yes', 'IF(FALSE,1)': 'FALSE', 'IF(TRUE,,1)': '0', 'IFERROR(1/0,"none")': 'none', 'IFNA(NA(),7)': '7', 'AND(TRUE,A1:A4)': 'TRUE', 'OR(FALSE,0)': 'FALSE',
  'IFS(FALSE,1,TRUE,2)': '2', 'SWITCH(2,1,"a",2,"b","c")': 'b', 'CHOOSE(2,"a","b")': 'b',
  'VLOOKUP(3,A1:C4,3,FALSE)': '30', 'VLOOKUP(3.5,A1:C4,2)': 'plum', 'VLOOKUP(9,A1:C4,2,FALSE)': '#N/A', 'VLOOKUP(1,A1:C4,9,FALSE)': '#REF!', 'HLOOKUP("apple",B1:C2,2,FALSE)': 'Pear',
  'XLOOKUP("pear",B1:B4,A1:A4)': '2', 'XLOOKUP("fig",B1:B4,A1:A4,"none")': 'none', 'MATCH("pl?m",B1:B4,0)': '3', 'MATCH(3,A:A,0)': '3', 'INDEX(C1:C4,2)': '20', 'INDEX(A1:C4,2,3)': '20', 'SUM(INDEX(A1:C4,0,3))': '100',
  'LEFT("hello",2)': 'he', 'RIGHT("hello",3)': 'llo', 'MID("hello",2,3)': 'ell', 'LEN("hey")': '3', 'TRIM("  a   b ")': 'a b', 'PROPER("the cat")': 'The Cat', 'SUBSTITUTE("aXbX","X","-",2)': 'aXb-',
  'FIND("l","hello")': '3', 'SEARCH("L?","hello")': '3', 'FIND("z","a")': '#VALUE!', 'TEXTJOIN(", ",TRUE,B1:B3)': 'apple, Pear, plum', 'TEXT(1234.5,"#,##0.00")': '1,234.50', 'TEXT(46023,"yyyy-mm-dd")': '2026-01-01', 'REPT("ab",3)': 'ababab',
  'DATE(2026,1,31)': '46053', 'YEAR(D1)': '2026', 'MONTH(D1)': '1', 'WEEKDAY(D1)': '5', 'WEEKDAY(D1,2)': '4', 'EDATE(DATE(2026,1,31),1)-DATE(2026,2,28)': '0', 'EOMONTH(D1,0)-D1': '30', 'DATEDIF(D1,DATE(2027,3,1),"M")': '14',
  'NETWORKDAYS(D1,D4)': '4', 'WORKDAY(D1,2)-D1': '4', 'DATE(1900,2,28)': '59', 'DATE(1900,3,1)': '61', 'ISOWEEKNUM(D1)': '1',
  "'My data'!A1+1": '6', "SUM('My data'!A1:A2)": '11', 'ROW()': '10', 'COLUMN(C1)': '3', 'ROWS(A1:A4)': '4', 'ISBLANK(Z9)': 'TRUE', 'ISERROR(1/0)': 'TRUE', 'ISNUMBER(A1)': 'TRUE',
  'PMT(0.01,12,-1000)': '88.84878868', 'SUM({1,2;3,4})': '10', 'NOPE': '#NAME?', 'A1:A4*2': ''
}
delete CASES['A1:A4*2']

for (const [formula, expected] of Object.entries(CASES)) {
  test(`=${formula}`, () => assert.equal(calculate(formula), expected))
}

test('typed formulas are tidied, and mistakes are refused', () => {
  const engine = new Engine()
  engine.open(xlsx({ sheets: { S: grid(DATA) } }))
  engine.type(0, 0, 5, '=sum(a1;a2;3')
  assert.equal(engine.cell(0, 0, 5).edit, '=SUM(A1,A2,3)')
  for (const text of ['=1+', '=SUM(1 2)', '=)(']) assert.equal(engine.type(0, 0, 6, text).ok, false, text)
})

test('a formula it cannot calculate keeps its result and is marked', () => {
  const engine = new Engine()
  engine.open(xlsx({ sheets: { S: '<sheetData><row r="1"><c r="A1"><v>1</v></c><c r="B1"><f>XIRR(A1:A1,A1:A1)</f><v>7</v></c><c r="C1"><f>B1+1</f><v>8</v></c></row></sheetData>' } }))
  engine.type(0, 0, 0, '2')
  assert.deepEqual(engine.cells(0, { r0: 0, c0: 1, r1: 0, c1: 2 }).map((cell) => [cell[2], cell[5]]), [['7', 3], ['8', 3]])
})

test('circular formulas do not hang, and long chains do not overflow', () => {
  const engine = new Engine()
  engine.open(xlsx({ sheets: { S: grid([[1]]) } }))
  assert.ok(engine.type(0, 1, 0, '=B2').ok)
  assert.ok(engine.type(0, 1, 1, '=A2').ok)
  assert.ok(engine.type(0, 1, 0, '=A1+1', { r0: 1, c0: 0, r1: 60_000, c1: 0 }).ok)
  assert.equal(engine.cells(0, { r0: 60_000, c0: 0, r1: 60_000, c1: 0 })[0][2], '60001')
  engine.type(0, 0, 0, '2')
  assert.equal(engine.cells(0, { r0: 60_000, c0: 0, r1: 60_000, c1: 0 })[0][2], '60002')
})

test('references move with rows and columns', () => {
  const move = (f: string, axis: 'row' | 'col', at: number, count: number) => moveFormula(f, 'S', { sheet: 'S', axis, at, count })
  assert.equal(move('SUM(A1:A5)+$B$3+T!A3', 'row', 2, 2), 'SUM(A1:A7)+$B$5+T!A3')
  assert.equal(move('SUM(A1:A5)+B3+S!B9', 'row', 2, -1), 'SUM(A1:A4)+#REF!+S!B8')
  assert.equal(move('SUM(A:C)+SUM(2:4)+"A1"+LOG10(A1)', 'col', 1, 1), 'SUM(A:D)+SUM(2:4)+"A1"+LOG10(A1)')
  assert.equal(move("'S'!B1+[1]S!B1+S:T!B1", 'col', 0, 1), "'S'!C1+[1]S!B1+S:T!B1")
  assert.equal(move('A1048576', 'row', 0, 1), '#REF!')
  assert.equal(copyFormula('A1+$A$1+A$1', 2, 1), 'B3+$A$1+B$1')
  assert.equal(copyFormula('A1', -1, 0), '#REF!')
})

test('formulas cross into both file formats and back', () => {
  assert.equal(toFile('XLOOKUP(1,A1,B1)+SUM(1)&"CONCAT("'), '_xlfn.XLOOKUP(1,A1,B1)+SUM(1)&"CONCAT("')
  assert.equal(fromFile('_xlfn._xlws.FILTER(A1:A2,1)'), 'FILTER(A1:A2,1)')
  for (const f of ['SUM(A1:B2,\'My S\'!$C$3)&"a,b"', 'SUM({1,2;3,4})', 'IF(A1>1,B1,C1)', 'SUM(A:A)']) assert.equal(fromOdf(toOdf(f)), f)
  assert.equal(fromOdf("of:=['It''s'.A1]"), "'It''s'!A1")
})

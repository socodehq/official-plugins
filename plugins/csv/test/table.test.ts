import assert from 'node:assert/strict'
import { test } from 'node:test'
import Papa from 'papaparse'
import { fold, fromClipboard, guessDelimiter, number, Table, toClipboard } from '../src/table.ts'

const rows = (table: Table) => Array.from({ length: table.length }, (_, r) => table.row(r))
const edit = (table: Table, run: () => void) => table.batch({ r: 0, c: 0 }, run)

const FILES = [
  'a,b\n1,2\n',
  'a,b\r\n1,2',
  '"a","b ""x"""\n"line\nbreak",2\n',
  'a;b;c\r\n"1;5";;\r\n\r\nx',
  'a\tb\n\t\n',
  'one\rtwo\r',
  '\n\n',
  '',
  ' "not quoted", x\n'
]

test('a file that is not edited is written back as it was', () => {
  for (const file of [...FILES, 'a,b\n1,2\r\n3,4\n', '"open,b\nc,d\n', '"a"tail,b\n']) assert.equal(new Table(file).text(), file)
})

test('cells read as PapaParse reads them', () => {
  for (const file of FILES.filter(Boolean)) {
    const { delimiter } = new Table(file)
    const theirs = Papa.parse(file.replace(/(\r\n|\n|\r)$/, ''), { delimiter }).data
    assert.deepEqual(rows(new Table(file, delimiter)), theirs, JSON.stringify(file))
  }
})

test('random files read like PapaParse and survive edits and undo', () => {
  let seed = 7
  const next = (n: number) => (seed = (seed * 48271) % 2147483647) % n
  const bits = ['a', '1', ' ', ',', '"', '\n', 'bc', '']
  for (let round = 0; round < 400; round++) {
    const data = Array.from({ length: 1 + next(6) }, () => Array.from({ length: 1 + next(4) }, () => Array.from({ length: next(4) }, () => bits[next(8)]).join('')))
    const file = Papa.unparse(data, { newline: '\n' })
    if (!file) continue
    const table = new Table(file, ',')
    assert.deepEqual(rows(table), Papa.parse(file.replace(/\n$/, ''), { delimiter: ',' }).data)
    const want = rows(table).map((row) => [...row])
    for (let i = 0; i < 6; i++) {
      const kind = next(4)
      edit(table, () => {
        if (kind === 0 && table.length) {
          const [r, c, value] = [next(table.length), next(table.cols), bits[next(8)] + bits[next(8)]]
          table.set([{ r, c, value }])
          if ((want[r][c] ?? '') !== value) {
            while (want[r].length <= c) want[r].push('')
            want[r][c] = value
          }
        } else if (kind === 1) {
          const at = next(table.length + 1)
          table.insertRows(at, 1)
          want.splice(at, 0, Array(table.cols).fill(''))
        } else if (kind === 2 && table.length > 1) {
          const at = next(table.length)
          table.deleteRows([at])
          want.splice(at, 1)
        }
      })
      assert.deepEqual(rows(table), want)
    }
    // An empty last line cannot be told from a file's end, so only others are read again.
    if (table.raw(table.length - 1)) assert.deepEqual(rows(new Table(table.text(), ',')), want)
    while (table.undo());
    assert.equal(table.text(), file)
    while (table.redo());
    assert.deepEqual(rows(table), want)
  }
})

test('an edit rewrites its own cell and nothing else', () => {
  const table = new Table('id,"name", note\r\n00123,"Ann",  x\r\n7,"B,C","y"\r\n')
  edit(table, () => table.set([{ r: 1, c: 1, value: 'Bob' }, { r: 2, c: 0, value: 'say "hi"' }]))
  assert.equal(table.text(), 'id,"name", note\r\n00123,"Bob",  x\r\n"say ""hi""","B,C","y"\r\n')
})

test('setting what is there already changes nothing', () => {
  const table = new Table('a,"b"\n')
  edit(table, () => table.set([{ r: 0, c: 1, value: 'b' }, { r: 0, c: 5, value: '' }]))
  assert.equal(table.version, 0)
  assert.equal(table.undo(), null)
})

test('rows keep the line ends of the file, and its last one', () => {
  const table = new Table('a,b\r\n1,2')
  edit(table, () => {
    table.insertRows(2, 1)
    table.set([{ r: 2, c: 0, value: '3' }])
  })
  assert.equal(table.text(), 'a,b\r\n1,2\r\n3,')
  edit(table, () => table.deleteRows([1, 2]))
  assert.equal(table.text(), 'a,b')
  const mixed = new Table('a\nb\r\nc\n')
  edit(mixed, () => mixed.set([{ r: 1, c: 0, value: 'B' }]))
  assert.equal(mixed.text(), 'a\nB\r\nc\n')
})

test('scattered rows are deleted and come back', () => {
  const table = new Table('0\n1\n2\n3\n4\n5\n', ',')
  edit(table, () => table.deleteRows([0, 2, 3, 5]))
  assert.equal(table.text(), '1\n4\n')
  table.undo()
  assert.equal(table.text(), '0\n1\n2\n3\n4\n5\n')
})

test('columns are inserted and deleted with their quotes kept', () => {
  const table = new Table('a,"b",c\n1\n\n1,"2",3\n')
  edit(table, () => table.insertCols(1, 2))
  assert.equal(table.text(), 'a,,,"b",c\n1,,\n\n1,,,"2",3\n')
  assert.equal(table.cols, 5)
  table.undo()
  edit(table, () => table.deleteCols(0, 1))
  assert.equal(table.text(), '"b",c\n\n\n"2",3\n')
  table.undo()
  assert.equal(table.text(), 'a,"b",c\n1\n\n1,"2",3\n')
  assert.equal(table.cols, 3)
})

test('a quote that is never closed does not swallow the file', () => {
  const table = new Table('a,b\n"x,1\ny,2\n', ',')
  assert.equal(table.unclosed, 1)
  assert.deepEqual(rows(table), [['a', 'b'], ['"x', '1'], ['y', '2']])
})

test('delimiters are found', () => {
  assert.equal(guessDelimiter('a;b\n1,5;2,5\n'), ';')
  assert.equal(guessDelimiter('a\tb\n1\t2\n'), '\t')
  assert.equal(guessDelimiter('a|b\n1|2\n'), '|')
  assert.equal(guessDelimiter('note,n\n"a;b;c",1\nx,2\n'), ',')
  assert.equal(guessDelimiter('single\nlines\n'), ',')
  assert.equal(guessDelimiter(''), ',')
})

test('headers are found', () => {
  assert.equal(new Table('id,name\n1,Ann\n').guessHeader(), true)
  assert.equal(new Table('1,Ann\n2,Bob\n').guessHeader(), false)
  assert.equal(new Table('a,a\n1,2\n').guessHeader(), false)
  assert.equal(new Table('a,b\n').guessHeader(), false)
})

test('sorting puts numbers in order, empties last and the header first', () => {
  const table = new Table('n\n10\n9\n\nx\n1,000\n', '\t')
  const sorted = (down: boolean) => table.arrange({ header: true, text: '', only: [], sort: { c: 0, down } })!.map((r) => table.cell(r, 0))
  assert.deepEqual(sorted(false), ['n', '9', '10', '1,000', 'x', ''])
  assert.deepEqual(sorted(true), ['n', 'x', '1,000', '10', '9', ''])
})

test('filters look inside cells, not across them', () => {
  const table = new Table('city,n\n\u0130STANBUL,1\nIzmir,2\n"a,b",3\n"q""q",4\n')
  const found = (text: string, only: { c: number; value: string }[] = []) => table.arrange({ header: true, text, only, sort: null })!.slice(1)
  assert.deepEqual(found('istanbul'), [1])
  assert.deepEqual(found('r,2'), [])
  assert.deepEqual(found('a,b'), [3])
  assert.deepEqual(found('q"q'), [4])
  assert.deepEqual(found('', [{ c: 1, value: '2' }]), [2])
  assert.equal(table.arrange({ header: true, text: '', only: [], sort: null }), null)
  assert.equal(fold('I\u015fIK'), 'i\u015fik')
})

test('numbers', () => {
  assert.equal(number('1,234.5', ','), 1234.5)
  assert.equal(number('1.234,5', ';'), 1234.5)
  assert.equal(number('1,5', ';'), 1.5)
  assert.equal(number('1.5', ';'), 1.5)
  assert.equal(number('-2e3', ','), -2000)
  for (const text of ['', 'x', '2026-12-26', '1.2.3', '12%', '-']) assert.equal(number(text, ','), null)
})

test('cells go to the clipboard and back', () => {
  const cells = [['a', 'b\tc'], ['two\nlines', 'q"q']]
  assert.deepEqual(fromClipboard(toClipboard(cells)), cells)
  assert.deepEqual(fromClipboard('a\tb\r\n1\t2\r\n'), [['a', 'b'], ['1', '2']])
  assert.deepEqual(fromClipboard('say "hi", ok'), [['say "hi", ok']])
})

test('half a million rows are read, sorted and written quickly', () => {
  const file = 'id,name,amount\n' + Array.from({ length: 500_000 }, (_, i) => `${i},"Person ${i}",${(i * 7919) % 100_003}`).join('\n') + '\n'
  const start = performance.now()
  const table = new Table(file)
  edit(table, () => table.set([{ r: 250_000, c: 1, value: 'x' }]))
  table.arrange({ header: true, text: '', only: [], sort: { c: 2, down: false } })
  assert.equal(table.text().length, file.length - 'Person 249999'.length + 1)
  assert.ok(performance.now() - start < 8000)
  console.log(`half a million rows: ${Math.round(performance.now() - start)} ms`)
})

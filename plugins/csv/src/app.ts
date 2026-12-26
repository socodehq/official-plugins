import './app.css'
import { decode, detect, encode, LEGACY, unwritable, type Encoding } from './encoding.ts'
import { colName, contains, Grid, type Range } from './grid.ts'
import { Sync } from './sync.ts'
import { fold, fromClipboard, number, Table, toClipboard, type Arrangement, type CellEdit, type Spot } from './table.ts'

const $ = <T extends HTMLElement = HTMLElement>(id: string) => document.getElementById(id) as T
const place = $<HTMLInputElement>('place')
const bar = $<HTMLTextAreaElement>('value')
const editor = $<HTMLTextAreaElement>('editor')
const search = $<HTMLInputElement>('search')
const query = $<HTMLInputElement>('query')
const headerBox = $<HTMLInputElement>('header')
const delimiterBox = $<HTMLSelectElement>('delimiter')
const encodingBox = $<HTMLSelectElement>('encoding')
const scroller = $('scroller')
const menu = $('menu')
const mac = navigator.platform.startsWith('Mac')

let table: Table | null = null
let encoding: Encoding = { name: 'utf-8', bom: false }
let canEdit = false
let header = false
/** Chosen by hand, so a new version of the file keeps them. */
const chosen: { delimiter?: string; header?: boolean; legacy?: string } = {}

let only: Arrangement['only'] = []
let sort: Arrangement['sort'] = null
/** The file's rows in the order shown; null when that is their own. */
let view: number[] | null = null
/** Columns whose first rows are all numbers; those stand to the right. */
let numeric: boolean[] = []

const grid = new Grid(scroller, $('canvas') as HTMLCanvasElement, $('spacer'))
const fileRow = (r: number) => (view ? view[r] : r)
const shownRow = (r: number) => (view ? view.indexOf(r) : r)
const rowCount = () => (view ? view.length : (table?.length ?? 0))
const cellAt = (r: number, c: number) => (r < rowCount() ? table!.cell(fileRow(r), c) : '')

grid.source = {
  get rows() { return rowCount() },
  get cols() { return table?.cols ?? 0 },
  get spare() { return { row: canEdit && !view, col: canEdit } },
  get header() { return header },
  get sort() { return sort },
  cell: cellAt,
  label: (r) => String((r < rowCount() ? fileRow(r) : r) + 1),
  isNumber: (_, c) => numeric[c]
}

// --- Messages ---------------------------------------------------------------------------------------------

function showMessage(text: string | null): void {
  $('message').hidden = text === null
  if (text) $('message').textContent = text
}

let statusTimer = 0
function say(text: string): void {
  $('status').textContent = $('status').title = text
  clearTimeout(statusTimer)
  if (text) statusTimer = window.setTimeout(() => say(''), 9000)
}

function notice(text: string | null, actions: [string, () => void][] = [['OK', () => notice(null)]]): void {
  const box = $('notice')
  box.hidden = text === null
  box.querySelector('span')!.textContent = text
  box.querySelector('div')!.replaceChildren(
    ...actions.map(([label, run]) => {
      const button = document.createElement('button')
      button.textContent = label
      button.onclick = run
      return button
    })
  )
}

const plural = (n: number, one: string) => `${n.toLocaleString('en-US')} ${one}${n === 1 ? '' : 's'}`

// --- The file ----------------------------------------------------------------------------------------------

const DELIMITERS: Record<string, string> = { ',': 'Comma', ';': 'Semicolon', '\t': 'Tab', '|': 'Pipe' }

function open(bytes: Uint8Array, first: boolean): void {
  const found = detect(bytes, window.socode?.locale)
  if (!found) {
    table = null
    canEdit = false
    return showMessage('This file is not text, so it cannot be shown as a table.')
  }
  if (chosen.legacy && found.name in LEGACY) found.name = chosen.legacy
  encoding = found
  canEdit = !sync.session.readOnly
  read(decode(bytes, encoding), first)
  showMessage(null)
  notice(canEdit ? null : 'This file is read-only.')
  if (table!.unclosed) notice(`${plural(table!.unclosed, 'quote')} in this file ${table!.unclosed === 1 ? 'is' : 'are'} never closed, so some cells may be split in the wrong place.`)
}

/** Splits the text into cells again; `fresh` forgets where the last ones were looked at. */
function read(text: string, fresh: boolean): void {
  table = new Table(text, chosen.delimiter)
  header = chosen.header ?? table.guessHeader()
  if (fresh) {
    only = []
    sort = null
  } else {
    only = only.filter(({ c }) => c < table!.cols)
    if (sort && sort.c >= table.cols) sort = null
  }
  look()
  arrange()
  grid.fitColumns()
  if (fresh) {
    scroller.scrollTo(0, 0)
    select(0, 0)
  } else clampSelection()
  drawControls()
}

/** What the first rows say about the columns. */
function look(): void {
  const from = header ? 1 : 0
  numeric = Array.from({ length: table!.cols }, (_, c) => {
    let seen = false
    for (let r = from; r < Math.min(table!.length, 200); r++) {
      const text = table!.cell(r, c).trim()
      if (!text) continue
      // Codes with zeros in front are not amounts.
      if (number(text, table!.delimiter) === null || /^0\d/.test(text)) return false
      seen = true
    }
    return seen
  })
}

function arrange(): void {
  view = table!.arrange({ header, text: search.value, only, sort })
  grid.measure()
}

function drawControls(): void {
  if (!table) return
  headerBox.checked = header
  const delimiters = { ...DELIMITERS, [table.delimiter]: DELIMITERS[table.delimiter] ?? table.delimiter }
  delimiterBox.replaceChildren(...Object.entries(delimiters).map(([value, title]) => new Option(title, value)))
  delimiterBox.value = table.delimiter
  const { name, bom } = encoding
  const legacy = name in LEGACY
  const options = [
    ...(legacy ? Object.entries(LEGACY).map(([value, { title }]) => new Option(title, value)) : []),
    ...(name.startsWith('utf-16') ? [new Option('UTF-16', name)] : []),
    new Option(name === 'utf-8' && !bom ? 'UTF-8' : 'Convert to UTF-8', 'utf-8'),
    new Option(name === 'utf-8' && bom ? 'UTF-8 with BOM' : 'Convert to UTF-8 with BOM', 'utf-8-bom')
  ]
  encodingBox.replaceChildren(...options)
  encodingBox.value = name === 'utf-8' && bom ? 'utf-8-bom' : name
  encodingBox.disabled = !canEdit && !legacy
  drawCount()
  $('chips').replaceChildren(...only.map((one) => {
    const chip = document.createElement('button')
    const name = header ? table!.cell(0, one.c) : colName(one.c)
    chip.textContent = `${name}: ${one.value || 'empty'} \u00d7`
    chip.title = 'Remove this filter'
    chip.onclick = () => rearrange(() => (only = only.filter((other) => other !== one)))
    return chip
  }))
  $('clear').hidden = !search.value && !only.length
}

function drawCount(): void {
  if (!table) return
  const all = table.length - Number(header && table.length > 0)
  const shown = rowCount() - Number(header && rowCount() > 0)
  $('count').textContent = shown === all ? `${plural(all, 'row')}, ${plural(table.cols, 'column')}` : `${shown.toLocaleString('en-US')} of ${plural(all, 'row')}`
}

/** Sorting and filtering change what is shown, never the file. The active cell stays the same one. */
function rearrange(change: () => void): void {
  if (!table || !closeEditor(true)) return
  const row = grid.active.r < rowCount() ? fileRow(grid.active.r) : 0
  change()
  arrange()
  grid.marked = null
  const at = view ? view.indexOf(row) : row
  select(Math.max(0, at), Math.min(grid.active.c, grid.colCount - 1))
  drawControls()
  if (!$('findbar').hidden) find(0, false)
}

function sortBy(c: number, down: boolean | null): void {
  rearrange(() => (sort = down === null ? null : { c, down }))
  // The first of the new order is what sorting is for.
  if (!editing) select(Math.min(Number(header), Math.max(0, rowCount() - 1)), down === null ? grid.active.c : c)
}

let searchTimer = 0
search.addEventListener('input', () => {
  clearTimeout(searchTimer)
  searchTimer = window.setTimeout(() => rearrange(() => {}), table && table.length > 50_000 ? 350 : 120)
})
search.addEventListener('keydown', (event) => {
  if (event.isComposing) return
  if (event.key === 'Escape' && search.value) {
    search.value = ''
    rearrange(() => {})
  } else if (event.key === 'Escape' || event.key === 'Enter' || event.key === 'ArrowDown') focusGrid()
  else return
  event.preventDefault()
})
$('clear').onclick = () => {
  search.value = ''
  rearrange(() => (only = []))
  focusGrid()
}
headerBox.onchange = () => {
  chosen.header = headerBox.checked
  rearrange(() => {
    header = headerBox.checked
    look()
  })
  focusGrid()
}
delimiterBox.onchange = () => {
  if (!table || !closeEditor(true)) return
  chosen.delimiter = delimiterBox.value
  search.value = ''
  read(table.text(), true)
  focusGrid()
}
encodingBox.onchange = () => {
  if (!table || !closeEditor(true)) return
  const { value } = encodingBox
  if (value in LEGACY) {
    // The same bytes, read as other letters.
    const bytes = encode(table.text(), encoding)
    chosen.legacy = value
    encoding = { name: value, bom: false }
    read(decode(bytes, encoding), false)
  } else if (value.startsWith('utf-8') && canEdit) {
    encoding = { name: 'utf-8', bom: value === 'utf-8-bom' }
    sync.changed()
    drawControls()
  }
  focusGrid()
}

// --- Selecting ------------------------------------------------------------------------------------------------

let statsTimer = 0

const cellName = (r: number, c: number) => `${colName(c)}${r < rowCount() ? fileRow(r) + 1 : r + 1}`
const single = () => grid.range.r0 === grid.range.r1 && grid.range.c0 === grid.range.c1

/** Brings everything that depends on the selection up to date. */
function selected(): void {
  if (!table) return
  const { active, range } = grid
  if (document.activeElement !== place) place.value = single() ? cellName(active.r, active.c) : `${cellName(range.r0, range.c0)}:${cellName(range.r1, range.c1)}`
  if (!editing) {
    bar.value = cellAt(active.r, active.c)
    growBar()
    $('live').textContent = `${cellName(active.r, active.c)} ${bar.value || 'empty'}`
  }
  clearTimeout(statsTimer)
  $('stats').textContent = ''
  if (!single()) statsTimer = window.setTimeout(stats, 80)
  placeEditor()
  grid.draw()
}

function stats(): void {
  if (!table) return
  const { r0, c0, r1, c1 } = grid.range
  let [count, numbers, sum, min, max] = [0, 0, 0, Infinity, -Infinity]
  for (let r = r0; r <= Math.min(r1, rowCount() - 1); r++) {
    const cells = table.row(fileRow(r))
    for (let c = c0; c <= Math.min(c1, cells.length - 1); c++) {
      if (!cells[c]) continue
      count++
      const value = number(cells[c], table.delimiter)
      if (value === null) continue
      numbers++
      sum += value
      min = Math.min(min, value)
      max = Math.max(max, value)
    }
  }
  const show = (x: number) => x.toLocaleString('en-US', { maximumFractionDigits: 4 })
  const parts = [`Count ${show(count)}`]
  if (numbers) parts.push(`Sum ${show(sum)}`, `Average ${show(sum / numbers)}`, `Min ${show(min)}`, `Max ${show(max)}`)
  $('stats').textContent = count ? parts.join('   ') : ''
  $('stats').title = parts.join('\n')
}

function select(r: number, c: number, range?: Range): void {
  grid.active = { r, c }
  grid.range = range ?? { r0: r, c0: c, r1: r, c1: c }
  grid.reveal(r, c)
  selected()
}

function extend(r: number, c: number, reveal = true): void {
  const { active } = grid
  grid.range = { r0: Math.min(active.r, r), c0: Math.min(active.c, c), r1: Math.max(active.r, r), c1: Math.max(active.c, c) }
  if (reveal) grid.reveal(r, c)
  selected()
}

function clampSelection(): void {
  const [rows, cols] = [Math.max(1, grid.rowCount) - 1, Math.max(1, grid.colCount) - 1]
  const { active, range } = grid
  grid.active = { r: Math.min(active.r, rows), c: Math.min(active.c, cols) }
  grid.range = { r0: Math.min(range.r0, rows), c0: Math.min(range.c0, cols), r1: Math.min(range.r1, rows), c1: Math.min(range.c1, cols) }
  selected()
}

/** The corner of the selection opposite the active cell: the one Shift+arrow moves. */
function corner(): Spot {
  const { active, range } = grid
  return { r: range.r1 > active.r ? range.r1 : range.r0, c: range.c1 > active.c ? range.c1 : range.c0 }
}

/** Where Command and an arrow go: the edge of the filled cells, or the next filled one. */
function jump({ r, c }: Spot, dr: number, dc: number): Spot {
  const [rows, cols] = [rowCount(), table!.cols]
  const inside = (r: number, c: number) => r >= 0 && c >= 0 && r < rows && c < cols
  const last = { r: dr > 0 ? rows - 1 : dr < 0 ? 0 : r, c: dc > 0 ? cols - 1 : dc < 0 ? 0 : c }
  if (!inside(r + dr, c + dc)) return inside(r, c) || (!dr && !dc) ? { r, c } : { r: Math.max(0, last.r), c: Math.max(0, last.c) }
  const run = cellAt(r, c) !== '' && cellAt(r + dr, c + dc) !== ''
  let [y, x] = [r + dr, c + dc]
  if (run) while (inside(y + dr, x + dc) && cellAt(y + dr, x + dc) !== '') [y, x] = [y + dr, x + dc]
  else while (inside(y + dr, x + dc) && cellAt(y, x) === '') [y, x] = [y + dr, x + dc]
  return { r: y, c: x }
}

function move(dr: number, dc: number, { far = false, grow = false, by = 1 } = {}): void {
  let at: Spot = grow ? corner() : grid.active
  at = far ? jump(at, dr, dc) : { r: at.r + dr * by, c: at.c + dc * by }
  at = { r: Math.max(0, Math.min(grid.rowCount - 1, at.r)), c: Math.max(0, Math.min(grid.colCount - 1, at.c)) }
  if (grow) extend(at.r, at.c)
  else select(at.r, at.c)
}

/** Enter and Tab walk the cells of a selection; alone, they move on. */
function walk(dr: number, dc: number): void {
  if (single()) return move(dr, dc)
  const { range } = grid
  let { r, c } = grid.active
  r += dr
  c += dc
  if (r > range.r1) [r, c] = [range.r0, c + 1]
  if (r < range.r0) [r, c] = [range.r1, c - 1]
  if (c > range.c1) [c, r] = [range.c0, dc ? r + 1 : r]
  if (c < range.c0) [c, r] = [range.c1, dc ? r - 1 : r]
  if (r > range.r1) r = range.r0
  if (r < range.r0) r = range.r1
  select(r, c, range)
}

// --- Changing ----------------------------------------------------------------------------------------------------

const editable = (): boolean => {
  if (!canEdit) say('This file is read-only here.')
  return canEdit && table !== null
}

/** Runs one change of the table and brings the page after it. `reshape` when rows or columns move. */
function change(run: (table: Table) => void, reshape = false): void {
  if (!table) return
  const { version, cols } = table
  table.batch({ r: grid.active.r < rowCount() ? fileRow(grid.active.r) : grid.active.r, c: grid.active.c }, () => run(table!))
  if (table.version === version) return
  changed(reshape || cols !== table.cols)
}

function changed(reshape: boolean): void {
  sync.changed()
  grid.marked = null
  if (reshape) {
    if (sort && sort.c >= table!.cols) sort = null
    only = only.filter(({ c }) => c < table!.cols)
    look()
    arrange()
    drawControls()
  } else grid.measure()
  clampSelection()
  if (!$('findbar').hidden) find(0, false)
}

/** Whether the file can store these texts; if not, says which letter is in the way. */
function storable(texts: Iterable<string>): boolean {
  for (const text of texts) {
    const letter = unwritable(text, encoding)
    if (letter === null) continue
    notice(`${LEGACY[encoding.name].title} has no "${letter}". Convert the file to UTF-8 to use it.`, [
      ['Convert to UTF-8', () => {
        encoding = { name: 'utf-8', bom: true }
        sync.changed()
        drawControls()
        notice(null)
        if (!editing) focusGrid()
      }],
      ['Cancel', () => notice(null)]
    ])
    return false
  }
  return true
}

/** Writes cells at places as shown, with new rows and columns when they lie past the last ones. */
function put(edits: CellEdit[]): boolean {
  if (!storable(edits.map(({ value }) => value))) return false
  const filled = edits.filter(({ r, c, value }) => value !== '' || (r < rowCount() && c < table!.cols))
  if (!filled.length) return true
  let [rows, cols] = [0, 0]
  for (const { r, c } of filled) {
    rows = Math.max(rows, r + 1)
    cols = Math.max(cols, c + 1)
  }
  const { length } = table!
  change((table) => {
    const at = filled.map((edit) => ({ ...edit, r: edit.r < rowCount() ? fileRow(edit.r) : edit.r }))
    if (cols > table.cols && table.length) table.insertCols(table.cols, cols - table.cols)
    else if (cols > table.cols) table.cols = cols
    if (rows > table.length) table.insertRows(table.length, rows - table.length)
    table.set(at)
  }, rows > length)
  return true
}

const clear = () => {
  if (!editable()) return
  const { r0, c0, r1, c1 } = grid.range
  const edits: CellEdit[] = []
  for (let r = r0; r <= Math.min(r1, rowCount() - 1); r++) {
    const { length } = table!.row(fileRow(r))
    for (let c = c0; c <= Math.min(c1, length - 1); c++) edits.push({ r: fileRow(r), c, value: '' })
  }
  change((table) => table.set(edits))
}

function shiftRows(at: number, count: number): void {
  if (!editable()) return
  if (count > 0) {
    change((table) => table.insertRows(at, count), true)
    return select(at, grid.active.c, { r0: at, c0: 0, r1: at + count - 1, c1: Math.max(0, table!.cols - 1) })
  }
  const list: number[] = []
  for (let r = at; r < Math.min(at - count, rowCount()); r++) list.push(fileRow(r))
  change((table) => table.deleteRows(list.sort((a, b) => a - b)), true)
}

function shiftCols(at: number, count: number): void {
  if (!editable()) return
  // What is sorted or filtered by moves along with its column.
  const moved = (c: number) => (c < at ? c : count > 0 ? c + count : c < at - count ? -1 : c + count)
  only = only.map((one) => ({ ...one, c: moved(one.c) })).filter(({ c }) => c >= 0)
  if (sort) sort = moved(sort.c) < 0 ? null : { ...sort, c: moved(sort.c) }
  grid.shiftColumns(at, count)
  change((table) => (count > 0 ? table.insertCols(at, count) : table.deleteCols(at, -count)), true)
}

function back(redo: boolean): void {
  if (!editable()) return
  const { cols } = table!
  const spot = redo ? table!.redo() : table!.undo()
  if (!spot) return say(redo ? 'Nothing to redo.' : 'Nothing to undo.')
  const reshaped = cols !== table!.cols
  changed(true)
  if (reshaped) grid.fitColumns()
  const r = Math.max(0, shownRow(spot.r))
  select(Math.min(r, grid.rowCount - 1), Math.min(spot.c, grid.colCount - 1))
}

function fillDown(): void {
  if (!editable()) return
  const { r0, c0, r1, c1 } = grid.range
  const from = r0 === r1 ? Math.max(0, r0 - 1) : r0
  const edits: CellEdit[] = []
  for (let r = from + 1; r <= Math.min(r1, rowCount() - 1); r++) {
    for (let c = c0; c <= Math.min(c1, table!.cols - 1); c++) edits.push({ r: fileRow(r), c, value: cellAt(from, c) })
  }
  change((table) => table.set(edits))
}

// --- Typing --------------------------------------------------------------------------------------------------------

/** A cell is edited in the table or in the bar; both show the same text. */
let editing: { r: number; c: number; caret: boolean; before: string } | null = null

function openEditor(text: string | null, caret: boolean): void {
  const { r, c } = grid.active
  const before = cellAt(r, c)
  editing = { r, c, caret, before }
  editor.value = bar.value = text ?? before
  editor.classList.add('open')
  grid.reveal(r, c)
  placeEditor()
  growBar()
}

/** Takes the typed text (or drops it); false when the file cannot store it and it stays open. */
function closeEditor(keep: boolean): boolean {
  if (!editing) return true
  const { r, c, before } = editing
  const text = editor.value
  if (keep && text !== before && !put([{ r, c, value: text }])) return false
  endEditor()
  selected()
  return true
}

function endEditor(): void {
  editing = null
  editor.value = ''
  editor.classList.remove('open')
  if (document.activeElement === bar || document.activeElement === document.body) focusGrid()
  placeEditor()
}

const focusGrid = () => editor.focus({ preventScroll: true })

function growBar(): void {
  bar.style.height = '29px'
  if (bar.scrollHeight > 31 && document.activeElement === bar) bar.style.height = `${Math.min(bar.scrollHeight, 120)}px`
}

const ruler = document.createElement('canvas').getContext('2d')!
function placeEditor(): void {
  const { r, c } = editing ?? grid.active
  const box = grid.rect({ r0: r, c0: c, r1: r, c1: c })
  const { style } = editor
  // Out of view it stays inside the page, or focusing it would scroll the page.
  const [width, height] = [scroller.clientWidth, scroller.clientHeight]
  const x = Math.min(Math.max(box.x, 0), Math.max(0, width - 40))
  const y = Math.min(Math.max(box.y, 0), Math.max(0, height - 24))
  style.transform = `translate(${x}px, ${y}px)`
  const size = 13 * grid.zoom
  style.fontSize = `${size}px`
  if (!editing) {
    style.width = `${Math.max(20, Math.min(box.width, width - x))}px`
    style.height = `${Math.max(16, Math.min(box.height, height - y))}px`
    return
  }
  style.lineHeight = `${Math.round(size * 1.4)}px`
  style.padding = `${Math.max(0, (box.height - Math.round(size * 1.4)) / 2)}px ${8 * grid.zoom}px`
  ruler.font = `${size}px ${getComputedStyle(editor).fontFamily}`
  const longest = Math.max(...editor.value.slice(0, 5000).split('\n').map((line) => ruler.measureText(line).width))
  style.width = `${Math.max(box.width, Math.min(longest + 20 * grid.zoom, Math.max(box.width, 460), width - x - 4))}px`
  style.height = '0'
  style.height = `${Math.min(Math.max(box.height, editor.scrollHeight), height - y)}px`
}
grid.onDraw = placeEditor

editor.addEventListener('input', () => {
  if (!editing) {
    const text = editor.value
    if (!editable()) return void (editor.value = '')
    openEditor(text, false)
  }
  bar.value = editor.value
  placeEditor()
})
bar.addEventListener('focus', () => {
  if (!editing && canEdit && table) openEditor(null, true)
  growBar()
})
bar.addEventListener('beforeinput', (event) => !canEdit && (event.preventDefault(), editable()))
bar.addEventListener('input', () => {
  editor.value = bar.value
  placeEditor()
  growBar()
})
bar.addEventListener('blur', growBar)

const ARROWS: Record<string, [number, number]> = { ArrowUp: [-1, 0], ArrowDown: [1, 0], ArrowLeft: [0, -1], ArrowRight: [0, 1] }

function editingKey(event: KeyboardEvent): void {
  const { key } = event
  if (event.isComposing) return
  const leave = (dr: number, dc: number) => {
    event.preventDefault()
    if (!closeEditor(true)) return
    focusGrid()
    walk(dr, dc)
  }
  if (key === 'Escape') {
    event.preventDefault()
    closeEditor(false)
    notice(null)
    focusGrid()
  } else if (key === 'Enter' && event.altKey) {
    event.preventDefault()
    const field = event.target as HTMLTextAreaElement
    field.setRangeText('\n', field.selectionStart, field.selectionEnd, 'end')
    field.dispatchEvent(new Event('input'))
  } else if (key === 'Enter') leave(event.shiftKey ? -1 : 1, 0)
  else if (key === 'Tab') leave(0, event.shiftKey ? -1 : 1)
  else if (key === 'F2') {
    event.preventDefault()
    editing!.caret = !editing!.caret
  } else if (key in ARROWS && !editing!.caret && !event.metaKey && !event.ctrlKey && !event.altKey && !event.shiftKey) leave(...ARROWS[key])
}

function gridKey(event: KeyboardEvent): void {
  if (!table || event.isComposing) return
  const { key, shiftKey, altKey } = event
  const command = mac ? event.metaKey : event.ctrlKey
  const either = event.metaKey || event.ctrlKey
  const { active } = grid
  const lower = key.toLowerCase()
  const last = { r: Math.max(0, rowCount() - 1), c: Math.max(0, table.cols - 1) }
  const go = (r: number, c: number) => (shiftKey ? extend(r, c) : select(r, c))
  let run: (() => unknown) | null = null
  if (key in ARROWS && !altKey) run = () => move(...ARROWS[key], { far: either, grow: shiftKey })
  else if (key === 'PageUp') run = () => move(-1, 0, { by: grid.page, grow: shiftKey })
  else if (key === 'PageDown') run = () => move(1, 0, { by: grid.page, grow: shiftKey })
  else if (key === 'Home') run = () => go(either ? 0 : shiftKey ? corner().r : active.r, 0)
  else if (key === 'End') run = () => go(either ? last.r : shiftKey ? corner().r : active.r, last.c)
  else if (key === 'Enter') run = () => walk(shiftKey ? -1 : 1, 0)
  else if (key === 'Tab') run = () => walk(0, shiftKey ? -1 : 1)
  else if (key === 'Escape') run = () => {
    grid.marked = null
    grid.draw()
  }
  else if (key === 'F2') run = editCell
  else if (key === 'Delete' || key === 'Backspace') run = clear
  else if (key === ' ' && (shiftKey || event.ctrlKey)) {
    run = () => {
      const { range } = grid
      grid.range = shiftKey ? { ...range, c0: 0, c1: last.c } : { ...range, r0: 0, r1: last.r }
      selected()
    }
  } else if (key === 'F10' && shiftKey) {
    run = () => {
      const box = grid.rect({ r0: active.r, c0: active.c, r1: active.r, c1: active.c })
      const stage = scroller.getBoundingClientRect()
      openMenu(stage.left + box.x + 12, stage.top + box.y + box.height)
    }
  } else if (command && lower === 'a') {
    run = () => {
      grid.range = { r0: 0, c0: 0, r1: last.r, c1: last.c }
      selected()
    }
  } else if (command && lower === 'z') run = () => back(shiftKey)
  else if (event.ctrlKey && lower === 'y') run = () => back(true)
  else if (command && lower === 'd') run = fillDown
  if (!run) return
  event.preventDefault()
  run()
}

function editCell(): void {
  if (!editable()) return
  openEditor(null, true)
  focusGrid()
  editor.setSelectionRange(editor.value.length, editor.value.length)
}

editor.addEventListener('keydown', (event) => (editing ? editingKey(event) : gridKey(event)))
bar.addEventListener('keydown', (event) => editing && editingKey(event))

addEventListener('keydown', (event) => {
  const command = mac ? event.metaKey : event.ctrlKey
  if (!command || event.altKey) return
  const { key } = event
  let run: (() => void) | null = null
  if (key.toLowerCase() === 'f') run = openFind
  else if (key.toLowerCase() === 'g' && !$('findbar').hidden) run = () => find(event.shiftKey ? -1 : 1)
  else if (key === '=' || key === '+') run = () => setZoom(grid.zoom + 0.1)
  else if (key === '-') run = () => setZoom(grid.zoom - 0.1)
  else if (key === '0') run = () => setZoom(1)
  if (!run) return
  event.preventDefault()
  run()
})

// --- Clipboard -----------------------------------------------------------------------------------------------------

/** The cells of the selection there are, by row. */
function taken(): string[][] {
  const { r0, c0, r1, c1 } = grid.range
  const rows: string[][] = []
  for (let r = r0; r <= Math.min(r1, Math.max(r0, rowCount() - 1)); r++) {
    rows.push(Array.from({ length: Math.min(c1, Math.max(c0, table!.cols - 1)) - c0 + 1 }, (_, i) => cellAt(r, c0 + i)))
  }
  return rows
}

for (const type of ['copy', 'cut'] as const) {
  document.addEventListener(type, (event) => {
    if (event.target !== editor || editing || !table) return
    event.preventDefault()
    if (type === 'cut' && !editable()) return
    event.clipboardData?.setData('text/plain', toClipboard(taken()))
    const { range } = grid
    if (type === 'cut') clear()
    grid.marked = type === 'copy' ? range : null
    grid.draw()
  })
}
editor.addEventListener('paste', (event) => {
  if (editing) return
  event.preventDefault()
  const text = event.clipboardData?.getData('text/plain')
  if (text && editable()) paste(fromClipboard(text))
})

function paste(cells: string[][]): void {
  const { range } = grid
  const width = Math.max(...cells.map((row) => row.length))
  const [tall, wide] = [range.r1 - range.r0 + 1, range.c1 - range.c0 + 1]
  // A selection made of whole copies is filled with them.
  const rows = tall % cells.length === 0 ? tall : cells.length
  const cols = wide % width === 0 ? wide : width
  const edits: CellEdit[] = []
  let skipped = 0
  for (let i = 0; i < rows; i++) {
    const r = range.r0 + i
    if (view && r >= rowCount()) {
      skipped++
      continue
    }
    for (let j = 0; j < cols; j++) edits.push({ r, c: range.c0 + j, value: cells[i % cells.length][j % width] ?? '' })
  }
  if (!put(edits)) return
  select(range.r0, range.c0, { r0: range.r0, c0: range.c0, r1: Math.min(range.r0 + rows, grid.rowCount) - 1, c1: Math.min(range.c0 + cols, grid.colCount) - 1 })
  if (skipped) say(`${plural(skipped, 'row')} did not fit. Clear the filter and the sorting to add rows.`)
}

// --- Pointer --------------------------------------------------------------------------------------------------------

let drag: { kind: 'cell' | 'row' | 'col' | 'edge'; r: number; c: number; x: number; y: number } | null = null
let dragTimer = 0

const where = (event: MouseEvent) => {
  const box = scroller.getBoundingClientRect()
  return { x: event.clientX - box.left, y: event.clientY - box.top }
}

const wholeRows = (a: number, b: number): Range => ({ r0: Math.min(a, b), r1: Math.max(a, b), c0: 0, c1: Math.max(0, table!.cols - 1) })
const wholeCols = (a: number, b: number): Range => ({ c0: Math.min(a, b), c1: Math.max(a, b), r0: 0, r1: Math.max(0, rowCount() - 1) })

function dragTo(): void {
  if (!drag) return
  const { x, y, kind } = drag
  const [width, height] = [scroller.clientWidth, scroller.clientHeight]
  if (kind === 'edge') return grid.resizeColumn(drag.c, x - grid.rect({ r0: 0, c0: drag.c, r1: 0, c1: drag.c }).x)
  // Past an edge the table scrolls along, faster the further out.
  const past = (at: number, low: number, high: number) => (at < low ? at - low : at > high ? at - high : 0)
  const [dx, dy] = [kind === 'row' ? 0 : past(x, grid.headerWidth, width), kind === 'col' ? 0 : past(y, 24, height)]
  if (dx || dy) scroller.scrollBy(dx / 2, dy / 2)
  const hit = grid.hit(Math.min(Math.max(x, grid.headerWidth), width - 1), Math.min(Math.max(y, 24), height - 1))
  if (kind === 'cell') return extend(hit.r, hit.c, false)
  grid.range = kind === 'row' ? wholeRows(drag.r, hit.r) : wholeCols(drag.c, hit.c)
  selected()
}

scroller.addEventListener('pointerdown', (event) => {
  const { x, y } = where(event)
  // The scroll bars are the browser's.
  if (!table || x >= scroller.clientWidth || y >= scroller.clientHeight) return
  event.preventDefault()
  closeMenu()
  const hit = grid.hit(x, y)
  if (!closeEditor(true)) return
  focusGrid()
  if (hit.area === 'none') return
  const { button, shiftKey } = event
  const { range, active } = grid
  const allRows = range.r0 === 0 && range.r1 >= rowCount() - 1
  const allCols = range.c0 === 0 && range.c1 >= table.cols - 1
  if (button === 2) {
    if (hit.area === 'cell' && contains(range, hit.r, hit.c)) return
    if (hit.area === 'row' && allCols && hit.r >= range.r0 && hit.r <= range.r1) return
    if (hit.area === 'col' && allRows && hit.c >= range.c0 && hit.c <= range.c1) return
  } else if (button !== 0) return
  if (button === 0 && hit.sort) return sortBy(hit.c, sort?.c !== hit.c ? false : sort.down ? null : true)
  if (button === 0 && hit.area !== 'corner') {
    drag = { kind: hit.edge !== undefined ? 'edge' : hit.area, r: hit.r, c: hit.edge ?? hit.c, x, y }
    scroller.setPointerCapture(event.pointerId)
    if (drag.kind === 'edge') return
  }
  if (hit.area === 'corner') {
    grid.active = { r: 0, c: 0 }
    grid.range = { ...wholeRows(0, rowCount() - 1), r0: 0, r1: Math.max(0, rowCount() - 1) }
  } else if (hit.area === 'cell') return shiftKey ? extend(hit.r, hit.c) : select(hit.r, hit.c)
  else if (hit.area === 'row') {
    const from = shiftKey ? active.r : hit.r
    if (drag) drag.r = from
    grid.active = { r: from, c: 0 }
    grid.range = wholeRows(from, hit.r)
  } else {
    const from = shiftKey ? active.c : hit.c
    if (drag) drag.c = from
    grid.active = { r: 0, c: from }
    grid.range = wholeCols(from, hit.c)
  }
  selected()
})
scroller.addEventListener('pointermove', (event) => {
  const { x, y } = where(event)
  if (drag) {
    drag.x = x
    drag.y = y
    dragTo()
    if (!dragTimer) dragTimer = window.setInterval(dragTo, 50)
    return
  }
  const hit = table ? grid.hit(x, y) : null
  scroller.style.cursor = hit?.edge !== undefined ? 'col-resize' : hit?.sort ? 'pointer' : 'default'
  scroller.title = hit?.sort ? 'Sort by this column' : ''
  const hover = hit?.area === 'col' ? hit.c : null
  if (hover !== grid.hover) {
    grid.hover = hover
    grid.draw()
  }
})
scroller.addEventListener('pointerleave', () => {
  grid.hover = null
  grid.draw()
})
for (const type of ['pointerup', 'pointercancel', 'lostpointercapture'] as const) {
  scroller.addEventListener(type, () => {
    drag = null
    clearInterval(dragTimer)
    dragTimer = 0
  })
}
scroller.addEventListener('dblclick', (event) => {
  const { x, y } = where(event)
  if (!table || editing) return
  const hit = grid.hit(x, y)
  if (hit.edge !== undefined) grid.fitColumns(hit.edge)
  else if (hit.area === 'cell') editCell()
})
scroller.addEventListener('wheel', (event) => {
  if (!event.ctrlKey) return
  event.preventDefault()
  setZoom(grid.zoom * Math.exp(-Math.max(-60, Math.min(60, event.deltaY)) * 0.008))
}, { passive: false })

// --- Menu ----------------------------------------------------------------------------------------------------------

function openMenu(x: number, y: number): void {
  const { range, active } = grid
  const last = { r: Math.min(range.r1, rowCount() - 1), c: Math.min(range.c1, table!.cols - 1) }
  const [rows, cols] = [last.r - range.r0 + 1, last.c - range.c0 + 1]
  const allRows = range.r0 === 0 && rows === rowCount() && rows > 1
  const allCols = range.c0 === 0 && cols === table!.cols && cols > 1
  const many = (n: number, one: string) => (n === 1 ? one : plural(n, one))
  const key = (mark: string) => (mac ? `\u2318${mark}` : `Ctrl+${mark}`)
  const free = canEdit && !view
  const value = cellAt(active.r, active.c)
  const inData = active.r < rowCount() && active.r >= Number(header) && active.c < table!.cols
  type Item = [string, string, () => unknown, boolean?]
  const groups: Item[][] = [
    [
      ['Cut', key('X'), () => document.execCommand('cut'), canEdit],
      ['Copy', key('C'), () => document.execCommand('copy'), true]
    ],
    active.c < table!.cols ? [
      ['Sort ascending', '', () => sortBy(active.c, false), true],
      ['Sort descending', '', () => sortBy(active.c, true), true],
      ...(sort ? [['Clear sorting', '', () => sortBy(0, null), true] as Item] : []),
      ...(inData && !allRows ? [[`Show only "${value.length > 24 ? `${value.slice(0, 24)}\u2026` : value}"`, '', () => rearrange(() => (only = [...only.filter(({ c }) => c !== active.c), { c: active.c, value }])), true] as Item] : [])
    ] : [],
    allRows || rows < 1 ? [] : [
      [`Insert ${many(rows, 'row')} above`, '', () => shiftRows(range.r0, rows), free],
      [`Insert ${many(rows, 'row')} below`, '', () => shiftRows(last.r + 1, rows), free],
      [`Delete ${many(rows, 'row')}`, '', () => shiftRows(range.r0, -rows)]
    ],
    allCols || cols < 1 ? [] : [
      [`Insert ${many(cols, 'column')} left`, '', () => shiftCols(range.c0, cols)],
      [`Insert ${many(cols, 'column')} right`, '', () => shiftCols(last.c + 1, cols)],
      [`Delete ${many(cols, 'column')}`, '', () => shiftCols(range.c0, -cols)]
    ],
    [['Fill down', key('D'), fillDown], ['Clear contents', mac ? '\u232b' : 'Del', clear]]
  ]
  const nodes: HTMLElement[] = []
  for (const group of groups.filter((one) => one.length)) {
    if (nodes.length) nodes.push(document.createElement('hr'))
    for (const [label, hint, run, enabled = canEdit] of group) {
      const button = document.createElement('button')
      button.role = 'menuitem'
      button.disabled = !enabled
      button.append(label, Object.assign(document.createElement('kbd'), { textContent: hint }))
      button.onclick = () => {
        closeMenu()
        run()
      }
      button.onpointermove = () => button.focus()
      nodes.push(button)
    }
  }
  menu.replaceChildren(...nodes)
  menu.hidden = false
  menu.style.left = `${Math.max(4, Math.min(x, innerWidth - menu.offsetWidth - 4))}px`
  menu.style.top = `${Math.max(4, Math.min(y, innerHeight - menu.offsetHeight - 4))}px`
  menu.querySelector<HTMLElement>('button:enabled')?.focus()
}

function closeMenu(): void {
  if (menu.hidden) return
  menu.hidden = true
  focusGrid()
}

scroller.addEventListener('contextmenu', (event) => {
  event.preventDefault()
  if (table && !editing) openMenu(event.clientX, event.clientY)
})
menu.addEventListener('contextmenu', (event) => event.preventDefault())
menu.addEventListener('keydown', (event) => {
  const items = [...menu.querySelectorAll<HTMLElement>('button:enabled')]
  const now = items.indexOf(document.activeElement as HTMLElement)
  if (event.key === 'Escape' || event.key === 'Tab') closeMenu()
  else if (event.key === 'ArrowDown') items[(now + 1) % items.length].focus()
  else if (event.key === 'ArrowUp') items[(now - 1 + items.length) % items.length].focus()
  else return
  event.preventDefault()
})
addEventListener('pointerdown', (event) => !menu.hidden && !menu.contains(event.target as Node) && closeMenu(), true)
addEventListener('blur', () => (menu.hidden = true))

// --- Find -----------------------------------------------------------------------------------------------------------

const MOST_MATCHES = 100_000
let matches: Spot[] = []

function collect(): void {
  const text = fold(query.value)
  matches = []
  grid.query = text ? (cell) => fold(cell).includes(text) : null
  if (!text || !table) return
  for (let r = 0; r < rowCount() && matches.length < MOST_MATCHES; r++) {
    if (!table.has(fileRow(r), text)) continue
    table.row(fileRow(r)).forEach((cell, c) => fold(cell).includes(text) && matches.push({ r, c }))
  }
}

/** Goes to the next match (1), the one before (-1), or the first from the active cell on (0). */
function find(step: -1 | 0 | 1, go = true): void {
  if (!step) collect()
  const { r, c } = grid.active
  const order = (one: Spot) => one.r - r || one.c - c
  let at = matches.findIndex((one) => order(one) >= (step > 0 ? 1 : 0))
  if (step < 0) at = matches.findLastIndex((one) => order(one) < 0)
  if (at < 0) at = step < 0 ? matches.length - 1 : 0
  const total = matches.length.toLocaleString('en-US') + (matches.length >= MOST_MATCHES ? '+' : '')
  $('matches').textContent = !query.value ? '' : matches.length ? `${(at + 1).toLocaleString('en-US')} of ${total}` : 'No results'
  if (go && matches.length) select(matches[at].r, matches[at].c)
  else grid.draw()
}

function openFind(): void {
  if (!table || !closeEditor(true)) return
  $('findbar').hidden = false
  query.focus()
  query.select()
  find(0, false)
}
function closeFind(): void {
  $('findbar').hidden = true
  grid.query = null
  grid.draw()
  focusGrid()
}
let queryTimer = 0
query.addEventListener('input', () => {
  clearTimeout(queryTimer)
  queryTimer = window.setTimeout(() => find(0), 120)
})
query.addEventListener('keydown', (event) => {
  if (event.isComposing) return
  if (event.key === 'Enter') find(event.shiftKey ? -1 : 1)
  else if (event.key === 'Escape') closeFind()
  else return
  event.preventDefault()
})
$('next').onclick = () => find(1)
$('previous').onclick = () => find(-1)
$('endfind').onclick = closeFind
$('openfind').onclick = openFind

// --- The rest of the controls ----------------------------------------------------------------------------------------

function setZoom(zoom: number): void {
  grid.setZoom(zoom)
  $('zoom').textContent = `${Math.round(grid.zoom * 100)}%`
  localStorage.setItem('zoom', String(grid.zoom))
}
$('in').onclick = () => setZoom(grid.zoom + 0.1)
$('out').onclick = () => setZoom(grid.zoom - 0.1)
$('zoom').onclick = () => setZoom(1)

place.addEventListener('focus', () => place.select())
place.addEventListener('blur', () => selected())
place.addEventListener('keydown', (event) => {
  if (event.key === 'Escape') focusGrid()
  if (event.key !== 'Enter' || !table) return
  event.preventDefault()
  const typed = /^([a-z]{1,4})?(\d+)?$/i.exec(place.value.trim())
  if (!typed || !typed[0]) return say(`"${place.value}" is not a cell.`)
  const c = typed[1] ? [...typed[1].toUpperCase()].reduce((n, letter) => n * 26 + letter.charCodeAt(0) - 64, 0) - 1 : grid.active.c
  const r = typed[2] ? shownRow(Number(typed[2]) - 1) : grid.active.r
  if (r < 0 || r >= grid.rowCount || c >= grid.colCount) return say(`${place.value.toUpperCase()} is not shown here.`)
  focusGrid()
  select(r, c)
})
addEventListener('focus', () => {
  if (table && (document.activeElement === document.body || !document.activeElement)) focusGrid()
})

// --- Start -------------------------------------------------------------------------------------------------------------

const sync = new Sync(() => encode(table!.text(), encoding))
void (async () => {
  try {
    sync.onProblem = (message) => notice(message)
    const session = await sync.open(() => void closeEditor(true))
    session.onReplace((bytes) => {
      sync.settled()
      if (editing) endEditor()
      open(bytes, false)
    })
    const zoom = Number(localStorage.getItem('zoom'))
    if (zoom) grid.zoom = Math.min(3, Math.max(0.5, zoom))
    $('zoom').textContent = `${Math.round(grid.zoom * 100)}%`
    open(session.value, true)
    focusGrid()
  } catch (error) {
    showMessage(error instanceof Error ? error.message : String(error))
  }
})()

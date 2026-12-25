import { MAX_COLS, MAX_ROWS, cellName, contains, parseRange, rangeName, type Range } from '../core/address.ts'
import type { Done, Opened } from '../engine.ts'
import './app.css'
import { connect, type Remote } from './client.ts'
import { Grid } from './grid.ts'
import { Sync, type Value } from './sync.ts'

const $ = <T extends HTMLElement = HTMLElement>(id: string) => document.getElementById(id) as T
const place = $<HTMLInputElement>('place')
const formula = $<HTMLTextAreaElement>('formula')
const editor = $<HTMLTextAreaElement>('editor')
const query = $<HTMLInputElement>('query')
const scroller = $('scroller')
const menu = $('menu')
const mac = navigator.platform.startsWith('Mac')

let engine: Remote
let book: Extract<Opened, { sheets: unknown }> | null = null
let sheet = 0
let canEdit = false
/** Where each sheet was left. */
const views = new Map<string, { active: { r: number; c: number }; range: Range; top: number; left: number }>()

const grid = new Grid(scroller, $('canvas') as HTMLCanvasElement, $('spacer'), (range) => engine.cells(sheet, range))

// --- Messages ---------------------------------------------------------------------------------------------

const PROBLEMS = {
  corrupt: 'This file is damaged, or is not a spreadsheet.',
  encrypted: 'This file is protected with a password, so it cannot be opened here.',
  'too-large': 'This file holds more than can be opened here.'
}

function showMessage(text: string | null): void {
  $('message').hidden = text === null
  if (text) $('message').textContent = text
}

let statusTimer = 0
function say(text: string): void {
  $('status').textContent = text
  $('status').title = text
  clearTimeout(statusTimer)
  if (text) statusTimer = window.setTimeout(() => say(''), 9000)
}

function notice(text: string | null, actions: [string, () => void][] = []): void {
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

// --- The workbook --------------------------------------------------------------------------------------------

async function show(opened: Awaited<ReturnType<Remote['open']>>): Promise<void> {
  if ('problem' in opened) {
    book = null
    canEdit = false
    showMessage(PROBLEMS[opened.problem])
    return
  }
  const before = book?.sheets[sheet]?.name
  book = opened
  canEdit = opened.editable && !sync.session.readOnly
  grid.styles = opened.styles
  const same = opened.sheets.findIndex(({ name, hidden }) => name === before && !hidden)
  await openSheet(same >= 0 ? same : opened.active, same >= 0)
  showMessage(null)
  notice(null)
  if (!opened.editable) {
    const name = opened.format === 'xls' ? 'Excel 97–2003' : 'Excel binary'
    notice(`${name} files open read-only here. Save a copy as .xlsx in a spreadsheet app to edit it.`)
  } else if (sync.session.readOnly) notice('This file is read-only.')
}

function drawTabs(): void {
  const tabs = book!.sheets.map(({ name, hidden }, index) => {
    const tab = document.createElement('button')
    tab.role = 'tab'
    tab.textContent = tab.title = name
    tab.hidden = hidden
    tab.ariaSelected = String(index === sheet)
    tab.tabIndex = index === sheet ? 0 : -1
    tab.onclick = async () => {
      if ((await closeEditor(true)) && index !== sheet) await openSheet(index)
    }
    return tab
  })
  const hidden = book!.sheets.filter((one) => one.hidden).length
  const note = document.createElement('span')
  note.textContent = hidden ? `${hidden} hidden` : ''
  note.hidden = !hidden
  $('tabs').replaceChildren(...tabs, note)
  tabs[sheet].scrollIntoView({ block: 'nearest', inline: 'nearest' })
}

async function openSheet(index: number, again = false): Promise<void> {
  if (book!.sheets[sheet] && !again && grid.ready) views.set(book!.sheets[sheet].name, { ...grid.selection, top: scroller.scrollTop, left: scroller.scrollLeft })
  sheet = index
  if (!again) grid.marked = null
  const layout = await engine.layout(index)
  if (sheet !== index) return
  if (again) grid.refresh()
  else {
    grid.reset()
    const view = views.get(book!.sheets[index].name)
    grid.layout = layout
    grid.selection = view ?? { active: { r: 0, c: 0 }, range: grid.whole({ r0: 0, c0: 0, r1: 0, c1: 0 }) }
    grid.ready = true
    grid.setLayout(layout, true)
    scroller.scrollTo(view?.left ?? 0, view?.top ?? 0)
  }
  grid.setLayout(layout, !again)
  drawTabs()
  selected()
}

// --- Selecting --------------------------------------------------------------------------------------------------

let askCell = 0
/** Whether the bar shows the active cell yet; the engine answers a moment after the selection moves. */
let known = false
let asked: Promise<void> = Promise.resolve()
let statsTimer = 0

/** Brings everything that depends on the selection up to date. */
function selected(): void {
  const { active, range } = grid.selection
  const merge = grid.mergeAt(active.r, active.c)
  const single = rangeName(range) === (merge ? rangeName(merge) : cellName(active.r, active.c))
  if (document.activeElement !== place) place.value = single ? cellName(active.r, active.c) : rangeName(range)
  const ask = ++askCell
  known = false
  asked = engine.cell(sheet, active.r, active.c).then(({ edit, note }) => {
    if (ask !== askCell || editing) return
    known = true
    formula.value = edit
    growFormula()
    if (note) say(note)
    else if ($('status').textContent) say('')
    $('live').textContent = `${cellName(active.r, active.c)} ${edit || 'empty'}`
  })
  clearTimeout(statsTimer)
  $('stats').textContent = ''
  if (!single) {
    statsTimer = window.setTimeout(async () => {
      const { count, numbers, sum, min, max } = await engine.stats(sheet, range)
      if (ask !== askCell) return
      const show = (x: number) => x.toLocaleString('en-US', { maximumFractionDigits: 4 })
      const parts = [`Count ${show(count)}`]
      if (numbers) parts.push(`Sum ${show(sum)}`, `Average ${show(sum / numbers)}`, `Min ${show(min)}`, `Max ${show(max)}`)
      $('stats').textContent = count ? parts.join('   ') : ''
      $('stats').title = parts.join('\n')
    }, 60)
  }
  placeEditor()
  grid.draw()
}

function select(r: number, c: number, range?: Range): void {
  const at = { r0: r, c0: c, r1: r, c1: c }
  grid.selection = { active: { r, c }, range: range ?? grid.whole(at) }
  grid.reveal(r, c)
  selected()
}

/** Grows the selection from its active cell to another corner. */
function extend(r: number, c: number, reveal = true): void {
  const { active } = grid.selection
  const range = { r0: Math.min(active.r, r), c0: Math.min(active.c, c), r1: Math.max(active.r, r), c1: Math.max(active.c, c) }
  grid.selection = { active, range: grid.whole(range) }
  if (reveal) grid.reveal(Math.min(r, grid.rows.count - 1), Math.min(c, grid.cols.count - 1))
  selected()
}

/** The corner of the selection opposite the active cell: the one Shift+arrow moves. */
function corner(): { r: number; c: number } {
  const { active, range } = grid.selection
  const own = grid.mergeAt(active.r, active.c) ?? { r0: active.r, c0: active.c, r1: active.r, c1: active.c }
  return { r: range.r1 > own.r1 ? range.r1 : range.r0 < own.r0 ? range.r0 : active.r, c: range.c1 > own.c1 ? range.c1 : range.c0 < own.c0 ? range.c0 : active.c }
}

async function move(dr: number, dc: number, { far = false, grow = false, by = 1 } = {}): Promise<void> {
  const { active } = grid.selection
  let at = grow ? corner() : active
  if (far) at = await engine.jump(sheet, at.r, at.c, dr, dc)
  else {
    const merge = grid.mergeAt(at.r, at.c)
    let r = merge && dr > 0 && !grow ? merge.r1 : at.r
    let c = merge && dc > 0 && !grow ? merge.c1 : at.c
    for (let i = 0; i < by; i++) {
      if (dr) r = grid.rows.step(r, dr)
      if (dc) c = grid.cols.step(c, dc)
    }
    at = { r, c }
  }
  if (grow) return extend(at.r, at.c)
  const merge = grid.mergeAt(at.r, at.c)
  select(merge?.r0 ?? at.r, merge?.c0 ?? at.c)
}

/** Enter and Tab walk the cells of a selection; alone, they move on. */
function walk(dr: number, dc: number): void {
  const { active, range } = grid.selection
  const merge = grid.mergeAt(active.r, active.c)
  const single = range.r0 === range.r1 && range.c0 === range.c1
  if (single || (merge && merge.r0 === range.r0 && merge.r1 === range.r1 && merge.c0 === range.c0 && merge.c1 === range.c1)) return void move(dr, dc)
  let { r, c } = active
  const bounds = { ...range, r1: Math.min(range.r1, grid.rows.count - 1), c1: Math.min(range.c1, grid.cols.count - 1) }
  for (let tries = 0; tries < 10_000; tries++) {
    r += dr
    c += dc
    if (r > bounds.r1) [r, c] = [bounds.r0, c + 1]
    if (r < bounds.r0) [r, c] = [bounds.r1, c - 1]
    if (c > bounds.c1) [c, r] = [bounds.c0, dc ? r + 1 : r]
    if (c < bounds.c0) [c, r] = [bounds.c1, dc ? r - 1 : r]
    if (r > bounds.r1) r = bounds.r0
    if (r < bounds.r0) r = bounds.r1
    const inside = grid.mergeAt(r, c)
    if (grid.rows.size(r) && grid.cols.size(c) && (!inside || (inside.r0 === r && inside.c0 === c))) break
  }
  select(r, c, range)
}

// --- Changing ------------------------------------------------------------------------------------------------------

/** `follow` moves the selection to what changed. */
async function done(work: Promise<Done | null>, follow = true): Promise<boolean> {
  let result: Done | null
  try {
    result = await work
  } catch (error) {
    notice(`Something went wrong: ${error instanceof Error ? error.message : error}`)
    return false
  }
  if (!result) return true
  say(result.message ?? '')
  if (!result.ok) return false
  sync.changed()
  if (!$('findbar').hidden) void find(0, false)
  if (follow && result.sheet !== sheet) await openSheet(result.sheet)
  if (result.layout) grid.marked = null
  const layout = await engine.layout(sheet)
  grid.refresh()
  grid.setLayout(layout, result.layout)
  if (follow && result.select) {
    const { active } = grid.selection
    const range = result.select
    const keep = contains(range, active.r, active.c)
    if (range.r0 !== range.r1 || range.c0 !== range.c1 || !keep) select(keep ? active.r : range.r0, keep ? active.c : range.c0, grid.whole(range))
  }
  selected()
  return true
}

const editable = (): boolean => {
  if (!canEdit) say('This file is read-only here.')
  return canEdit
}

const shift = (axis: 'row' | 'col', at: number, count: number) => {
  if (editable()) void done(engine.shift(sheet, axis, at, count))
}

/** A cell is edited in the grid or in the bar; both show the same text. */
let editing: { r: number; c: number; sheet: number; from: 'grid' | 'bar'; caret: boolean; before: string | null } | null = null
let pointed: { from: number; to: number } | null = null

function openEditor(from: 'grid' | 'bar', text: string | null, caret: boolean): void {
  const { r, c } = grid.selection.active
  editing = { r, c, sheet, from, caret, before: known ? formula.value : null }
  if (text !== null) editor.value = formula.value = text
  else editor.value = formula.value
  pointed = null
  editor.classList.add('open')
  grid.reveal(r, c)
  placeEditor()
  growFormula()
}

/** Takes the typed text (or drops it). The next cell can be typed into at once; text that is refused
 *  opens again where it was, and the answer is false. */
async function closeEditor(keep: boolean): Promise<boolean> {
  if (!editing) return true
  const { r, c, sheet: home, before } = editing
  const text = editor.value
  if (keep && text !== before) {
    endEditor()
    const work = engine.type(home, r, c, text)
    const ok = await done(work, false)
    if (!ok && !editing) {
      const { message } = (await work.catch(() => null)) ?? {}
      if (sheet !== home) await openSheet(home)
      select(r, c)
      openEditor('grid', text, true)
      say(message ?? '')
    }
    return ok
  }
  endEditor()
  if (before !== null) formula.value = before
  selected()
  return true
}

function endEditor(): void {
  editing = null
  grid.marked = null
  editor.value = ''
  editor.classList.remove('open')
  editor.focus({ preventScroll: true })
  placeEditor()
}

function growFormula(): void {
  formula.style.height = '29px'
  if (formula.scrollHeight > 31 && document.activeElement === formula) formula.style.height = `${Math.min(formula.scrollHeight, 120)}px`
}

const measure = document.createElement('canvas').getContext('2d')!
function placeEditor(): void {
  const { active } = grid.selection
  const at = editing && editing.sheet === sheet ? editing : active
  const merge = grid.mergeAt(at.r, at.c)
  const box = grid.rect(merge ?? { r0: at.r, c0: at.c, r1: at.r, c1: at.c })
  const { style } = editor
  // Out of view it stays inside the page, or focusing it would scroll the page.
  const [width, height] = [scroller.clientWidth, scroller.clientHeight]
  const x = Math.min(Math.max(box.x, 0), Math.max(0, width - 40))
  const y = Math.min(Math.max(box.y, 0), Math.max(0, height - 24))
  style.transform = `translate(${x}px, ${y}px)`
  if (!editing) {
    style.width = `${Math.max(20, Math.min(box.width, width - x))}px`
    style.height = `${Math.max(16, Math.min(box.height, height - y))}px`
    return
  }
  const size = 13 * grid.zoom
  style.fontSize = `${size}px`
  style.lineHeight = `${Math.max(size * 1.35, 16)}px`
  measure.font = `${size}px ${getComputedStyle(editor).fontFamily}`
  const longest = Math.max(...editor.value.split('\n').map((line) => measure.measureText(line).width))
  style.width = `${Math.max(box.width, Math.min(longest + 14, Math.max(box.width, 420), width - x - 4))}px`
  style.height = '0'
  style.height = `${Math.min(Math.max(box.height, editor.scrollHeight), height - y)}px`
}

grid.onDraw = placeEditor

editor.addEventListener('input', () => {
  if (!editing) {
    const text = editor.value
    if (!editable()) return void (editor.value = '')
    openEditor('grid', text, false)
  }
  pointed = null
  formula.value = editor.value
  placeEditor()
})
formula.addEventListener('focus', () => {
  if (!editing && canEdit) {
    if (!known) return void asked.then(() => document.activeElement === formula && formula.dispatchEvent(new Event('focus')))
    const { value } = formula
    if (value.startsWith('{=')) return formula.blur(), void say('An array formula cannot be edited here.')
    openEditor('bar', null, true)
  }
  growFormula()
})
formula.addEventListener('beforeinput', (event) => !canEdit && (event.preventDefault(), editable()))
formula.addEventListener('input', () => {
  pointed = null
  editor.value = formula.value
  placeEditor()
  growFormula()
})
formula.addEventListener('blur', growFormula)

/** While a formula is typed, clicking a cell where a reference may stand puts its address in. */
function pointAt(range: Range): boolean {
  if (!editing || editing.sheet !== sheet || !editor.value.startsWith('=')) return false
  const field = document.activeElement === formula ? formula : editor
  const caret = field.selectionStart
  const at = pointed ?? { from: caret, to: field.selectionEnd }
  if (!pointed && !/[=(,;+\-*/^&<>:]\s*$/.test(field.value.slice(0, caret))) return false
  const name = rangeName(range)
  const text = field.value.slice(0, at.from) + name + field.value.slice(at.to)
  editor.value = formula.value = text
  pointed = { from: at.from, to: at.from + name.length }
  field.setSelectionRange(pointed.to, pointed.to)
  grid.marked = range
  grid.draw()
  placeEditor()
  return true
}

// --- Keys ---------------------------------------------------------------------------------------------------------------

function editingKey(event: KeyboardEvent): void {
  const { key } = event
  if (event.isComposing) return
  const leave = (dr: number, dc: number) => {
    event.preventDefault()
    void closeEditor(true)
    walk(dr, dc)
  }
  if (key === 'Escape') {
    event.preventDefault()
    void closeEditor(false)
  } else if (key === 'Enter' && (event.altKey || event.shiftKey) && event.altKey) {
    event.preventDefault()
    const field = event.target as HTMLTextAreaElement
    field.setRangeText('\n', field.selectionStart, field.selectionEnd, 'end')
    field.dispatchEvent(new Event('input'))
  } else if (key === 'Enter' && (event.metaKey || event.ctrlKey)) {
    event.preventDefault()
    const { range } = grid.selection
    const { r, c } = editing!
    const text = editor.value
    const work = engine.type(sheet, r, c, text, range)
    void work.then((result) => {
      if (!result.ok) return say(result.message ?? '')
      endEditor()
      void done(work)
    })
  } else if (key === 'Enter') leave(event.shiftKey ? -1 : 1, 0)
  else if (key === 'Tab') leave(0, event.shiftKey ? -1 : 1)
  else if (key === 'F2') {
    event.preventDefault()
    editing!.caret = !editing!.caret
  } else if (key.startsWith('Arrow') && !editing!.caret && !event.metaKey && !event.ctrlKey && !event.altKey) {
    // Text just begun: arrows go on to the next cell, or point at cells for a formula.
    const [dr, dc] = ARROWS[key]
    if (!editor.value.startsWith('=')) return leave(dr, dc)
    const from = pointed && grid.marked ? { r: grid.marked.r0, c: grid.marked.c0 } : editing!
    const next = { r: Math.max(0, from.r + dr), c: Math.max(0, from.c + dc) }
    if (pointAt({ r0: next.r, c0: next.c, r1: next.r, c1: next.c })) event.preventDefault()
  }
}

const ARROWS: Record<string, [number, number]> = { ArrowUp: [-1, 0], ArrowDown: [1, 0], ArrowLeft: [0, -1], ArrowRight: [0, 1] }

function gridKey(event: KeyboardEvent): void {
  if (!book || event.isComposing) return
  const { key, shiftKey, altKey } = event
  const command = mac ? event.metaKey : event.ctrlKey
  const either = event.metaKey || event.ctrlKey
  const { active, range } = grid.selection
  const lower = key.toLowerCase()
  const take = (run: () => unknown) => {
    event.preventDefault()
    void run()
  }
  if (key in ARROWS && altKey && !either) {
    if (key === 'ArrowLeft' || key === 'ArrowRight') take(() => nextSheet(key === 'ArrowLeft' ? -1 : 1))
  } else if (key in ARROWS) take(() => move(...ARROWS[key], { far: either, grow: shiftKey }))
  else if (key === 'PageUp' || key === 'PageDown') {
    const by = key === 'PageUp' ? -1 : 1
    take(() => (either ? nextSheet(by) : move(by, 0, { by: grid.page, grow: shiftKey })))
  } else if (key === 'Home') {
    take(() => {
      const to = { r: either ? 0 : corner().r, c: 0 }
      if (shiftKey) extend(to.r, to.c)
      else select(either ? 0 : active.r, 0)
    })
  } else if (key === 'End') {
    take(async () => {
      const { rows, cols } = grid.layout
      let c = Math.max(0, cols - 1)
      if (!either) c = (await engine.cells(sheet, { r0: active.r, c0: 0, r1: active.r, c1: c })).reduce((last, cell) => (cell[2] ? cell[1] : last), 0)
      const r = either ? Math.max(0, rows - 1) : active.r
      if (shiftKey) extend(r, c)
      else select(r, c)
    })
  } else if (key === 'Enter') take(() => walk(shiftKey ? -1 : 1, 0))
  else if (key === 'Tab') take(() => walk(0, shiftKey ? -1 : 1))
  else if (key === 'Escape') {
    grid.marked = null
    grid.draw()
  } else if (key === 'F2') take(() => editCell())
  else if (key === 'Delete' || key === 'Backspace') take(() => editable() && done(engine.clear(sheet, range)))
  else if (key === ' ' && (shiftKey || event.ctrlKey)) {
    take(() => {
      const whole = { r0: event.ctrlKey ? 0 : range.r0, r1: event.ctrlKey ? MAX_ROWS - 1 : range.r1, c0: shiftKey ? 0 : range.c0, c1: shiftKey ? MAX_COLS - 1 : range.c1 }
      grid.selection = { active, range: whole }
      selected()
    })
  } else if (key === 'F10' && shiftKey) {
    take(() => {
      const box = grid.rect({ r0: active.r, c0: active.c, r1: active.r, c1: active.c })
      const stage = scroller.getBoundingClientRect()
      openMenu(stage.left + box.x + 12, stage.top + box.y + box.height)
    })
  } else if (command && lower === 'a') {
    take(() => {
      grid.selection = { active, range: { r0: 0, c0: 0, r1: MAX_ROWS - 1, c1: MAX_COLS - 1 } }
      selected()
    })
  } else if (command && lower === 'z') take(() => editable() && done(shiftKey ? engine.redo() : engine.undo()))
  else if (event.ctrlKey && lower === 'y') take(() => editable() && done(engine.redo()))
  else if (command && lower === 'd') take(() => editable() && done(engine.fill(sheet, range, true)))
  else if (event.ctrlKey && lower === 'r') take(() => editable() && done(engine.fill(sheet, range, false)))
}

async function editCell(): Promise<void> {
  if (!editable()) return
  await asked
  if (editing) return
  if (formula.value.startsWith('{=')) return say('An array formula cannot be edited here.')
  openEditor('grid', null, true)
  editor.focus({ preventScroll: true })
  editor.setSelectionRange(editor.value.length, editor.value.length)
}

function nextSheet(by: number): void {
  let index = sheet + by
  while (book!.sheets[index]?.hidden) index += by
  if (book!.sheets[index]) void openSheet(index)
}

editor.addEventListener('keydown', (event) => (editing ? editingKey(event) : gridKey(event)))
formula.addEventListener('keydown', (event) => editing && editingKey(event))

addEventListener('keydown', (event) => {
  const command = mac ? event.metaKey : event.ctrlKey
  if (command && !event.altKey && event.key.toLowerCase() === 'f') {
    event.preventDefault()
    openFind()
  } else if (command && (event.key === '=' || event.key === '+')) {
    event.preventDefault()
    setZoom(grid.zoom + 0.1)
  } else if (command && event.key === '-') {
    event.preventDefault()
    setZoom(grid.zoom - 0.1)
  } else if (command && event.key === '0') {
    event.preventDefault()
    setZoom(1)
  }
})

// --- Clipboard ----------------------------------------------------------------------------------------------------------

/** The event must be answered at once, but the text comes from the worker: the page asks for it to
 *  be written when it is here. */
async function copy(cut: boolean): Promise<void> {
  if (cut && !editable()) return
  const { range } = grid.selection
  const work = engine.copy(sheet, range, cut)
  const blob = (type: 'text' | 'html') =>
    work.then((copied) => {
      if ('message' in copied) throw new Error(copied.message)
      return new Blob([copied[type]], { type: type === 'text' ? 'text/plain' : 'text/html' })
    })
  const result = await work
  if ('message' in result) return say(result.message)
  try {
    const items: Record<string, Promise<Blob>> = { 'text/plain': blob('text') }
    if (result.html) items['text/html'] = blob('html')
    await navigator.clipboard.write([new ClipboardItem(items)])
  } catch {
    if (!copyByEvent(result)) return say('The clipboard could not be reached.')
  }
  grid.marked = range
  grid.draw()
}

/** Without permission for the clipboard, the browser's own copy command still works. */
let handing: { text: string; html: string } | null = null
function copyByEvent(copied: { text: string; html: string }): boolean {
  handing = copied
  editor.focus({ preventScroll: true })
  try {
    return document.execCommand('copy')
  } finally {
    handing = null
  }
}

for (const type of ['copy', 'cut'] as const) {
  document.addEventListener(type, (event) => {
    if (handing) {
      event.preventDefault()
      event.clipboardData?.setData('text/plain', handing.text)
      if (handing.html) event.clipboardData?.setData('text/html', handing.html)
    } else if (event.target === editor && !editing && book) {
      event.preventDefault()
      void copy(type === 'cut')
    }
  })
}
editor.addEventListener('paste', (event) => {
  if (editing) return
  event.preventDefault()
  const text = event.clipboardData?.getData('text/plain')
  if (text && editable()) void paste(text)
})
async function paste(text: string): Promise<void> {
  if (await done(engine.paste(sheet, grid.selection.range, text))) grid.marked = null
}

// --- Pointer -------------------------------------------------------------------------------------------------------------------

let drag: { kind: 'cell' | 'row' | 'col' | 'edge' | 'point'; r: number; c: number; x: number; y: number } | null = null
let dragTimer = 0

const where = (event: MouseEvent) => {
  const box = scroller.getBoundingClientRect()
  return { x: event.clientX - box.left, y: event.clientY - box.top }
}

function dragTo(): void {
  if (!drag) return
  const { x, y, kind } = drag
  const [width, height] = [scroller.clientWidth, scroller.clientHeight]
  if (kind === 'edge') return grid.resizeColumn(drag.c, x - grid.rect({ r0: 0, c0: drag.c, r1: 0, c1: drag.c }).x)
  // Past an edge the sheet scrolls along, faster the further out.
  const past = (at: number, low: number, high: number) => (at < low ? at - low : at > high ? at - high : 0)
  const [dx, dy] = [kind === 'row' ? 0 : past(x, grid.headerWidth, width), kind === 'col' ? 0 : past(y, 24, height)]
  if (dx || dy) scroller.scrollBy(dx / 2, dy / 2)
  const hit = grid.hit(Math.min(Math.max(x, grid.headerWidth), width - 1), Math.min(Math.max(y, 24), height - 1))
  if (kind === 'point') {
    pointAt(grid.whole({ r0: Math.min(drag.r, hit.r), c0: Math.min(drag.c, hit.c), r1: Math.max(drag.r, hit.r), c1: Math.max(drag.c, hit.c) }))
  } else if (kind === 'cell') extend(hit.r, hit.c, false)
  else {
    const { active } = grid.selection
    const range = kind === 'row'
      ? { r0: Math.min(drag.r, hit.r), r1: Math.max(drag.r, hit.r), c0: 0, c1: MAX_COLS - 1 }
      : { c0: Math.min(drag.c, hit.c), c1: Math.max(drag.c, hit.c), r0: 0, r1: MAX_ROWS - 1 }
    grid.selection = { active, range }
    selected()
  }
}

/** The last press, once it has been answered: the menu opens over the selection it made. */
let pressed: Promise<void> = Promise.resolve()
scroller.addEventListener('pointerdown', (event) => (pressed = press(event)))
async function press(event: PointerEvent): Promise<void> {
  const { x, y } = where(event)
  // The scroll bars are the browser's.
  if (!book || x >= scroller.clientWidth || y >= scroller.clientHeight) return
  event.preventDefault()
  closeMenu()
  const hit = grid.hit(x, y)
  if (event.button === 0 && hit.area === 'cell' && editing) {
    const merge = grid.mergeAt(hit.r, hit.c)
    if (pointAt(merge ?? { r0: hit.r, c0: hit.c, r1: hit.r, c1: hit.c })) {
      drag = { kind: 'point', ...hit, x, y }
      scroller.setPointerCapture(event.pointerId)
      return
    }
  }
  const { pointerId, button, shiftKey } = event
  if (editing && !(await closeEditor(true))) return
  editor.focus({ preventScroll: true })
  const { range } = grid.selection
  if (button === 2 && contains(range, hit.r, hit.c) && hit.area === 'cell') return
  if (button === 2 && hit.area === 'row' && hit.r >= range.r0 && hit.r <= range.r1 && range.c1 === MAX_COLS - 1) return
  if (button === 2 && hit.area === 'col' && hit.c >= range.c0 && hit.c <= range.c1 && range.r1 === MAX_ROWS - 1) return
  if (button === 0) {
    drag = { kind: hit.edge !== undefined ? 'edge' : hit.area === 'corner' ? 'cell' : hit.area, r: hit.r, c: hit.edge ?? hit.c, x, y }
    if (hit.area === 'corner') drag = null
    try {
      scroller.setPointerCapture(pointerId)
    } catch {
      // The button is up again already.
      drag = null
    }
    if (drag?.kind === 'edge') return
  }
  const first = { r: grid.rows.at(0), c: grid.cols.at(0) }
  if (hit.area === 'corner') grid.selection = { active: first, range: { r0: 0, c0: 0, r1: MAX_ROWS - 1, c1: MAX_COLS - 1 } }
  else if (shiftKey && hit.area === 'cell') return extend(hit.r, hit.c)
  else if (hit.area === 'row') {
    const from = shiftKey ? grid.selection.active.r : hit.r
    if (drag) drag.r = from
    grid.selection = { active: { r: from, c: first.c }, range: { r0: Math.min(from, hit.r), r1: Math.max(from, hit.r), c0: 0, c1: MAX_COLS - 1 } }
  } else if (hit.area === 'col') {
    const from = shiftKey ? grid.selection.active.c : hit.c
    if (drag) drag.c = from
    grid.selection = { active: { r: first.r, c: from }, range: { c0: Math.min(from, hit.c), c1: Math.max(from, hit.c), r0: 0, r1: MAX_ROWS - 1 } }
  } else {
    const merge = grid.mergeAt(hit.r, hit.c)
    return select(merge?.r0 ?? hit.r, merge?.c0 ?? hit.c)
  }
  selected()
}
scroller.addEventListener('pointermove', (event) => {
  const { x, y } = where(event)
  if (drag) {
    drag.x = x
    drag.y = y
    dragTo()
    if (!dragTimer) dragTimer = window.setInterval(dragTo, 50)
  } else scroller.style.cursor = grid.hit(x, y).edge !== undefined ? 'col-resize' : 'default'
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
  if (book && !editing && grid.hit(x, y).area === 'cell') void editCell()
})
scroller.addEventListener('wheel', (event) => {
  if (!event.ctrlKey) return
  event.preventDefault()
  setZoom(grid.zoom * Math.exp(-Math.max(-60, Math.min(60, event.deltaY)) * 0.008))
}, { passive: false })

// --- Menu ------------------------------------------------------------------------------------------------------------------------

function openMenu(x: number, y: number): void {
  const { range } = grid.selection
  const rows = range.r1 - range.r0 + 1
  const cols = range.c1 - range.c0 + 1
  const [allRows, allCols] = [rows === MAX_ROWS, cols === MAX_COLS]
  const many = (n: number, one: string) => (n === 1 ? one : `${n.toLocaleString('en-US')} ${one}s`)
  const key = (mark: string) => (mac ? `⌘${mark}` : `Ctrl+${mark}`)
  type Item = [string, string, () => unknown, boolean?]
  const groups: Item[][] = [
    [['Cut', key('X'), () => copy(true), canEdit], ['Copy', key('C'), () => copy(false), true]],
    allRows ? [] : [
      [`Insert ${many(rows, 'row')} above`, '', () => shift('row', range.r0, rows)],
      [`Insert ${many(rows, 'row')} below`, '', () => shift('row', range.r1 + 1, rows)],
      [`Delete ${many(rows, 'row')}`, '', () => shift('row', range.r0, -rows)]
    ],
    allCols ? [] : [
      [`Insert ${many(cols, 'column')} left`, '', () => shift('col', range.c0, cols)],
      [`Insert ${many(cols, 'column')} right`, '', () => shift('col', range.c1 + 1, cols)],
      [`Delete ${many(cols, 'column')}`, '', () => shift('col', range.c0, -cols)]
    ],
    [['Clear contents', mac ? '⌫' : 'Del', () => done(engine.clear(sheet, range))]]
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
        void run()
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
  editor.focus({ preventScroll: true })
}

scroller.addEventListener('contextmenu', (event) => {
  event.preventDefault()
  void pressed.then(() => book && !editing && openMenu(event.clientX, event.clientY))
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

// --- Find ---------------------------------------------------------------------------------------------------------------------------

function openFind(): void {
  if (!book) return
  $('findbar').hidden = false
  query.focus()
  query.select()
  void find(0, false)
}

let askFind = 0
async function find(step: -1 | 0 | 1, go = true): Promise<void> {
  const { active } = grid.selection
  const ask = ++askFind
  const found = await engine.find(sheet, query.value, active.r, active.c, step)
  if (ask !== askFind) return
  $('matches').textContent = !found ? '' : found.total ? `${found.at + 1} of ${found.total.toLocaleString('en-US')}` : 'No results'
  if (go && found?.total) select(found.r, found.c)
}

query.addEventListener('input', () => void find(0))
query.addEventListener('keydown', (event) => {
  if (event.isComposing) return
  if (event.key === 'Enter') void find(event.shiftKey ? -1 : 1)
  else if (event.key === 'Escape') closeFind()
  else return
  event.preventDefault()
})
function closeFind(): void {
  $('findbar').hidden = true
  editor.focus({ preventScroll: true })
}
$('next').onclick = () => void find(1)
$('previous').onclick = () => void find(-1)
$('endfind').onclick = closeFind
$('openfind').onclick = openFind

// --- The rest of the controls -----------------------------------------------------------------------------------------------------------

function setZoom(zoom: number): void {
  grid.setZoom(zoom)
  $('zoom').textContent = `${Math.round(grid.zoom * 100)}%`
  localStorage.setItem('zoom', String(grid.zoom))
}
$('in').onclick = () => setZoom(grid.zoom + 0.1)
$('out').onclick = () => setZoom(grid.zoom - 0.1)
$('zoom').onclick = () => setZoom(1)

place.addEventListener('focus', () => place.select())
place.addEventListener('blur', () => book && selected())
place.addEventListener('keydown', (event) => {
  if (event.key === 'Escape') editor.focus({ preventScroll: true })
  if (event.key !== 'Enter') return
  event.preventDefault()
  const range = parseRange(place.value.trim())
  if (!range) return say(`"${place.value}" is not a cell.`)
  editor.focus({ preventScroll: true })
  select(range.r0, range.c0, grid.whole(range))
})
$('tabs').addEventListener('keydown', (event) => {
  if (event.key !== 'ArrowLeft' && event.key !== 'ArrowRight') return
  event.preventDefault()
  nextSheet(event.key === 'ArrowLeft' ? -1 : 1)
})
addEventListener('focus', () => {
  if (book && (document.activeElement === document.body || !document.activeElement)) editor.focus({ preventScroll: true })
})

// --- Start ------------------------------------------------------------------------------------------------------------------------------------

/** Edits a version from outside pushed aside, offered back. */
function offer(held: { sheet: string; r: number; c: number }[], lostLayout: boolean): void {
  if (!held.length && !lostLayout) return
  const rows = lostLayout ? ' Rows or columns you inserted or deleted were not kept.' : ''
  if (!held.length) return notice(`The file changed outside SOCode.${rows}`, [['OK', () => notice(null)]])
  const cells = held.slice(0, 5).map(({ sheet, r, c }) => `${sheet}!${cellName(r, c)}`).join(', ')
  const more = held.length > 5 ? ` and ${held.length - 5} more` : ''
  notice(`The file changed outside SOCode, so your last edits (${cells}${more}) were set aside.${rows}`, [
    ['Put them back', async () => {
      const { failed } = await engine.settle(true)
      sync.changed()
      await openSheet(sheet, true)
      notice(failed.length ? `These could not be put back: ${failed.map((one) => `${one.sheet}!${cellName(one.r, one.c)}`).join(', ')}` : null, [['OK', () => notice(null)]])
    }],
    ['Discard', () => {
      void engine.settle(false)
      notice(null)
    }]
  ])
}

async function replaced(value: Value): Promise<void> {
  if (editing) {
    const { r, c, sheet: home } = editing
    // What is being typed counts as an edit too.
    if (editor.value !== editing.before) await engine.type(home, r, c, editor.value)
    endEditor()
  }
  const { opened, applied, held, lostLayout } = await engine.replace(value.bytes)
  await show(opened)
  if (applied) sync.changed()
  offer(held, lostLayout)
}

let sync: Sync
void (async () => {
  try {
    engine = await connect(() => showMessage('The spreadsheet stopped working. Close this tab and open the file again.'))
    sync = new Sync(engine)
    sync.onProblem = (message) => notice(message, [['OK', () => notice(null)]])
    const session = await sync.open(async () => void (editing && (await closeEditor(true))))
    session.onReplace((value) => void replaced(value))
    const zoom = Number(localStorage.getItem('zoom'))
    if (zoom) grid.setZoom(zoom)
    $('zoom').textContent = `${Math.round(grid.zoom * 100)}%`
    await show(await engine.open(session.value.bytes))
    editor.focus({ preventScroll: true })
  } catch (error) {
    showMessage(error instanceof Error ? error.message : String(error))
  }
})()

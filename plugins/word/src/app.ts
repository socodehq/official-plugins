import './app.css'
import paperCss from './paper.css' with { type: 'text' }
import { standIns } from './fonts.ts'
import { matches } from './match.ts'
import { unpack, type Parts } from './package.ts'
import { draw, identify, type Drawn } from './pages.ts'
import { FileError, type FileProblem } from './zip.ts'

interface Session {
  value: Uint8Array
  onReplace(listener: (value: Uint8Array) => void): void
}
declare global {
  interface Window {
    socode?: { document: { session(options: { decode(content: { kind: string; bytes: ArrayBuffer }): Uint8Array; encode(value: Uint8Array): unknown }): Promise<Session> } }
  }
}

const $ = <T extends HTMLElement = HTMLElement>(id: string) => document.getElementById(id) as T
const stage = $('stage')
const paper = $('paper')
const query = $<HTMLInputElement>('query')
const card = $('card')
const root = paper.attachShadow({ mode: 'open' })

let drawn: Drawn | null = null
let key = ''
let zoom = 1
let fitting = false
let markup = true

const PROBLEMS: Record<FileProblem, string> = {
  corrupt: 'This file is damaged, or is not a Word document.',
  encrypted: 'This file is protected with a password, or is in the older .doc format, so it cannot be opened here.',
  'too-large': 'This document holds more than can be opened here.'
}
function showMessage(text: string | null): void {
  $('message').hidden = text === null
  if (text) $('message').textContent = text
}
let statusTimer = 0
function say(text: string): void {
  $('status').textContent = text
  clearTimeout(statusTimer)
  if (text) statusTimer = window.setTimeout(() => say(''), 6000)
}

// --- Opening ------------------------------------------------------------------------------------------

/** Unpacked beside the page, so a large file does not freeze it; in it where no worker starts. */
function open(bytes: Uint8Array): Promise<Parts> {
  return new Promise((resolve, reject) => {
    const here = () => {
      try {
        resolve(unpack(bytes))
      } catch (error) {
        reject(error)
      }
    }
    let worker: Worker
    try {
      worker = new Worker(new URL('./worker.js', import.meta.url), { type: 'module' })
    } catch {
      return here()
    }
    worker.onerror = () => {
      worker.terminate()
      here()
    }
    worker.onmessage = ({ data }: MessageEvent<{ parts: Parts } | { problem: FileProblem }>) => {
      worker.terminate()
      if ('parts' in data) resolve(data.parts)
      else reject(new FileError(data.problem))
    }
    worker.postMessage(bytes)
  })
}

let latest = 0
async function show(bytes: Uint8Array): Promise<void> {
  const turn = ++latest
  const again = drawn !== null
  try {
    if (!bytes.length) throw new FileError('corrupt')
    const parts = await open(bytes)
    const next = await draw(parts)
    if (turn !== latest) return next.release()
    const spot = again ? spotNow() : null
    const old = drawn
    drawn = next
    if (!again) recall(identify(parts))
    const style = document.createElement('style')
    style.textContent = `${next.styles.join('\n')}\n${paperCss}`
    closeCard()
    root.replaceChildren(style, next.wrapper)
    comments(next.wrapper)
    old?.release()
    $('markup').hidden = !next.marked
    setMarkup(markup)
    applyZoom()
    next.settle()
    showMessage(null)
    if (spot) goTo(spot)
    placeNow()
    if (!$('findbar').hidden) find(0, false)
  } catch (error) {
    if (turn !== latest) return
    drawn?.release()
    drawn = null
    root.replaceChildren()
    CSS.highlights.clear()
    $('place').textContent = ''
    $('markup').hidden = true
    showMessage(PROBLEMS[error instanceof FileError ? error.problem : 'corrupt'])
  }
}

// --- Where the reader is ----------------------------------------------------------------------------------

function pageNow(): number {
  if (!drawn) return 0
  const middle = stage.getBoundingClientRect().top + stage.clientHeight / 3
  // Pages stand in order, so half of them can be left out at each look.
  let [low, high] = [0, drawn.pages.length - 1]
  while (low < high) {
    const at = (low + high) >> 1
    if (drawn.pages[at].getBoundingClientRect().bottom < middle) low = at + 1
    else high = at
  }
  return low
}
interface Spot {
  page: number
  part: number
}
function spotNow(): Spot {
  const page = pageNow()
  const box = drawn!.pages[page]?.getBoundingClientRect()
  return { page, part: box ? (stage.getBoundingClientRect().top - box.top) / box.height : 0 }
}
function goTo({ page, part }: Spot): void {
  const box = drawn?.pages[Math.min(page, drawn.pages.length - 1)]?.getBoundingClientRect()
  if (box) stage.scrollTop += box.top + box.height * part - stage.getBoundingClientRect().top
}
let placing = 0
function placeNow(): void {
  placing ||= requestAnimationFrame(() => {
    placing = 0
    if (drawn) $('place').textContent = `Page ${pageNow() + 1} of ${drawn.pages.length}`
  })
}
stage.addEventListener('scroll', () => {
  placeNow()
  closeCard()
})

// --- Zoom and changes ------------------------------------------------------------------------------------------

/** Zoom and the view of changes stay with their document. */
function recall(id: string): void {
  key = `view:${id}`
  try {
    const kept = JSON.parse(localStorage.getItem(key) ?? 'null')
    if (kept) ({ zoom = 1, fitting = false, markup = true } = kept)
    else {
      const wide = Math.max(...drawn!.pages.map((page) => parseFloat(page.style.width) || 0)) * (96 / 72)
      fitting = wide + 44 > stage.clientWidth
    }
  } catch {
    // Kept by another version.
  }
}
const keep = () => localStorage.setItem(key, JSON.stringify({ zoom, fitting, markup }))

function applyZoom(): void {
  if (!drawn) return
  if (fitting) {
    const wide = Math.max(1, ...drawn.pages.map((page) => page.offsetWidth))
    zoom = clamp((stage.clientWidth - 44) / wide)
  }
  // Pages grow; the desk around them does not.
  for (const page of drawn.pages) page.style.zoom = String(zoom)
  $('zoom').textContent = `${Math.round(zoom * 100)}%`
  $('fit').ariaPressed = String(fitting)
}
const clamp = (value: number) => Math.min(4, Math.max(0.25, Math.round(value * 100) / 100))

function setZoom(value: number, fit = false): void {
  if (!drawn) return
  const spot = spotNow()
  zoom = clamp(value)
  fitting = fit
  applyZoom()
  goTo(spot)
  placeNow()
  keep()
}
$('in').onclick = () => setZoom(zoom + 0.1)
$('out').onclick = () => setZoom(zoom - 0.1)
$('zoom').onclick = () => setZoom(1)
$('fit').onclick = () => setZoom(zoom, !fitting)
new ResizeObserver(() => {
  if (!drawn || !fitting) return
  const spot = spotNow()
  applyZoom()
  goTo(spot)
}).observe(stage)
stage.addEventListener('wheel', (event) => {
  if (!event.ctrlKey) return
  event.preventDefault()
  setZoom(zoom * Math.exp(-Math.max(-60, Math.min(60, event.deltaY)) * 0.008))
}, { passive: false })

let commented: Highlight | undefined
function setMarkup(on: boolean): void {
  markup = on
  $('markup').ariaPressed = String(on)
  drawn?.wrapper.classList.toggle('final', !on)
  const now = CSS.highlights.get('docx-comments')
  if (now) commented = now
  if (!on) CSS.highlights.delete('docx-comments')
  else if (commented) CSS.highlights.set('docx-comments', commented)
}
$('markup').onclick = () => {
  setMarkup(!markup)
  keep()
  if (!$('findbar').hidden) find(0, false)
}

// --- Cards: comments and addresses ---------------------------------------------------------------------------------

function comments(wrapper: HTMLElement): void {
  for (const ref of wrapper.querySelectorAll<HTMLElement>('.docx-comment-ref')) {
    ref.textContent = ''
    ref.tabIndex = 0
    ref.role = 'button'
    ref.ariaLabel = 'Comment'
    ref.title = 'Show the comment'
  }
}

function openCard(at: Element, content: Node[]): void {
  card.replaceChildren(...content)
  card.hidden = false
  const box = at.getBoundingClientRect()
  const { offsetWidth: width, offsetHeight: height } = card
  card.style.left = `${Math.max(8, Math.min(box.left, innerWidth - width - 8))}px`
  card.style.top = `${box.bottom + height + 14 < innerHeight ? box.bottom + 6 : Math.max(8, box.top - height - 6)}px`
}
function closeCard(): void {
  card.hidden = true
}

function comment(ref: Element): void {
  const kept = ref.nextElementSibling
  if (!kept?.classList.contains('docx-comment-popover')) return
  const [author, date, ...text] = [...kept.children]
  const head = document.createElement('header')
  head.append(author?.textContent || 'Comment')
  if (date?.textContent && !/invalid/i.test(date.textContent)) head.append(Object.assign(document.createElement('time'), { textContent: date.textContent }))
  const lines = text.map((one) => Object.assign(document.createElement('p'), { textContent: one.textContent }))
  openCard(ref, [head, ...lines])
}

function follow(link: HTMLElement): void {
  const to = link.dataset.to!
  if (to.startsWith('#')) {
    const place = to === '#_top' ? drawn!.pages[0] : root.getElementById(to.slice(1))
    if (!place) return say('The place this link points to is not in the document.')
    const spot = place.closest('p, table, section') ?? place
    stage.scrollTop += spot.getBoundingClientRect().top - stage.getBoundingClientRect().top - 24
    return
  }
  const text = document.createElement('div')
  text.textContent = to.replace(/^mailto:/i, '')
  const button = document.createElement('button')
  button.textContent = 'Copy address'
  button.onclick = () => {
    closeCard()
    void copy(text.textContent!).then((ok) => say(ok ? 'Address copied.' : 'The clipboard could not be reached.'))
  }
  openCard(link, [text, button])
  button.focus()
}

async function copy(text: string): Promise<boolean> {
  try {
    await navigator.clipboard.writeText(text)
    return true
  } catch {
    // Without permission for the clipboard, the browser's own copy command still works.
    const give = (event: ClipboardEvent) => {
      event.preventDefault()
      event.stopImmediatePropagation()
      event.clipboardData?.setData('text/plain', text)
    }
    document.addEventListener('copy', give, true)
    try {
      return document.execCommand('copy')
    } finally {
      document.removeEventListener('copy', give, true)
    }
  }
}

function press(event: Event): void {
  const target = event.target as Element
  const ref = target.closest?.('.docx-comment-ref')
  const link = target.closest?.<HTMLElement>('a')
  if (link) event.preventDefault()
  if (ref) comment(ref)
  else if (link?.dataset.to && !String(getSelection())) follow(link)
}
root.addEventListener('click', press)
root.addEventListener('keydown', (event) => {
  const { key, target } = event as KeyboardEvent
  if ((key === 'Enter' || key === ' ') && (target as Element).matches('a, .docx-comment-ref')) {
    event.preventDefault()
    press(event)
  }
})
addEventListener('pointerdown', (event) => !card.contains(event.target as Node) && closeCard(), true)

// --- Find ----------------------------------------------------------------------------------------------------------------

let found: Range[] = []
let at = -1

function search(text: string): Range[] {
  if (!text.trim() || !drawn) return []
  const out: Range[] = []
  for (const block of drawn.wrapper.querySelectorAll('p')) {
    if (block.closest('.docx-comment-popover') || (!markup && block.classList.contains('gone'))) continue
    const walker = document.createTreeWalker(block, NodeFilter.SHOW_ELEMENT | NodeFilter.SHOW_TEXT, (node) => {
      if (node.nodeType === Node.TEXT_NODE) return NodeFilter.FILTER_ACCEPT
      const element = node as Element
      // What is not on screen is not found, nor are paragraphs in here that get their own turn.
      const out = element.matches('p, .docx-comment-popover, .docx-comment-ref') || (!markup && element.matches('del'))
      return out ? NodeFilter.FILTER_REJECT : NodeFilter.FILTER_SKIP
    })
    const pieces: Text[] = []
    while (walker.nextNode()) pieces.push(walker.currentNode as Text)
    if (!pieces.length) continue
    for (const { from, to } of matches(pieces.map((piece) => piece.data), text)) {
      const range = document.createRange()
      range.setStart(pieces[from[0]], from[1])
      range.setEnd(pieces[to[0]], to[1])
      out.push(range)
    }
  }
  return out
}

function find(step: -1 | 0 | 1, go = true): void {
  if (step === 0) {
    found = search(query.value)
    const top = stage.getBoundingClientRect().top
    at = found.findIndex((range) => range.getBoundingClientRect().bottom >= top)
    if (at < 0 && found.length) at = 0
  } else if (found.length) at = (at + step + found.length) % found.length
  $('matches').textContent = !query.value.trim() ? '' : found.length ? `${at + 1} of ${found.length.toLocaleString('en-US')}` : 'No results'
  CSS.highlights.set('find', new Highlight(...found))
  const here = new Highlight(...(found[at] ? [found[at]] : []))
  here.priority = 1
  CSS.highlights.set('found', here)
  if (!go || !found[at]) return
  const box = found[at].getBoundingClientRect()
  const view = stage.getBoundingClientRect()
  if (box.top < view.top + 50 || box.bottom > view.bottom - 30) stage.scrollTop += box.top - view.top - view.height / 3
  if (box.left < view.left || box.right > view.right) stage.scrollLeft += box.left - view.left - 60
}
function openFind(): void {
  if (!drawn) return
  $('findbar').hidden = false
  const chosen = String(getSelection()).trim()
  if (chosen && chosen.length < 100 && !chosen.includes('\n')) query.value = chosen
  query.focus()
  query.select()
  find(0, false)
}
function closeFind(): void {
  $('findbar').hidden = true
  CSS.highlights.delete('find')
  CSS.highlights.delete('found')
  stage.focus({ preventScroll: true })
}
let findTimer = 0
query.addEventListener('input', () => {
  clearTimeout(findTimer)
  findTimer = window.setTimeout(() => find(0), 80)
})
query.addEventListener('keydown', (event) => {
  if (event.isComposing) return
  if (event.key === 'Enter') {
    clearTimeout(findTimer)
    const fresh = found.length > 0 && String(found[0]).length === query.value.length
    find(fresh ? (event.shiftKey ? -1 : 1) : 0)
  } else if (event.key === 'Escape') closeFind()
  else return
  event.preventDefault()
})
$('next').onclick = () => find(1)
$('previous').onclick = () => find(-1)
$('endfind').onclick = closeFind
$('openfind').onclick = openFind

addEventListener('keydown', (event) => {
  const command = navigator.platform.startsWith('Mac') ? event.metaKey : event.ctrlKey
  if (event.key === 'Escape' && !card.hidden) return closeCard()
  if (!command || event.altKey) return
  const lower = event.key.toLowerCase()
  if (lower === 'f') openFind()
  else if (lower === 'g' && !$('findbar').hidden) find(event.shiftKey ? -1 : 1)
  else if (lower === '=' || lower === '+') setZoom(zoom + 0.1)
  else if (lower === '-') setZoom(zoom - 0.1)
  else if (lower === '0') setZoom(1)
  else return
  event.preventDefault()
})

// --- Start -------------------------------------------------------------------------------------------------------------------

void (async () => {
  try {
    if (!window.socode) throw new Error('This page only works inside SOCode.')
    const style = document.createElement('style')
    style.textContent = standIns()
    document.head.append(style)
    const session = await window.socode.document.session({
      decode: (content) => new Uint8Array(content?.kind === 'bytes' ? content.bytes : new ArrayBuffer(0)),
      encode: (value) => ({ kind: 'bytes', bytes: value.buffer })
    })
    session.onReplace((value) => void show(value))
    await show(session.value)
    stage.focus({ preventScroll: true })
  } catch (error) {
    showMessage(error instanceof Error ? error.message : String(error))
  }
})()

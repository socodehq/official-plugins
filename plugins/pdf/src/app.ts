import './shim.ts'
import { AnnotationEditorType, AnnotationMode, getDocument, InvalidPDFException, PasswordResponses, PDFWorker, VerbosityLevel, type PDFDocumentLoadingTask, type PDFDocumentProxy } from 'pdfjs-dist'
import { EventBus, FindState, PDFFindController, PDFLinkService, PDFViewer } from 'pdfjs-dist/web/pdf_viewer.mjs'
import './app.css'
import { pageFor, recall, remember, type Place } from './places.ts'
import { outlineTree, Thumbnails } from './side.ts'

interface Doc {
  content: { kind: string; bytes: ArrayBuffer }
}
declare global {
  interface Window {
    socode?: { document: { onDidChange(listener: (doc: Doc) => void): unknown } }
  }
}

const $ = <T extends HTMLElement = HTMLElement>(id: string) => document.getElementById(id) as T
const container = $<HTMLDivElement>('container')
const pageField = $<HTMLInputElement>('page')
const zoom = $<HTMLSelectElement>('zoom')
const query = $<HTMLInputElement>('query')
const password = $<HTMLInputElement>('password')
const mac = navigator.platform.startsWith('Mac')
const here = (name: string) => new URL(name, import.meta.url).href

// --- Messages ---------------------------------------------------------------------------------------------

function showMessage(text: string | null): void {
  $('message').hidden = text === null
  if (text) $('message').textContent = text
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

// --- The viewer --------------------------------------------------------------------------------------------

const bus = new EventBus()
// Entries that ask for a zoom of their own would undo the reader's.
const links = new PDFLinkService({ eventBus: bus, ignoreDestinationZoom: true })
const finder = new PDFFindController({ eventBus: bus, linkService: links })
const viewer = new PDFViewer({
  container,
  viewer: $<HTMLDivElement>('viewer'),
  eventBus: bus,
  linkService: links,
  findController: finder,
  // Form fields show what they hold; nothing here writes the file.
  annotationMode: AnnotationMode.ENABLE,
  annotationEditorMode: AnnotationEditorType.DISABLE,
  removePageBorders: true
})
links.setViewer(viewer)

let pdf: PDFDocumentProxy | null = null
let labels: string[] | null = null
let id = ''
/** One worker for every version of the file. */
let worker: PDFWorker
let loading: PDFDocumentLoadingTask | null = null
/** What is on screen stays usable until the next version is ready. */
let shown: PDFDocumentLoadingTask | null = null
/** Goes up with every version of the file, so a slow older one is dropped. */
let turn = 0

const thumbs = new Thumbnails($('thumbs'), (page) => {
  viewer.currentPageNumber = page
})

const fit = () => (viewer.currentScaleValue && isNaN(Number(viewer.currentScaleValue)) ? viewer.currentScaleValue : String(viewer.currentScale))

let spot: Place | null = null
bus.on('updateviewarea', ({ location }: { location?: { pageNumber: number; left: number; top: number; rotation: number } }) => {
  if (!pdf || !location) return
  spot = { page: location.pageNumber, left: location.left, top: location.top, scale: fit(), rotation: viewer.pagesRotation }
  clearTimeout(saving)
  saving = window.setTimeout(keep, 400)
})
let saving = 0
const keep = () => {
  clearTimeout(saving)
  if (spot && id) remember(localStorage, id, spot)
}
addEventListener('pagehide', keep)

function goTo(place: Place): void {
  viewer.pagesRotation = place.rotation
  viewer.currentScaleValue = place.scale
  const page = Math.min(place.page, viewer.pagesCount)
  viewer.scrollPageIntoView({ pageNumber: page, destArray: [null, { name: 'XYZ' }, place.left, place.top, null], allowNegativeOffset: true })
}

async function open(bytes: ArrayBuffer): Promise<void> {
  const mine = ++turn
  // The same file written again (a LaTeX run) stays where it was being read.
  const before = pdf ? spot : null
  if (loading && loading !== shown) void loading.destroy()
  $('lock').hidden = true
  if (!bytes.byteLength && !pdf) return fail('This file is empty.')
  const task = (loading = getDocument({
    data: new Uint8Array(bytes),
    worker,
    cMapUrl: here('./cmaps/'),
    standardFontDataUrl: here('./standard_fonts/'),
    wasmUrl: here('./wasm/'),
    iccUrl: here('./iccs/'),
    useWorkerFetch: true,
    verbosity: VerbosityLevel.ERRORS
  }))
  task.onPassword = (answer: (password: string) => void, reason: number) => {
    if (mine !== turn) return
    showMessage(null)
    $('locktext').textContent = reason === PasswordResponses.INCORRECT_PASSWORD ? 'That password does not open this document.' : 'This document is protected with a password.'
    $('lock').hidden = false
    password.value = ''
    password.focus()
    $('lock').onsubmit = (event) => {
      event.preventDefault()
      $('lock').hidden = true
      showMessage('Opening the document…')
      answer(password.value)
    }
  }
  try {
    const opened = await task.promise
    const first = await opened.getPage(1)
    const [names, outline, info] = await Promise.all([
      opened.getPageLabels().catch(() => null),
      opened.getOutline().catch(() => null),
      opened.getMetadata().catch(() => null)
    ])
    if (mine !== turn) return
    const old = shown
    shown = task
    pdf = opened
    notice(null)
    id = opened.fingerprints[0] ?? ''
    // Labels that only count the pages say nothing new.
    labels = names?.some((name, index) => name !== String(index + 1)) ? names : null
    const place = before ?? recall(localStorage, id)
    bus.on('pagesinit', () => {
      viewer.currentScaleValue = 'page-width'
      if (place) goTo(place)
      else if (viewer.currentScale > 1.25) viewer.currentScaleValue = '1.25'
    }, { once: true })
    viewer.setDocument(opened)
    links.setDocument(opened)
    void old?.destroy()
    if (labels) viewer.setPageLabels(labels)
    const { width, height } = first.getViewport({ scale: 1 })
    thumbs.show(opened, { width, height })
    $('outline').replaceChildren(outlineTree(outline ?? [], (item) => {
      if (item.dest) void links.goToDestination(item.dest)
      else if (item.url) offer(item.url)
    }))
    $('title').textContent = $('title').title = String((info?.info as { Title?: string } | undefined)?.Title ?? '')
    $('count').textContent = `of ${opened.numPages.toLocaleString('en-US')}`
    $('bar').inert = false
    showPage(viewer.currentPageNumber)
    showMessage(null)
    if (!$('findbar').hidden) find('')
    else if (document.activeElement === document.body) container.focus({ preventScroll: true })
  } catch (error) {
    if (mine !== turn) return
    // A writer that is not done yet leaves half a file: what was shown stays until the next version.
    if (pdf) return notice('The file changed, but the new version cannot be read yet.', [['OK', () => notice(null)]])
    fail(error instanceof InvalidPDFException ? 'This file is damaged, or is not a PDF.' : `This document could not be opened: ${error instanceof Error ? error.message : error}`)
  }
}

function fail(text: string): void {
  $('bar').inert = true
  showMessage(text)
}

// --- Pages and zoom ----------------------------------------------------------------------------------------

function showPage(page: number): void {
  if (document.activeElement !== pageField) pageField.value = labels?.[page - 1] || String(page)
  pageField.title = labels ? `Page ${page} of ${viewer.pagesCount}` : 'Go to a page'
  $<HTMLButtonElement>('previous').disabled = page <= 1
  $<HTMLButtonElement>('next').disabled = page >= viewer.pagesCount
  thumbs.mark(page)
}
bus.on('pagechanging', ({ pageNumber }: { pageNumber: number }) => showPage(pageNumber))
$('previous').onclick = () => viewer.previousPage()
$('next').onclick = () => viewer.nextPage()
pageField.addEventListener('focus', () => pageField.select())
pageField.addEventListener('blur', () => pdf && showPage(viewer.currentPageNumber))
pageField.addEventListener('keydown', (event) => {
  if (event.key !== 'Enter' && event.key !== 'Escape') return
  event.preventDefault()
  const page = event.key === 'Enter' ? pageFor(pageField.value, labels, viewer.pagesCount) : null
  container.focus({ preventScroll: true })
  if (page) viewer.currentPageNumber = page
})

function showZoom(): void {
  const now = fit()
  const known = [...zoom.options].find(({ value }) => value === now)
  const custom = zoom.options[0]
  custom.textContent = `${Math.round(viewer.currentScale * 100)}%`
  zoom.value = known ? now : 'custom'
}
bus.on('scalechanging', showZoom)
zoom.onchange = () => {
  viewer.currentScaleValue = zoom.value
  container.focus({ preventScroll: true })
}
$('in').onclick = () => viewer.increaseScale()
$('out').onclick = () => viewer.decreaseScale()
$('rotate').onclick = () => {
  viewer.pagesRotation = (viewer.pagesRotation + 90) % 360
  thumbs.rotate(viewer.pagesRotation)
}
new ResizeObserver(() => {
  // Fitted pages follow the size of the tab.
  if (pdf && isNaN(Number(viewer.currentScaleValue))) viewer.currentScaleValue = viewer.currentScaleValue
}).observe(container)

let pinch = 0
container.addEventListener('wheel', (event) => {
  if (!event.ctrlKey || !pdf) return
  event.preventDefault()
  pinch += -event.deltaY * 0.01
  if (Math.abs(pinch) < 0.02) return
  viewer.updateScale({ scaleFactor: Math.exp(Math.max(-0.3, Math.min(0.3, pinch))), drawingDelay: 300, origin: [event.clientX, event.clientY] })
  pinch = 0
}, { passive: false })

// --- Side bar ------------------------------------------------------------------------------------------------

function side(open: boolean): void {
  $('side').hidden = !open
  $('toggle').ariaExpanded = String(open)
  localStorage.setItem('side', open ? '1' : '')
  if (open) thumbs.reveal()
}
$('toggle').onclick = () => side(!!$('side').hidden)
const tabs = [$('pagestab'), $('outlinetab')]
for (const tab of tabs) {
  tab.onclick = () => {
    for (const one of tabs) {
      one.ariaSelected = String(one === tab)
      $(one.getAttribute('aria-controls')!).hidden = one !== tab
    }
    thumbs.reveal()
  }
}

// --- Links ----------------------------------------------------------------------------------------------------

/** The page has no way out to a browser, so a web link is shown and can be copied. */
function offer(url: string): void {
  notice(url, [
    ['Copy link', () => {
      copyText(url)
      notice(null)
    }],
    ['Close', () => notice(null)]
  ])
}

let handing: string | null = null
function copyText(text: string): void {
  handing = text
  try {
    document.execCommand('copy')
  } finally {
    handing = null
  }
}
document.addEventListener('copy', (event) => {
  if (handing === null) return
  event.preventDefault()
  event.stopImmediatePropagation()
  event.clipboardData?.setData('text/plain', handing)
}, true)

for (const type of ['click', 'auxclick'] as const) {
  document.addEventListener(type, (event) => {
    const link = (event.target as Element).closest?.('a')
    const url = link?.getAttribute('href') ?? ''
    if (!/^(https?|mailto|ftp|tel):/i.test(url)) return
    event.preventDefault()
    event.stopPropagation()
    offer(url)
  }, true)
}

// --- Find ----------------------------------------------------------------------------------------------------------

function find(type: '' | 'again', findPrevious = false): void {
  bus.dispatch('find', {
    source: null, type, query: query.value, findPrevious, highlightAll: true,
    caseSensitive: $('findcase').ariaPressed === 'true', entireWord: false, matchDiacritics: false
  })
  if (!query.value) $('matches').textContent = ''
}
const showMatches = ({ current, total }: { current: number; total: number }) => {
  $('matches').textContent = total ? `${current || 1} of ${total.toLocaleString('en-US')}` : ''
}
bus.on('updatefindmatchescount', ({ matchesCount }: { matchesCount: { current: number; total: number } }) => showMatches(matchesCount))
bus.on('updatefindcontrolstate', ({ state, matchesCount }: { state: number; matchesCount: { current: number; total: number } }) => {
  if (state === FindState.PENDING) $('matches').textContent = 'Searching…'
  else if (state === FindState.NOT_FOUND) $('matches').textContent = query.value ? 'No results' : ''
  else showMatches(matchesCount)
})
function openFind(): void {
  if (!pdf) return
  const chosen = getSelection()?.toString().trim() ?? ''
  if (chosen && chosen.length < 100 && !chosen.includes('\n')) query.value = chosen
  $('findbar').hidden = false
  query.focus()
  query.select()
  if (query.value) find('')
}
function closeFind(): void {
  $('findbar').hidden = true
  bus.dispatch('findbarclose', { source: null })
  container.focus({ preventScroll: true })
}
query.addEventListener('input', () => find(''))
query.addEventListener('keydown', (event) => {
  if (event.isComposing) return
  if (event.key === 'Enter') find('again', event.shiftKey)
  else if (event.key === 'Escape') closeFind()
  else return
  event.preventDefault()
})
$('findcase').onclick = () => {
  $('findcase').ariaPressed = String($('findcase').ariaPressed !== 'true')
  find('')
}
$('findnext').onclick = () => find('again')
$('findprevious').onclick = () => find('again', true)
$('endfind').onclick = closeFind
$('openfind').onclick = openFind

// --- Keys -----------------------------------------------------------------------------------------------------------

addEventListener('keydown', (event) => {
  if (!pdf || event.isComposing || event.altKey) return
  const command = mac ? event.metaKey : event.ctrlKey
  const { key } = event
  const typing = (event.target as Element).matches('input, select')
  let run: (() => unknown) | null = null
  if (command) {
    if (key.toLowerCase() === 'f') run = openFind
    else if (key.toLowerCase() === 'g' && !$('findbar').hidden) run = () => find('again', event.shiftKey)
    else if (key === '=' || key === '+') run = () => viewer.increaseScale()
    else if (key === '-') run = () => viewer.decreaseScale()
    else if (key === '0') run = () => (viewer.currentScaleValue = 'page-width')
    else if (key === 'ArrowUp' && !typing) run = () => (viewer.currentPageNumber = 1)
    else if (key === 'ArrowDown' && !typing) run = () => (viewer.currentPageNumber = viewer.pagesCount)
  } else if (typing || event.ctrlKey || event.metaKey) return
  else if (key === 'Escape' && !$('findbar').hidden) run = closeFind
  else if (key === 'Home') run = () => (viewer.currentPageNumber = 1)
  else if (key === 'End') run = () => (viewer.currentPageNumber = viewer.pagesCount)
  else if (key === 'ArrowLeft' && container.scrollWidth <= container.clientWidth) run = () => viewer.previousPage()
  else if (key === 'ArrowRight' && container.scrollWidth <= container.clientWidth) run = () => viewer.nextPage()
  if (!run) return
  event.preventDefault()
  run()
})

// --- Start -----------------------------------------------------------------------------------------------------------

if (!window.socode) showMessage('This page only works inside SOCode.')
else {
  worker = new PDFWorker({ port: new Worker(here('./pdf.worker.js'), { type: 'module' }) as unknown as null })
  if (localStorage.getItem('side')) side(true)
  window.socode.document.onDidChange((doc) => void open(doc.content.kind === 'bytes' ? doc.content.bytes : new ArrayBuffer(0)))
}

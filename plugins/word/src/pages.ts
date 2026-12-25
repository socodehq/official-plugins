// From the parts of a .docx to pages on screen: docx-preview draws them, and this cleans up after it.
import { parseAsync, renderDocument } from 'docx-preview'
import { loadFonts } from './fonts.ts'
import { decode, type Parts } from './package.ts'
import { MARK, prepare } from './prepare.ts'
import { layoutTabs, type Tab } from './tabs.ts'

export interface Drawn {
  styles: string[]
  wrapper: HTMLElement
  pages: HTMLElement[]
  marked: boolean
  /** Once the pages are on screen: what has to be measured. */
  settle(): void
  release(): void
}

export async function draw(parts: Parts): Promise<Drawn> {
  const tabs: Tab[] = []
  const after: (() => void)[] = []
  let every = 48
  const options = {
    className: 'docx',
    inWrapper: true,
    experimental: true,
    ignoreLastRenderedPageBreak: false,
    renderChanges: true,
    renderComments: true,
    // Whole web pages inside a document; never shown.
    renderAltChunks: false,
    prepare,
    after: (run: () => void) => after.push(run),
    onTabs: (list: Tab[], size: string | undefined) => {
      tabs.push(...list)
      every = (parseFloat(size ?? '') || 36) * (96 / 72)
    }
  }
  const doc = await parseAsync(parts, options)
  if (!doc.documentPart) throw new Error('no document')
  const styles = doc.stylesPart?.styles
  if (styles) {
    // A linked style is the same look for a few words; its colours are not the paragraph's.
    for (const style of styles) style.linked = null
    // Rules of equal weight: the later one wins, and defaults must not.
    styles.sort((a, b) => Number(b.isDefault ?? false) - Number(a.isDefault ?? false))
  }
  const nodes = await renderDocument(doc, options)
  const sheets = nodes.filter((node) => node.nodeName === 'STYLE').map((node) => node.textContent ?? '')
  const wrapper = nodes.find((node): node is HTMLElement => node instanceof HTMLElement && node.classList.contains('docx-wrapper'))!
  await loadFonts(sheets.filter((css) => css.includes('@font-face')))
  clean(wrapper)
  const pages = [...wrapper.querySelectorAll<HTMLElement>(':scope > section')]
  notes(pages)
  fill(wrapper, pages)
  pictures(wrapper)
  tables(wrapper)
  const changes = wrapper.querySelector('ins, del, .docx-comment-ref') !== null
  for (const p of wrapper.querySelectorAll('p')) {
    // A paragraph that was deleted whole leaves no empty line.
    if (p.querySelector('del') && !p.querySelector('ins') && [...p.childNodes].every((node) => node.nodeName === 'DEL' || !node.textContent)) p.classList.add('gone')
  }
  return {
    styles: sheets.filter((css) => !css.includes('@font-face')).map(restyle),
    wrapper,
    pages,
    marked: changes,
    settle() {
      hang(wrapper)
      layoutTabs(tabs, every)
      for (const run of after) {
        try {
          run()
        } catch {
          // A shape without a size.
        }
      }
    },
    release() {
      for (const url of urls(wrapper, sheets)) URL.revokeObjectURL(url)
    }
  }
}

const BULLETS: Record<string, string> = {
  '\uF0B7': '\u2022', '\uF0A7': '\u25AA', '\uF0D8': '\u27A2', '\uF0FC': '\u2713', '\uF0A8': '\u25FB',
  '\uF076': '\u2756', '\uF0E0': '\u2192', '\uF06E': '\u25A0', '\uF071': '\u2751', '\uF0D7': '\u25B8', '\uF02D': '\u2013'
}

function restyle(css: string): string {
  return css
    // The look of a few words outranks the look of the paragraph they are in.
    .replace(/(^|\n)span\.(docx_[^\s{,.:]+)(?=\s*\{)/g, '$1span.$2.$2.$2')
    // Bullets are drawn with letters of symbol fonts not everybody has.
    .replace(/[\uF000-\uF0FF]/g, (c) => BULLETS[c] ?? '\u2022')
}

const SAFE_TAGS = 'script, iframe, object, embed, link, meta, base, form, input, button, template, audio, video'
function clean(root: HTMLElement): void {
  for (const node of root.querySelectorAll(SAFE_TAGS)) node.remove()
  for (const node of root.querySelectorAll('*')) {
    for (const { name, value } of [...node.attributes]) {
      if (/^on/i.test(name) || name === 'srcdoc' || name === 'srcset') node.removeAttribute(name)
      else if (/(^|:)(href|src)$/i.test(name) && node.nodeName !== 'A' && !/^(blob:|data:image\/|#)/i.test(value)) node.removeAttribute(name)
    }
  }
  for (const link of root.querySelectorAll('a')) {
    const target = targetOf(link.getAttribute('href') ?? '')
    link.removeAttribute('href')
    if (!target) continue
    link.dataset.to = target
    link.tabIndex = 0
    link.role = 'link'
    link.title = target.startsWith('#') ? '' : target
  }
}

/** Where a link goes, or null when it goes nowhere a document should send anybody. */
export function targetOf(href: string): string | null {
  const [, inner] = /\uE000url\|([^\uE001]*)\uE001/.exec(href.includes('\uE000') ? href : safely(href)) ?? []
  const to = (inner === undefined ? href : safely(inner)).trim()
  if (/^#./.test(to)) return `#${safely(to.slice(1))}`
  return /^(https?:\/\/|mailto:)/i.test(to) ? to : null
}
const safely = (text: string) => {
  try {
    return decodeURIComponent(text)
  } catch {
    return text
  }
}

/** Notes are counted through the whole document, not anew on every page. */
function notes(pages: HTMLElement[]): void {
  const roman = (n: number) => {
    let out = ''
    for (const [value, sign] of [[1000, 'm'], [900, 'cm'], [500, 'd'], [400, 'cd'], [100, 'c'], [90, 'xc'], [50, 'l'], [40, 'xl'], [10, 'x'], [9, 'ix'], [5, 'v'], [4, 'iv'], [1, 'i']] as const) {
      while (n >= value) {
        out += sign
        n -= value
      }
    }
    return out
  }
  let count = 0
  let ends = 0
  pages.forEach((page, i) => {
    const refs = page.querySelectorAll('.docx-footnote')
    const lists = page.querySelectorAll<HTMLOListElement>(':scope > ol')
    if (refs.length && lists[0]) lists[0].start = count + 1
    refs.forEach((ref) => (ref.textContent = String(++count)))
    page.querySelectorAll('.docx-endnote').forEach((ref) => (ref.textContent = roman(++ends)))
    if (i === pages.length - 1 && ends && lists.length) lists[lists.length - 1].type = 'i'
  })
}

/** Puts in what only the finished pages know: their numbers, and boxes for what cannot be drawn. */
function fill(wrapper: HTMLElement, pages: HTMLElement[]): void {
  const walker = document.createTreeWalker(wrapper, NodeFilter.SHOW_TEXT)
  const texts: Text[] = []
  while (walker.nextNode()) if ((walker.currentNode as Text).data.includes('\uE000')) texts.push(walker.currentNode as Text)
  for (const text of texts) {
    const p = text.parentElement?.closest('p')
    let box: string | null = null
    text.data = text.data.replace(MARK, (_, kind: string, argument: string) => {
      if (kind === 'page') return String(pages.indexOf(text.parentElement!.closest('section')!) + 1)
      if (kind === 'pages') return String(pages.length)
      if (kind === 'box') box = argument
      if (kind === 'more' || kind === 'thin') p?.classList.add(kind)
      return ''
    }).replace(/[\uE000\uE001]/g, '')
    if (box !== null) {
      const [kind, width, height] = (box as string).split('|')
      text.replaceWith(missing(`${kind}: open the file in Word to see it.`, Number(width), Number(height)))
    }
  }
}

function missing(label: string, width = 0, height = 0): HTMLElement {
  const box = document.createElement('span')
  box.className = 'missing'
  box.textContent = label
  if (width > 0 && height > 0) {
    box.style.width = `${width}pt`
    box.style.height = `${height}pt`
  }
  return box
}

function pictures(wrapper: HTMLElement): void {
  for (const img of wrapper.querySelectorAll('img')) {
    const fail = () => {
      const box = missing('This picture is in a format that cannot be shown here.')
      box.style.width = img.style.width
      box.style.height = img.style.height
      img.replaceWith(box)
    }
    img.draggable = false
    if (!img.getAttribute('src') || (img.complete && !img.naturalWidth)) fail()
    else img.addEventListener('error', fail, { once: true })
  }
}

const PLACED = /(first|last|odd|even)-(row|col)/
/** Word notes on every row and cell which part of the table's style it takes; other apps leave
 *  that to be worked out. */
function tables(wrapper: HTMLElement): void {
  for (const table of wrapper.querySelectorAll('table')) {
    const rows = [...table.rows]
    if (rows.some((row) => PLACED.test(row.className) || [...row.cells].some((cell) => PLACED.test(cell.className)))) continue
    const look = table.classList
    const from = look.contains('first-row') ? 1 : 0
    rows.forEach((row, r) => {
      const last = r === rows.length - 1 && look.contains('last-row')
      if (r < from) row.classList.add('first-row')
      else if (last) row.classList.add('last-row')
      else row.classList.add((r - from) % 2 ? 'even-row' : 'odd-row')
      const cells = [...row.cells]
      const begin = look.contains('first-col') ? 1 : 0
      cells.forEach((cell, c) => {
        if (c < begin) cell.classList.add('first-col')
        else if (c === cells.length - 1 && look.contains('last-col')) cell.classList.add('last-col')
        else cell.classList.add((c - begin) % 2 ? 'even-col' : 'odd-col')
      })
    })
  }
}

function urls(wrapper: HTMLElement, sheets: string[]): string[] {
  return [
    ...[...wrapper.querySelectorAll('img')].map((img) => img.src),
    ...[...wrapper.querySelectorAll('image')].map((image) => image.getAttribute('href') ?? ''),
    ...sheets.flatMap((css) => css.match(/blob:[^)]+/g) ?? [])
  ].filter((url) => url.startsWith('blob:'))
}

/** List numbers take the room of the hanging indent, so the lines below them line up. */
function hang(wrapper: HTMLElement): void {
  const listed = [...wrapper.querySelectorAll<HTMLElement>('p[class*="docx-num-"]')].map((p) => ({ p, indent: parseFloat(getComputedStyle(p).textIndent) }))
  for (const { p, indent } of listed) if (indent < 0) p.style.setProperty('--hang', `${-indent}px`)
}

/** What names the document from one version to the next: Word's own id, else its first bytes. */
export function identify(parts: Parts): string {
  const settings = parts.get('word/settings.xml')
  const id = settings && /docId[^>]*val="([^"]+)"/.exec(decode(settings))?.[1]
  if (id) return id
  let hash = 5381
  for (const byte of (parts.get('word/document.xml') ?? new Uint8Array()).subarray(0, 100_000)) hash = ((hash * 33) ^ byte) >>> 0
  return hash.toString(36)
}

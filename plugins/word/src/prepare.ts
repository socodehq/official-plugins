// Rewrites a document's XML before docx-preview reads it, so that what it would drop or get wrong
// is shown: moved text, fields, content controls, text boxes, charts and Word's own page breaks.
const ELEMENT = 1
const REL = 'http://schemas.openxmlformats.org/officeDocument/2006/relationships'
const STRICT_REL = 'http://purl.oclc.org/ooxml/officeDocument/relationships'

/** Notes to the page left in the text: `kind|argument` between two private characters. */
export const mark = (kind: string, argument = '') => `\uE000${kind}|${argument}\uE001`
export const MARK = /\uE000([a-z]+)\|([^\uE001]*)\uE001/g

const is = (node: Node | null | undefined, name: string): node is Element => node?.nodeType === ELEMENT && (node as Element).localName === name
const children = (node: Node): Element[] => Array.from(node.childNodes).filter((one) => one.nodeType === ELEMENT) as Element[]
const child = (node: Node, name: string): Element | undefined => children(node).find((one) => one.localName === name)
const all = (node: Element, name: string): Element[] => Array.from(node.getElementsByTagNameNS('*', name))
const attr = (node: Element, name: string): string | null =>
  Array.from(node.attributes).find((one) => (one.localName ?? one.name) === name)?.value ?? null

const make = (like: Element, name: string): Element => {
  // The prefix this part gives Word's own namespace.
  const root = like.ownerDocument.documentElement
  return like.ownerDocument.createElementNS(root.namespaceURI, root.prefix ? `${root.prefix}:${name}` : name)
}
const set = (node: Element, name: string, value: string) => {
  const root = node.ownerDocument.documentElement
  node.setAttributeNS(root.namespaceURI, `${root.prefix || 'w'}:${name}`, value)
}
const remove = (node: Node) => void node.parentNode?.removeChild(node)
function unwrap(node: Element): void {
  while (node.firstChild) node.parentNode!.insertBefore(node.firstChild, node)
  remove(node)
}
function rename(node: Element, name: string): void {
  const next = make(node, name)
  for (const { name: key, value, namespaceURI } of Array.from(node.attributes)) next.setAttributeNS(namespaceURI, key, value)
  while (node.firstChild) next.appendChild(node.firstChild)
  node.parentNode!.replaceChild(next, node)
}
const run = (like: Element, text: string, looks?: Element): Element => {
  const made = make(like, 'r')
  if (looks) made.appendChild(looks.cloneNode(true))
  const t = make(like, 't')
  t.appendChild(like.ownerDocument.createTextNode(text))
  made.appendChild(t)
  return made
}

export function prepare(doc: Document): void {
  const root = doc.documentElement
  if (!root) return
  if (root.localName === 'Relationships') return relationships(root)
  if (!['document', 'hdr', 'ftr', 'footnotes', 'endnotes', 'comments'].includes(root.localName)) return
  alternatives(root)
  drawings(root)
  characters(root)
  for (const name of ['moveFrom', 'moveTo']) for (const node of all(root, name)) rename(node, name === 'moveFrom' ? 'del' : 'ins')
  fields(root)
  for (const name of ['sdt', 'smartTag', 'customXml', 'dir', 'bdo', 'fldSimple']) {
    for (const node of all(root, name)) {
      for (const part of children(node)) {
        if (part.localName === 'sdtContent') unwrap(part)
        else if (part.localName.endsWith('Pr')) remove(part)
      }
      unwrap(node)
    }
  }
  for (const link of all(root, 'hyperlink')) {
    for (const part of children(link)) {
      if (part.localName === 'ins') unwrap(part)
      else if (part.localName === 'del') remove(part)
    }
  }
  const body = child(root, 'body')
  if (body) pages(body)
}

/** Files saved as "Strict Open XML" name their relations differently. */
function relationships(root: Element): void {
  for (const one of children(root)) {
    const type = one.getAttribute('Type') ?? ''
    if (type.startsWith(STRICT_REL)) one.setAttribute('Type', REL + type.slice(STRICT_REL.length))
  }
}

/** Newer drawings come with an older version beside them. A picture is taken as it is; for a shape
 *  or a new kind of chart, the older version is the one that can be drawn. */
function alternatives(root: Element): void {
  for (const node of all(root, 'AlternateContent').reverse()) {
    const choice = child(node, 'Choice')
    const fallback = child(node, 'Fallback')
    const picture = choice && all(choice, 'blip').length > 0 && !all(choice, 'txbxContent').length
    const chosen = (picture ? choice : fallback && children(fallback).length ? fallback : choice) ?? fallback
    if (chosen) while (chosen.firstChild) node.parentNode!.insertBefore(chosen.firstChild, node)
    remove(node)
  }
}

function drawings(root: Element): void {
  // Embedded objects show the picture saved with them.
  for (const node of all(root, 'object')) rename(node, 'pict')
  for (const drawing of all(root, 'drawing')) {
    if (all(drawing, 'pic').length) continue
    const boxes = all(drawing, 'txbxContent')
    const paragraph = up(drawing, 'p')
    if (boxes.length && paragraph) {
      const after = paragraph.nextSibling
      for (const box of boxes) while (box.firstChild) paragraph.parentNode!.insertBefore(box.firstChild, after)
      remove(drawing)
      continue
    }
    const uri = all(drawing, 'graphicData')[0]?.getAttribute('uri') ?? ''
    const kind = /chart/.test(uri) ? 'Chart' : /diagram/.test(uri) ? 'Diagram' : null
    if (!kind) continue
    const size = all(drawing, 'extent')[0]
    const points = (name: string) => Math.round(Number(size?.getAttribute(name) ?? 0) / 12700)
    const t = make(drawing, 't')
    t.appendChild(root.ownerDocument.createTextNode(mark('box', `${kind}|${points('cx')}|${points('cy')}`)))
    drawing.parentNode!.replaceChild(t, drawing)
  }
}

function up(node: Node, name: string): Element | null {
  let at = node.parentNode
  while (at && !is(at, name)) at = at.parentNode
  return at as Element | null
}

function characters(root: Element): void {
  for (const node of all(root, 'cr')) rename(node, 'br')
  for (const [name, text] of [['noBreakHyphen', '\u2011'], ['softHyphen', '\u00AD']]) {
    for (const node of all(root, name)) {
      const t = make(node, 't')
      t.appendChild(root.ownerDocument.createTextNode(text))
      node.parentNode!.replaceChild(t, node)
    }
  }
}

// --- Fields -------------------------------------------------------------------------------------------

/** What a field becomes: a page number to fill in, a link, or its last result as it is. */
function field(instruction: string): { count: string } | { link: string } | null {
  const [, name = '', rest = ''] = /^\s*(\S+)\s*([\s\S]*)$/.exec(instruction) ?? []
  switch (name.toUpperCase()) {
    case 'PAGE': return { count: 'page' }
    case 'NUMPAGES': return { count: 'pages' }
    case 'HYPERLINK': {
      const [, target = ''] = /^"([^"]*)"/.exec(rest) ?? /^([^\s\\"]+)/.exec(rest) ?? []
      const [, place] = /\\l\s+"([^"]*)"/.exec(rest) ?? []
      if (!target && place === undefined) return null
      return { link: target ? mark('url', encodeURIComponent(target + (place ? `#${place}` : ''))) : place! }
    }
    default: return null
  }
}

function linkOver(link: string, runs: Node[]): void {
  const first = runs[0]
  if (!first) return
  const parent = first.parentNode as Element
  const made = make(parent, 'hyperlink')
  set(made, 'anchor', link)
  parent.insertBefore(made, first)
  for (const node of runs) made.appendChild(node)
}

function fields(root: Element): void {
  for (const node of all(root, 'fldSimple')) {
    const what = field(attr(node, 'instr') ?? '')
    if (!what) continue
    if ('link' in what) linkOver(what.link, children(node))
    else {
      const looks = all(node, 'rPr')[0]
      while (node.firstChild) remove(node.firstChild)
      node.appendChild(run(root, mark(what.count), looks))
    }
  }
  const parents = new Set(all(root, 'fldChar').flatMap((node) => (is(node.parentNode, 'r') ? [node.parentNode.parentNode!] : [])))
  for (const parent of parents) {
    // Fields nest: a line of a table of contents is a link around a page number.
    const open: { instruction: string; result: Element[] | null; begin: Element }[] = []
    for (const node of children(parent)) {
      const step = is(node, 'r') ? child(node, 'fldChar') : undefined
      const kind = step && attr(step, 'fldCharType')
      if (kind === 'begin') open.push({ instruction: '', result: null, begin: node })
      else if (kind === 'separate') {
        const last = open.at(-1)
        if (last) last.result = []
      } else if (kind === 'end') {
        const done = open.pop()
        const what = done && field(done.instruction)
        if (!what) continue
        if ('link' in what) linkOver(what.link, done.result ?? [])
        else {
          const shown = done.result ?? []
          parent.insertBefore(run(root, mark(what.count), child(shown[0] ?? done.begin, 'rPr')), node)
          shown.forEach(remove)
        }
      } else {
        const last = open.at(-1)
        if (!last) continue
        if (!last.result) last.instruction += all(node, 'instrText').map((one) => one.textContent).join('')
        for (const one of open) one.result?.push(node)
      }
    }
  }
}

// --- Pages -----------------------------------------------------------------------------------------------

const SEEN = new Set(['t', 'delText', 'tab', 'drawing', 'pict', 'sym', 'br', 'footnoteReference', 'endnoteReference', 'oMath'])
const OWN = /\uE000(?:more|thin)\|\uE001/g
const shows = (node: Element): boolean =>
  (SEEN.has(node.localName) && (!['t', 'delText'].includes(node.localName) || Boolean(node.textContent?.replace(OWN, '')))) || children(node).some(shows)

function breakBefore(block: Element | null): void {
  if (!block || block.localName === 'sectPr') return
  let paragraph = block
  if (block.localName !== 'p') {
    paragraph = make(block, 'p')
    paragraph.appendChild(run(block, mark('thin')))
    block.parentNode!.insertBefore(paragraph, block)
  }
  let looks = child(paragraph, 'pPr')
  if (!looks) paragraph.insertBefore((looks = make(paragraph, 'pPr')), paragraph.firstChild)
  const old = child(looks, 'pageBreakBefore')
  if (old) remove(old)
  looks.appendChild(make(paragraph, 'pageBreakBefore'))
}

const next = (block: Element): Element | null => {
  let at = block.nextSibling
  while (at && at.nodeType !== ELEMENT) at = at.nextSibling
  return at as Element | null
}

/** Page breaks, typed or noted by Word when it last laid the document out, all become "this
 *  paragraph starts a page"; a paragraph with one in the middle becomes two. */
function pages(body: Element): void {
  const endings = all(body, 'sectPr').filter((node) => is(node.parentNode, 'body') || is(node.parentNode, 'pPr'))
  endings.slice(0, -1).forEach((ending, i) => {
    // A section starts a page unless it says otherwise.
    const kind = child(endings[i + 1], 'type')
    const paragraph = up(ending, 'p')
    if (paragraph?.parentNode === body && !['continuous', 'nextColumn'].includes((kind && attr(kind, 'val')) ?? '')) breakBefore(next(paragraph))
  })
  for (let block: Element | null = children(body)[0] ?? null; block; ) {
    if (block.localName !== 'p') {
      block = next(block)
      continue
    }
    const breaks = [...all(block, 'lastRenderedPageBreak'), ...all(block, 'br').filter((node) => attr(node, 'type') === 'page')]
    const direct = breaks.filter((node) => is(node.parentNode, 'r') && node.parentNode.parentNode === block)
    const first = children(block).flatMap((node) => (is(node, 'r') ? children(node).filter((one) => direct.includes(one)) : []))[0]
    for (const node of breaks) if (!direct.includes(node)) remove(node)
    if (!first) {
      block = next(block)
      continue
    }
    const typed = first.localName === 'br'
    const home = first.parentNode as Element
    const rest = block.cloneNode(false) as Element
    const looks = child(block, 'pPr')
    if (looks) {
      const copy = looks.cloneNode(true) as Element
      // The section ends with the last piece.
      const ending = child(looks, 'sectPr')
      if (ending) remove(ending)
      rest.appendChild(copy)
    }
    rest.appendChild(run(block, mark('more')))
    const tail = make(block, 'r')
    const style = child(home, 'rPr')
    if (style) tail.appendChild(style.cloneNode(true))
    while (first.nextSibling) tail.appendChild(first.nextSibling)
    rest.appendChild(tail)
    while (home.nextSibling) rest.appendChild(home.nextSibling)
    remove(first)
    const [before, after] = [shows(block), children(rest).slice(looks ? 2 : 1).some(shows)]
    if (before && after) {
      block.parentNode!.insertBefore(rest, block.nextSibling)
      breakBefore(rest)
      block = rest
      continue
    }
    // Nothing is split off after all: put the pieces back together.
    const ending = child(rest, 'pPr') && child(child(rest, 'pPr')!, 'sectPr')
    if (ending) looks!.appendChild(ending)
    for (const node of children(rest).slice(looks ? 2 : 1)) block.appendChild(node)
    if (typed && !after) breakBefore(next(block))
    else if (!before) breakBefore(block)
    // Once more for the same paragraph: it is one break shorter.
  }
}

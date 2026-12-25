// Just enough XML to read Office parts fast and to change them without touching the rest: a cursor
// over tags that knows their exact place in the text.

const NAMED: Record<string, string> = { amp: '&', lt: '<', gt: '>', quot: '"', apos: "'" }

export function unescapeXml(text: string): string {
  if (!text.includes('&')) return text
  return text.replace(/&(?:#x([0-9a-f]+)|#(\d+)|(\w+));/gi, (whole, hex, dec, name) => {
    if (name) return NAMED[name] ?? whole
    const code = hex ? parseInt(hex, 16) : Number(dec)
    return code <= 0x10ffff ? String.fromCodePoint(code) : whole
  })
}

const ESCAPES: Record<string, string> = { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', '\n': '&#10;', '\r': '&#13;', '\t': '&#9;' }
// Characters XML 1.0 cannot hold at all.
const ILLEGAL = /[\u0000-\u0008\u000b\u000c\u000e-\u001f\ufffe\uffff]|[\ud800-\udbff](?![\udc00-\udfff])|(?<![\ud800-\udbff])[\udc00-\udfff]/g

export const escapeText = (text: string): string => text.replace(ILLEGAL, '').replace(/[&<>]/g, (c) => ESCAPES[c])
export const escapeAttr = (text: string): string => text.replace(ILLEGAL, '').replace(/[&<>"\n\r\t]/g, (c) => ESCAPES[c])

/** Walks the tags of `xml` between two offsets, skipping comments, CDATA and instructions. */
export class Cursor {
  xml: string
  end: number
  /** Where the current tag starts and ends (just past its `>`). */
  from = 0
  to: number
  /** The tag's name without its namespace prefix. */
  name = ''
  closing = false
  empty = false

  constructor(xml: string, from = 0, end = xml.length) {
    this.xml = xml
    this.to = from
    this.end = end
  }

  next(): boolean {
    const { xml } = this
    let at = this.to
    for (;;) {
      at = xml.indexOf('<', at)
      if (at < 0 || at >= this.end) return false
      const mark = xml.charCodeAt(at + 1)
      if (mark !== 33 && mark !== 63) break
      const close = xml.startsWith('<!--', at) ? '-->' : xml.startsWith('<![CDATA[', at) ? ']]>' : mark === 63 ? '?>' : '>'
      const stop = xml.indexOf(close, at + 2)
      if (stop < 0) return false
      at = stop + close.length
    }
    this.from = at
    this.closing = xml.charCodeAt(at + 1) === 47
    let i = at + (this.closing ? 2 : 1)
    let nameStart = i
    for (; i < xml.length; i++) {
      const c = xml.charCodeAt(i)
      if (c === 58) nameStart = i + 1
      else if (c <= 32 || c === 47 || c === 62) break
    }
    this.name = xml.slice(nameStart, i)
    // A `>` inside a quoted value does not end the tag.
    for (let quote = 0; i < xml.length; i++) {
      const c = xml.charCodeAt(i)
      if (quote) {
        if (c === quote) quote = 0
      } else if (c === 34 || c === 39) quote = c
      else if (c === 62) break
    }
    this.empty = xml.charCodeAt(i - 1) === 47
    this.to = i + 1
    return i < xml.length
  }

  get tag(): string {
    return this.xml.slice(this.from, this.to)
  }

  /** From an opening tag, the offset of its closing tag; the cursor moves past it. */
  skip(): number {
    if (this.empty || this.closing) return this.to
    const name = this.name
    let depth = 1
    while (this.next()) {
      if (this.name !== name || this.empty) continue
      depth += this.closing ? -1 : 1
      if (depth === 0) return this.from
    }
    return this.end
  }
}

const patterns = new Map<string, RegExp>()

/** An attribute of a tag, unescaped. `name` includes its prefix, if it has one. */
export function attr(tag: string, name: string): string | null {
  const at = tag.indexOf(` ${name}="`)
  if (at >= 0) {
    const from = at + name.length + 3
    return unescapeXml(tag.slice(from, tag.indexOf('"', from)))
  }
  if (!tag.includes(name)) return null
  let pattern = patterns.get(name)
  if (!pattern) patterns.set(name, (pattern = new RegExp(`\\s${name}\\s*=\\s*(?:"([^"]*)"|'([^']*)')`)))
  const match = pattern.exec(tag)
  return match ? unescapeXml(match[1] ?? match[2]) : null
}

const wholes = new Map<string, RegExp>()

export function withAttr(tag: string, name: string, value: string | null): string {
  if (!tag.includes(name) && value === null) return tag
  let pattern = wholes.get(name)
  if (!pattern) wholes.set(name, (pattern = new RegExp(`\\s${name}\\s*=\\s*(?:"[^"]*"|'[^']*')`)))
  const text = value === null ? '' : ` ${name}="${escapeAttr(value)}"`
  if (pattern.test(tag)) return tag.replace(pattern, () => text)
  if (value === null) return tag
  const end = tag.endsWith('/>') ? tag.length - 2 : tag.length - 1
  return tag.slice(0, end).trimEnd() + text + tag.slice(end)
}

export const isOn = (value: string | null): boolean => value === '1' || value === 'true' || value === 'on'

/** The text inside a piece of XML, CDATA included. */
export function textOf(xml: string): string {
  if (!xml.includes('<')) return unescapeXml(xml)
  return xml
    .split(/(<!\[CDATA\[[\s\S]*?\]\]>)/)
    .map((part) => (part.startsWith('<![CDATA[') ? part.slice(9, -3) : unescapeXml(part.replace(/<!--[\s\S]*?-->|<[^>]*>/g, ''))))
    .join('')
}

export interface Element {
  name: string
  tag: string
  inner: string
  /** The whole element's place in the text. */
  from: number
  to: number
}

/** Every element called `name`, outermost only. */
export function elements(xml: string, name: string): Element[] {
  const found: Element[] = []
  const cursor = new Cursor(xml)
  while (cursor.next()) {
    if (cursor.closing || cursor.name !== name) continue
    const { from, to, tag } = cursor
    const innerEnd = cursor.skip()
    found.push({ name, tag, inner: xml.slice(to, innerEnd), from, to: cursor.to })
  }
  return found
}

/** Rewrites elements called `name`; returning null leaves one out. */
export function rewrite(xml: string, name: string, change: (element: Element) => string | null): string {
  let out = ''
  let at = 0
  for (const element of elements(xml, name)) {
    out += xml.slice(at, element.from) + (change(element) ?? '')
    at = element.to
  }
  return at ? out + xml.slice(at) : xml
}

/** An element's source with another start tag. */
export function retag(xml: string, element: Element, tag: string, inner = element.inner): string {
  return element.tag.endsWith('/>') ? tag : tag + inner + endTag(xml, element)
}

/** The end tag. The search starts inside it: the next end tag may begin right where it stops. */
export const endTag = (xml: string, element: Element): string => (element.tag.endsWith('/>') ? '' : xml.slice(xml.lastIndexOf('</', element.to - 1), element.to))

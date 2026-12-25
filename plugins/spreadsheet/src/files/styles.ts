// The looks of an .xlsx workbook: number formats, fonts, fills, borders and alignment per style.
import { SSF } from 'xlsx'
import { Cursor, attr, elements, isOn, textOf } from '../core/xml.ts'
import type { Border, Style } from '../core/model.ts'

const INDEXED =
  '000000 ffffff ff0000 00ff00 0000ff ffff00 ff00ff 00ffff 000000 ffffff ff0000 00ff00 0000ff ffff00 ff00ff 00ffff ' +
  '800000 008000 000080 808000 800080 008080 c0c0c0 808080 9999ff 993366 ffffcc ccffff 660066 ff8080 0066cc ccccff ' +
  '000080 ff00ff ffff00 00ffff 800080 800000 008080 0000ff 00ccff ccffff ccffcc ffff99 99ccff ff99cc cc99ff ffcc99 ' +
  '3366ff 33cccc 99cc00 ffcc00 ff9900 ff6600 666699 969696 003366 339966 003300 333300 993300 993366 333399 333333'
const OFFICE = ['ffffff', '000000', 'e7e6e6', '44546a', '4472c4', 'ed7d31', 'a5a5a5', 'ffc000', '5b9bd5', '70ad47', '0563c1', '954f72']
const THEME_ORDER = ['lt1', 'dk1', 'lt2', 'dk2', 'accent1', 'accent2', 'accent3', 'accent4', 'accent5', 'accent6', 'hlink', 'folHlink']

/** Lightens (`tint` > 0) or darkens a colour the way Office does, by its lightness alone. */
export function tinted(hex: string, tint: number): string {
  const [r, g, b] = [0, 2, 4].map((i) => parseInt(hex.slice(i, i + 2), 16) / 255)
  const [max, min] = [Math.max(r, g, b), Math.min(r, g, b)]
  let l = (max + min) / 2
  const spread = max - min
  const s = spread === 0 ? 0 : spread / (1 - Math.abs(2 * l - 1))
  const h = spread === 0 ? 0 : max === r ? ((g - b) / spread + 6) % 6 : max === g ? (b - r) / spread + 2 : (r - g) / spread + 4
  l = tint < 0 ? l * (1 + tint) : l * (1 - tint) + tint
  const chroma = (1 - Math.abs(2 * l - 1)) * s
  // Each channel is full within one step of its own hue, and gone two steps away.
  const channel = (peak: number) => l - chroma / 2 + chroma * Math.max(0, Math.min(1, 2 - Math.abs(((h - peak + 9) % 6) - 3)))
  return [channel(0), channel(2), channel(4)].map((x) => Math.round(Math.max(0, Math.min(1, x)) * 255).toString(16).padStart(2, '0')).join('')
}

function themeColors(theme: string | null): string[] {
  const scheme = theme && elements(theme, 'clrScheme')[0]
  if (!scheme) return OFFICE
  return THEME_ORDER.map((name, i) => {
    const entry = elements(scheme.inner, name)[0]?.inner ?? ''
    const hex = attr(entry, 'lastClr') ?? attr(entry, 'val') ?? ''
    return /^[0-9a-f]{6}$/i.test(hex) ? hex.toLowerCase() : OFFICE[i]
  })
}

const BORDERS: Record<string, Pick<Border, 'width' | 'dash'>> = {
  thin: { width: 1, dash: 0 },
  hair: { width: 1, dash: 1 },
  dotted: { width: 1, dash: 1 },
  dashed: { width: 1, dash: 2 },
  dashDot: { width: 1, dash: 2 },
  dashDotDot: { width: 1, dash: 2 },
  medium: { width: 2, dash: 0 },
  mediumDashed: { width: 2, dash: 2 },
  mediumDashDot: { width: 2, dash: 2 },
  mediumDashDotDot: { width: 2, dash: 2 },
  slantDashDot: { width: 2, dash: 2 },
  thick: { width: 3, dash: 0 },
  double: { width: 3, dash: 3 }
}

export function readStyles(xml: string | null, theme: string | null): Style[] {
  if (!xml) return [{ format: 'General' }]
  const themed = themeColors(theme)
  const root = Object.fromEntries(
    ['numFmts', 'fonts', 'fills', 'borders', 'cellXfs', 'colors'].map((name) => [name, elements(xml, name)[0]?.inner ?? ''])
  )
  const indexed = INDEXED.split(' ')
  elements(elements(root.colors, 'indexedColors')[0]?.inner ?? '', 'rgbColor').forEach((entry, i) => {
    const hex = attr(entry.tag, 'rgb')?.slice(-6)
    if (hex && /^[0-9a-f]{6}$/i.test(hex)) indexed[i] = hex
  })
  const color = (parent: string, name = 'color'): string | undefined => {
    const tag = elements(parent, name)[0]?.tag
    if (!tag || isOn(attr(tag, 'auto'))) return undefined
    const [rgb, theme, index] = [attr(tag, 'rgb'), attr(tag, 'theme'), attr(tag, 'indexed')]
    const hex = rgb ? rgb.slice(-6) : theme !== null ? themed[Number(theme)] : index !== null ? indexed[Number(index)] : undefined
    if (!hex || !/^[0-9a-f]{6}$/i.test(hex)) return undefined
    // Black and white of the theme are "the text colour" and "the page": they follow the app's look.
    const tint = Number(attr(tag, 'tint') ?? 0)
    if (theme === '1' && !tint && name === 'color') return undefined
    return `#${(tint ? tinted(hex, tint) : hex).toLowerCase()}`
  }

  const formats: Record<string, string> = { ...(SSF.get_table() as Record<string, string>), 14: 'm/d/yyyy', 22: 'm/d/yyyy h:mm' }
  for (const { tag } of elements(root.numFmts, 'numFmt')) formats[attr(tag, 'numFmtId') ?? ''] = attr(tag, 'formatCode') ?? 'General'

  const flag = (inner: string, name: string) => {
    const tag = elements(inner, name)[0]?.tag
    return tag !== undefined && !/^(?:0|false|none)$/.test(attr(tag, 'val') ?? '1')
  }
  const fonts = elements(root.fonts, 'font').map(({ inner }) => {
    const size = Number(attr(elements(inner, 'sz')[0]?.tag ?? '', 'val') ?? 11)
    const style: Partial<Style> = {
      size: (Math.min(Math.max(size || 11, 1), 409) * 4) / 3,
      font: attr(elements(inner, 'name')[0]?.tag ?? '', 'val') ?? undefined,
      color: color(inner)
    }
    if (flag(inner, 'b')) style.bold = true
    if (flag(inner, 'i')) style.italic = true
    if (flag(inner, 'u')) style.underline = true
    if (flag(inner, 'strike')) style.strike = true
    return style
  })
  const fills = elements(root.fills, 'fill').map(({ inner }) => {
    const pattern = elements(inner, 'patternFill')[0]
    if (!pattern) return color(inner)
    const type = attr(pattern.tag, 'patternType') ?? 'none'
    if (type === 'none') return undefined
    // Patterns other than solid are drawn as their ground.
    return type === 'solid' ? color(pattern.inner, 'fgColor') : color(pattern.inner, 'bgColor')
  })
  const borders = elements(root.borders, 'border').map(({ inner }) => {
    const side = (...names: string[]): Border | undefined => {
      const element = names.map((name) => elements(inner, name)[0]).find(Boolean)
      const line = element && BORDERS[attr(element.tag, 'style') ?? '']
      return line ? { ...line, color: color(element.inner) } : undefined
    }
    return { left: side('left', 'start'), right: side('right', 'end'), top: side('top'), bottom: side('bottom') }
  })
  const styles = elements(root.cellXfs, 'xf').map(({ tag, inner }) => {
    const pick = <T,>(list: T[], name: string) => list[Number(attr(tag, name) ?? 0)]
    const style: Style = {
      format: formats[attr(tag, 'numFmtId') ?? '0'] || 'General',
      ...pick(fonts, 'fontId'),
      fill: pick(fills, 'fillId'),
      ...pick(borders, 'borderId')
    }
    const alignment = elements(inner, 'alignment')[0]?.tag
    if (alignment) {
      style.align = attr(alignment, 'horizontal') ?? undefined
      style.valign = attr(alignment, 'vertical') ?? undefined
      style.wrap = isOn(attr(alignment, 'wrapText')) || undefined
      style.indent = Number(attr(alignment, 'indent') ?? 0) || undefined
    }
    return style
  })
  return styles.length ? styles : [{ format: 'General' }]
}

/** The strings cells point at, phonetic hints left out. */
export function readStrings(xml: string | null): string[] {
  if (!xml) return []
  const strings: string[] = []
  const cursor = new Cursor(xml)
  let text = ''
  while (cursor.next()) {
    const { name } = cursor
    if (name === 'si') {
      if (cursor.closing || cursor.empty) strings.push(text)
      text = ''
    } else if (name === 'rPh' && !cursor.closing) cursor.skip()
    else if (name === 't' && !cursor.closing && !cursor.empty) {
      const from = cursor.to
      text += decode(xml.slice(from, cursor.skip()))
    }
  }
  return strings
}


/** Text of a cell: Office also hides characters XML cannot hold as `_x000D_`. */
export function decode(xml: string): string {
  const text = textOf(xml)
  return text.includes('_x') ? text.replace(/_x([0-9A-Fa-f]{4})_/g, (_, hex) => String.fromCharCode(parseInt(hex, 16))) : text
}

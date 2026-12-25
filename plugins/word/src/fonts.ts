// Fonts a document brings along, and stand-ins for Office's own where they are not installed.
const probe = document.createElement('canvas').getContext('2d')!

function installed(family: string): boolean {
  const width = (font: string) => {
    probe.font = `72px ${font}`
    return probe.measureText('mmmmmmmmmmlli10%&').width
  }
  return ['monospace', 'serif'].some((other) => width(`"${family}", ${other}`) !== width(other))
}

/** `[missing, stand-ins with their four faces, size]`: near in shape, scaled to be near in width. */
const FACES: Record<string, [string, string, string, string]> = {
  'Helvetica Neue': ['HelveticaNeue', 'HelveticaNeue-Bold', 'HelveticaNeue-Italic', 'HelveticaNeue-BoldItalic'],
  Georgia: ['Georgia', 'Georgia-Bold', 'Georgia-Italic', 'Georgia-BoldItalic'],
  Menlo: ['Menlo-Regular', 'Menlo-Bold', 'Menlo-Italic', 'Menlo-BoldItalic'],
  Carlito: ['Carlito', 'Carlito-Bold', 'Carlito-Italic', 'Carlito-BoldItalic'],
  Caladea: ['Caladea-Regular', 'Caladea-Bold', 'Caladea-Italic', 'Caladea-BoldItalic'],
  'Liberation Sans': ['LiberationSans', 'LiberationSans-Bold', 'LiberationSans-Italic', 'LiberationSans-BoldItalic'],
  'Liberation Mono': ['LiberationMono', 'LiberationMono-Bold', 'LiberationMono-Italic', 'LiberationMono-BoldItalic']
}
const STAND_INS: [string, string[], number][] = [
  ['Calibri', ['Carlito'], 100],
  ['Calibri', ['Helvetica Neue', 'Liberation Sans'], 91],
  ['Calibri Light', ['Carlito'], 100],
  ['Calibri Light', ['Helvetica Neue', 'Liberation Sans'], 91],
  ['Aptos', ['Helvetica Neue', 'Liberation Sans'], 97],
  ['Aptos Display', ['Helvetica Neue', 'Liberation Sans'], 97],
  ['Segoe UI', ['Helvetica Neue', 'Liberation Sans'], 98],
  ['Corbel', ['Helvetica Neue', 'Liberation Sans'], 93],
  ['Candara', ['Helvetica Neue', 'Liberation Sans'], 93],
  ['Cambria', ['Caladea'], 100],
  ['Cambria', ['Georgia'], 91],
  ['Constantia', ['Georgia'], 93],
  ['Consolas', ['Menlo', 'Liberation Mono'], 91]
]

export function standIns(): string {
  const done = new Set<string>()
  let css = ''
  for (const [family, others, size] of STAND_INS) {
    if (done.has(family) || installed(family)) continue
    const other = others.find(installed)
    if (!other) continue
    done.add(family)
    FACES[other].forEach((face, i) => {
      css += `@font-face{font-family:"${family}";src:local("${face}");font-weight:${i % 2 ? 'bold' : 'normal'};font-style:${i > 1 ? 'italic' : 'normal'};size-adjust:${size}%}\n`
    })
  }
  return css
}

let brought: FontFace[] = []

/** Takes the document's own fonts out of its style rules. The page may not load fonts by address,
 *  so their bytes are handed to the browser. */
export async function loadFonts(rules: string[]): Promise<void> {
  const before = brought
  brought = []
  await Promise.all(rules.map(async (rule) => {
    const value = (name: string) => new RegExp(`${name}:\\s*([^;]+);`).exec(rule)?.[1].trim()
    const url = /url\((blob:[^)]+)\)/.exec(rule)?.[1]
    const family = value('font-family')?.replace(/^["']|["']$/g, '')
    if (!url || !family) return
    try {
      const face = new FontFace(family, await (await fetch(url)).arrayBuffer(), { weight: value('font-weight') ?? 'normal', style: value('font-style') ?? 'normal' })
      await face.load()
      brought.push(face)
    } catch {
      // A damaged font: the next one in line is used.
    } finally {
      URL.revokeObjectURL(url)
    }
  }))
  for (const face of before) document.fonts.delete(face)
  for (const face of brought) document.fonts.add(face)
}

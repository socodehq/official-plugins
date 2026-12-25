// Hooks into docx-preview for what its options do not reach. Each must match exactly once, so a new
// version that reads differently stops the build.
import { readFile } from 'node:fs/promises'

const PATCHES = [
  // XML is rewritten before it is read.
  [
    'return parseXmlString(txt, this.options.trimXmlDeclaration);',
    'const doc = parseXmlString(txt, this.options.trimXmlDeclaration); this.options.prepare?.(doc); return doc;'
  ],
  // Tabs are measured by us, once the pages are on screen.
  ['        setTimeout(() => {\n            const pixelToPoint', '        if (this.options.onTabs) return this.options.onTabs(this.currentTabs, this.defaultTabSize);\n        setTimeout(() => {\n            const pixelToPoint'],
  // Shapes are measured on screen too; before that they have no size.
  ['        requestAnimationFrame(() => {\n            const bb', '        (this.options.after ?? requestAnimationFrame)(() => {\n            const bb'],
  // Raised text was drawn twice, which counted its footnotes twice.
  ['children = [this.h({ tagName: elem.verticalAlign, children: this.renderElements(elem.children) })];', 'children = [this.h({ tagName: elem.verticalAlign, children })];'],
  ['tagName: "sup", children: [`${this.currentFootnoteIds.length}`]', 'tagName: "sup", className: "docx-footnote", children: [`${this.currentFootnoteIds.length}`]'],
  ['tagName: "sup", children: [`${this.currentEndnoteIds.length}`]', 'tagName: "sup", className: "docx-endnote", children: [`${this.currentEndnoteIds.length}`]']
]

export const patches = {
  name: 'patches',
  setup(build) {
    build.onLoad({ filter: /docx-preview\.mjs$/ }, async ({ path }) => {
      let text = await readFile(path, 'utf8')
      for (const [from, to] of PATCHES) {
        if (text.split(from).length !== 2) throw new Error(`docx-preview no longer reads: ${from}`)
        text = text.replace(from, () => to)
      }
      return { contents: text, loader: 'js' }
    })
    // The rules for the paper go into its own tree, not into the page.
    build.onLoad({ filter: /paper\.css$/ }, async ({ path }) => ({ contents: await readFile(path, 'utf8'), loader: 'text' }))
  }
}

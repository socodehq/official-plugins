// Small workbooks written by hand, so the tests know every byte that should survive.
import { strToU8, zipSync } from 'fflate'
import { Zip } from '../src/core/zip.ts'

const MAIN = 'xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main" xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships"'
const REL = 'http://schemas.openxmlformats.org/officeDocument/2006/relationships'
export const rels = (...list: [string, string, string][]) =>
  `<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">${list
    .map(([id, type, target]) => `<Relationship Id="${id}" Type="${REL}/${type}" Target="${target}"/>`)
    .join('')}</Relationships>`

export const pack = (parts: Record<string, string>) => zipSync(Object.fromEntries(Object.entries(parts).map(([name, text]) => [name, strToU8(text)])))

export interface Options {
  sheets?: Record<string, string>
  names?: string
  extra?: Record<string, string>
}

/** `sheets` maps a name to what is inside `<worksheet>`. */
export function xlsx({ sheets = {}, names = '', extra = {} }: Options): Uint8Array {
  const list = Object.keys(sheets)
  return pack({
    '[Content_Types].xml': '<Types><Override PartName="/xl/workbook.xml" ContentType="x"/><Override PartName="/xl/calcChain.xml" ContentType="y"/></Types>',
    '_rels/.rels': rels(['rId1', 'officeDocument', 'xl/workbook.xml']),
    'xl/workbook.xml': `<?xml version="1.0"?><workbook ${MAIN}><sheets>${list
      .map((name, i) => `<sheet name="${name}" sheetId="${i + 1}" r:id="s${i + 1}"/>`)
      .join('')}</sheets>${names ? `<definedNames>${names}</definedNames>` : ''}</workbook>`,
    'xl/_rels/workbook.xml.rels': rels(
      ...list.map((_, i): [string, string, string] => [`s${i + 1}`, 'worksheet', `worksheets/sheet${i + 1}.xml`]),
      ['st', 'styles', 'styles.xml'],
      ['ss', 'sharedStrings', '/xl/sharedStrings.xml'],
      ['cc', 'calcChain', 'calcChain.xml']
    ),
    'xl/calcChain.xml': '<calcChain><c r="A1"/></calcChain>',
    'xl/styles.xml': `<styleSheet><numFmts count="1"><numFmt numFmtId="170" formatCode="&quot;$&quot;#,##0.00;[Red]-&quot;$&quot;#,##0.00"/></numFmts>
      <fonts><font><sz val="11"/><name val="Calibri"/></font><font><b/><sz val="12"/><color rgb="FF336699"/></font></fonts>
      <fills><fill><patternFill patternType="none"/></fill><fill><patternFill patternType="solid"><fgColor rgb="FFFFEE00"/></patternFill></fill></fills>
      <borders><border/><border><bottom style="medium"><color rgb="FF000000"/></bottom></border></borders>
      <cellXfs><xf numFmtId="0"/><xf numFmtId="170" fontId="1" fillId="1" borderId="1"><alignment horizontal="center" wrapText="1"/></xf><xf numFmtId="14"/><xf numFmtId="9"/><xf numFmtId="49"/></cellXfs></styleSheet>`,
    'xl/sharedStrings.xml': '<sst><si><t>Name</t></si><si><r><rPr><b/></rPr><t>Rich </t></r><r><t>text</t></r><rPh sb="0" eb="1"><t>hint</t></rPh></si><si><t>a &amp; b_x000D_</t></si></sst>',
    ...Object.fromEntries(list.map((name, i) => [`xl/worksheets/sheet${i + 1}.xml`, `<?xml version="1.0"?>\n<worksheet ${MAIN}>${sheets[name]}</worksheet>`])),
    ...extra
  })
}

export const ods = (tables: string, extra: Record<string, string> = {}, after = '') =>
  pack({
    mimetype: 'application/vnd.oasis.opendocument.spreadsheet',
    'content.xml': `<?xml version="1.0"?><office:document-content><office:body><office:spreadsheet>${tables}${after}</office:spreadsheet></office:body></office:document-content>`,
    ...extra
  })

export const partText = (bytes: Uint8Array, name: string) => new Zip(bytes).text(name)!

/** A whole number of rows `[1, 2, ...]` as sheet data. */
export const grid = (rows: (number | string | null)[][]) =>
  `<sheetData>${rows
    .map((row, r) => `<row r="${r + 1}">${row
      .map((value, c) => {
        const ref = `${String.fromCharCode(65 + c)}${r + 1}`
        if (value === null) return ''
        if (typeof value === 'number') return `<c r="${ref}"><v>${value}</v></c>`
        if (value.startsWith('=')) return `<c r="${ref}"><f>${value.slice(1).replace(/&/g, '&amp;').replace(/</g, '&lt;')}</f></c>`
        return `<c r="${ref}" t="inlineStr"><is><t>${value}</t></is></c>`
      })
      .join('')}</row>`)
    .join('')}</sheetData>`

/** Fails unless every tag is closed by its own end tag. */
export function wellFormed(xml: string): void {
  const open: string[] = []
  for (const [, close, name, empty] of xml.matchAll(/<(\/?)([\w:.-]+)(?:"[^"]*"|'[^']*'|[^'">])*?(\/?)>/g)) {
    if (close) {
      if (open.pop() !== name) throw new Error(`</${name}> closes nothing in ${xml.slice(0, 300)}`)
    } else if (!empty) open.push(name)
  }
  if (open.length) throw new Error(`${open} stay open`)
}

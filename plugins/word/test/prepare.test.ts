import assert from 'node:assert/strict'
import { test } from 'node:test'
import { DOMParser, XMLSerializer } from '@xmldom/xmldom'
import { MARK, prepare } from '../src/prepare.ts'

const W = 'xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main" xmlns:mc="mc" xmlns:wp="wp" xmlns:a="a" xmlns:pic="pic" xmlns:wps="wps" xmlns:v="v"'
/** The body after preparation, with namespaces and marks made readable. */
const ready = (body: string): string => {
  const doc = new DOMParser().parseFromString(`<w:document ${W}><w:body>${body}</w:body></w:document>`, 'text/xml')
  prepare(doc as unknown as Document)
  const xml = new XMLSerializer().serializeToString(doc)
  return /<w:body[^>]*>([\s\S]*)<\/w:body>/.exec(xml)![1].replace(/ xmlns:\w+="[^"]*"/g, '').replace(MARK, (_, kind, argument) => `{${kind}${argument && ` ${decodeURIComponent(argument)}`}}`)
}
const r = (text: string) => `<w:r><w:t>${text}</w:t></w:r>`
const fld = (instruction: string, shown: string) =>
  `<w:r><w:fldChar w:fldCharType="begin"/></w:r><w:r><w:instrText>${instruction}</w:instrText></w:r><w:r><w:fldChar w:fldCharType="separate"/></w:r>${shown}<w:r><w:fldChar w:fldCharType="end"/></w:r>`
const START = '<w:pPr><w:pageBreakBefore/></w:pPr>'
const BREAK = '<w:r><w:br w:type="page"/></w:r>'
const NOTED = '<w:r><w:lastRenderedPageBreak/></w:r>'
const plain = (xml: string) => xml.replace(/<w:r\/>/g, '')

test('moved text is a deletion and an insertion', () => {
  assert.equal(
    ready(`<w:p><w:moveFromRangeStart w:id="1"/><w:moveFrom w:id="2">${r('a')}</w:moveFrom><w:moveTo w:id="3">${r('a')}</w:moveTo></w:p>`),
    `<w:p><w:moveFromRangeStart w:id="1"/><w:del w:id="2">${r('a')}</w:del><w:ins w:id="3">${r('a')}</w:ins></w:p>`
  )
})

test('wrappers go, what is inside stays', () => {
  assert.equal(
    ready(`<w:sdt><w:sdtPr><w:id/></w:sdtPr><w:sdtContent><w:p><w:smartTag><w:smartTagPr/>${r('a')}</w:smartTag><w:fldSimple w:instr=" DATE ">${r('b')}</w:fldSimple></w:p></w:sdtContent></w:sdt>`),
    `<w:p>${r('a')}${r('b')}</w:p>`
  )
})

test('page numbers are filled in later, and field links become links', () => {
  assert.match(ready(`<w:p>${fld(' PAGE ', r('7'))}</w:p>`), /<w:t>\{page\}<\/w:t>/)
  assert.doesNotMatch(ready(`<w:p>${fld(' PAGE ', r('7'))}</w:p>`), />7</)
  assert.match(ready(`<w:p><w:fldSimple w:instr=" NUMPAGES \\* MERGEFORMAT ">${r('7')}</w:fldSimple></w:p>`), /\{pages\}/)
  assert.match(ready(`<w:p>${fld(' HYPERLINK "https://a.b/c d" ', r('x'))}</w:p>`), /<w:hyperlink w:anchor="\{url https:\/\/a\.b\/c d\}"><w:r><w:t>x<\/w:t><\/w:r><\/w:hyperlink>/)
  assert.match(ready(`<w:p>${fld(' HYPERLINK \\l "place" ', r('x') + fld(' PAGEREF place ', r('3')))}</w:p>`), /<w:hyperlink w:anchor="place">.*>x<.*>3<.*<\/w:hyperlink>/)
})

test('pages start with a paragraph, once', () => {
  const both = `<w:p>${r('a')}</w:p><w:p>${START}${r('b')}</w:p>`
  assert.equal(plain(ready(`<w:p>${r('a')}</w:p><w:p>${NOTED}${r('b')}</w:p>`)), both)
  assert.equal(plain(ready(`<w:p>${r('a')}${BREAK}</w:p><w:p>${NOTED}${r('b')}</w:p>`)), both)
  assert.equal(plain(ready(`<w:p>${r('a')}</w:p><w:p>${START}${NOTED}${r('b')}</w:p>`)), both)
})

test('a page that starts inside a paragraph splits it, and it goes on without a new number', () => {
  const xml = plain(ready(`<w:p><w:pPr><w:numPr/></w:pPr>${r('a')}${NOTED}${r('b')}${NOTED}${r('c')}</w:p>`))
  assert.equal(xml.match(/<w:p>/g)!.length, 3)
  assert.equal(xml.match(/\{more\}/g)!.length, 2)
  assert.equal(xml.match(/pageBreakBefore/g)!.length, 2)
  // A typed break followed by the one Word noted is one page, not an empty one between two.
  assert.equal(plain(ready(`<w:p>${r('a')}${BREAK}${NOTED}${r('b')}</w:p>`)).match(/<w:p>/g)!.length, 2)
})

test('a section starts a page unless it is continuous', () => {
  const doc = (type: string) => ready(`<w:p><w:pPr><w:sectPr/></w:pPr></w:p><w:p>${r('b')}</w:p><w:sectPr>${type}</w:sectPr>`)
  assert.match(doc(''), /pageBreakBefore/)
  assert.doesNotMatch(doc('<w:type w:val="continuous"/>'), /pageBreakBefore/)
})

test('shapes give up their text, charts leave a box', () => {
  const shape = `<w:drawing><wps:txbx><w:txbxContent><w:p>${r('inside')}</w:p></w:txbxContent></wps:txbx></w:drawing>`
  assert.match(ready(`<w:p><w:r><mc:AlternateContent><mc:Choice Requires="wps">${shape}</mc:Choice></mc:AlternateContent></w:r></w:p>`), /<\/w:p><w:p><w:r><w:t>inside/)
  assert.match(ready(`<w:p><w:r><mc:AlternateContent><mc:Choice Requires="wps">${shape}</mc:Choice><mc:Fallback><w:pict>old</w:pict></mc:Fallback></mc:AlternateContent></w:r></w:p>`), /<w:pict>old/)
  assert.match(ready('<w:p><w:r><w:drawing><wp:extent cx="1270000" cy="635000"/><a:graphicData uri="http://x/chart"/></w:drawing></w:r></w:p>'), /\{box Chart\|100\|50\}/)
})

test('strict files get the usual relations', () => {
  const doc = new DOMParser().parseFromString('<Relationships><Relationship Type="http://purl.oclc.org/ooxml/officeDocument/relationships/styles"/></Relationships>', 'text/xml')
  prepare(doc as unknown as Document)
  assert.match(new XMLSerializer().serializeToString(doc), /schemas\.openxmlformats\.org\/officeDocument\/2006\/relationships\/styles/)
})

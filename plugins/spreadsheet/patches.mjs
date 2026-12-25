// SheetJS trusts the count in this record; a damaged .xls or .xlsb makes it read until memory is
// full. It must match exactly once, so a new version that reads differently stops the build.
import { readFile } from 'node:fs/promises'

const FROM = 'while(len-- !== 0) o.push(parse_XTI('
const TO = 'while(len-- !== 0 && blob.l < target) o.push(parse_XTI('

export const patches = {
  name: 'patches',
  setup(build) {
    build.onLoad({ filter: /xlsx\.mjs$/ }, async ({ path }) => {
      const text = await readFile(path, 'utf8')
      if (text.split(FROM).length !== 2) throw new Error(`SheetJS no longer reads: ${FROM}`)
      return { contents: text.replace(FROM, () => TO), loader: 'js' }
    })
  }
}

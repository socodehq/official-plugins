// Builds editor/ from src/ and PDF.js, writes THIRD_PARTY_NOTICES.txt, then runs the tests.
// Usage: npm ci --ignore-scripts && npm run build
import { build } from 'esbuild'
import { execFileSync } from 'node:child_process'
import { copyFileSync, cpSync, readFileSync, readdirSync, rmSync, writeFileSync } from 'node:fs'
import path from 'node:path'

const HERE = import.meta.dirname
const EDITOR = path.join(HERE, 'editor')
const PDFJS = path.join(HERE, 'node_modules', 'pdfjs-dist')

rmSync(EDITOR, { recursive: true, force: true })
await build({
  absWorkingDir: HERE,
  entryPoints: { app: 'src/app.ts' },
  outdir: EDITOR,
  bundle: true,
  format: 'esm',
  platform: 'browser',
  target: 'chrome140',
  minify: true,
  legalComments: 'none',
  loader: { '.svg': 'dataurl', '.gif': 'dataurl' },
  logLevel: 'warning'
})
copyFileSync(path.join(HERE, 'src', 'page.html'), path.join(EDITOR, 'index.html'))
copyFileSync(path.join(PDFJS, 'build', 'pdf.worker.min.mjs'), path.join(EDITOR, 'pdf.worker.js'))
// What PDF.js reads when a document needs it: character maps, standard fonts, picture decoders.
for (const folder of ['cmaps', 'standard_fonts', 'iccs']) cpSync(path.join(PDFJS, folder), path.join(EDITOR, folder), { recursive: true })
// Scripts inside documents never run, so their engine (quickjs) stays out.
cpSync(path.join(PDFJS, 'wasm'), path.join(EDITOR, 'wasm'), { recursive: true, filter: (file) => !/quickjs/i.test(file) })

for (const file of ['app.js', 'pdf.worker.js']) {
  // The page's content policy refuses code made from strings.
  if (/\bnew Function\b|\beval\(/.test(readFileSync(path.join(EDITOR, file), 'utf8'))) throw new Error(`${file} evaluates strings as code`)
}

const { version, license } = JSON.parse(readFileSync(path.join(PDFJS, 'package.json'), 'utf8'))
const parts = [[`pdfjs-dist ${version} (${license})`, 'LICENSE']]
for (const folder of ['cmaps', 'standard_fonts', 'iccs', 'wasm']) {
  for (const file of readdirSync(path.join(PDFJS, folder))) {
    if (/^licen[cs]e/i.test(file) && !/quickjs/i.test(file)) parts.push([`pdfjs-dist ${version}, ${folder}/${file}`, path.join(folder, file)])
  }
}
const notices = parts.map(([name, file]) => `${name}\n\n${readFileSync(path.join(PDFJS, file), 'utf8').trim()}`)
writeFileSync(path.join(HERE, 'THIRD_PARTY_NOTICES.txt'), `The viewer bundles this software.\n\n${notices.join(`\n\n${'-'.repeat(78)}\n\n`)}\n`)

execFileSync(process.execPath, ['--test', 'test/*.test.ts'], { cwd: HERE, stdio: 'inherit' })

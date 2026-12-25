// Builds editor/ from src/, writes THIRD_PARTY_NOTICES.txt, then runs the tests.
// Usage: npm ci --ignore-scripts && npm run build
import { build } from 'esbuild'
import { patches } from './patches.mjs'
import { execFileSync } from 'node:child_process'
import { copyFileSync, existsSync, readFileSync, readdirSync, rmSync, writeFileSync } from 'node:fs'
import path from 'node:path'

const HERE = import.meta.dirname
const EDITOR = path.join(HERE, 'editor')

rmSync(EDITOR, { recursive: true, force: true })
const { metafile } = await build({
  absWorkingDir: HERE,
  entryPoints: { app: 'src/app.ts', worker: 'src/worker.ts' },
  outdir: EDITOR,
  bundle: true,
  splitting: true,
  format: 'esm',
  platform: 'browser',
  target: 'chrome120',
  minify: true,
  legalComments: 'none',
  metafile: true,
  alias: { jszip: './src/package.ts' },
  plugins: [patches],
  logLevel: 'warning'
})
copyFileSync(path.join(HERE, 'src', 'page.html'), path.join(EDITOR, 'index.html'))

for (const file of readdirSync(EDITOR)) {
  // The page's content policy refuses code made from strings.
  if (file.endsWith('.js') && /\bnew Function\b|\beval\(/.test(readFileSync(path.join(EDITOR, file), 'utf8'))) {
    throw new Error(`${file} evaluates strings as code`)
  }
}

const packages = new Set(Object.keys(metafile.inputs).flatMap((file) => /node_modules\/((?:@[^/]+\/)?[^/]+)/.exec(file)?.[1] ?? []))
const notices = [...packages].sort().map((name) => {
  const folder = path.join(HERE, 'node_modules', name)
  const { version, license } = JSON.parse(readFileSync(path.join(folder, 'package.json'), 'utf8'))
  const file = readdirSync(folder).find((entry) => /^licen[cs]e/i.test(entry))
  if (!file || !existsSync(path.join(folder, file))) throw new Error(`${name} has no licence file`)
  return `${name} ${version} (${license})\n\n${readFileSync(path.join(folder, file), 'utf8').trim()}`
})
writeFileSync(path.join(HERE, 'THIRD_PARTY_NOTICES.txt'), `The editor bundles this software.\n\n${notices.join(`\n\n${'-'.repeat(78)}\n\n`)}\n`)

execFileSync(process.execPath, ['--test', 'test/*.test.ts'], { cwd: HERE, stdio: 'inherit' })

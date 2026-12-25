// Moves the catalog between a folder and plugins.socode.dev:
//   node scripts/store.mjs download <dir>   the published plugin entries
//   node scripts/store.mjs upload <dir>     a catalog built by socode-catalog
// STORE_URL is the catalog's address, STORE_TOKEN the upload token.
import { mkdirSync, readFileSync, readdirSync, writeFileSync } from 'node:fs'
import path from 'node:path'

const [command, dir] = process.argv.slice(2)
const url = process.env.STORE_URL?.replace(/\/$/, '')
const token = process.env.STORE_TOKEN
if (!url || !token || !dir || !['download', 'upload'].includes(command)) {
  throw new Error('usage: STORE_URL=… STORE_TOKEN=… store.mjs download|upload <dir>')
}

async function request(name, init = {}) {
  const response = await fetch(`${url}/${name}`, {
    ...init,
    headers: { authorization: `Bearer ${token}` },
    signal: AbortSignal.timeout(60_000)
  })
  if (!response.ok) throw new Error(`${init.method ?? 'GET'} ${name}: ${response.status} ${await response.text()}`)
  return response
}

if (command === 'download') {
  // Listed by the server, not read from the index: a plugin that was
  // unlisted keeps its history. A failure must stop the publish, or the
  // next catalog would forget every release.
  const { files } = await (await request('admin/entries')).json()
  mkdirSync(path.join(dir, 'plugins'), { recursive: true })
  for (const name of files) {
    if (!/^plugins\/[a-z0-9.-]+\.json$/.test(name)) throw new Error(`unexpected file ${name}`)
    writeFileSync(path.join(dir, name), Buffer.from(await (await request(name)).arrayBuffer()))
  }
  console.log(`${files.length} entries`)
} else {
  const files = readdirSync(dir, { recursive: true, withFileTypes: true })
    .filter((entry) => entry.isFile())
    .map((entry) => path.relative(dir, path.join(entry.parentPath, entry.name)))
  // What others point at goes first: packages and images, then roots and
  // entries, then the lists. The community commit goes last: it says that
  // everything before it arrived.
  const order = (name) => (/^(packages|images)\//.test(name) ? 0 : name.startsWith('roots/') ? 1 : name === 'root.json' ? 2 : name.startsWith('plugins/') ? 3 : name === 'community-commit.txt' ? 5 : 4)
  files.sort((a, b) => order(a) - order(b) || a.localeCompare(b))
  for (const name of files) await request(name, { method: 'PUT', body: readFileSync(path.join(dir, name)) })
  console.log(`${files.length} files`)
}

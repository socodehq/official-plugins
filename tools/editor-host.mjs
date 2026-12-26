// Shows a plugin's editor in any browser as SOCode would: the same content policy and document
// bridge, over a file on disk. For development only.
// Usage: node tools/editor-host.mjs <plugin folder> <file> [--port 4870] [--light] [--socode ../socode]
//   POST /dev/outside with a body   another program writes the file
//   GET  /dev/state                 { dirty, saves, edits }
import { readFileSync, writeFileSync } from 'node:fs'
import { createServer } from 'node:http'
import path from 'node:path'

const args = process.argv.slice(2)
const option = (name, missing) => (args.includes(name) ? args.splice(args.indexOf(name), 2)[1] : missing)
const port = Number(option('--port', 4870))
const socode = option('--socode', path.join(import.meta.dirname, '..', '..', 'socode'))
const light = args.includes('--light') && args.splice(args.indexOf('--light'), 1)
const [plugin, file] = args.map((one) => path.resolve(one))
const bridge = readFileSync(path.join(socode, 'crates/socode-gpui/src/plugin_editors/bridge.js'), 'utf8')

const CSP =
  "default-src 'self'; script-src 'self' 'unsafe-inline' 'wasm-unsafe-eval'; style-src 'self' 'unsafe-inline'; img-src 'self' data: blob:; " +
  "font-src 'self' data:; connect-src 'self' data: blob:; worker-src 'self' blob:; frame-src 'none'; object-src 'none'; base-uri 'none'; form-action 'none'"
const colors = light
  ? { background: '#ffffff', foreground: '#1c1c1e', 'muted-foreground': '#7c7c80', border: '#dedee0', primary: '#2f6fed', 'primary-foreground': '#ffffff' }
  : { background: '#141415', foreground: '#ececee', 'muted-foreground': '#8b8b90', border: '#333336', primary: '#5b9dff', 'primary-foreground': '#141415' }
const theme = { dark: !light, tokens: Object.entries(colors).map(([name, value]) => `--socode-${name}:${value};`).join('') }
const TYPES = { '.html': 'text/html', '.js': 'text/javascript', '.css': 'text/css', '.wasm': 'application/wasm' }

let disk = readFileSync(file)
let current = disk
let version = 1
const state = { saves: 0, edits: 0 }
const events = []
let waiting = null
const push = (event) => {
  events.push(event)
  waiting?.()
}
const documentNow = () => ({ version, readOnly: false, content: { kind: 'bytes', base64: current.toString('base64') } })
const flushes = new Map()

const calls = {
  subscribe: documentNow,
  applyEdit({ baseVersion, content }) {
    if (baseVersion !== version) throw { code: 'conflict', message: 'The file changed.' }
    current = Buffer.from(content.base64, 'base64')
    state.edits++
    return null
  },
  flushed({ id }) {
    flushes.get(id)?.()
    return null
  },
  save() {
    const id = Date.now()
    void new Promise((resolve) => {
      flushes.set(id, resolve)
      setTimeout(resolve, 1000)
      push({ type: 'flush', id })
    }).then(() => {
      disk = current
      writeFileSync(file, disk)
      state.saves++
    })
    return null
  }
}

createServer(async (request, response) => {
  const url = new URL(request.url, 'http://localhost')
  const body = async () => {
    const parts = []
    for await (const part of request) parts.push(part)
    return Buffer.concat(parts)
  }
  const send = (status, type, data) => response.writeHead(status, { 'content-type': type, 'content-security-policy': CSP, 'cache-control': 'no-store' }).end(data)
  if (url.pathname === '/__socode/api') {
    const { op, ...rest } = JSON.parse(await body())
    try {
      return send(200, 'application/json', JSON.stringify({ ok: true, value: calls[op](rest) }))
    } catch (error) {
      return send(200, 'application/json', JSON.stringify({ ok: false, error: { code: error.code, message: error.message } }))
    }
  }
  if (url.pathname === '/__socode/events') {
    if (!events.length) await new Promise((resolve) => {
      waiting = resolve
      setTimeout(resolve, 20_000)
      request.on('close', resolve)
    })
    waiting = null
    return send(200, 'application/json', JSON.stringify(events.splice(0)))
  }
  if (url.pathname === '/dev/outside') {
    disk = current = await body()
    version++
    push({ type: 'document', document: documentNow() })
    return send(200, 'text/plain', 'ok')
  }
  if (url.pathname === '/dev/state') return send(200, 'application/json', JSON.stringify({ ...state, dirty: !disk.equals(current) }))
  const name = path.join(plugin, 'editor', url.pathname === '/' ? 'index.html' : path.normalize(url.pathname))
  try {
    let data = readFileSync(name)
    if (name.endsWith('.html')) {
      const boot = `<script>globalThis.__SOCODE_CFG=${JSON.stringify({ session: 'dev', theme, locale: 'en' })}</script><script>${bridge}</script>`
      data = data.toString().replace('<head>', () => `<head>${boot}`)
    }
    send(200, TYPES[path.extname(name)] ?? 'application/octet-stream', data)
  } catch {
    send(404, 'text/plain', 'not found')
  }
}).listen(port, '127.0.0.1', () => console.log(`http://127.0.0.1:${port}/`))

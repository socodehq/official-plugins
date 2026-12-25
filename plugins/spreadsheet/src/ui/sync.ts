// Between the engine and SOCode's document bridge: SOCode owns the file, its unsaved mark and
// saving; this hands it the new bytes after edits and takes in versions written elsewhere.
import type { Remote } from './client.ts'

export interface Value {
  bytes: Uint8Array
}

interface Session {
  value: Value
  readOnly: boolean
  change(value: Value): void
  flush(): Promise<void>
  onReplace(listener: (value: Value) => void): void
}

interface Host {
  document: {
    session(options: {
      decode(content: { kind: string; bytes: ArrayBuffer }): Value
      encode(value: Value): { kind: 'bytes'; bytes: ArrayBufferLike }
      debounceMs: number
    }): Promise<Session>
  }
  on(name: 'editor.flush', listener: () => Promise<void>): void
}

declare global {
  interface Window {
    socode?: Host
  }
}

export class Sync {
  session!: Session
  #engine: Remote
  #dirty = false
  #timer = 0
  #sending: Promise<void> | null = null
  /** How long writing the file took last; a large one is written less often. */
  #cost = 0
  onProblem: (message: string) => void = () => {}

  constructor(engine: Remote) {
    this.#engine = engine
  }

  async open(commit: () => Promise<void>): Promise<Session> {
    const host = window.socode
    if (!host) throw new Error('This page only works inside SOCode.')
    this.session = await host.document.session({
      decode: (content) => ({ bytes: new Uint8Array(content?.kind === 'bytes' ? content.bytes : new ArrayBuffer(0)) }),
      encode: ({ bytes }) => ({ kind: 'bytes', bytes: bytes.byteLength === bytes.buffer.byteLength ? bytes.buffer : bytes.slice().buffer }),
      debounceMs: 0
    })
    host.on('editor.flush', async () => {
      const start = performance.now()
      await commit()
      const late = this.#dirty || this.#sending !== null
      await this.send()
      // SOCode waits a second for the page before it saves.
      if (late && performance.now() - start > 950) this.onProblem('This file is large, and SOCode saved before your last edit was ready. Save once more.')
    })
    return this.session
  }

  changed(): void {
    this.#dirty = true
    clearTimeout(this.#timer)
    this.#timer = window.setTimeout(() => void this.send(), Math.min(Math.max(120, this.#cost * 2), 3000))
  }

  /** Hands over every edit so far. */
  async send(): Promise<void> {
    clearTimeout(this.#timer)
    while (this.#sending) await this.#sending
    if (!this.#dirty) return
    this.#dirty = false
    this.#sending = (async () => {
      const start = performance.now()
      const { bytes, stamp } = await this.#engine.save()
      this.#cost = performance.now() - start
      this.session.change({ bytes })
      await this.session.flush()
      await this.#engine.sent(stamp)
    })()
    try {
      await this.#sending
    } catch (error) {
      this.#dirty = true
      this.onProblem(`Your edits could not be handed to SOCode: ${error instanceof Error ? error.message : error}`)
    } finally {
      this.#sending = null
    }
    if (this.#dirty && !this.#timer) this.changed()
  }
}

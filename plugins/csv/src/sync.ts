// Between the table and SOCode's document bridge: SOCode owns the file, its unsaved mark and saving;
// this hands it the new bytes after edits and takes in versions written elsewhere.
interface Session {
  value: Uint8Array
  readOnly: boolean
  change(value: Uint8Array): void
  flush(): Promise<void>
  onReplace(listener: (value: Uint8Array) => void): void
}

interface Host {
  locale?: string
  document: {
    session(options: {
      decode(content: { kind: string; bytes: ArrayBuffer }): Uint8Array
      encode(value: Uint8Array): { kind: 'bytes'; bytes: ArrayBufferLike }
      debounceMs: number
    }): Promise<Session>
  }
  on(name: 'editor.flush', listener: () => Promise<void> | void): void
}

declare global {
  interface Window {
    socode?: Host
  }
}

export class Sync {
  session!: Session
  onProblem: (message: string) => void = () => {}
  #bytes: () => Uint8Array
  #dirty = false
  #timer = 0
  /** How long writing the file took last; a large one is written less often. */
  #cost = 0

  constructor(bytes: () => Uint8Array) {
    this.#bytes = bytes
  }

  async open(commit: () => void): Promise<Session> {
    const host = window.socode
    if (!host) throw new Error('This page only works inside SOCode.')
    this.session = await host.document.session({
      decode: (content) => new Uint8Array(content?.kind === 'bytes' ? content.bytes : new ArrayBuffer(0)),
      encode: (bytes) => ({ kind: 'bytes', bytes: bytes.byteLength === bytes.buffer.byteLength ? bytes.buffer : bytes.slice().buffer }),
      debounceMs: 0
    })
    host.on('editor.flush', async () => {
      const start = performance.now()
      commit()
      const late = this.#dirty
      await this.send()
      // SOCode waits a second for the page before it saves.
      if (late && performance.now() - start > 950) this.onProblem('This file is large, and SOCode saved before your last edit was ready. Save once more.')
    })
    return this.session
  }

  changed(): void {
    this.#dirty = true
    clearTimeout(this.#timer)
    this.#timer = window.setTimeout(() => void this.send(), Math.min(Math.max(120, this.#cost * 3), 4000))
  }

  /** A version from outside took the place of every edit. */
  settled(): void {
    this.#dirty = false
    clearTimeout(this.#timer)
  }

  /** Hands over every edit so far. */
  async send(): Promise<void> {
    clearTimeout(this.#timer)
    if (!this.#dirty) return
    this.#dirty = false
    const start = performance.now()
    try {
      this.session.change(this.#bytes())
      await this.session.flush()
    } catch (error) {
      this.#dirty = true
      this.onProblem(`Your edits could not be handed to SOCode: ${error instanceof Error ? error.message : error}`)
    }
    this.#cost = performance.now() - start
  }
}

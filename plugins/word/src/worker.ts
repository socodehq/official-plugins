import { unpack } from './package.ts'
import { FileError } from './zip.ts'

const scope = self as unknown as { onmessage: ((event: MessageEvent<Uint8Array>) => void) | null; postMessage(message: unknown, transfer?: Transferable[]): void }

scope.onmessage = ({ data }) => {
  try {
    // Stored parts are views of the whole file, which can be handed over only once.
    const parts = new Map([...unpack(data)].map(([name, bytes]) => [name, bytes.byteLength === bytes.buffer.byteLength ? bytes : bytes.slice()]))
    scope.postMessage({ parts }, [...parts.values()].map((bytes) => bytes.buffer as ArrayBuffer))
  } catch (error) {
    scope.postMessage({ problem: error instanceof FileError ? error.problem : 'corrupt' })
  }
}

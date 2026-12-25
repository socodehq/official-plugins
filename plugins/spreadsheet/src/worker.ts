// Answers the page's calls to the engine, one after another.
import { Engine } from './engine.ts'

const engine = new Engine() as unknown as Record<string, unknown>
const scope = self as unknown as { onmessage: ((event: MessageEvent) => void) | null; postMessage(message: unknown): void }

scope.onmessage = ({ data: { id, method, args } }) => {
  try {
    const member = engine[method]
    const value = typeof member === 'function' ? member.apply(engine, args) : member
    scope.postMessage({ id, value })
  } catch (error) {
    scope.postMessage({ id, error: error instanceof Error ? error.message : String(error) })
  }
}
scope.postMessage({ ready: true })

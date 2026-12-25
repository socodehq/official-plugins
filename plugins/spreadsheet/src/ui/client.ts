import type { Engine } from '../engine.ts'

type Async<T> = { [K in keyof T]: T[K] extends (...args: infer A) => infer R ? (...args: A) => Promise<R> : () => Promise<T[K]> }
export type Remote = Async<Engine>

const proxy = (call: (method: string, args: unknown[]) => Promise<unknown>): Remote =>
  // Without a `then`, or awaiting the proxy itself would call it.
  new Proxy({}, { get: (_, method) => (method === 'then' ? undefined : (...args: unknown[]) => call(String(method), args)) }) as Remote

/** The engine in its worker; in the page itself where a worker cannot start. */
export async function connect(onCrash: () => void): Promise<Remote> {
  const waiting = new Map<number, { resolve(value: unknown): void; reject(error: Error): void }>()
  let next = 0
  const worker = await new Promise<Worker | null>((resolve) => {
    try {
      const worker = new Worker(new URL('./worker.js', import.meta.url), { type: 'module' })
      worker.onerror = () => resolve(null)
      worker.onmessage = () => resolve(worker)
    } catch {
      resolve(null)
    }
  })
  if (!worker) {
    const engine = new (await import('../engine.ts')).Engine() as unknown as Record<string, unknown>
    return proxy(async (method, args) => {
      const member = engine[method]
      return typeof member === 'function' ? member.apply(engine, args) : member
    })
  }
  worker.onmessage = ({ data: { id, value, error } }) => {
    const call = waiting.get(id)
    waiting.delete(id)
    if (error === undefined) call?.resolve(value)
    else call?.reject(new Error(error))
  }
  worker.onerror = () => {
    for (const call of waiting.values()) call.reject(new Error('The spreadsheet engine stopped.'))
    waiting.clear()
    onCrash()
  }
  return proxy((method, args) =>
    new Promise((resolve, reject) => {
      waiting.set(++next, { resolve, reject })
      worker.postMessage({ id: next, method, args })
    })
  )
}

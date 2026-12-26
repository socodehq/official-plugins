// Where each document was left, for the last ones opened.
const KEY = 'places'
const MOST = 100

export interface Place {
  page: number
  /** Where the page's top left corner was, in the page's own units. */
  left: number
  top: number
  scale: string
  rotation: number
}

type Store = Pick<Storage, 'getItem' | 'setItem'>

function all(store: Store): [string, Place][] {
  try {
    const list = JSON.parse(store.getItem(KEY) ?? '[]')
    return Array.isArray(list) ? list : []
  } catch {
    return []
  }
}

export const recall = (store: Store, id: string): Place | undefined => all(store).find(([key]) => key === id)?.[1]

export function remember(store: Store, id: string, place: Place): void {
  const rest = all(store).filter(([key]) => key !== id)
  try {
    store.setItem(KEY, JSON.stringify([[id, place], ...rest].slice(0, MOST)))
  } catch {
    // Without storage the next visit begins on the first page.
  }
}

/** The page meant by what was typed: a printed label first ("iv"), else a number, kept in bounds. */
export function pageFor(typed: string, labels: string[] | null, count: number): number | null {
  const text = typed.trim()
  const label = labels?.findIndex((one) => one.toLowerCase() === text.toLowerCase()) ?? -1
  if (text && label >= 0) return label + 1
  if (!/^\d+$/.test(text)) return null
  return Math.min(Math.max(Number(text), 1), count)
}

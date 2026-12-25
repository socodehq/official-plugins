/** Rows or columns along one direction: where each begins, and which one is at a place. */
export class Axis {
  base: number
  count: number
  #keys: number[]
  #sizes: number[]
  /** How far everything after the n-th own size is pushed, compared with all being `base`. */
  #pushed: number[]

  constructor(base: number, own: [number, number][], count: number) {
    this.base = base
    this.count = count
    this.#keys = own.map(([key]) => key)
    this.#sizes = own.map(([, size]) => size)
    this.#pushed = []
    let pushed = 0
    for (const size of this.#sizes) this.#pushed.push((pushed += size - base))
  }

  /** How many own sizes are before `i`. */
  #before(i: number): number {
    let low = 0
    let high = this.#keys.length
    while (low < high) {
      const middle = (low + high) >> 1
      if (this.#keys[middle] < i) low = middle + 1
      else high = middle
    }
    return low
  }

  size(i: number): number {
    const at = this.#before(i)
    return this.#keys[at] === i ? this.#sizes[at] : this.base
  }

  start(i: number): number {
    const at = this.#before(i)
    return i * this.base + (at ? this.#pushed[at - 1] : 0)
  }

  get total(): number {
    return this.start(this.count)
  }

  /** The one that covers `place`, never a hidden one if another does. */
  at(place: number): number {
    let low = 0
    let high = this.count - 1
    while (low < high) {
      const middle = (low + high + 1) >> 1
      if (this.start(middle) <= place) low = middle
      else high = middle - 1
    }
    while (low > 0 && this.size(low) === 0) low--
    return low
  }

  /** The next shown one from `i` in a direction, or `i` when there is none. */
  step(i: number, by: number): number {
    let next = i + by
    while (next >= 0 && next < this.count && this.size(next) === 0) next += by
    return next >= 0 && next < this.count ? next : i
  }
}

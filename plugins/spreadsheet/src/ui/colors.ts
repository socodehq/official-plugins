type Rgb = [number, number, number]

export function rgb(color: string): Rgb {
  const hex = color.trim().replace('#', '')
  const full = hex.length === 3 ? [...hex].map((c) => c + c).join('') : hex
  return [0, 2, 4].map((i) => parseInt(full.slice(i, i + 2), 16) || 0) as Rgb
}

const light = (color: Rgb): number => {
  const [r, g, b] = color.map((x) => (x / 255 <= 0.04045 ? x / 255 / 12.92 : ((x / 255 + 0.055) / 1.055) ** 2.4))
  return 0.2126 * r + 0.7152 * g + 0.0722 * b
}

const contrast = (a: Rgb, b: Rgb): number => {
  const [x, y] = [light(a), light(b)].sort((p, q) => q - p)
  return (x + 0.05) / (y + 0.05)
}

export const isDark = (color: string): boolean => light(rgb(color)) < 0.18

const known = new Map<string, string>()

/** A colour chosen for white paper, moved towards `ink` until it can be read on `ground`. */
export function readable(color: string, ground: string, ink: string): string {
  const key = `${color}${ground}${ink}`
  let result = known.get(key)
  if (result) return result
  const [from, to, under] = [rgb(color), rgb(ink), rgb(ground)]
  let mixed = from
  for (let part = 0; part <= 1 && contrast(mixed, under) < 4; part += 0.1) {
    mixed = from.map((x, i) => Math.round(x + (to[i] - x) * part)) as Rgb
  }
  result = `rgb(${mixed.join()})`
  if (known.size > 5000) known.clear()
  known.set(key, result)
  return result
}

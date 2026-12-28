// Pure color helpers for the palette tool.

export type Rgba = {
  r: number
  g: number
  b: number
  a: number
}

// Parse an `rgb(...)` / `rgba(...)` string. Tolerates comma- and space/slash-
// separated forms ("28, 29, 31" and "28 29 31 / 0.5").
export function parseRgbFunc(str: string): Rgba | null {
  const m = /rgba?\(([^)]+)\)/i.exec(str)

  if (!m) return null
  const parts = m[1]
    .split(/[\s,/]+/)
    .map((p) => p.trim())
    .filter(Boolean)

  if (parts.length < 3) return null
  const r = parseFloat(parts[0])
  const g = parseFloat(parts[1])
  const b = parseFloat(parts[2])
  const a = parts[3] !== undefined ? parseFloat(parts[3]) : 1

  if ([r, g, b].some((n) => Number.isNaN(n))) return null

  return { r, g, b, a: Number.isNaN(a) ? 1 : a }
}

export function hexToTriple(hex: string): string | null {
  const m = hex.trim().replace(/^#/, '')

  if (!/^[0-9a-fA-F]{3}$/.test(m) && !/^[0-9a-fA-F]{6}$/.test(m)) return null
  const full =
    m.length === 3
      ? m
          .split('')
          .map((c) => c + c)
          .join('')
      : m
  const r = parseInt(full.slice(0, 2), 16)
  const g = parseInt(full.slice(2, 4), 16)
  const b = parseInt(full.slice(4, 6), 16)

  return `${String(r)}, ${String(g)}, ${String(b)}`
}

// "25, 24, 27" → "#19181B". Returns null for non-triple values.
export function tripleToHex(triple: string): string | null {
  const m = /^\s*(\d+)\s*,\s*(\d+)\s*,\s*(\d+)\s*$/.exec(triple)

  if (!m) return null
  const byte = (n: string) =>
    Math.max(0, Math.min(255, parseInt(n, 10)))
      .toString(16)
      .padStart(2, '0')

  return `#${byte(m[1])}${byte(m[2])}${byte(m[3])}`
}

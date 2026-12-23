/** The apps' dark card (`surface.panel`), their white one, and how little contrast still counts as unseen. */
const SURFACE = { dark: 0.0144, light: 1 }
const UNSEEN_BELOW = 1.6

const PAINT = /(?:fill|stroke|stop-color|[\s"';]color)\s*(?:=\s*["']|:)\s*([^"';}]+)/giu
const SHAPE = /<(?:path|circle|rect|ellipse|polygon|polyline|line|text|use)\b[^<>]*>/giu
const NOT_A_COLOUR = /^(?:none|transparent|inherit|currentcolor|url\()/iu

/** The theme a logo disappears on, so the apps put the opposite colour behind it there. */
export type LogoTone = keyof typeof SURFACE

function channels(paint: string): number[] | null {
  if (paint === 'black') return [0, 0, 0]
  if (paint === 'white') return [255, 255, 255]
  const hex = /^#([0-9a-f]{3}|[0-9a-f]{6})$/u.exec(paint)?.[1]

  if (hex) {
    const size = hex.length / 3

    return [0, 1, 2].map((at) =>
      parseInt(hex.slice(at * size, (at + 1) * size).repeat(3 - size), 16),
    )
  }
  const parts = /^rgba?\(([^)]{1,80})\)$/u
    .exec(paint)?.[1]
    ?.split(/[\s,/]+/u)
    .filter(Boolean)

  return parts && parts.length >= 3
    ? parts.slice(0, 3).map((part) => parseFloat(part) * (part.endsWith('%') ? 2.55 : 1))
    : null
}

function unseen(paint: string, on: LogoTone): boolean {
  const rgb = channels(paint)

  if (!rgb) return false
  const [r, g, b] = rgb.map((value) => {
    const part = value / 255

    return part <= 0.03928 ? part / 12.92 : ((part + 0.055) / 1.055) ** 2.4
  }) as [number, number, number]

  const [low, high] = [0.2126 * r + 0.7152 * g + 0.0722 * b, SURFACE[on]].sort((a, z) => a - z)

  return (high! + 0.05) / (low! + 0.05) < UNSEEN_BELOW
}

/**
 * The theme a logo disappears on: a vector whose every colour is about as dark, or about as light, as
 * that theme's card. A shape that names no colour is drawn black, so a light logo names one in each.
 * One with any other colour, a picture inside, or its own dark version has no tone.
 */
export function logoTone(contentType: string, data: Uint8Array): LogoTone | null {
  if (contentType !== 'image/svg+xml') return null
  const svg = new TextDecoder().decode(data)

  if (!/<svg\b/iu.test(svg) || /<(?:image|foreignObject)\b|prefers-color-scheme/iu.test(svg)) {
    return null
  }
  const drawn = svg
    .split(/<\/(?:clipPath|mask)>/iu)
    .map((part) => part.split(/<(?:clipPath|mask)\b/iu, 1)[0])
    .join('')
  const paints = [...drawn.matchAll(PAINT)]
    .map(([, paint]) =>
      paint!
        .replace(/!important/iu, '')
        .trim()
        .toLowerCase(),
    )
    .filter((paint) => !NOT_A_COLOUR.test(paint))

  if (paints.every((paint) => unseen(paint, 'dark'))) return 'dark'
  const named = (drawn.match(SHAPE) ?? []).every((shape) =>
    /\s(?:fill|stroke|class|style)\s*=/iu.test(shape),
  )

  return named && !/currentcolor/iu.test(drawn) && paints.every((paint) => unseen(paint, 'light'))
    ? 'light'
    : null
}

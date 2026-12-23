/** The apps' dark card (`surface.panel`) and how little contrast on it still counts as unseen. */
const DARK_SURFACE = 0.0144
const UNSEEN_BELOW = 1.6

const PAINT = /(?:fill|stroke|stop-color|[\s"';]color)\s*(?:=\s*["']|:)\s*([^"';}]+)/giu
const NOT_A_COLOUR = /^(?:none|transparent|inherit|currentcolor|url\()/iu

function channels(paint: string): number[] | null {
  if (paint === 'black') return [0, 0, 0]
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

function unseen(paint: string): boolean {
  const rgb = channels(paint)

  if (!rgb) return false
  const [r, g, b] = rgb.map((value) => {
    const part = value / 255

    return part <= 0.03928 ? part / 12.92 : ((part + 0.055) / 1.055) ** 2.4
  }) as [number, number, number]

  return (0.2126 * r + 0.7152 * g + 0.0722 * b + 0.05) / (DARK_SURFACE + 0.05) < UNSEEN_BELOW
}

/**
 * Whether a logo disappears on the apps' dark theme: a vector whose every colour is about as dark
 * as the card. One with any lighter colour, a picture inside, or its own dark version is not.
 */
export function isDarkLogo(contentType: string, data: Uint8Array): boolean {
  if (contentType !== 'image/svg+xml') return false
  const svg = new TextDecoder().decode(data)

  if (!/<svg\b/iu.test(svg) || /<(?:image|foreignObject)\b|prefers-color-scheme/iu.test(svg)) {
    return false
  }
  const drawn = svg
    .split(/<\/(?:clipPath|mask)>/iu)
    .map((part) => part.split(/<(?:clipPath|mask)\b/iu, 1)[0])
    .join('')

  return [...drawn.matchAll(PAINT)]
    .map(([, paint]) =>
      paint!
        .replace(/!important/iu, '')
        .trim()
        .toLowerCase(),
    )
    .filter((paint) => !NOT_A_COLOUR.test(paint))
    .every(unseen)
}

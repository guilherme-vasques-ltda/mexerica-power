import type { HtmlParser } from '../../components/agent/artifacts/resourceHints.ts'

/** The longest side of a drawing that says its shape but not its size. */
const UNSIZED = 512
const PIXELS = /^\s*(\d+(?:\.\d+)?)(?:px)?\s*$/i

const parseInert: HtmlParser = (html) => new DOMParser().parseFromString(html, 'text/html')

/** The size an SVG asks for, read from its text: the page it is drawn in cannot be asked. */
export function svgSize(svg: string, parse: HtmlParser = parseInert) {
  const root = parse(svg).querySelector('svg')
  const [width, height] = ['width', 'height'].map((name) =>
    Number(PIXELS.exec(root?.getAttribute(name) ?? '')?.[1] ?? 0),
  )

  if (width > 0 && height > 0) return { width, height }
  const [, , across = 0, down = 0] = (root?.getAttribute('viewBox') ?? '')
    .trim()
    .split(/[\s,]+/)
    .map(Number)

  if (!(across > 0 && down > 0)) return { width: UNSIZED, height: UNSIZED }
  if (width > 0) return { width, height: (width * down) / across }
  if (height > 0) return { width: (height * across) / down, height }
  const scale = UNSIZED / Math.max(across, down)

  return { width: across * scale, height: down * scale }
}

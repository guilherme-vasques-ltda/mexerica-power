import type { HtmlParser } from '../../components/agent/artifacts/resourceHints.ts'

/** The longest side of a drawing that says its shape but not its size. */
const UNSIZED = 512
/** The longest side the viewer zooms from: far past it, a zoomed box holds the app. */
const LARGEST = 10_000
/** Where the first tag ends in any real drawing. A whole file can be made to take long to read. */
const TAG = 10_000
const PIXELS = /^\s*(\d+(?:\.\d+)?)(?:px)?\s*$/i

const parseInert: HtmlParser = (html) => new DOMParser().parseFromString(html, 'text/html')

function askedSize(svg: string, parse: HtmlParser) {
  const start = Math.max(0, svg.search(/<svg[\s>]/i))
  const root = parse(svg.slice(start, start + TAG)).querySelector('svg')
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

/** The size an SVG asks for, read from its text: the page it is drawn in cannot be asked. */
export function svgSize(svg: string, parse: HtmlParser = parseInert) {
  const { width, height } = askedSize(svg, parse)

  if (!Number.isFinite(width + height)) return { width: UNSIZED, height: UNSIZED }
  const scale = Math.min(1, LARGEST / Math.max(width, height))

  return { width: Math.max(1, width * scale), height: Math.max(1, height * scale) }
}

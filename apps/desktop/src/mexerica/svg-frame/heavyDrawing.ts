import type { HtmlParser } from '../../components/agent/artifacts/resourceHints.ts'

/** Past this many elements a drawing is left as code. */
const HEAVY = 50_000
// With fewer, a drawing cannot repeat its parts enough to matter.
const FEW = 20
// Longer than this, reading a drawing could hold the app; the frame it is drawn in has its own end.
const LONG = 100_000
const REFERENCES = /href|url\(/gi
const INNER = /^\s*data:image\/svg/i
const SVG = 'http://www.w3.org/2000/svg'

const parseInert: HtmlParser = (html) => new DOMParser().parseFromString(html, 'text/html')

/** Only a drawing repeats its parts: a page's own links, or a link in a drawing, only lead there. */
function referencesOf(element: Element): string[] {
  const ids: string[] = []

  if (element.namespaceURI !== SVG || element.localName === 'a') return ids

  for (const { name, value } of element.attributes) {
    if (/^(?:xlink:)?href$/i.test(name) && value.trim().startsWith('#'))
      ids.push(value.trim().slice(1))
    for (const [, id] of value.matchAll(/url\(\s*["']?#([^"')\s]+)/gi)) ids.push(id)
  }

  return ids
}

/** Whether the parts a drawing repeats would add up to more than a page can draw in good time. */
export function isHeavyDrawing(source: string, parse: HtmlParser = parseInert): boolean {
  if (source.length > LONG || (source.match(REFERENCES)?.length ?? 0) < FEW) return false
  const doc = parse(source)
  const drawn = [...doc.querySelectorAll('svg *')]
  const isInner = (element: Element) =>
    INNER.test(element.getAttribute('href') ?? element.getAttribute('xlink:href') ?? '')
  const references = drawn.reduce((sum, element) => sum + referencesOf(element).length, 0)

  if (references < FEW) return false
  // A drawing inside another as a picture would have to be read apart.
  if (drawn.some(isInner)) return true
  const byId = new Map([...doc.querySelectorAll('[id]')].map((element) => [element.id, element]))
  const known = new Map<Element, number>()
  const weigh = (element: Element): number => {
    const before = known.get(element)

    if (before !== undefined) return before
    // A part that repeats itself is not drawn.
    known.set(element, 0)
    let weight = 1

    for (const child of element.children) weight += weigh(child)
    for (const id of referencesOf(element)) {
      const part = byId.get(id)

      if (part) weight += weigh(part)
    }
    weight = Math.min(weight, HEAVY + 1)
    known.set(element, weight)

    return weight
  }

  try {
    return weigh(doc.documentElement) > HEAVY
  } catch {
    // Parts inside parts, deeper than can be followed.
    return true
  }
}

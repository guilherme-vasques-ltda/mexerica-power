import { stripDeclarativeShadowRoots } from '../../components/agent/artifacts/artifactSandbox.ts'
import { serializeDocument } from '../../components/agent/artifacts/resourceHints.ts'

import type { HtmlParser } from '../../components/agent/artifacts/resourceHints.ts'

/** Longest page drawn; a longer one stays as code. */
export const PAGE_MAX = 300_000

const REMOVED = 'script,link,base,meta,iframe,frame,frameset,object,embed,portal,fencedframe,applet'
// Where an element could lead when it is clicked, or tell someone that it was.
const LEADS = ['href', 'xlink:href', 'ping', 'target', 'action', 'formaction', 'download']
const LINKS = 'a,area,form,button,input,animate,set,animateMotion,animateTransform'

const parseInert: HtmlParser = (html) => new DOMParser().parseFromString(html, 'text/html')

const CENTERED =
  '<style>html,body{height:100%;margin:0}body{display:grid;grid-template:minmax(0,1fr)/minmax(0,1fr);place-items:center;padding:12px;box-sizing:border-box}body>svg{max-width:100%;max-height:100%}</style>'

const DECLARATION = /\s+|<\?xml[^>]*>|<!--[^]*?-->|<!doctype[^>[]*>/iy

/** The SVG when it is all the source has, past its opening declarations. */
export function drawingIn(source: string): string | undefined {
  const at = source.search(/<svg\b/i)

  if (at < 0) return
  const before = source.slice(0, at)

  // One after the other: looking for each one's end from everywhere would freeze the window.
  DECLARATION.lastIndex = 0
  while (DECLARATION.lastIndex < at) if (!DECLARATION.test(before)) return

  return source.slice(at)
}

const NOTICE_STYLE =
  'display:inline-block;padding:6px 10px;border:1px dashed #b8bec6;border-radius:8px;color:#5f6870;background:#fff;font:13px/1.4 system-ui,sans-serif'

const isInside = (address: string | null) => /^\s*data:image\//i.test(address ?? '')
// Too small to be seen: it is there to count who opens the page.
const isDot = (image: Element) =>
  ['width', 'height'].some((name) => Number(image.getAttribute(name) ?? 100) <= 2)

/** A picture that is not in the page itself never loads, so a short notice takes its place. */
function noteMissingImages(doc: Document, notice: string): void {
  const note = () => {
    const element = doc.createElement('span')

    element.setAttribute('style', NOTICE_STYLE)
    element.textContent = notice

    return element
  }

  for (const source of doc.querySelectorAll('picture > source')) source.remove()
  for (const image of doc.querySelectorAll('img, input[type="image"]')) {
    image.removeAttribute('srcset')
    if (isInside(image.getAttribute('src'))) continue
    if (isDot(image)) image.remove()
    else image.replaceWith(note())
  }
  const drawings = new Set<Element>()

  for (const image of doc.querySelectorAll('svg image')) {
    if (isInside(image.getAttribute('href') ?? image.getAttribute('xlink:href'))) continue
    let drawing = image.closest('svg')

    while (drawing?.parentElement?.closest('svg')) drawing = drawing.parentElement.closest('svg')
    if (drawing && !isDot(image)) drawings.add(drawing)
    image.remove()
  }
  for (const drawing of drawings) drawing.after(note())
}

/**
 * The page with nothing that runs, loads or leads away. The frame it is drawn in (FilePreviewFrame)
 * already refuses all of that; here a link also stops being one.
 */
export function inertPage(source: string, notice: string, parse: HtmlParser = parseInert): string {
  const drawing = drawingIn(source)
  const doc = parse(
    stripDeclarativeShadowRoots(drawing === undefined ? source : CENTERED + drawing),
  )

  for (const element of doc.querySelectorAll(REMOVED)) element.remove()
  for (const element of doc.querySelectorAll(LINKS)) {
    for (const name of LEADS) element.removeAttribute(name)
    // An animation could write an address back.
    if (/href$/i.test(element.getAttribute('attributeName') ?? '')) element.remove()
  }

  noteMissingImages(doc, notice)

  return serializeDocument(doc)
}

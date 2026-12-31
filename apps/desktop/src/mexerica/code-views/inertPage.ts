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
  '<style>html,body{height:100%;margin:0}body{display:grid;place-items:center;padding:12px;box-sizing:border-box}body>svg{max-width:100%;max-height:100%}</style>'

/** The SVG when it is all the source has, past its opening declarations. */
export function drawingIn(source: string): string | undefined {
  const at = source.search(/<svg\b/i)

  if (at < 0) return
  const before = source.slice(0, at).replace(/<\?xml[^>]*>|<!--[^]*?-->|<!doctype[^>[]*>/gi, '')

  return before.trim() ? undefined : source.slice(at)
}

/**
 * The page with nothing that runs, loads or leads away. The frame it is drawn in (FilePreviewFrame)
 * already refuses all of that; here a link also stops being one.
 */
export function inertPage(source: string, parse: HtmlParser = parseInert): string {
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

  return serializeDocument(doc)
}

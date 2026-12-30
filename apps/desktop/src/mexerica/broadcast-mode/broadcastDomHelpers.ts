// DOM helpers for Desktop Broadcast Mode (MEP-1203).

import { hasBroadcastMatch } from './broadcastPatterns.ts'

import type { BroadcastRange } from './broadcastPatterns.ts'

export const HIGHLIGHT_NAME = 'broadcast'
export const STYLE_ATTR = 'data-broadcast-style'
export const MODE_ATTR = 'data-broadcast-mode'
export const MASK_ATTR = 'data-broadcast-mask'
export const PENDING_ATTR = 'data-broadcast-pending'
export const HIGHLIGHT_ATTR = 'data-broadcast-highlight'
export const BLOCK_SELECTOR =
  'p, .line, [data-line], li, td, th, h1, h2, h3, h4, h5, h6, blockquote, pre, code'

const SVG_NAMESPACE = 'http://www.w3.org/2000/svg'
const SKIP_TAG_NAMES = new Set(['SCRIPT', 'STYLE', 'NOSCRIPT', 'TEMPLATE', 'SVG'])
const INLINE_TEXT_TAGS = new Set([
  'A',
  'ABBR',
  'B',
  'BDI',
  'BDO',
  'BR',
  'CITE',
  'DEL',
  'EM',
  'I',
  'INS',
  'KBD',
  'MARK',
  'Q',
  'S',
  'SAMP',
  'SMALL',
  'SPAN',
  'STRONG',
  'SUB',
  'SUP',
  'TIME',
  'tspan',
  'U',
  'VAR',
  'WBR',
])

export type Segment = { node: Text; start: number; end: number }
export type HighlightRegistryLike = {
  set(name: string, highlight: unknown): void
  delete(name: string): boolean
}
type HighlightCtor = new () => { priority: number; add(range: AbstractRange): unknown }
type StaticRangeCtor = new (init: StaticRangeInit) => AbstractRange

export function getHighlightRegistry(doc: Document): HighlightRegistryLike | null {
  const win = doc.defaultView as (Window & { CSS?: { highlights?: HighlightRegistryLike } }) | null
  const registry =
    win?.CSS?.highlights ??
    (globalThis as { CSS?: { highlights?: HighlightRegistryLike } }).CSS?.highlights

  return registry && typeof registry.set === 'function' && typeof registry.delete === 'function'
    ? registry
    : null
}

export function getHighlightCtor(doc: Document): HighlightCtor | null {
  const win = doc.defaultView as (Window & { Highlight?: HighlightCtor }) | null

  return win?.Highlight ?? (globalThis as { Highlight?: HighlightCtor }).Highlight ?? null
}

function makeRange(
  doc: Document,
  startContainer: Text,
  startOffset: number,
  endContainer: Text,
  endOffset: number,
): AbstractRange | null {
  const win = doc.defaultView as (Window & { StaticRange?: StaticRangeCtor }) | null
  const Ctor = win?.StaticRange ?? (globalThis as { StaticRange?: StaticRangeCtor }).StaticRange

  if (Ctor) {
    try {
      return new Ctor({ startContainer, startOffset, endContainer, endOffset })
    } catch {
      // Fall through to live Range fallback.
    }
  }
  try {
    const range = doc.createRange()

    range.setStart(startContainer, startOffset)
    range.setEnd(endContainer, endOffset)

    return range
  } catch {
    return null
  }
}

export function isSkippedElement(el: Element): boolean {
  return SKIP_TAG_NAMES.has(el.tagName) || el.hasAttribute(STYLE_ATTR)
}

export function isFormField(node: Node): node is HTMLInputElement | HTMLTextAreaElement {
  return (
    node.nodeType === 1 &&
    ((node as Element).tagName === 'INPUT' || (node as Element).tagName === 'TEXTAREA')
  )
}

export function maskFieldIfSensitive(
  field: HTMLInputElement | HTMLTextAreaElement,
  customTerms: RegExp | null,
) {
  if (field.tagName === 'INPUT') {
    const type = (field as HTMLInputElement).type?.toLowerCase() ?? 'text'

    if (type === 'password' || type === 'hidden' || type === 'checkbox' || type === 'radio') return
  }
  if (hasBroadcastMatch(field.value || field.placeholder, customTerms))
    field.setAttribute(MASK_ATTR, '')
  else field.removeAttribute(MASK_ATTR)
}

export function isInlineTextNode(node: Node): boolean {
  return (
    node.nodeType === 3 || (node.nodeType === 1 && INLINE_TEXT_TAGS.has((node as Element).tagName))
  )
}

/** Group styled spans within one label without joining independent rows or controls. */
export function inlineTextContainer(element: Element, root: Element): Element {
  let block = element
  let parent = block.parentElement

  while (isInlineTextNode(block) && parent && parent !== root && !isSkippedElement(parent)) {
    block = parent
    parent = block.parentElement
  }

  return block
}

/** The text of a block and where each of its nodes starts. A <br> counts as a line break. */
export function collectBlockText(
  container: Element,
  joinInline: boolean,
): { segments: Segment[]; joined: string } {
  const segments: Segment[] = []
  let joined = ''
  const richText = container.matches(BLOCK_SELECTOR)

  // Rich text can nest formatting freely. In other blocks consider only the label's inline text.
  const walk = (current: Node) => {
    for (let child = current.firstChild; child; child = child.nextSibling) {
      if (child.nodeType === 3) {
        const node = child as Text
        const start = joined.length

        if (!node.data) continue
        joined += node.data
        segments.push({ node, start, end: joined.length })
      } else if (joinInline && child.nodeName === 'BR') {
        joined += '\n'
      } else if (child.nodeType === 1) {
        const el = child as Element

        if (
          (richText || (joinInline && isInlineTextNode(el))) &&
          !isSkippedElement(el) &&
          !el.matches(BLOCK_SELECTOR)
        ) {
          walk(el)
        }
      }
    }
  }

  walk(container)

  return { segments, joined }
}

/** Maps `matches`, sorted by start, onto the text nodes they cover. */
export function mapRangesToDom(
  doc: Document,
  segments: Segment[],
  matches: BroadcastRange[],
  rangesOut: AbstractRange[],
  fallbackMaskElements: Set<Element>,
  useHighlights: boolean,
) {
  let first = 0

  for (const match of matches) {
    while (first < segments.length && segments[first].end <= match.start) first += 1
    if (first === segments.length) return
    let last = first

    while (last + 1 < segments.length && segments[last + 1].start < match.end) last += 1
    const startSeg = segments[first]
    const endSeg = segments[last]

    if (useHighlights) {
      const range = makeRange(
        doc,
        startSeg.node,
        Math.max(match.start - startSeg.start, 0),
        endSeg.node,
        Math.min(match.end, endSeg.end) - endSeg.start,
      )

      if (range) rangesOut.push(range)
    }
    for (let i = first; i <= last; i += 1) {
      const parent = segments[i].node.parentElement

      // A highlight does not paint over the text of an SVG drawing.
      if (parent && (!useHighlights || parent.namespaceURI === SVG_NAMESPACE))
        fallbackMaskElements.add(parent)
    }
  }
}

export function injectStyles(doc: Document, cssText: string): () => void {
  const win = doc.defaultView as (Window & { CSSStyleSheet?: new () => CSSStyleSheet }) | null
  const SheetCtor = win?.CSSStyleSheet

  if (SheetCtor && Array.isArray(doc.adoptedStyleSheets)) {
    try {
      const sheet = new SheetCtor()

      sheet.replaceSync(cssText)
      doc.adoptedStyleSheets = [...doc.adoptedStyleSheets, sheet]

      return () => {
        try {
          doc.adoptedStyleSheets = doc.adoptedStyleSheets.filter((s) => s !== sheet)
        } catch {
          // Ignore teardown errors on detached documents.
        }
      }
    } catch {
      // Fall back to <style> tag below.
    }
  }
  const style = doc.createElement('style')

  style.setAttribute(STYLE_ATTR, '')
  style.textContent = cssText
  ;(doc.head ?? doc.documentElement).appendChild(style)

  return () => style.remove()
}

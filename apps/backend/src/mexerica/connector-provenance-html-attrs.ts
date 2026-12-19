// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
// Low-level HTML5 tag/attribute, comment, special-markup, and implicit-close helpers (MEP-900).
import {
  asciiLower,
  hasHiddenStyleValue,
  hasOutOfBoxStyleValue,
  isUnsafeExternalStyleLink,
} from './connector-provenance-css'

export const isAsciiAlpha = (ch: string) => (ch >= 'a' && ch <= 'z') || (ch >= 'A' && ch <= 'Z')
export const isTagNameChar = (ch: string) =>
  isAsciiAlpha(ch) || (ch >= '0' && ch <= '9') || ch === '-'
export const isSpace = (ch: string) =>
  ch === ' ' || ch === '\t' || ch === '\n' || ch === '\r' || ch === '\f'
export const isTagBoundary = (ch: string) => ch === '>' || ch === '/' || isSpace(ch)

export const HEAD_CONTENT_TAGS = new Set(
  'html base basefont bgsound link meta noframes script style template title'.split(' '),
)
export const P_CLOSING_TAGS = new Set(
  'address article aside blockquote details dialog dd div dl dt fieldset figcaption figure footer form h1 h2 h3 h4 h5 h6 header hgroup hr li main menu nav ol p pre search section table ul'.split(
    ' ',
  ),
)
const IMPLICIT_SIBLING_CLOSERS: Readonly<Record<string, ReadonlySet<string>>> = {
  li: new Set(['li']),
  dt: new Set(['dt', 'dd']),
  dd: new Set(['dt', 'dd']),
  option: new Set(['option']),
  optgroup: new Set(['option', 'optgroup']),
  td: new Set(['td', 'th']),
  th: new Set(['td', 'th']),
  tr: new Set(['td', 'th', 'tr']),
  thead: new Set(['td', 'th', 'tr', 'thead', 'tbody', 'tfoot']),
  tbody: new Set(['td', 'th', 'tr', 'thead', 'tbody', 'tfoot']),
  tfoot: new Set(['td', 'th', 'tr', 'thead', 'tbody', 'tfoot']),
  rp: new Set(['rp', 'rt']),
  rt: new Set(['rp', 'rt']),
}

/** Applies WHATWG HTML5 §13.1.2 optional end-tag implicit closing to an open-element stack. */
export function applyHtml5ImplicitClose(stack: { tag: string }[], incomingTag: string): void {
  if (stack.at(-1)?.tag === 'head' && !HEAD_CONTENT_TAGS.has(incomingTag)) stack.pop()
  if (P_CLOSING_TAGS.has(incomingTag) && stack.at(-1)?.tag === 'p') stack.pop()
  const closable = IMPLICIT_SIBLING_CLOSERS[incomingTag]

  if (!closable) return
  while (closable.has(stack.at(-1)?.tag ?? '')) stack.pop()
}

export type ParsedHtmlTag = {
  isClose: boolean
  isSelfClosing: boolean
  name: string
  hasHiddenAttr: boolean
  hasUnsafeLinkStyle: boolean
  nextIndex: number
  unclosed: boolean
}

/** WHATWG HTML5 comment state: handles abrupt `<!-->` / `<!--->`, normal `-->`, and `--!>`. */
export function skipHtmlComment(html: string, start: number): number {
  const afterOpen = start + 4

  if (html[afterOpen] === '>') return afterOpen + 1
  if (html.startsWith('->', afterOpen)) return afterOpen + 2
  let i = afterOpen

  while (i < html.length) {
    if (html.startsWith('-->', i)) return i + 3
    if (html.startsWith('--!>', i)) return i + 4
    i += 1
  }

  return -1
}

/**
 * WHATWG HTML5 §13.2.5.41: `<![CDATA[...]]>` is a CDATA section only inside foreign content
 * (`<svg>` / `<math>`); in the HTML namespace it enters bogus comment state, ending at the first `>`.
 */
export function skipSpecialHtmlMarkup(html: string, start: number, inForeign: boolean): number {
  if (inForeign && html.startsWith('<![CDATA[', start)) {
    const close = html.indexOf(']]>', start + 9)

    return close < 0 ? -1 : close + 3
  }
  const closeIdx = html.indexOf('>', start + 2)

  return closeIdx < 0 ? -1 : closeIdx + 1
}

function readAttrValue(
  html: string,
  start: number,
): { value: string; next: number; unclosed: boolean } {
  let i = start

  while (i < html.length && isSpace(html[i] ?? '')) i += 1
  const quote = html[i] ?? ''

  if (quote === '"' || quote === "'") {
    const end = html.indexOf(quote, i + 1)

    if (end < 0) return { value: html.slice(i + 1), next: html.length, unclosed: true }

    return { value: html.slice(i + 1, end), next: end + 1, unclosed: false }
  }
  const begin = i

  while (i < html.length && !isSpace(html[i] ?? '') && html[i] !== '>') i += 1

  return { value: html.slice(begin, i), next: i, unclosed: false }
}

function readAttrName(html: string, start: number): { name: string; next: number } {
  let i = start

  while (i < html.length && !isTagBoundary(html[i] ?? '') && html[i] !== '=') i += 1

  return { name: asciiLower(html.slice(start, i)), next: i }
}

function isHidingAttr(name: string, value: string): boolean {
  return name === 'hidden' || name === 'inert' || (name === 'style' && hasHiddenStyleValue(value))
}

type LinkAttrBag = { rel: string; as: string; type: string }

function recordLinkAttr(bag: LinkAttrBag, name: string, value: string): void {
  if (name === 'rel') bag.rel = bag.rel ? `${bag.rel} ${value}` : value
  else if (name === 'as') bag.as = value
  else if (name === 'type') bag.type = value
}

type TagAttrState = {
  linkBag: LinkAttrBag
  hasHiddenAttr: boolean
  hasOutOfBoxStyle: boolean
}

function recordTagAttr(state: TagAttrState, name: string, value: string): void {
  recordLinkAttr(state.linkBag, name, value)
  if (isHidingAttr(name, value)) state.hasHiddenAttr = true
  if (name === 'data-mexerica-provenance' || (name === 'style' && hasOutOfBoxStyleValue(value))) {
    state.hasOutOfBoxStyle = true
  }
}

export function isUnsafeGlobalHtmlElement(
  el: {
    hasAttribute: (name: string) => boolean
    getAttribute: (name: string) => string | null
  },
  probe: string,
): boolean {
  if (el.getAttribute('data-mexerica-probe') === probe) return false
  if (el.hasAttribute('data-mexerica-provenance')) return true
  const style = el.getAttribute('style')

  return style !== null && hasOutOfBoxStyleValue(style)
}

export function scanHtmlTagAttributes(
  html: string,
  start: number,
): {
  hasHiddenAttr: boolean
  hasUnsafeLinkStyle: boolean
  hasOutOfBoxStyle: boolean
  isSelfClosing: boolean
  nextIndex: number
  unclosed: boolean
} {
  let i = start
  let lastNonSpace = ''
  const state: TagAttrState = {
    linkBag: { rel: '', as: '', type: '' },
    hasHiddenAttr: false,
    hasOutOfBoxStyle: false,
  }

  while (i < html.length) {
    const ch = html[i] ?? ''

    if (ch === '>') {
      return {
        hasHiddenAttr: state.hasHiddenAttr,
        hasUnsafeLinkStyle: isUnsafeExternalStyleLink(
          state.linkBag.rel,
          state.linkBag.as,
          state.linkBag.type,
        ),
        hasOutOfBoxStyle: state.hasOutOfBoxStyle,
        isSelfClosing: lastNonSpace === '/',
        nextIndex: i + 1,
        unclosed: false,
      }
    }
    if (isSpace(ch) || ch === '/') {
      if (!isSpace(ch)) lastNonSpace = ch
      i += 1
      continue
    }
    lastNonSpace = ''
    const attr = readAttrName(html, i)

    i = attr.next
    while (i < html.length && isSpace(html[i] ?? '')) i += 1
    let attrValue = ''

    if (html[i] === '=') {
      const read = readAttrValue(html, i + 1)

      if (read.unclosed) {
        return {
          hasHiddenAttr: true,
          hasUnsafeLinkStyle: false,
          hasOutOfBoxStyle: false,
          isSelfClosing: false,
          nextIndex: html.length,
          unclosed: true,
        }
      }
      attrValue = read.value
      i = read.next
    }
    recordTagAttr(state, attr.name, attrValue)
  }

  return {
    hasHiddenAttr: true,
    hasUnsafeLinkStyle: false,
    hasOutOfBoxStyle: false,
    isSelfClosing: false,
    nextIndex: html.length,
    unclosed: true,
  }
}

export function readHtmlTag(html: string, start: number): ParsedHtmlTag | null {
  let i = start + 1
  const isClose = html[i] === '/'

  if (isClose) i += 1
  if (i >= html.length || !isAsciiAlpha(html[i] ?? '')) return null
  const nameStart = i

  while (i < html.length && isTagNameChar(html[i] ?? '')) i += 1
  const name = asciiLower(html.slice(nameStart, i))
  const attrs = scanHtmlTagAttributes(html, i)

  return {
    isClose,
    isSelfClosing: attrs.isSelfClosing,
    name,
    hasHiddenAttr: attrs.hasHiddenAttr,
    hasUnsafeLinkStyle: (name === 'link' && attrs.hasUnsafeLinkStyle) || attrs.hasOutOfBoxStyle,
    nextIndex: attrs.nextIndex,
    unclosed: attrs.unclosed,
  }
}

export function findRawTextClose(
  html: string,
  from: number,
  tagName: string,
): { closeStart: number; nextIndex: number } | null {
  const needle = `</${tagName}`
  const lower = asciiLower(html)
  let pos = from

  while (pos < html.length) {
    const idx = lower.indexOf(needle, pos)

    if (idx < 0) return null
    const after = idx + needle.length

    if (isTagBoundary(html[after] ?? '')) {
      const closeAttrs = scanHtmlTagAttributes(html, after)

      return closeAttrs.unclosed ? null : { closeStart: idx, nextIndex: closeAttrs.nextIndex }
    }
    pos = after
  }

  return null
}

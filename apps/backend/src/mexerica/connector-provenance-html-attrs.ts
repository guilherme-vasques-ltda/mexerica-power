// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
// Low-level HTML5 tag/attribute & comment/special-markup scanners for provenance safety (MEP-900).

const HIDDEN_DISPLAY = /display\s*:\s*none/iu
const HIDDEN_VISIBILITY = /visibility\s*:\s*(?:hidden|collapse)/iu
const HIDDEN_OPACITY = /opacity\s*:\s*0(?:\.0+)?(?:\s*[;"']|$)/iu
const HIDDEN_FONT_SIZE = /font-size\s*:\s*0(?:\.0+)?(?:px|em|rem|pt|%)?(?:\s*[;"']|$)/iu

export const isAsciiAlpha = (ch: string) => (ch >= 'a' && ch <= 'z') || (ch >= 'A' && ch <= 'Z')
export const isTagNameChar = (ch: string) =>
  isAsciiAlpha(ch) || (ch >= '0' && ch <= '9') || ch === '-'
export const isSpace = (ch: string) =>
  ch === ' ' || ch === '\t' || ch === '\n' || ch === '\r' || ch === '\f'
export const isTagBoundary = (ch: string) => ch === '>' || ch === '/' || isSpace(ch)

function hasHiddenStyleValue(value: string): boolean {
  return (
    HIDDEN_DISPLAY.test(value) ||
    HIDDEN_VISIBILITY.test(value) ||
    HIDDEN_OPACITY.test(value) ||
    HIDDEN_FONT_SIZE.test(value)
  )
}

export type ParsedHtmlTag = {
  isClose: boolean
  isSelfClosing: boolean
  name: string
  hasHiddenAttr: boolean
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

  return { name: html.slice(start, i).toLowerCase(), next: i }
}

export function scanHtmlTagAttributes(
  html: string,
  start: number,
): { hasHiddenAttr: boolean; isSelfClosing: boolean; nextIndex: number; unclosed: boolean } {
  let i = start
  let hasHiddenAttr = false
  let lastNonSpace = ''

  while (i < html.length) {
    const ch = html[i] ?? ''

    if (ch === '>') {
      return {
        hasHiddenAttr,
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
        return { hasHiddenAttr: true, isSelfClosing: false, nextIndex: html.length, unclosed: true }
      }
      attrValue = read.value
      i = read.next
    }
    if (attr.name === 'hidden' || (attr.name === 'style' && hasHiddenStyleValue(attrValue))) {
      hasHiddenAttr = true
    }
  }

  return { hasHiddenAttr: true, isSelfClosing: false, nextIndex: html.length, unclosed: true }
}

export function readHtmlTag(html: string, start: number): ParsedHtmlTag | null {
  let i = start + 1
  const isClose = html[i] === '/'

  if (isClose) i += 1
  if (i >= html.length || !isAsciiAlpha(html[i] ?? '')) return null
  const nameStart = i

  while (i < html.length && isTagNameChar(html[i] ?? '')) i += 1
  const name = html.slice(nameStart, i).toLowerCase()
  const { hasHiddenAttr, isSelfClosing, nextIndex, unclosed } = scanHtmlTagAttributes(html, i)

  return { isClose, isSelfClosing, name, hasHiddenAttr, nextIndex, unclosed }
}

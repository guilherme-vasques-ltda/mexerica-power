// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
// Low-level HTML5 tag/attribute & comment/special-markup scanners for provenance safety (MEP-900).

const CSS_COMMENT = /\/\*[\s\S]*?\*\//gu
const HIDDEN_DISPLAY = /display\s*:\s*none/iu
const HIDDEN_VISIBILITY = /visibility\s*:\s*(?:hidden|collapse)/iu
const HIDDEN_OPACITY = /opacity\s*:\s*0(?:\.0+)?(?:\s*[;!}"']|$)/iu
const HIDDEN_FONT_SIZE = /font-size\s*:\s*0(?:\.0+)?(?:px|em|rem|pt|%)?(?:\s*[;!}"']|$)/iu
const HIDDEN_ZERO_DIM =
  /(?:max-)?(?:height|width)\s*:\s*0(?:\.0+)?(?:px|em|rem|pt|%)?(?:\s*[;!}"']|$)/iu
const HIDDEN_CONTENT_VISIBILITY = /content-visibility\s*:\s*hidden/iu
const HIDDEN_CLIP = /clip(?:-path)?\s*:/iu
const HIDDEN_SCALE_ZERO = /scale[xy]?\s*\(\s*0(?:\.0+)?\s*[,)]/iu
const HIDDEN_COLOR_TRANSPARENT = /color\s*:\s*transparent\b/iu
const HIDDEN_RGBA_ZERO = /rgba\s*\([^()]{1,40},\s*0(?:\.0+)?\s*\)/iu
const HIDDEN_HEX_ALPHA_ZERO = /color\s*:\s*#[0-9a-f]{3}(?:0|[0-9a-f]{3}00)\b/iu
const HIDDEN_TEXT_INDENT = /text-indent\s*:\s*-/iu
const CSS_POSITION_OUT = /position\s*:\s*(?:absolute|fixed)/iu
const CSS_NEG_OFFSET = /(?:left|right|top|bottom)\s*:\s*-/iu
const CSS_IMPORTANT = /!important/iu

/** 1:1 ASCII-only lowercasing so UTF-16 offsets stay exact (e.g. Turkish 'İ' never expands). */
export function asciiLower(value: string): string {
  return value.replace(/[A-Z]/gu, (ch) => String.fromCharCode(ch.charCodeAt(0) + 32))
}

export const isAsciiAlpha = (ch: string) => (ch >= 'a' && ch <= 'z') || (ch >= 'A' && ch <= 'Z')
export const isTagNameChar = (ch: string) =>
  isAsciiAlpha(ch) || (ch >= '0' && ch <= '9') || ch === '-'
export const isSpace = (ch: string) =>
  ch === ' ' || ch === '\t' || ch === '\n' || ch === '\r' || ch === '\f'
export const isTagBoundary = (ch: string) => ch === '>' || ch === '/' || isSpace(ch)

function stripCssCommentsOrFail(value: string): string | null {
  if (value.includes('\\')) return null
  const stripped = value.replace(CSS_COMMENT, '')

  return stripped.includes('/*') ? null : stripped
}

function hasHiddenColor(clean: string): boolean {
  return (
    HIDDEN_COLOR_TRANSPARENT.test(clean) ||
    HIDDEN_RGBA_ZERO.test(clean) ||
    HIDDEN_HEX_ALPHA_ZERO.test(clean)
  )
}

export function hasHiddenStyleValue(value: string): boolean {
  const clean = stripCssCommentsOrFail(value)

  if (clean === null) return true

  return (
    HIDDEN_DISPLAY.test(clean) ||
    HIDDEN_VISIBILITY.test(clean) ||
    HIDDEN_OPACITY.test(clean) ||
    HIDDEN_FONT_SIZE.test(clean) ||
    HIDDEN_CONTENT_VISIBILITY.test(clean) ||
    HIDDEN_CLIP.test(clean) ||
    HIDDEN_SCALE_ZERO.test(clean) ||
    hasHiddenColor(clean)
  )
}

/**
 * Returns true if a `<style>` sheet contains CSS rules that could hide, obscure, or override the
 * stamped provenance footer: escapes, unclosed comments, `@import`, `!important` (which could
 * compete with the footer's inline `!important` isolation), targeting `data-mexerica-provenance`,
 * or hiding declarations. Benign typography/color styles without `!important` pass.
 */
export function hasUnsafeStyleSheet(css: string): boolean {
  const clean = stripCssCommentsOrFail(css)

  if (clean === null) return true
  const lowered = asciiLower(clean)

  if (
    lowered.includes('@import') ||
    lowered.includes('data-mexerica-provenance') ||
    CSS_IMPORTANT.test(clean)
  ) {
    return true
  }
  const offscreen =
    HIDDEN_TEXT_INDENT.test(clean) || (CSS_POSITION_OUT.test(clean) && CSS_NEG_OFFSET.test(clean))

  return hasHiddenStyleValue(clean) || HIDDEN_ZERO_DIM.test(clean) || offscreen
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

  return { name: asciiLower(html.slice(start, i)), next: i }
}

function isHidingAttr(name: string, value: string): boolean {
  return name === 'hidden' || name === 'inert' || (name === 'style' && hasHiddenStyleValue(value))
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
    if (isHidingAttr(attr.name, attrValue)) {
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
  const name = asciiLower(html.slice(nameStart, i))
  const { hasHiddenAttr, isSelfClosing, nextIndex, unclosed } = scanHtmlTagAttributes(html, i)

  return { isClose, isSelfClosing, name, hasHiddenAttr, nextIndex, unclosed }
}

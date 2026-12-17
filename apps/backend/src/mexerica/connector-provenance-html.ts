// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
// Character-by-character WHATWG HTML5 state-machine scanner detecting unclosed comments,
// bogus comments, RCDATA/RAWTEXT/SCRIPT blocks, unclosed tags/attributes, or open hidden
// containers before appending a provenance footer (MEP-900). No regex sanitization.

const HIDING_BLOCK_TAGS = new Set(['template', 'noscript'])
// WHATWG HTML5 RAWTEXT + SCRIPT + RCDATA elements whose bodies suppress normal tag parsing.
const RAW_OR_RCDATA_TAGS = new Set([
  'style',
  'script',
  'textarea',
  'title',
  'xmp',
  'iframe',
  'noembed',
  'noframes',
])
const HTML5_VOID_ELEMENTS = new Set(
  'area base br col embed hr img input link meta param source track wbr'.split(' '),
)

const HIDDEN_DISPLAY = /display\s*:\s*none/iu
const HIDDEN_VISIBILITY = /visibility\s*:\s*(?:hidden|collapse)/iu
const HIDDEN_OPACITY = /opacity\s*:\s*0(?:\.0+)?(?:\s*[;"']|$)/iu
const HIDDEN_FONT_SIZE = /font-size\s*:\s*0(?:\.0+)?(?:px|em|rem|pt|%)?(?:\s*[;"']|$)/iu

const isAsciiAlpha = (ch: string) => (ch >= 'a' && ch <= 'z') || (ch >= 'A' && ch <= 'Z')
const isTagNameChar = (ch: string) => isAsciiAlpha(ch) || (ch >= '0' && ch <= '9') || ch === '-'
const isSpace = (ch: string) =>
  ch === ' ' || ch === '\t' || ch === '\n' || ch === '\r' || ch === '\f'

function hasHiddenStyleValue(value: string): boolean {
  return (
    HIDDEN_DISPLAY.test(value) ||
    HIDDEN_VISIBILITY.test(value) ||
    HIDDEN_OPACITY.test(value) ||
    HIDDEN_FONT_SIZE.test(value)
  )
}

type ParsedTag = {
  isClose: boolean
  name: string
  hasHiddenAttr: boolean
  nextIndex: number
  unclosed: boolean
}

/** WHATWG HTML5 comment state: handles abrupt `<!-->` / `<!--->`, normal `-->`, and `--!>`. */
function skipComment(html: string, start: number): number {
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

/** Handles `<![CDATA[...]]>`, `<!DOCTYPE ...>`, and WHATWG bogus comments (`<?...`, `<!...`, `</!`). */
function skipSpecialMarkup(html: string, start: number): number {
  if (html.startsWith('<![CDATA[', start)) {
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

function isAttrNameStop(ch: string): boolean {
  return isSpace(ch) || ch === '=' || ch === '>' || ch === '/'
}

function readAttrName(html: string, start: number): { name: string; next: number } {
  let i = start

  while (i < html.length && !isAttrNameStop(html[i] ?? '')) i += 1

  return { name: html.slice(start, i).toLowerCase(), next: i }
}

function scanTagAttributes(
  html: string,
  start: number,
): { hasHiddenAttr: boolean; nextIndex: number; unclosed: boolean } {
  let i = start
  let hasHiddenAttr = false

  while (i < html.length) {
    const ch = html[i] ?? ''

    if (ch === '>') return { hasHiddenAttr, nextIndex: i + 1, unclosed: false }
    if (isSpace(ch) || ch === '/') {
      i += 1
      continue
    }
    const attr = readAttrName(html, i)

    i = attr.next
    while (i < html.length && isSpace(html[i] ?? '')) i += 1
    let attrValue = ''

    if (html[i] === '=') {
      const read = readAttrValue(html, i + 1)

      if (read.unclosed) return { hasHiddenAttr: true, nextIndex: html.length, unclosed: true }
      attrValue = read.value
      i = read.next
    }
    if (attr.name === 'hidden' || (attr.name === 'style' && hasHiddenStyleValue(attrValue))) {
      hasHiddenAttr = true
    }
  }

  return { hasHiddenAttr: true, nextIndex: html.length, unclosed: true }
}

function readHtmlTag(html: string, start: number): ParsedTag | null {
  let i = start + 1
  const isClose = html[i] === '/'

  if (isClose) i += 1
  if (i >= html.length || !isAsciiAlpha(html[i] ?? '')) return null
  const nameStart = i

  while (i < html.length && isTagNameChar(html[i] ?? '')) i += 1
  const name = html.slice(nameStart, i).toLowerCase()
  const { hasHiddenAttr, nextIndex, unclosed } = scanTagAttributes(html, i)

  return { isClose, name, hasHiddenAttr, nextIndex, unclosed }
}

function closeStackTag(
  hiddenStack: string[],
  nestedDepth: Map<string, number>,
  tagName: string,
): void {
  const depth = nestedDepth.get(tagName) ?? 0

  if (depth > 0) {
    nestedDepth.set(tagName, depth - 1)

    return
  }
  const idx = hiddenStack.lastIndexOf(tagName)

  if (idx >= 0) hiddenStack.splice(idx, 1)
}

/**
 * Scans RAWTEXT / SCRIPT / RCDATA content until a valid WHATWG closing tag `</tagName...>`
 * whose trailing attributes/quotes are also properly closed with `>`.
 */
function findRawTextClose(html: string, from: number, tagName: string): number {
  const needle = `</${tagName}`
  const lower = html.toLowerCase()
  let pos = from

  while (pos < html.length) {
    const idx = lower.indexOf(needle, pos)

    if (idx < 0) return -1
    const after = idx + needle.length
    const ch = html[after] ?? ''

    if (ch === '>' || isSpace(ch) || ch === '/') {
      const closeAttrs = scanTagAttributes(html, after)

      return closeAttrs.unclosed ? -1 : closeAttrs.nextIndex
    }
    pos = after
  }

  return -1
}

function applyParsedTag(
  html: string,
  tag: ParsedTag,
  hiddenStack: string[],
  nestedDepth: Map<string, number>,
): { nextIndex: number; unclosed: boolean } {
  if (tag.isClose) {
    closeStackTag(hiddenStack, nestedDepth, tag.name)

    return { nextIndex: tag.nextIndex, unclosed: false }
  }
  if (tag.name === 'plaintext') return { nextIndex: html.length, unclosed: true }
  if (HTML5_VOID_ELEMENTS.has(tag.name)) return { nextIndex: tag.nextIndex, unclosed: false }
  if (RAW_OR_RCDATA_TAGS.has(tag.name)) {
    const closedAt = findRawTextClose(html, tag.nextIndex, tag.name)

    return closedAt < 0
      ? { nextIndex: html.length, unclosed: true }
      : { nextIndex: closedAt, unclosed: false }
  }
  if (HIDING_BLOCK_TAGS.has(tag.name) || tag.hasHiddenAttr) {
    hiddenStack.push(tag.name)
  } else if (hiddenStack.includes(tag.name)) {
    nestedDepth.set(tag.name, (nestedDepth.get(tag.name) ?? 0) + 1)
  }

  return { nextIndex: tag.nextIndex, unclosed: false }
}

/**
 * Returns true if appending HTML after `html` would land inside an unclosed comment,
 * bogus comment, CDATA, RAWTEXT/SCRIPT/RCDATA block (`style`, `script`, `textarea`, `title`,
 * `xmp`, `iframe`, `noembed`, `noframes`, `plaintext`), unclosed tag/attribute, or open hidden container.
 */
export function hasUnclosedHtmlHidingContext(html: string): boolean {
  const hiddenStack: string[] = []
  const nestedDepth = new Map<string, number>()
  let i = 0

  while (i < html.length) {
    const lt = html.indexOf('<', i)

    if (lt < 0) break
    if (html.startsWith('<!--', lt)) {
      const next = skipComment(html, lt)

      if (next < 0) return true
      i = next
      continue
    }
    const nextCh = html[lt + 1] ?? ''

    if (nextCh === '!' || nextCh === '?' || (nextCh === '/' && !isAsciiAlpha(html[lt + 2] ?? ''))) {
      const next = skipSpecialMarkup(html, lt)

      if (next < 0) return true
      i = next
      continue
    }
    const tag = readHtmlTag(html, lt)

    if (!tag) {
      i = lt + 1
      continue
    }
    if (tag.unclosed) return true
    const step = applyParsedTag(html, tag, hiddenStack, nestedDepth)

    if (step.unclosed) return true
    i = step.nextIndex
  }

  return hiddenStack.length > 0
}

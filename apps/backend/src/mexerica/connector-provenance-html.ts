// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
// WHATWG HTML5 state-machine scanner (script escaped/double-escaped, foreign CDATA, RCDATA/RAWTEXT)
// + Bun HTMLRewriter (lol-html) visibility verifier for provenance footers (MEP-900).
import {
  isAsciiAlpha,
  isTagBoundary,
  readHtmlTag,
  scanHtmlTagAttributes,
  skipHtmlComment,
  skipSpecialHtmlMarkup,
} from './connector-provenance-html-attrs'

import type { ParsedHtmlTag } from './connector-provenance-html-attrs'

const HIDING_BLOCK_TAGS = new Set(['template', 'noscript'])
const FOREIGN_ROOT_TAGS = new Set(['svg', 'math'])
const RAW_OR_RCDATA_TAGS = new Set([
  'style',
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

/**
 * WHATWG HTML5 §13.2.5.6–30 script data / escaped (`<!--`) / double-escaped (`<script>` inside
 * `<!--`) state machine. Inside double-escaped state, `</script>` returns to escaped state
 * instead of closing the outer `<script>`.
 */
function findScriptClose(html: string, from: number): number {
  const lower = html.toLowerCase()
  let mode: 'normal' | 'escaped' | 'double_escaped' = 'normal'
  let i = from

  while (i < html.length) {
    if (mode === 'normal' && html.startsWith('<!--', i)) {
      mode = 'escaped'
      i += 4
      continue
    }
    if (mode !== 'normal' && html.startsWith('-->', i)) {
      mode = 'normal'
      i += 3
      continue
    }
    if (mode === 'escaped' && lower.startsWith('<script', i) && isTagBoundary(html[i + 7] ?? '')) {
      mode = 'double_escaped'
      i += 7
      continue
    }
    if (lower.startsWith('</script', i) && isTagBoundary(html[i + 8] ?? '')) {
      if (mode === 'double_escaped') {
        mode = 'escaped'
        i += 8
        continue
      }
      const closeAttrs = scanHtmlTagAttributes(html, i + 8)

      return closeAttrs.unclosed ? -1 : closeAttrs.nextIndex
    }
    i += 1
  }

  return -1
}

function findRawTextClose(html: string, from: number, tagName: string): number {
  const needle = `</${tagName}`
  const lower = html.toLowerCase()
  let pos = from

  while (pos < html.length) {
    const idx = lower.indexOf(needle, pos)

    if (idx < 0) return -1
    const after = idx + needle.length

    if (isTagBoundary(html[after] ?? '')) {
      const closeAttrs = scanHtmlTagAttributes(html, after)

      return closeAttrs.unclosed ? -1 : closeAttrs.nextIndex
    }
    pos = after
  }

  return -1
}

type HtmlScanState = {
  hiddenStack: string[]
  nestedDepth: Map<string, number>
  foreignStack: string[]
}

function closeStackTag(state: HtmlScanState, tagName: string): void {
  const foreignIdx = state.foreignStack.lastIndexOf(tagName)

  if (foreignIdx >= 0) state.foreignStack.splice(foreignIdx, 1)
  const depth = state.nestedDepth.get(tagName) ?? 0

  if (depth > 0) {
    state.nestedDepth.set(tagName, depth - 1)

    return
  }
  const idx = state.hiddenStack.lastIndexOf(tagName)

  if (idx >= 0) state.hiddenStack.splice(idx, 1)
}

function applyParsedTag(
  html: string,
  tag: ParsedHtmlTag,
  state: HtmlScanState,
): { nextIndex: number; unclosed: boolean } {
  if (tag.isClose) {
    closeStackTag(state, tag.name)

    return { nextIndex: tag.nextIndex, unclosed: false }
  }
  if (tag.name === 'plaintext') return { nextIndex: html.length, unclosed: true }
  if (HTML5_VOID_ELEMENTS.has(tag.name)) return { nextIndex: tag.nextIndex, unclosed: false }
  if (FOREIGN_ROOT_TAGS.has(tag.name) && !tag.isSelfClosing) state.foreignStack.push(tag.name)
  if (tag.name === 'script') {
    const closedAt = findScriptClose(html, tag.nextIndex)

    return closedAt < 0
      ? { nextIndex: html.length, unclosed: true }
      : { nextIndex: closedAt, unclosed: false }
  }
  if (RAW_OR_RCDATA_TAGS.has(tag.name)) {
    const closedAt = findRawTextClose(html, tag.nextIndex, tag.name)

    return closedAt < 0
      ? { nextIndex: html.length, unclosed: true }
      : { nextIndex: closedAt, unclosed: false }
  }
  if (HIDING_BLOCK_TAGS.has(tag.name) || tag.hasHiddenAttr) {
    state.hiddenStack.push(tag.name)
  } else if (state.hiddenStack.includes(tag.name)) {
    state.nestedDepth.set(tag.name, (state.nestedDepth.get(tag.name) ?? 0) + 1)
  }

  return { nextIndex: tag.nextIndex, unclosed: false }
}

/**
 * Returns true if appending HTML after `html` would land inside an unclosed comment, bogus comment,
 * foreign CDATA, script (incl. escaped/double-escaped), RAWTEXT/RCDATA/plaintext block, unclosed
 * tag/attribute, or open hidden container.
 */
export function hasUnclosedHtmlHidingContext(html: string): boolean {
  const state: HtmlScanState = {
    hiddenStack: [],
    nestedDepth: new Map(),
    foreignStack: [],
  }
  let i = 0

  while (i < html.length) {
    const lt = html.indexOf('<', i)

    if (lt < 0) break
    if (html.startsWith('<!--', lt)) {
      const next = skipHtmlComment(html, lt)

      if (next < 0) return true
      i = next
      continue
    }
    const nextCh = html[lt + 1] ?? ''

    if (nextCh === '!' || nextCh === '?' || (nextCh === '/' && !isAsciiAlpha(html[lt + 2] ?? ''))) {
      const next = skipSpecialHtmlMarkup(html, lt, state.foreignStack.length > 0)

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
    const step = applyParsedTag(html, tag, state)

    if (step.unclosed) return true
    i = step.nextIndex
  }

  return state.hiddenStack.length > 0
}

/**
 * Uses Bun's built-in WHATWG HTML5 `HTMLRewriter` (lol-html) when available to verify that an
 * appended footer probe parses as live visible element text rather than being swallowed by an
 * unclosed script/rawtext/rcdata/comment/plaintext tokenizer state.
 */
export function isHtmlProbeVisible(renderedHtml: string, selector: string, probe: string): boolean {
  if (typeof HTMLRewriter === 'undefined') return true
  let matched = ''

  new HTMLRewriter()
    .on(selector, {
      text(chunk) {
        matched += chunk.text
      },
    })
    .transform(renderedHtml)

  return matched.includes(probe)
}

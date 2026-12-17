// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
// WHATWG HTML5 state-machine scanner (script escaped/double-escaped, foreign CDATA, RCDATA/RAWTEXT)
// + Bun HTMLRewriter (lol-html) visibility verifier for provenance footers (MEP-900).
import {
  asciiLower,
  hasHiddenStyleValue,
  hasUnsafeStyleSheet,
  isUnsafeExternalStyleLink,
} from './connector-provenance-css'
import {
  HEAD_CONTENT_TAGS,
  P_CLOSING_TAGS,
  applyHtml5ImplicitClose,
  findRawTextClose,
  isAsciiAlpha,
  isTagBoundary,
  readHtmlTag,
  scanHtmlTagAttributes,
  skipHtmlComment,
  skipSpecialHtmlMarkup,
} from './connector-provenance-html-attrs'

import type { ParsedHtmlTag } from './connector-provenance-html-attrs'

const HIDING_BLOCK_TAGS = new Set(
  'template noscript details dialog select option optgroup datalist colgroup frameset object canvas audio video svg math'.split(
    ' ',
  ),
)
const FOREIGN_ROOT_TAGS = new Set(['svg', 'math'])
const ALLOWED_OUTER_ANCESTORS = new Set(['html', 'body'])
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
  const lower = asciiLower(html)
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

function applyRawOrRcdataTag(
  html: string,
  tag: ParsedHtmlTag,
): { nextIndex: number; unclosed: boolean } {
  const closed = findRawTextClose(html, tag.nextIndex, tag.name)

  if (!closed) return { nextIndex: html.length, unclosed: true }
  if (tag.name === 'style' && hasUnsafeStyleSheet(html.slice(tag.nextIndex, closed.closeStart))) {
    return { nextIndex: html.length, unclosed: true }
  }

  return { nextIndex: closed.nextIndex, unclosed: false }
}

function isSelfClosingForeignTag(tag: ParsedHtmlTag, state: HtmlScanState): boolean {
  return tag.isSelfClosing && (FOREIGN_ROOT_TAGS.has(tag.name) || state.foreignStack.length > 0)
}

function recordHiddenTag(tag: ParsedHtmlTag, state: HtmlScanState): void {
  if (HIDING_BLOCK_TAGS.has(tag.name) || tag.hasHiddenAttr) {
    state.hiddenStack.push(tag.name)
  } else if (state.hiddenStack.includes(tag.name)) {
    state.nestedDepth.set(tag.name, (state.nestedDepth.get(tag.name) ?? 0) + 1)
  }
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
  if (tag.name === 'plaintext' || tag.hasUnsafeLinkStyle) {
    return { nextIndex: html.length, unclosed: true }
  }
  if (state.hiddenStack.at(-1) === 'head' && !HEAD_CONTENT_TAGS.has(tag.name)) {
    state.hiddenStack.pop()
  }
  if (P_CLOSING_TAGS.has(tag.name) && state.hiddenStack.at(-1) === 'p') state.hiddenStack.pop()
  if (HTML5_VOID_ELEMENTS.has(tag.name) || isSelfClosingForeignTag(tag, state)) {
    return { nextIndex: tag.nextIndex, unclosed: false }
  }
  if (FOREIGN_ROOT_TAGS.has(tag.name)) state.foreignStack.push(tag.name)
  if (tag.name === 'script') {
    const closedAt = findScriptClose(html, tag.nextIndex)

    return closedAt < 0
      ? { nextIndex: html.length, unclosed: true }
      : { nextIndex: closedAt, unclosed: false }
  }
  if (RAW_OR_RCDATA_TAGS.has(tag.name)) return applyRawOrRcdataTag(html, tag)
  recordHiddenTag(tag, state)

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

type AncestorFrame = { tag: string; unsafe: boolean }

function isUnsafeAncestorElement(el: {
  tagName: string
  hasAttribute: (name: string) => boolean
  getAttribute: (name: string) => string | null
}): boolean {
  const tag = asciiLower(el.tagName)

  if (!ALLOWED_OUTER_ANCESTORS.has(tag)) return true
  if (el.hasAttribute('hidden') || el.hasAttribute('inert')) return true
  const style = el.getAttribute('style')

  return style !== null && hasHiddenStyleValue(style)
}

/**
 * Uses Bun's built-in WHATWG HTML5 `HTMLRewriter` (lol-html) when available to verify that the
 * exact appended footer probe element parses as live visible text at top-level (or direct child of
 * a clean `<body>`/`<html>`), outside ANY agent-opened container such as collapsed `<details>`,
 * `<dialog>`, `<template>`, `<noscript>`, `[hidden]`, `[inert]`, or hidden inline-style elements,
 * while honoring HTML5 implicit closing (e.g. `<p>A<p>B`) and self-closing foreign elements
 * (e.g. `<svg .../>`).
 */
export function isHtmlProbeVisible(
  renderedHtml: string,
  selector: string,
  probe: string,
  options?: { uniqueElement?: boolean },
): boolean {
  if (typeof HTMLRewriter === 'undefined') return true
  const stack: AncestorFrame[] = []
  const probeState = { count: 0, text: '', safe: false, unsafeLink: false }

  new HTMLRewriter()
    .on('link', {
      element(el) {
        if (
          isUnsafeExternalStyleLink(
            el.getAttribute('rel'),
            el.getAttribute('as'),
            el.getAttribute('type'),
          )
        ) {
          probeState.unsafeLink = true
        }
      },
    })
    .on('*', {
      element(el) {
        const tag = asciiLower(el.tagName)

        applyHtml5ImplicitClose(stack, tag)
        if (!el.canHaveContent || HTML5_VOID_ELEMENTS.has(tag)) return
        const frame: AncestorFrame = { tag, unsafe: isUnsafeAncestorElement(el) }

        stack.push(frame)
        el.onEndTag(() => {
          const idx = stack.lastIndexOf(frame)

          if (idx >= 0) stack.splice(idx, 1)
        })
      },
    })
    .on(selector, {
      element() {
        probeState.count += 1
        probeState.text = ''
        probeState.safe = stack.slice(0, -1).every((frame) => !frame.unsafe)
      },
      text(chunk) {
        probeState.text += chunk.text
      },
    })
    .transform(renderedHtml)

  if (probeState.unsafeLink) return false
  if (options?.uniqueElement && probeState.count !== 1) return false

  return probeState.count >= 1 && probeState.safe && probeState.text.trim() === probe
}

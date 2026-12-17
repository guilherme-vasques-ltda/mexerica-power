// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
// Fail-closed iterative CSS parser for inline `style`, `<style>`, and `<link>` checks (MEP-900).

import {
  parseDeclarationRange,
  renderNoStringsRange,
  tokenizeCss,
} from './connector-provenance-css-lexer'
import { isUnsafeCssDeclaration } from './connector-provenance-css-rules'
import {
  asciiLower,
  decodeHtmlEntities,
  hasUnresolvedNamedEntity,
  isUnsafeExternalStyleLink,
} from './connector-provenance-entities'

import type { CssToken } from './connector-provenance-css-lexer'

export { asciiLower, decodeHtmlEntities, isUnsafeExternalStyleLink }

export const MAX_CSS_NESTING_DEPTH = 32

type BlockFrame = {
  allowDeclarations: boolean
  outOfBoxOnly: boolean
  segmentStart: number
  parenDepth: number
}

const CSS_IMPORTANT = /!\s*important\b/iu
const CSS_ATTR_UNSAFE = /\[\s*(?:data-|style\b)/iu
const UNSAFE_CSS_SELECTOR_FRAGMENTS =
  '* ~ + [data- [style :root :last-child :last-of-type :nth-last-child :nth-last-of-type :is( :where( :has('.split(
    ' ',
  )
const UNSAFE_CSS_TYPE_TAGS = new Set(['html', 'body', 'p'])

function isUnsafeCssSelector(selector: string): boolean {
  const trimmed = selector.trim()

  if (!trimmed || CSS_ATTR_UNSAFE.test(trimmed)) return true
  if (UNSAFE_CSS_SELECTOR_FRAGMENTS.some((frag) => trimmed.includes(frag))) return true
  for (const part of trimmed.split(/[\s>]+/u)) {
    const match = /^[a-z][a-z\d-]*/u.exec(part)

    if (match && UNSAFE_CSS_TYPE_TAGS.has(match[0])) return true
  }

  return false
}

function isBlockedAtRule(loweredTrimmed: string): boolean {
  return loweredTrimmed.startsWith('@import') || loweredTrimmed.startsWith('@font-face')
}

function isUnsafeBlockPreludeRange(
  tokens: readonly CssToken[],
  start: number,
  end: number,
): boolean {
  const prelude = asciiLower(renderNoStringsRange(tokens, start, end)).trim()

  if (prelude.startsWith('@')) return isBlockedAtRule(prelude)

  return prelude.split(',').some(isUnsafeCssSelector)
}

function checkStatementRange(
  tokens: readonly CssToken[],
  start: number,
  end: number,
  frame: BlockFrame,
): boolean {
  const text = asciiLower(renderNoStringsRange(tokens, start, end)).trim()

  if (!text) return false
  if (text.startsWith('@')) return isBlockedAtRule(text)
  if (!frame.allowDeclarations) return false
  const parsed = parseDeclarationRange(tokens, start, end, asciiLower)

  if (parsed.kind === 'invalid') return true
  if (parsed.kind === 'empty') return false

  return isUnsafeCssDeclaration(parsed.decl, frame.outOfBoxOnly)
}

function openCssBlock(tokens: readonly CssToken[], stack: BlockFrame[], openIdx: number): boolean {
  const frame = stack[stack.length - 1]

  if (frame?.parenDepth !== 0 || stack.length > MAX_CSS_NESTING_DEPTH) return true
  if (isUnsafeBlockPreludeRange(tokens, frame.segmentStart, openIdx)) return true
  stack.push({
    allowDeclarations: true,
    outOfBoxOnly: frame.outOfBoxOnly,
    segmentStart: openIdx + 1,
    parenDepth: 0,
  })

  return false
}

function closeCssBlock(
  tokens: readonly CssToken[],
  stack: BlockFrame[],
  closeIdx: number,
): boolean {
  const frame = stack[stack.length - 1]

  if (frame?.parenDepth !== 0 || stack.length <= 1) return true
  if (checkStatementRange(tokens, frame.segmentStart, closeIdx, frame)) {
    return true
  }
  stack.pop()
  const parent = stack[stack.length - 1]

  if (parent) parent.segmentStart = closeIdx + 1

  return false
}

function stepPunctToken(
  tokens: readonly CssToken[],
  stack: BlockFrame[],
  index: number,
  punct: string,
): boolean {
  const frame = stack[stack.length - 1]

  if (!frame) return true
  if (punct === '(' || punct === ')') {
    frame.parenDepth += punct === '(' ? 1 : -1

    return frame.parenDepth < 0
  }
  if (punct === ';') {
    if (frame.parenDepth !== 0) return false
    const unsafe = checkStatementRange(tokens, frame.segmentStart, index, frame)

    frame.segmentStart = index + 1

    return unsafe
  }
  if (punct === '{') return openCssBlock(tokens, stack, index)
  if (punct === '}') return closeCssBlock(tokens, stack, index)

  return false
}

/** Iterative O(n) single-pass CSS block & declaration validator with bounded nesting depth. */
function hasUnsafeCssTokens(
  tokens: readonly CssToken[],
  allowDeclarations: boolean,
  outOfBoxOnly = false,
): boolean {
  const stack: BlockFrame[] = [{ allowDeclarations, outOfBoxOnly, segmentStart: 0, parenDepth: 0 }]

  for (let i = 0; i < tokens.length; i += 1) {
    const tok = tokens[i]

    if (tok?.kind === 'punct' && stepPunctToken(tokens, stack, i, tok.value)) return true
  }
  const root = stack[0]

  if (root?.parenDepth !== 0 || stack.length !== 1) return true

  return checkStatementRange(tokens, root.segmentStart, tokens.length, root)
}

/** Checks inline `style="..."` attributes (after HTML entity decoding) for hiding or visual effects. */
export function hasHiddenStyleValue(value: string): boolean {
  const decoded = decodeHtmlEntities(value)

  if (hasUnresolvedNamedEntity(decoded)) return true
  const tokens = tokenizeCss(decoded)

  return tokens === null || hasUnsafeCssTokens(tokens, true, false)
}

/**
 * Checks inline `style="..."` attributes on ANY element (including already-closed siblings) for
 * CSS effects that can escape the element's own box or paint over/displace the provenance footer.
 */
export function hasOutOfBoxStyleValue(value: string): boolean {
  const decoded = decodeHtmlEntities(value)

  if (hasUnresolvedNamedEntity(decoded)) return true
  const tokens = tokenizeCss(decoded)

  return tokens === null || hasUnsafeCssTokens(tokens, true, true)
}

/** Rejects `<style>` sheets that target ancestors/footer or contain hiding/obfuscation rules. */
export function hasUnsafeStyleSheet(css: string): boolean {
  const tokens = tokenizeCss(css)

  if (tokens === null) return true
  const noStringsLower = asciiLower(renderNoStringsRange(tokens, 0, tokens.length))

  if (
    noStringsLower.includes('@import') ||
    noStringsLower.includes('@font-face') ||
    noStringsLower.includes('data-mexerica-provenance') ||
    CSS_IMPORTANT.test(noStringsLower)
  ) {
    return true
  }

  return hasUnsafeCssTokens(tokens, false, false)
}

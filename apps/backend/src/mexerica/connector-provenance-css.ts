// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
// Fail-closed iterative CSS parser for inline `style`, `<style>`, and `<link>` checks (MEP-900).

import {
  parseDeclarationRange,
  renderNoStringsRange,
  tokenizeCss,
} from './connector-provenance-css-lexer'
import { isUnsafeCssDeclaration, isUnsafeCssSelector } from './connector-provenance-css-rules'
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
  segmentStart: number
  parenDepth: number
}

const CSS_IMPORTANT = /!\s*important\b/iu

function isUnsafeBlockPreludeRange(
  tokens: readonly CssToken[],
  start: number,
  end: number,
): boolean {
  const prelude = asciiLower(renderNoStringsRange(tokens, start, end)).trim()

  if (prelude.startsWith('@')) return prelude.startsWith('@import')

  return prelude.split(',').some(isUnsafeCssSelector)
}

function checkStatementRange(
  tokens: readonly CssToken[],
  start: number,
  end: number,
  allowDeclarations: boolean,
): boolean {
  const text = asciiLower(renderNoStringsRange(tokens, start, end)).trim()

  if (!text) return false
  if (text.startsWith('@')) return text.startsWith('@import')
  if (!allowDeclarations) return false
  const parsed = parseDeclarationRange(tokens, start, end, asciiLower)

  if (parsed.kind === 'invalid') return true
  if (parsed.kind === 'empty') return false

  return isUnsafeCssDeclaration(parsed.decl)
}

function openCssBlock(tokens: readonly CssToken[], stack: BlockFrame[], openIdx: number): boolean {
  const frame = stack[stack.length - 1]

  if (frame?.parenDepth !== 0 || stack.length > MAX_CSS_NESTING_DEPTH) return true
  if (isUnsafeBlockPreludeRange(tokens, frame.segmentStart, openIdx)) return true
  stack.push({ allowDeclarations: true, segmentStart: openIdx + 1, parenDepth: 0 })

  return false
}

function closeCssBlock(
  tokens: readonly CssToken[],
  stack: BlockFrame[],
  closeIdx: number,
): boolean {
  const frame = stack[stack.length - 1]

  if (frame?.parenDepth !== 0 || stack.length <= 1) return true
  if (checkStatementRange(tokens, frame.segmentStart, closeIdx, frame.allowDeclarations)) {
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
    const unsafe = checkStatementRange(tokens, frame.segmentStart, index, frame.allowDeclarations)

    frame.segmentStart = index + 1

    return unsafe
  }
  if (punct === '{') return openCssBlock(tokens, stack, index)
  if (punct === '}') return closeCssBlock(tokens, stack, index)

  return false
}

/** Iterative O(n) single-pass CSS block & declaration validator with bounded nesting depth. */
function hasUnsafeCssTokens(tokens: readonly CssToken[], allowDeclarations: boolean): boolean {
  const stack: BlockFrame[] = [{ allowDeclarations, segmentStart: 0, parenDepth: 0 }]

  for (let i = 0; i < tokens.length; i += 1) {
    const tok = tokens[i]

    if (tok?.kind === 'punct' && stepPunctToken(tokens, stack, i, tok.value)) return true
  }
  const root = stack[0]

  if (root?.parenDepth !== 0 || stack.length !== 1) return true

  return checkStatementRange(tokens, root.segmentStart, tokens.length, root.allowDeclarations)
}

/** Checks inline `style="..."` attributes (after HTML entity decoding) for hiding or visual effects. */
export function hasHiddenStyleValue(value: string): boolean {
  const decoded = decodeHtmlEntities(value)

  if (hasUnresolvedNamedEntity(decoded)) return true
  const tokens = tokenizeCss(decoded)

  return tokens === null || hasUnsafeCssTokens(tokens, true)
}

/** Rejects `<style>` sheets that target ancestors/footer or contain hiding/obfuscation rules. */
export function hasUnsafeStyleSheet(css: string): boolean {
  const tokens = tokenizeCss(css)

  if (tokens === null) return true
  const noStringsLower = asciiLower(renderNoStringsRange(tokens, 0, tokens.length))

  if (
    noStringsLower.includes('@import') ||
    noStringsLower.includes('data-mexerica-provenance') ||
    CSS_IMPORTANT.test(noStringsLower)
  ) {
    return true
  }

  return hasUnsafeCssTokens(tokens, false)
}

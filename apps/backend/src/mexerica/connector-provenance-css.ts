// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
// Fail-closed iterative CSS parser & explicit safe-literal validator for `style`/`<style>`/`<link>` (MEP-900).

import {
  parseDeclarationRange,
  renderNoStringsRange,
  tokenizeCss,
} from './connector-provenance-css-lexer'
import {
  asciiLower,
  decodeHtmlEntities,
  hasUnresolvedNamedEntity,
  isUnsafeExternalStyleLink,
} from './connector-provenance-entities'

import type { CssDecl, CssToken } from './connector-provenance-css-lexer'

export { asciiLower, decodeHtmlEntities, isUnsafeExternalStyleLink }

export const MAX_CSS_NESTING_DEPTH = 32

type BlockFrame = {
  allowDeclarations: boolean
  hasPosOut: boolean
  hasNegOffset: boolean
  segmentStart: number
  parenDepth: number
}

const CSS_IMPORTANT = /!\s*important\b/iu
const CSS_DYNAMIC_FUNC = /\b(?:var|env|attr)\s*\(/iu
const CSS_ALPHA_NUMBER = /^[+-]?(?:\d+(?:\.\d+)?|\.\d+)(?:e[+-]?\d+)?$/iu
const CSS_ALPHA_PERCENT = /^[+-]?(?:\d+(?:\.\d+)?|\.\d+)(?:e[+-]?\d+)?%$/iu
const HIDDEN_ZERO_VAL = /^0(?:\.0+)?(?:[a-z%]{1,4})?(?:\s*!\s*important)?$/iu
const ZERO_SCALAR = /^0(?:\.0+)?$/u
const HIDDEN_SCALE_ZERO = /\bscale[xy]?\s*\(\s*0(?:\.0+)?\s*[,)]/iu
const HIDDEN_COLOR_TRANSPARENT = /\btransparent\b/iu
const HIDDEN_RGBA_ZERO = /(?:rgba|hsla)\s*\([^()]{1,40},\s*0(?:\.0+)?%?\s*\)/iu
const HIDDEN_SLASH_ALPHA_ZERO = /(?:rgb|hsl)a?\s*\([^()]{1,40}\/\s*0(?:\.0+)?%?\s*\)/iu
const HIDDEN_HEX_ALPHA_ZERO = /^#[0-9a-f]{3}(?:0|[0-9a-f]{3}00)\b/iu
const CSS_POSITION_OUT_VAL = /\b(?:absolute|fixed)\b/iu
const NEGATIVE_OFFSET_VAL = /(?:^|\s)-\s*(?:\d|\.)/u
const CSS_ATTR_UNSAFE = /\[\s*(?:data-|style\b)/iu
const SAFE_DISPLAY_VALUES = new Set(
  'block inline inline-block flex inline-flex grid inline-grid table table-row table-cell table-caption table-row-group table-header-group table-footer-group table-column table-column-group list-item flow-root contents'.split(
    ' ',
  ),
)
const UNSAFE_ALWAYS_PROPS = new Set(
  'all clip clip-path filter backdrop-filter zoom mix-blend-mode mask mask-image transform translate'.split(
    ' ',
  ),
)
const ZERO_DIM_PROPS = new Set('font-size height width max-height max-width'.split(' '))
const OFFSET_PROPS = new Set(
  'left right top bottom inset inset-inline inset-block inset-inline-start inset-inline-end inset-block-start inset-block-end'.split(
    ' ',
  ),
)
const SENSITIVE_STYLE_PROPS = new Set(
  'display visibility content-visibility opacity all clip clip-path transform translate scale filter backdrop-filter mix-blend-mode mask mask-image zoom width height max-width max-height min-width min-height font-size position left right top bottom inset inset-inline inset-block inset-inline-start inset-inline-end inset-block-start inset-block-end overflow overflow-x overflow-y pointer-events text-indent color'.split(
    ' ',
  ),
)
const UNSAFE_CSS_SELECTOR_FRAGMENTS =
  '* ~ + [data- [style :root :last-child :last-of-type :nth-last-child :nth-last-of-type :is( :where( :has('.split(
    ' ',
  )
const UNSAFE_CSS_TYPE_TAGS = new Set(['html', 'body', 'p'])

function isOpaqueAlphaValue(raw: string): boolean {
  const val = raw.trim()

  if (CSS_ALPHA_PERCENT.test(val)) {
    const pct = Number.parseFloat(val.slice(0, -1))

    return Number.isFinite(pct) && pct >= 100
  }
  if (CSS_ALPHA_NUMBER.test(val)) {
    const num = Number.parseFloat(val)

    return Number.isFinite(num) && num >= 1
  }

  return false
}

function hasHiddenColorValue(val: string): boolean {
  return (
    HIDDEN_COLOR_TRANSPARENT.test(val) ||
    HIDDEN_RGBA_ZERO.test(val) ||
    HIDDEN_SLASH_ALPHA_ZERO.test(val) ||
    HIDDEN_HEX_ALPHA_ZERO.test(val)
  )
}

function hasZeroScaleValue(val: string): boolean {
  return (
    HIDDEN_SCALE_ZERO.test(val) ||
    val
      .trim()
      .split(/\s+/u)
      .some((part) => ZERO_SCALAR.test(part))
  )
}

function normalizeKeywordValue(val: string): string {
  const lower = asciiLower(val).trim()
  const bang = lower.lastIndexOf('!')

  return bang >= 0 && lower.slice(bang + 1).trim() === 'important'
    ? lower.slice(0, bang).trim()
    : lower
}

function isUnsafeCssDeclaration({ prop, val }: CssDecl): boolean {
  if (UNSAFE_ALWAYS_PROPS.has(prop)) return true
  if (SENSITIVE_STYLE_PROPS.has(prop) && CSS_DYNAMIC_FUNC.test(val)) return true
  const keyword = normalizeKeywordValue(val)

  if (prop === 'display') return !SAFE_DISPLAY_VALUES.has(keyword)
  if (prop === 'visibility' || prop === 'content-visibility') return keyword !== 'visible'
  if (prop === 'opacity') return !isOpaqueAlphaValue(val)
  if (ZERO_DIM_PROPS.has(prop)) return HIDDEN_ZERO_VAL.test(val)
  if (prop === 'scale') return hasZeroScaleValue(val)
  if (prop === 'color') return hasHiddenColorValue(val)
  if (prop === 'text-indent') return NEGATIVE_OFFSET_VAL.test(val)

  return HIDDEN_SCALE_ZERO.test(val)
}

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
  frame: BlockFrame,
): boolean {
  const text = asciiLower(renderNoStringsRange(tokens, start, end)).trim()

  if (!text) return false
  if (text.startsWith('@')) return text.startsWith('@import')
  if (!frame.allowDeclarations) return false
  const parsed = parseDeclarationRange(tokens, start, end, asciiLower)

  if (parsed.kind === 'invalid') return true
  if (parsed.kind === 'empty') return false
  if (isUnsafeCssDeclaration(parsed.decl)) return true
  if (parsed.decl.prop === 'position' && CSS_POSITION_OUT_VAL.test(parsed.decl.val)) {
    frame.hasPosOut = true
  }
  if (OFFSET_PROPS.has(parsed.decl.prop) && NEGATIVE_OFFSET_VAL.test(parsed.decl.val)) {
    frame.hasNegOffset = true
  }

  return false
}

function openCssBlock(tokens: readonly CssToken[], stack: BlockFrame[], openIdx: number): boolean {
  const frame = stack[stack.length - 1]

  if (frame?.parenDepth !== 0 || stack.length > MAX_CSS_NESTING_DEPTH) return true
  if (isUnsafeBlockPreludeRange(tokens, frame.segmentStart, openIdx)) return true
  stack.push({
    allowDeclarations: true,
    hasPosOut: false,
    hasNegOffset: false,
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
  if (checkStatementRange(tokens, frame.segmentStart, closeIdx, frame)) return true
  if (frame.hasPosOut && frame.hasNegOffset) return true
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
function hasUnsafeCssTokens(tokens: readonly CssToken[], allowDeclarations: boolean): boolean {
  const stack: BlockFrame[] = [
    { allowDeclarations, hasPosOut: false, hasNegOffset: false, segmentStart: 0, parenDepth: 0 },
  ]

  for (let i = 0; i < tokens.length; i += 1) {
    const tok = tokens[i]

    if (tok?.kind === 'punct' && stepPunctToken(tokens, stack, i, tok.value)) return true
  }
  const root = stack[0]

  if (root?.parenDepth !== 0 || stack.length !== 1) return true
  if (checkStatementRange(tokens, root.segmentStart, tokens.length, root)) return true

  return root.hasPosOut && root.hasNegOffset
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

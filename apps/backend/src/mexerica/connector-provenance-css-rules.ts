// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
// Explicit safe-literal CSS declaration & selector rules with vendor-prefix normalization (MEP-900).

import { asciiLower } from './connector-provenance-entities'

import type { CssDecl } from './connector-provenance-css-lexer'

const VENDOR_PREFIX = /^-(?:webkit|moz|ms|o)-/u
const CSS_DYNAMIC_FUNC = /\b(?:var|env|attr)\s*\(/iu
const CSS_ALPHA_NUMBER = /^[+-]?(?:\d+(?:\.\d+)?|\.\d+)(?:e[+-]?\d+)?$/iu
const CSS_ALPHA_PERCENT = /^[+-]?(?:\d+(?:\.\d+)?|\.\d+)(?:e[+-]?\d+)?%$/iu
const HIDDEN_ZERO_VAL = /^0(?:\.0+)?(?:[a-z%]{1,4})?$/iu
const ZERO_SCALAR = /^0(?:\.0+)?$/u
const HIDDEN_SCALE_ZERO = /\bscale[xy]?\s*\(\s*0(?:\.0+)?\s*[,)]/iu
const HIDDEN_COLOR_TRANSPARENT = /\btransparent\b/iu
const HIDDEN_RGBA_ZERO = /(?:rgba|hsla)\s*\([^()]{1,40},\s*0(?:\.0+)?%?\s*\)/iu
const HIDDEN_SLASH_ALPHA_ZERO = /(?:rgb|hsl)a?\s*\([^()]{1,40}\/\s*0(?:\.0+)?%?\s*\)/iu
const HIDDEN_HEX_ALPHA_ZERO = /^#[0-9a-f]{3}(?:0|[0-9a-f]{3}00)\b/iu
const NEGATIVE_NUM_VAL = /(?:^|\s)-\s*(?:\d|\.)/u
const CSS_ATTR_UNSAFE = /\[\s*(?:data-|style\b)/iu
const SAFE_DISPLAY_VALUES = new Set(
  'block inline inline-block flex inline-flex grid inline-grid table table-row table-cell table-caption table-row-group table-header-group table-footer-group table-column table-column-group list-item flow-root contents'.split(
    ' ',
  ),
)
const SAFE_POSITION_VALUES = new Set('static relative absolute fixed sticky'.split(' '))
const UNSAFE_ALWAYS_PROPS = new Set(
  'all clip clip-path filter backdrop-filter zoom mix-blend-mode mask mask-image transform translate'.split(
    ' ',
  ),
)
const ZERO_DIM_PROPS = new Set('font-size line-height height width max-height max-width'.split(' '))
const OFFSET_PROPS = new Set(
  'left right top bottom inset inset-inline inset-block inset-inline-start inset-inline-end inset-block-start inset-block-end'.split(
    ' ',
  ),
)
const MARGIN_PROPS = new Set(
  'margin margin-left margin-right margin-top margin-bottom margin-inline margin-block margin-inline-start margin-inline-end margin-block-start margin-block-end'.split(
    ' ',
  ),
)
const SENSITIVE_STYLE_PROPS = new Set(
  'display visibility content-visibility opacity all clip clip-path transform translate scale filter backdrop-filter mix-blend-mode mask mask-image zoom width height max-width max-height min-width min-height font font-size line-height position left right top bottom inset inset-inline inset-block inset-inline-start inset-inline-end inset-block-start inset-block-end margin margin-left margin-right margin-top margin-bottom margin-inline margin-block margin-inline-start margin-inline-end margin-block-start margin-block-end overflow overflow-x overflow-y pointer-events text-indent color text-fill-color background background-color background-image'.split(
    ' ',
  ),
)
const UNSAFE_CSS_SELECTOR_FRAGMENTS =
  '* ~ + [data- [style :root :last-child :last-of-type :nth-last-child :nth-last-of-type :is( :where( :has('.split(
    ' ',
  )
const UNSAFE_CSS_TYPE_TAGS = new Set(['html', 'body', 'p'])

function normalizeCssProp(rawProp: string): string {
  return rawProp.replace(VENDOR_PREFIX, '')
}

function stripImportant(val: string): string {
  const lower = asciiLower(val).trim()
  const bang = lower.lastIndexOf('!')

  return bang >= 0 && lower.slice(bang + 1).trim() === 'important'
    ? lower.slice(0, bang).trim()
    : lower
}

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

function isSafeOffsetValue(normalizedVal: string): boolean {
  if (!normalizedVal) return false

  return normalizedVal.split(/\s+/u).every((tok) => tok === 'auto' || HIDDEN_ZERO_VAL.test(tok))
}

function hasZeroFontShorthand(normalizedVal: string): boolean {
  for (const part of normalizedVal.split(/\s+/u)) {
    const slash = part.indexOf('/')
    const sizeToken = slash >= 0 ? part.slice(0, slash) : part
    const lineHeightToken = slash >= 0 ? part.slice(slash + 1) : ''

    if (HIDDEN_ZERO_VAL.test(sizeToken)) return true
    if (lineHeightToken && HIDDEN_ZERO_VAL.test(lineHeightToken)) return true
  }

  return false
}

function isUnsafePropSpecific(prop: string, rawVal: string, normVal: string): boolean {
  if (prop === 'display') return !SAFE_DISPLAY_VALUES.has(normVal)
  if (prop === 'visibility' || prop === 'content-visibility') return normVal !== 'visible'
  if (prop === 'position') return !SAFE_POSITION_VALUES.has(normVal)
  if (prop === 'opacity') return !isOpaqueAlphaValue(rawVal)
  if (prop === 'font') return hasZeroFontShorthand(normVal)
  if (ZERO_DIM_PROPS.has(prop)) return HIDDEN_ZERO_VAL.test(normVal)
  if (OFFSET_PROPS.has(prop)) return !isSafeOffsetValue(normVal)
  if (MARGIN_PROPS.has(prop)) return NEGATIVE_NUM_VAL.test(normVal)
  if (prop === 'scale') return hasZeroScaleValue(normVal)
  if (prop === 'color' || prop === 'text-fill-color') return hasHiddenColorValue(normVal)
  if (prop === 'text-indent') return NEGATIVE_NUM_VAL.test(normVal)

  return HIDDEN_SCALE_ZERO.test(normVal)
}

/** Validates a CSS declaration (normalizing vendor prefixes) against explicit safe-literal rules. */
export function isUnsafeCssDeclaration({ prop: rawProp, val }: CssDecl): boolean {
  const prop = normalizeCssProp(rawProp)

  if (UNSAFE_ALWAYS_PROPS.has(prop) || prop.startsWith('mask-') || prop.startsWith('clip-')) {
    return true
  }
  if (SENSITIVE_STYLE_PROPS.has(prop) && CSS_DYNAMIC_FUNC.test(val)) return true

  return isUnsafePropSpecific(prop, val, stripImportant(val))
}

/** Rejects CSS selectors that can target the provenance footer or its ancestor chain. */
export function isUnsafeCssSelector(selector: string): boolean {
  const trimmed = selector.trim()

  if (!trimmed || CSS_ATTR_UNSAFE.test(trimmed)) return true
  if (UNSAFE_CSS_SELECTOR_FRAGMENTS.some((frag) => trimmed.includes(frag))) return true
  for (const part of trimmed.split(/[\s>]+/u)) {
    const match = /^[a-z][a-z\d-]*/u.exec(part)

    if (match && UNSAFE_CSS_TYPE_TAGS.has(match[0])) return true
  }

  return false
}

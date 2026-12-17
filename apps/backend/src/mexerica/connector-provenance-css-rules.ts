// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
// Explicit safe-literal CSS declaration & selector rules with vendor/alias normalization & scalar parsing (MEP-900).

import { asciiLower } from './connector-provenance-entities'

import type { CssDecl } from './connector-provenance-css-lexer'

type CssScalar = {
  value: number
  unit: string
}

const VENDOR_PREFIX = /^-(?:webkit|moz|ms|o|khtml)-/u
const CSS_DYNAMIC_FUNC = /\b(?:var|env|attr)\s*\(/iu
const CSS_MATH_FUNC = /\b(?:calc|min|max|clamp)\s*\(/iu
const CSS_SCALAR_TOKEN = /^([+-]?(?:\d+(?:\.\d+)?|\.\d+)(?:e[+-]?\d+)?)([a-z%]*)$/iu
const HIDDEN_SCALE_ZERO = /\bscale[xy]?\s*\(\s*[+-]?0(?:\.0+)?%?\s*[,)]/iu
const HIDDEN_COLOR_TRANSPARENT = /\btransparent\b/iu
const HIDDEN_RGBA_ZERO = /(?:rgba|hsla)\s*\([^()]{1,40},\s*0(?:\.0+)?%?\s*\)/iu
const HIDDEN_SLASH_ALPHA_ZERO = /(?:rgb|hsl)a?\s*\([^()]{1,40}\/\s*0(?:\.0+)?%?\s*\)/iu
const HIDDEN_HEX_ALPHA_ZERO = /^#[0-9a-f]{3}(?:0|[0-9a-f]{3}00)\b/iu
const CSS_ATTR_UNSAFE = /\[\s*(?:data-|style\b)/iu
const MIN_VISIBLE_SCALE = 0.05
const CSS_PROP_ALIASES: Readonly<Record<string, string>> = {
  'margin-start': 'margin-inline-start',
  'margin-end': 'margin-inline-end',
  'margin-before': 'margin-block-start',
  'margin-after': 'margin-block-end',
  'padding-start': 'padding-inline-start',
  'padding-end': 'padding-inline-end',
  'padding-before': 'padding-block-start',
  'padding-after': 'padding-block-end',
  'border-start': 'border-inline-start',
  'border-end': 'border-inline-end',
  'border-before': 'border-block-start',
  'border-after': 'border-block-end',
  'border-start-color': 'border-inline-start-color',
  'border-end-color': 'border-inline-end-color',
  'border-before-color': 'border-block-start-color',
  'border-after-color': 'border-block-end-color',
  'border-start-width': 'border-inline-start-width',
  'border-end-width': 'border-inline-end-width',
  'border-before-width': 'border-block-start-width',
  'border-after-width': 'border-block-end-width',
  'logical-width': 'inline-size',
  'logical-height': 'block-size',
  'max-logical-width': 'max-inline-size',
  'max-logical-height': 'max-block-size',
  'min-logical-width': 'min-inline-size',
  'min-logical-height': 'min-block-size',
}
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
const ZERO_DIM_PROPS = new Set(
  'font-size line-height height width max-height max-width inline-size block-size max-inline-size max-block-size'.split(
    ' ',
  ),
)
const OFFSET_PROPS = new Set('left right top bottom inset'.split(' '))
const GEOMETRY_PROPS = new Set(
  'scale width height min-width min-height max-width max-height inline-size block-size min-inline-size min-block-size max-inline-size max-block-size font-size font line-height text-indent opacity'.split(
    ' ',
  ),
)
const SENSITIVE_STYLE_PROPS = new Set(
  'display visibility content-visibility opacity all clip clip-path transform translate scale filter backdrop-filter mix-blend-mode mask mask-image zoom width height max-width max-height min-width min-height inline-size block-size max-inline-size max-block-size min-inline-size min-block-size font font-size line-height position left right top bottom inset overflow overflow-x overflow-y pointer-events text-indent color text-fill-color box-sizing'.split(
    ' ',
  ),
)
const UNSAFE_CSS_SELECTOR_FRAGMENTS =
  '* ~ + [data- [style :root :last-child :last-of-type :nth-last-child :nth-last-of-type :is( :where( :has('.split(
    ' ',
  )
const UNSAFE_CSS_TYPE_TAGS = new Set(['html', 'body', 'p'])

function normalizeCssProp(rawProp: string): string {
  const unprefixed = rawProp.replace(VENDOR_PREFIX, '')

  return CSS_PROP_ALIASES[unprefixed] ?? unprefixed
}

function isMarginProp(prop: string): boolean {
  return prop === 'margin' || prop.startsWith('margin-')
}

function isBackgroundProp(prop: string): boolean {
  return prop === 'background' || prop.startsWith('background-')
}

function isOffsetProp(prop: string): boolean {
  return OFFSET_PROPS.has(prop) || prop.startsWith('inset-')
}

function isGeometryProp(prop: string): boolean {
  return GEOMETRY_PROPS.has(prop) || isMarginProp(prop) || isOffsetProp(prop)
}

function stripImportant(val: string): string {
  const lower = asciiLower(val).trim()
  const bang = lower.lastIndexOf('!')

  return bang >= 0 && lower.slice(bang + 1).trim() === 'important'
    ? lower.slice(0, bang).trim()
    : lower
}

function parseCssScalar(token: string): CssScalar | null {
  const match = CSS_SCALAR_TOKEN.exec(token)

  if (!match) return null
  const value = Number.parseFloat(match[1] ?? '')

  return Number.isFinite(value) ? { value, unit: match[2] ?? '' } : null
}

function isOpaqueAlphaValue(normVal: string): boolean {
  const scalar = parseCssScalar(normVal)

  if (!scalar) return false
  if (scalar.unit === '%') return scalar.value >= 100

  return scalar.unit === '' && scalar.value >= 1
}

function hasHiddenColorValue(val: string): boolean {
  return (
    HIDDEN_COLOR_TRANSPARENT.test(val) ||
    HIDDEN_RGBA_ZERO.test(val) ||
    HIDDEN_SLASH_ALPHA_ZERO.test(val) ||
    HIDDEN_HEX_ALPHA_ZERO.test(val)
  )
}

function isSafeScaleValue(normVal: string): boolean {
  if (normVal === 'none') return true
  if (!normVal) return false
  const parts = normVal.split(/\s+/u)

  if (parts.length > 3) return false

  return parts.every((part) => {
    const scalar = parseCssScalar(part)

    if (!scalar || (scalar.unit !== '' && scalar.unit !== '%')) return false
    const factor = scalar.unit === '%' ? scalar.value / 100 : scalar.value

    return Math.abs(factor) >= MIN_VISIBLE_SCALE
  })
}

function isSafeMarginValue(normVal: string): boolean {
  if (!normVal) return false

  return normVal.split(/\s+/u).every((tok) => {
    if (tok === 'auto') return true
    const scalar = parseCssScalar(tok)

    return scalar !== null && scalar.value >= 0
  })
}

function isSafeOffsetValue(normVal: string): boolean {
  if (!normVal) return false

  return normVal.split(/\s+/u).every((tok) => {
    if (tok === 'auto') return true
    const scalar = parseCssScalar(tok)

    return scalar !== null && scalar.value === 0
  })
}

function hasZeroDimensionValue(normVal: string): boolean {
  const scalar = parseCssScalar(normVal)

  return scalar !== null && scalar.value <= 0
}

function hasNegativeScalar(normVal: string): boolean {
  return normVal.split(/\s+/u).some((tok) => {
    const scalar = parseCssScalar(tok)

    return scalar !== null && scalar.value < 0
  })
}

function hasZeroFontShorthand(normVal: string): boolean {
  for (const part of normVal.split(/\s+/u)) {
    const slash = part.indexOf('/')
    const sizeToken = slash >= 0 ? part.slice(0, slash) : part
    const lineHeightToken = slash >= 0 ? part.slice(slash + 1) : ''

    if (hasZeroDimensionValue(sizeToken)) return true
    if (lineHeightToken && hasZeroDimensionValue(lineHeightToken)) return true
  }

  return false
}

function isUnsafePropSpecific(prop: string, normVal: string): boolean {
  if (prop === 'display') return !SAFE_DISPLAY_VALUES.has(normVal)
  if (prop === 'visibility' || prop === 'content-visibility') return normVal !== 'visible'
  if (prop === 'position') return !SAFE_POSITION_VALUES.has(normVal)
  if (prop === 'opacity') return !isOpaqueAlphaValue(normVal)
  if (prop === 'font') return hasZeroFontShorthand(normVal)
  if (ZERO_DIM_PROPS.has(prop)) return hasZeroDimensionValue(normVal)
  if (isOffsetProp(prop)) return !isSafeOffsetValue(normVal)
  if (isMarginProp(prop)) return !isSafeMarginValue(normVal)
  if (prop === 'scale') return !isSafeScaleValue(normVal)
  if (prop === 'color' || prop === 'text-fill-color') return hasHiddenColorValue(normVal)
  if (prop === 'text-indent') return hasNegativeScalar(normVal)

  return HIDDEN_SCALE_ZERO.test(normVal)
}

/** Validates a CSS declaration (normalizing vendor prefixes & aliases) against explicit safe-literal rules. */
export function isUnsafeCssDeclaration({ prop: rawProp, val }: CssDecl): boolean {
  const prop = normalizeCssProp(rawProp)

  if (UNSAFE_ALWAYS_PROPS.has(prop) || prop.startsWith('mask-') || prop.startsWith('clip-')) {
    return true
  }
  const blocksDynamic =
    SENSITIVE_STYLE_PROPS.has(prop) ||
    isMarginProp(prop) ||
    isBackgroundProp(prop) ||
    isOffsetProp(prop)

  if (blocksDynamic && CSS_DYNAMIC_FUNC.test(val)) return true
  if (isGeometryProp(prop) && CSS_MATH_FUNC.test(val)) return true

  return isUnsafePropSpecific(prop, stripImportant(val))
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

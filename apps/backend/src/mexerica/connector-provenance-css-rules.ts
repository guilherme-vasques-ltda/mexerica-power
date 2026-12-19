// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
// Allowlist-first CSS declaration rules with vendor/alias Map & scalar parsing (MEP-900).

import {
  BASE_DIM_PROPS,
  CSS_PROP_ALIASES,
  GEOMETRY_PROPS,
  MAX_DIM_PROPS,
  MIN_DIM_PROPS,
  NONE_ONLY_PROPS,
  OFFSET_PROPS,
  OUT_OF_BOX_PREFIXES,
  OUT_OF_BOX_PROPS,
  OVERFLOW_SINGLE_PROPS,
  SAFE_BOX_DIM_KEYWORDS,
  SAFE_DISPLAY_VALUES,
  SAFE_FONT_SIZE_KEYWORDS,
  SAFE_MAX_DIM_KEYWORDS,
  SAFE_POSITION_VALUES,
  SENSITIVE_STYLE_PROPS,
  UNSAFE_ALWAYS_PROPS,
  UNSAFE_PROP_PREFIXES,
} from './connector-provenance-css-tables'
import { asciiLower } from './connector-provenance-entities'

import type { CssDecl } from './connector-provenance-css-lexer'

type CssScalar = {
  value: number
  unit: string
}

const VENDOR_PREFIX = /^-(?:webkit|moz|ms|o|khtml)-/u
const CSS_DYNAMIC_FUNC = /\b(?:var|env|attr)\s*\(/iu
const CSS_ANY_FUNC = /[a-z-]\s*\(/iu
const CSS_SCALAR_TOKEN = /^([+-]?(?:\d+(?:\.\d+)?|\.\d+)(?:e[+-]?\d+)?)([a-z%]*)$/iu
const HIDDEN_SCALE_ZERO = /\bscale[xy]?\s*\(\s*[+-]?0(?:\.0+)?%?\s*[,)]/iu
const HIDDEN_COLOR_TRANSPARENT = /\btransparent\b/iu
const HIDDEN_RGBA_ZERO = /(?:rgba|hsla)\s*\([^()]{1,40},\s*0(?:\.0+)?%?\s*\)/iu
const HIDDEN_SLASH_ALPHA_ZERO = /(?:rgb|hsl)a?\s*\([^()]{1,40}\/\s*0(?:\.0+)?%?\s*\)/iu
const HIDDEN_HEX_ALPHA_ZERO = /^#[0-9a-f]{3}(?:0|[0-9a-f]{3}00)\b/iu

function normalizeCssProp(rawProp: string): string {
  const unprefixed = rawProp.replace(VENDOR_PREFIX, '')

  return CSS_PROP_ALIASES.get(unprefixed) ?? unprefixed
}

function isMarginProp(prop: string): boolean {
  return prop === 'margin' || prop.startsWith('margin-')
}

function isPaddingProp(prop: string): boolean {
  return prop === 'padding' || prop.startsWith('padding-')
}

function isBackgroundProp(prop: string): boolean {
  return prop === 'background' || prop.startsWith('background-')
}

function isOffsetProp(prop: string): boolean {
  return OFFSET_PROPS.has(prop) || prop.startsWith('inset-')
}

function isGeometryProp(prop: string): boolean {
  return GEOMETRY_PROPS.has(prop) || isMarginProp(prop) || isPaddingProp(prop) || isOffsetProp(prop)
}

function isAlwaysUnsafeProp(prop: string): boolean {
  if (UNSAFE_ALWAYS_PROPS.has(prop) || UNSAFE_PROP_PREFIXES.some((p) => prop.startsWith(p))) {
    return true
  }

  return prop.startsWith('text-decoration-') && prop !== 'text-decoration-line'
}

function isOutOfBoxProp(prop: string): boolean {
  return (
    OUT_OF_BOX_PROPS.has(prop) ||
    OUT_OF_BOX_PREFIXES.some((p) => prop.startsWith(p)) ||
    isOffsetProp(prop) ||
    isMarginProp(prop)
  )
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

    if (!scalar) return false

    return scalar.unit === '%' ? scalar.value === 100 : scalar.unit === '' && scalar.value === 1
  })
}

function isSafeNonNegativeTokens(normVal: string, allowAuto: boolean): boolean {
  if (!normVal) return false

  return normVal.split(/\s+/u).every((tok) => {
    if (allowAuto && tok === 'auto') return true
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

function isSafeBoxDimension(prop: string, normVal: string): boolean {
  if (!normVal) return false
  if (MAX_DIM_PROPS.has(prop)) {
    if (SAFE_MAX_DIM_KEYWORDS.has(normVal)) return true
    const scalar = parseCssScalar(normVal)

    return scalar !== null && scalar.unit !== '' && scalar.value > 0
  }
  if (SAFE_BOX_DIM_KEYWORDS.has(normVal)) return true
  const scalar = parseCssScalar(normVal)

  if (!scalar) return false
  if (MIN_DIM_PROPS.has(prop)) {
    return scalar.value >= 0 && (scalar.value === 0 || scalar.unit !== '')
  }

  return scalar.unit !== '' && scalar.value > 0
}

function isSafeFontSizeValue(normVal: string): boolean {
  if (SAFE_FONT_SIZE_KEYWORDS.has(normVal)) return true
  const scalar = parseCssScalar(normVal)

  return scalar !== null && scalar.unit !== '' && scalar.value > 0
}

function isSafeLineHeightValue(normVal: string): boolean {
  if (normVal === 'normal') return true
  const scalar = parseCssScalar(normVal)

  return scalar !== null && scalar.value > 0
}

function isSafeFontShorthand(normVal: string): boolean {
  if (!normVal) return false
  let hasPositiveSize = false

  for (const part of normVal.split(/\s+/u)) {
    const slash = part.indexOf('/')
    const sizeToken = slash >= 0 ? part.slice(0, slash) : part
    const lineHeightToken = slash >= 0 ? part.slice(slash + 1) : ''
    const sizeScalar = parseCssScalar(sizeToken)

    if (sizeScalar !== null) {
      if (sizeScalar.value <= 0) return false
      if (sizeScalar.unit !== '') hasPositiveSize = true
    } else if (SAFE_FONT_SIZE_KEYWORDS.has(sizeToken)) {
      hasPositiveSize = true
    }
    if (lineHeightToken && !isSafeLineHeightValue(lineHeightToken)) return false
  }

  return hasPositiveSize
}

function isSafeTextIndentValue(normVal: string): boolean {
  if (!normVal) return false

  return normVal.split(/\s+/u).every((tok) => {
    if (tok === 'each-line' || tok === 'hanging') return true
    const scalar = parseCssScalar(tok)

    return scalar !== null && scalar.value >= 0
  })
}

function isSafeOverflowValue(prop: string, normVal: string): boolean {
  if (prop !== 'overflow') return normVal === 'visible'
  const parts = normVal.split(/\s+/u)

  return (parts.length === 1 || parts.length === 2) && parts.every((tok) => tok === 'visible')
}

function isUnsafeDimensionOrTextProp(prop: string, normVal: string): boolean | null {
  if (BASE_DIM_PROPS.has(prop) || MAX_DIM_PROPS.has(prop) || MIN_DIM_PROPS.has(prop)) {
    return !isSafeBoxDimension(prop, normVal)
  }
  if (prop === 'font-size') return !isSafeFontSizeValue(normVal)
  if (prop === 'line-height') return !isSafeLineHeightValue(normVal)
  if (prop === 'font') return !isSafeFontShorthand(normVal)
  if (prop === 'text-indent') return !isSafeTextIndentValue(normVal)
  if (NONE_ONLY_PROPS.has(prop)) return normVal !== 'none'
  if (prop === 'z-index') return normVal !== 'auto'
  if (prop === 'overflow' || OVERFLOW_SINGLE_PROPS.has(prop)) {
    return !isSafeOverflowValue(prop, normVal)
  }

  return null
}

function isUnsafePropSpecific(prop: string, normVal: string): boolean {
  const dimResult = isUnsafeDimensionOrTextProp(prop, normVal)

  if (dimResult !== null) return dimResult
  if (prop === 'display') return !SAFE_DISPLAY_VALUES.has(normVal)
  if (prop === 'visibility' || prop === 'content-visibility') return normVal !== 'visible'
  if (prop === 'position') return !SAFE_POSITION_VALUES.has(normVal)
  if (prop === 'opacity') return !isOpaqueAlphaValue(normVal)
  if (isOffsetProp(prop)) return !isSafeOffsetValue(normVal)
  if (isMarginProp(prop)) return !isSafeNonNegativeTokens(normVal, true)
  if (isPaddingProp(prop)) return !isSafeNonNegativeTokens(normVal, false)
  if (prop === 'scale') return !isSafeScaleValue(normVal)
  if (prop === 'text-fill-color') return normVal !== 'currentcolor'
  if (prop === 'color') return hasHiddenColorValue(normVal)

  return HIDDEN_SCALE_ZERO.test(normVal)
}

/**
 * Validates a CSS declaration (normalizing vendor prefixes & aliases) against allowlist-first rules.
 * When `outOfBoxOnly` is true, checks only properties that can escape the element's box or overlap
 * siblings (e.g. `position`, offsets, `z-index`, `box-shadow`, `outline*`, `border-image*`,
 * negative `margin*`, `transform`/`rotate`/`translate`/`scale`/`offset*`, `filter`, `all`).
 */
export function isUnsafeCssDeclaration(
  { prop: rawProp, val }: CssDecl,
  outOfBoxOnly = false,
): boolean {
  const prop = normalizeCssProp(rawProp)

  if (outOfBoxOnly && !isOutOfBoxProp(prop)) return false
  if (isAlwaysUnsafeProp(prop)) return true
  const blocksDynamic =
    SENSITIVE_STYLE_PROPS.has(prop) ||
    isMarginProp(prop) ||
    isPaddingProp(prop) ||
    isBackgroundProp(prop) ||
    isOffsetProp(prop)

  if (blocksDynamic && CSS_DYNAMIC_FUNC.test(val)) return true
  if (isGeometryProp(prop) && CSS_ANY_FUNC.test(val)) return true

  return isUnsafePropSpecific(prop, stripImportant(val))
}

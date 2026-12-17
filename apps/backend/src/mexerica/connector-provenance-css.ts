// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
// Fail-closed CSS inline-style, `<style>` stylesheet, and `<link>` stylesheet checks (MEP-900).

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
const CSS_VISUAL_OBFUSCATION = /(?:filter|backdrop-filter|zoom|mix-blend-mode)\s*:/iu
const UNSAFE_CSS_SELECTOR_FRAGMENTS = [
  '*',
  '~',
  '+',
  '[data-',
  '[style',
  ':root',
  ':last-child',
  ':last-of-type',
  ':nth-last-child',
  ':nth-last-of-type',
  ':is(',
  ':where(',
  ':has(',
]
const UNSAFE_CSS_TYPE_TAGS = new Set(['html', 'body', 'p'])

/** 1:1 ASCII-only lowercasing so UTF-16 offsets stay exact (e.g. Turkish 'İ' never expands). */
export function asciiLower(value: string): string {
  return value.replace(/[A-Z]/gu, (ch) => String.fromCharCode(ch.charCodeAt(0) + 32))
}

/** Rejects `<link>` tags that load external stylesheets or CSS resources. */
export function isUnsafeExternalStyleLink(
  rel: string | null,
  asAttr: string | null,
  typeAttr: string | null,
): boolean {
  const relTokens = asciiLower(rel ?? '')
    .trim()
    .split(/\s+/u)
    .filter(Boolean)

  if (relTokens.includes('stylesheet')) return true
  if (asciiLower(asAttr ?? '').trim() === 'style') return true

  return asciiLower(typeAttr ?? '').includes('css')
}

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

function isUnsafeCssSelector(selector: string): boolean {
  const trimmed = selector.trim()

  if (!trimmed) return false
  if (UNSAFE_CSS_SELECTOR_FRAGMENTS.some((frag) => trimmed.includes(frag))) return true
  for (const part of trimmed.split(/[\s>]+/u)) {
    const match = /^[a-z][a-z0-9-]*/u.exec(part)

    if (match && UNSAFE_CSS_TYPE_TAGS.has(match[0])) return true
  }

  return false
}

function hasUnsafeStyleSelectors(lowered: string): boolean {
  let prelude = ''
  let i = 0

  while (i < lowered.length) {
    const ch = lowered[i] ?? ''

    if (ch === '{') {
      const trimmed = prelude.trim()

      prelude = ''
      if (trimmed.startsWith('@')) {
        i += 1
        continue
      }
      if (trimmed.split(',').some(isUnsafeCssSelector)) return true
      const closeBrace = lowered.indexOf('}', i + 1)

      if (closeBrace < 0) return true
      i = closeBrace + 1
      continue
    }
    if (ch === '}' || ch === ';') {
      prelude = ''
      i += 1
      continue
    }
    prelude += ch
    i += 1
  }

  return false
}

/**
 * Returns true if a `<style>` sheet contains CSS rules that could hide, obscure, or override the
 * stamped provenance footer or its ancestor chain (`html`, `body`, `:root`, `*`, `p`, sibling
 * combinators, `:last-child`, `!important`, `@import`, escapes, unclosed comments, or hiding
 * declarations). Benign scoped styles (e.g. `.x{color:red}`) pass.
 */
export function hasUnsafeStyleSheet(css: string): boolean {
  const clean = stripCssCommentsOrFail(css)

  if (clean === null) return true
  const lowered = asciiLower(clean)

  if (
    lowered.includes('@import') ||
    lowered.includes('data-mexerica-provenance') ||
    CSS_IMPORTANT.test(clean) ||
    CSS_VISUAL_OBFUSCATION.test(clean) ||
    hasUnsafeStyleSelectors(lowered)
  ) {
    return true
  }
  const offscreen =
    HIDDEN_TEXT_INDENT.test(clean) || (CSS_POSITION_OUT.test(clean) && CSS_NEG_OFFSET.test(clean))

  return hasHiddenStyleValue(clean) || HIDDEN_ZERO_DIM.test(clean) || offscreen
}

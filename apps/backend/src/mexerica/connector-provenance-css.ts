// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
// Fail-closed CSS inline-style, `<style>` stylesheet, `<link>` stylesheet & HTML5 entity checks (MEP-900).

const CSS_COMMENT = /\/\*[\s\S]*?\*\//gu
const HIDDEN_DISPLAY = /display\s*:\s*none/iu
const HIDDEN_VISIBILITY = /visibility\s*:\s*(?:hidden|collapse)/iu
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
const CSS_ANCESTOR_VISUAL_EFFECT =
  /(?:filter|backdrop-filter|zoom|mix-blend-mode|mask(?:-image)?|transform)\s*:/iu
const CSS_OPACITY_DECL = /(?:^|[;{\s])opacity\s*:\s*([^;}"']+)/giu
const CSS_ALPHA_NUMBER = /^[+-]?(?:\d+(?:\.\d+)?|\.\d+)(?:e[+-]?\d+)?$/iu
const CSS_ALPHA_PERCENT = /^[+-]?(?:\d+(?:\.\d+)?|\.\d+)(?:e[+-]?\d+)?%$/iu
const HTML_ENTITY_REF = /&(?:#[xX]([0-9a-fA-F]+);?|#(\d+);?|([a-zA-Z][a-zA-Z\d]*)(;?))/gu
const UNRESOLVED_NAMED_ENTITY = /&[a-zA-Z][a-zA-Z\d]*;/u
const ATTR_CONTINUATION = /^[a-zA-Z\d=]/u
const LEGACY_UNTERMINATED_ENTITIES = new Set(
  'amp AMP lt LT gt GT quot QUOT nbsp copy COPY reg REG'.split(' '),
)

function buildCodePointMap(spec: string): Map<number, number> {
  return new Map(
    spec.split(' ').map((pair) => {
      const [k, v] = pair.split(':')

      return [Number.parseInt(k ?? '0', 16), Number.parseInt(v ?? '0', 16)]
    }),
  )
}

function buildEntityMap(spec: string): Map<string, string> {
  return new Map(
    spec.split(' ').map((pair) => {
      const [k, hex] = pair.split(':')

      return [k ?? '', String.fromCodePoint(Number.parseInt(hex ?? '0', 16))]
    }),
  )
}

const WHATWG_C1_MAP = buildCodePointMap(
  '80:20ac 82:201a 83:192 84:201e 85:2026 86:2020 87:2021 88:2c6 89:2030 8a:160 8b:2039 8c:152 8e:17d 91:2018 92:2019 93:201c 94:201d 95:2022 96:2013 97:2014 98:2dc 99:2122 9a:161 9b:203a 9c:153 9e:17e 9f:178',
)
const NAMED_HTML_ENTITIES = buildEntityMap(
  'amp:26 AMP:26 lt:3c LT:3c gt:3e GT:3e quot:22 QUOT:22 apos:27 colon:3a semi:3b Tab:9 NewLine:a nbsp:a0 sol:2f bsol:5c lpar:28 rpar:29 lsqb:5b rsqb:5d lcub:7b rcub:7d excl:21 num:23 percnt:25 ast:2a plus:2b comma:2c period:2e equals:3d tilde:7e lowbar:5f hyphen:2010 dash:2010 copy:a9 COPY:a9 reg:ae REG:ae trade:2122 mdash:2014 ndash:2013 hellip:2026 aacute:e1 Aacute:c1 agrave:e0 Agrave:c0 acirc:e2 Acirc:c2 atilde:e3 Atilde:c3 ccedil:e7 Ccedil:c7 eacute:e9 Eacute:c9 ecirc:ea Ecirc:ca iacute:ed Iacute:cd ntilde:f1 Ntilde:d1 oacute:f3 Oacute:d3 ocirc:f4 Ocirc:c4 otilde:f5 Otilde:d5 uacute:fa Uacute:da uuml:fc Uuml:dc',
)
const UNSAFE_CSS_SELECTOR_FRAGMENTS =
  '* ~ + [data- [style :root :last-child :last-of-type :nth-last-child :nth-last-of-type :is( :where( :has('.split(
    ' ',
  )
const UNSAFE_CSS_TYPE_TAGS = new Set(['html', 'body', 'p'])

/** 1:1 ASCII-only lowercasing so UTF-16 offsets stay exact (e.g. Turkish 'İ' never expands). */
export function asciiLower(value: string): string {
  return value.replace(/[A-Z]/gu, (ch) => String.fromCharCode(ch.charCodeAt(0) + 32))
}

function codePointFromEntity(raw: string, radix: number): string {
  const stripped = raw.replace(/^0+/u, '') || '0'
  const maxDigits = radix === 16 ? 6 : 7

  if (stripped.length > maxDigits) return '\ufffd'
  const cp = Number.parseInt(stripped, radix)

  if (!Number.isFinite(cp) || cp <= 0 || cp > 0x10ffff || (cp >= 0xd800 && cp <= 0xdfff)) {
    return '\ufffd'
  }

  return String.fromCodePoint(WHATWG_C1_MAP.get(cp) ?? cp)
}

function decodeSingleEntityMatch(match: RegExpExecArray, source: string): string {
  const full = match[0]
  const [, hex, dec, named, semi] = match

  if (hex) return codePointFromEntity(hex, 16)
  if (dec) return codePointFromEntity(dec, 10)
  if (!named) return full
  if (!semi) {
    const nextCh = source[match.index + full.length] ?? ''

    if (ATTR_CONTINUATION.test(nextCh) || !LEGACY_UNTERMINATED_ENTITIES.has(named)) return full

    return NAMED_HTML_ENTITIES.get(named) ?? full
  }

  return NAMED_HTML_ENTITIES.get(named) ?? full
}

/**
 * WHATWG HTML5 attribute-context character-reference decoder: consumes unlimited leading zeros on
 * numeric refs, applies C1 control/surrogate clamping, and leaves unterminated `&name` followed by
 * `[A-Za-z0-9=]` literal (e.g. `&amp=` stays `&amp=`).
 */
export function decodeHtmlEntities(value: string): string {
  if (!value.includes('&')) return value
  let out = ''
  let cursor = 0

  for (const match of value.matchAll(HTML_ENTITY_REF)) {
    out += value.slice(cursor, match.index) + decodeSingleEntityMatch(match, value)
    cursor = match.index + match[0].length
  }

  return out + value.slice(cursor)
}

/** Rejects `<link>` tags that load external stylesheets or CSS resources (after entity decoding). */
export function isUnsafeExternalStyleLink(
  rel: string | null,
  asAttr: string | null,
  typeAttr: string | null,
): boolean {
  const decodedRel = decodeHtmlEntities(rel ?? '')
  const decodedAs = decodeHtmlEntities(asAttr ?? '')
  const decodedType = decodeHtmlEntities(typeAttr ?? '')

  if (
    UNRESOLVED_NAMED_ENTITY.test(decodedRel) ||
    UNRESOLVED_NAMED_ENTITY.test(decodedAs) ||
    UNRESOLVED_NAMED_ENTITY.test(decodedType)
  ) {
    return true
  }
  const relTokens = asciiLower(decodedRel).trim().split(/\s+/u).filter(Boolean)

  if (relTokens.includes('stylesheet')) return true
  if (asciiLower(decodedAs).trim() === 'style') return true

  return asciiLower(decodedType).includes('css')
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

function hasUnsafeOpacity(clean: string): boolean {
  for (const match of clean.matchAll(CSS_OPACITY_DECL)) {
    if (!isOpaqueAlphaValue(match[1] ?? '')) return true
  }

  return false
}

function hasUnsafeCssDeclarations(clean: string): boolean {
  const offscreen =
    HIDDEN_TEXT_INDENT.test(clean) || (CSS_POSITION_OUT.test(clean) && CSS_NEG_OFFSET.test(clean))

  return (
    HIDDEN_DISPLAY.test(clean) ||
    HIDDEN_VISIBILITY.test(clean) ||
    hasUnsafeOpacity(clean) ||
    HIDDEN_FONT_SIZE.test(clean) ||
    HIDDEN_ZERO_DIM.test(clean) ||
    HIDDEN_CONTENT_VISIBILITY.test(clean) ||
    HIDDEN_CLIP.test(clean) ||
    HIDDEN_SCALE_ZERO.test(clean) ||
    CSS_ANCESTOR_VISUAL_EFFECT.test(clean) ||
    hasHiddenColor(clean) ||
    offscreen
  )
}

/** Checks inline `style="..."` attributes (after HTML entity decoding) for hiding or visual effects. */
export function hasHiddenStyleValue(value: string): boolean {
  const decoded = decodeHtmlEntities(value)

  if (UNRESOLVED_NAMED_ENTITY.test(decoded)) return true
  const clean = stripCssCommentsOrFail(decoded)

  return clean === null || hasUnsafeCssDeclarations(clean)
}

function isUnsafeCssSelector(selector: string): boolean {
  const trimmed = selector.trim()

  if (!trimmed) return false
  if (UNSAFE_CSS_SELECTOR_FRAGMENTS.some((frag) => trimmed.includes(frag))) return true
  for (const part of trimmed.split(/[\s>]+/u)) {
    const match = /^[a-z][a-z\d-]*/u.exec(part)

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

/** Rejects `<style>` sheets that target ancestors/footer or contain hiding/obfuscation rules. */
export function hasUnsafeStyleSheet(css: string): boolean {
  const clean = stripCssCommentsOrFail(css)

  if (clean === null) return true
  const lowered = asciiLower(clean)

  if (
    lowered.includes('@import') ||
    lowered.includes('data-mexerica-provenance') ||
    CSS_IMPORTANT.test(clean) ||
    hasUnsafeStyleSelectors(lowered)
  ) {
    return true
  }

  return hasUnsafeCssDeclarations(clean)
}

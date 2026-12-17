// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
// WHATWG HTML5 attribute-context character-reference decoder (MEP-900).

const HTML_ENTITY_REF = /&(?:#[xX]([0-9a-fA-F]+);?|#(\d+);?|([a-zA-Z][a-zA-Z\d]*)(;?))/gu
const UNRESOLVED_NAMED_ENTITY = /&[a-zA-Z][a-zA-Z\d]*;/u
const ATTR_CONTINUATION = /^[a-zA-Z\d=]/u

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

// Complete WHATWG HTML5 legacy named character references allowed without a trailing semicolon (106 entries).
const LEGACY_HTML_ENTITIES = buildEntityMap(
  'amp:26 AMP:26 lt:3c LT:3c gt:3e GT:3e quot:22 QUOT:22 nbsp:a0 iexcl:a1 cent:a2 pound:a3 curren:a4 yen:a5 brvbar:a6 sect:a7 uml:a8 copy:a9 COPY:a9 ordf:aa laquo:ab not:ac shy:ad reg:ae REG:ae macr:af deg:b0 plusmn:b1 sup2:b2 sup3:b3 acute:b4 micro:b5 para:b6 middot:b7 cedil:b8 sup1:b9 ordm:ba raquo:bb frac14:bc frac12:bd frac34:be iquest:bf Agrave:c0 Aacute:c1 Acirc:c2 Atilde:c3 Auml:c4 Aring:c5 AElig:c6 Ccedil:c7 Egrave:c8 Eacute:c9 Ecirc:ca Euml:cb Igrave:cc Iacute:cd Icirc:ce Iuml:cf ETH:d0 Ntilde:d1 Ograve:d2 Oacute:d3 Ocirc:d4 Otilde:d5 Ouml:d6 times:d7 Oslash:d8 Ugrave:d9 Uacute:da Ucirc:db Uuml:dc Yacute:dd THORN:de szlig:df agrave:e0 aacute:e1 acirc:e2 atilde:e3 auml:e4 aring:e5 aelig:e6 ccedil:e7 egrave:e8 eacute:e9 ecirc:ea euml:eb igrave:ec iacute:ed icirc:ee iuml:ef eth:f0 ntilde:f1 ograve:f2 oacute:f3 ocirc:f4 otilde:f5 ouml:f6 divide:f7 oslash:f8 ugrave:f9 uacute:fa ucirc:fb uuml:fc yacute:fd thorn:fe yuml:ff',
)

// Additional semicolon-terminated HTML5 named character references (ASCII punctuation, whitespace & common typography).
const SEMICOLON_ONLY_ENTITIES = buildEntityMap(
  'apos:27 colon:3a semi:3b Tab:9 NewLine:a sol:2f bsol:5c lpar:28 rpar:29 lsqb:5b rsqb:5d lcub:7b rcub:7d excl:21 num:23 percnt:25 ast:2a plus:2b comma:2c period:2e equals:3d tilde:7e lowbar:5f hyphen:2010 dash:2010 trade:2122 mdash:2014 ndash:2013 hellip:2026',
)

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

    if (ATTR_CONTINUATION.test(nextCh)) return full

    return LEGACY_HTML_ENTITIES.get(named) ?? full
  }

  return LEGACY_HTML_ENTITIES.get(named) ?? SEMICOLON_ONLY_ENTITIES.get(named) ?? full
}

/**
 * WHATWG HTML5 attribute-context character-reference decoder: consumes unlimited leading zeros on
 * numeric refs, applies C1 control/surrogate clamping, decodes all 106 legacy un-semicoloned
 * entities when not followed by `[A-Za-z0-9=]` (so `&amp=` stays literal), and decodes
 * semicolon-terminated HTML5 named entities.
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

/** 1:1 ASCII-only lowercasing so UTF-16 offsets stay exact (e.g. Turkish 'İ' never expands). */
export function asciiLower(value: string): string {
  return value.replace(/[A-Z]/gu, (ch) => String.fromCharCode(ch.charCodeAt(0) + 32))
}

/** Returns true if any semicolon-terminated named entity remained undecoded (fail-closed guard). */
export function hasUnresolvedNamedEntity(value: string): boolean {
  return UNRESOLVED_NAMED_ENTITY.test(value)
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
    hasUnresolvedNamedEntity(decodedRel) ||
    hasUnresolvedNamedEntity(decodedAs) ||
    hasUnresolvedNamedEntity(decodedType)
  ) {
    return true
  }
  const relTokens = asciiLower(decodedRel).trim().split(/\s+/u).filter(Boolean)

  if (relTokens.includes('stylesheet')) return true
  if (asciiLower(decodedAs).trim() === 'style') return true

  return asciiLower(decodedType).includes('css')
}

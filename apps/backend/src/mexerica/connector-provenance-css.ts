// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
// Fail-closed CSS lexer/parser for inline `style`, `<style>`, and `<link>` checks (MEP-900).

import { renderNoStrings, splitTopLevelCss, tokenizeCss } from './connector-provenance-css-lexer'
import { decodeHtmlEntities, hasUnresolvedNamedEntity } from './connector-provenance-entities'

import type { CssToken } from './connector-provenance-css-lexer'

export { decodeHtmlEntities }

type CssDecl = {
  prop: string
  val: string
}

type ParsedDecl = { kind: 'empty' | 'invalid'; decl?: undefined } | { kind: 'decl'; decl: CssDecl }

const CSS_IMPORTANT = /!\s*important\b/iu
const CSS_ALPHA_NUMBER = /^[+-]?(?:\d+(?:\.\d+)?|\.\d+)(?:e[+-]?\d+)?$/iu
const CSS_ALPHA_PERCENT = /^[+-]?(?:\d+(?:\.\d+)?|\.\d+)(?:e[+-]?\d+)?%$/iu
const HIDDEN_DISPLAY_VAL = /\bnone\b/iu
const HIDDEN_VISIBILITY_VAL = /\b(?:hidden|collapse)\b/iu
const HIDDEN_ZERO_VAL = /^0(?:\.0+)?(?:px|em|rem|pt|%)?(?:\s*!\s*important)?$/iu
const HIDDEN_SCALE_ZERO = /\bscale[xy]?\s*\(\s*0(?:\.0+)?\s*[,)]/iu
const HIDDEN_COLOR_TRANSPARENT = /\btransparent\b/iu
const HIDDEN_RGBA_ZERO = /(?:rgba|hsla)\s*\([^()]{1,40},\s*0(?:\.0+)?%?\s*\)/iu
const HIDDEN_SLASH_ALPHA_ZERO = /(?:rgb|hsl)a?\s*\([^()]{1,40}\/\s*0(?:\.0+)?%?\s*\)/iu
const HIDDEN_HEX_ALPHA_ZERO = /^#[0-9a-f]{3}(?:0|[0-9a-f]{3}00)\b/iu
const CSS_POSITION_OUT_VAL = /\b(?:absolute|fixed)\b/iu
const CSS_ATTR_UNSAFE = /\[\s*(?:data-|style\b)/iu
const UNSAFE_EFFECT_PROPS = new Set(
  'clip clip-path filter backdrop-filter zoom mix-blend-mode mask mask-image transform'.split(' '),
)
const ZERO_DIM_PROPS = new Set('font-size height width max-height max-width'.split(' '))
const OFFSET_PROPS = new Set('left right top bottom'.split(' '))
const UNSAFE_CSS_SELECTOR_FRAGMENTS =
  '* ~ + [data- [style :root :last-child :last-of-type :nth-last-child :nth-last-of-type :is( :where( :has('.split(
    ' ',
  )
const UNSAFE_CSS_TYPE_TAGS = new Set(['html', 'body', 'p'])

/** 1:1 ASCII-only lowercasing so UTF-16 offsets stay exact (e.g. Turkish 'İ' never expands). */
export function asciiLower(value: string): string {
  return value.replace(/[A-Z]/gu, (ch) => String.fromCharCode(ch.charCodeAt(0) + 32))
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

function isUnsafeCssDeclaration({ prop, val }: CssDecl): boolean {
  if (UNSAFE_EFFECT_PROPS.has(prop)) return true
  if (prop === 'display') return HIDDEN_DISPLAY_VAL.test(val)
  if (prop === 'visibility') return HIDDEN_VISIBILITY_VAL.test(val)
  if (prop === 'opacity') return !isOpaqueAlphaValue(val)
  if (ZERO_DIM_PROPS.has(prop)) return HIDDEN_ZERO_VAL.test(val)
  if (prop === 'content-visibility') return /\bhidden\b/iu.test(val)
  if (prop === 'scale') return /^0(?:\.0+)?(?:\s|$)/u.test(val) || HIDDEN_SCALE_ZERO.test(val)
  if (prop === 'color') return hasHiddenColorValue(val)
  if (prop === 'text-indent') return val.startsWith('-')

  return HIDDEN_SCALE_ZERO.test(val)
}

function hasUnsafeDeclarations(decls: readonly CssDecl[]): boolean {
  let hasPosOut = false
  let hasNegOffset = false

  for (const decl of decls) {
    if (isUnsafeCssDeclaration(decl)) return true
    if (decl.prop === 'position' && CSS_POSITION_OUT_VAL.test(decl.val)) hasPosOut = true
    if (OFFSET_PROPS.has(decl.prop) && decl.val.startsWith('-')) hasNegOffset = true
  }

  return hasPosOut && hasNegOffset
}

function parseDeclaration(stmtTokens: readonly CssToken[]): ParsedDecl {
  if (!renderNoStrings(stmtTokens).trim()) return { kind: 'empty' }
  let parenDepth = 0
  let colonIdx = -1

  for (let i = 0; i < stmtTokens.length; i += 1) {
    const tok = stmtTokens[i]

    if (tok?.kind !== 'punct') continue
    if (tok.value === '(') parenDepth += 1
    else if (tok.value === ')') {
      parenDepth -= 1
      if (parenDepth < 0) return { kind: 'invalid' }
    } else if (tok.value === ':' && parenDepth === 0 && colonIdx < 0) {
      colonIdx = i
    }
  }
  if (parenDepth !== 0 || colonIdx < 0) return { kind: 'invalid' }
  const propTokens = stmtTokens.slice(0, colonIdx)

  if (propTokens.some((tok) => tok.kind === 'string')) return { kind: 'invalid' }
  const prop = asciiLower(renderNoStrings(propTokens)).trim()

  if (!prop) return { kind: 'invalid' }

  return {
    kind: 'decl',
    decl: { prop, val: renderNoStrings(stmtTokens.slice(colonIdx + 1)).trim() },
  }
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

function collectStatement(
  stmtTokens: readonly CssToken[],
  allowDeclarations: boolean,
  decls: CssDecl[],
): boolean {
  const text = asciiLower(renderNoStrings(stmtTokens)).trim()

  if (!text) return false
  if (text.startsWith('@')) return text.startsWith('@import')
  if (!allowDeclarations) return false
  const parsed = parseDeclaration(stmtTokens)

  if (parsed.kind === 'invalid') return true
  if (parsed.kind === 'decl') decls.push(parsed.decl)

  return false
}

function isUnsafeBlockPrelude(preludeTokens: readonly CssToken[]): boolean {
  const prelude = asciiLower(renderNoStrings(preludeTokens)).trim()

  if (prelude.startsWith('@')) return prelude.startsWith('@import')

  return prelude.split(',').some(isUnsafeCssSelector)
}

function hasUnsafeRuleOrDeclList(tokens: readonly CssToken[], allowDeclarations: boolean): boolean {
  const items = splitTopLevelCss(tokens)

  if (items === null) return true
  const decls: CssDecl[] = []

  for (const item of items) {
    if (item.kind === 'stmt') {
      if (collectStatement(item.tokens, allowDeclarations, decls)) return true
      continue
    }
    if (isUnsafeBlockPrelude(item.prelude) || hasUnsafeRuleOrDeclList(item.body, true)) return true
  }

  return allowDeclarations && hasUnsafeDeclarations(decls)
}

/** Checks inline `style="..."` attributes (after HTML entity decoding) for hiding or visual effects. */
export function hasHiddenStyleValue(value: string): boolean {
  const decoded = decodeHtmlEntities(value)

  if (hasUnresolvedNamedEntity(decoded)) return true
  const tokens = tokenizeCss(decoded)

  return tokens === null || hasUnsafeRuleOrDeclList(tokens, true)
}

/** Rejects `<style>` sheets that target ancestors/footer or contain hiding/obfuscation rules. */
export function hasUnsafeStyleSheet(css: string): boolean {
  const tokens = tokenizeCss(css)

  if (tokens === null) return true
  const noStringsLower = asciiLower(renderNoStrings(tokens))

  if (
    noStringsLower.includes('@import') ||
    noStringsLower.includes('data-mexerica-provenance') ||
    CSS_IMPORTANT.test(noStringsLower)
  ) {
    return true
  }

  return hasUnsafeRuleOrDeclList(tokens, false)
}

// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
// Linear CSS lexer (quoted strings, unquoted `url(...)`, comments) & zero-slice range helpers (MEP-900).

export type CssToken = {
  kind: 'text' | 'string' | 'url' | 'punct'
  value: string
}

export type CssDecl = {
  prop: string
  val: string
}

export type ParsedDecl = { kind: 'empty' } | { kind: 'invalid' } | { kind: 'decl'; decl: CssDecl }

type SpecialTokenResult =
  { kind: 'none' } | { kind: 'invalid' } | { kind: 'token'; token: CssToken; next: number }

const CSS_PUNCT = new Set(['{', '}', ';', ':', '(', ')'])
const HEX_DIGIT = /[0-9a-fA-F]/u
const IDENT_ASCII = /[A-Za-z0-9_-]/u

function isCssNewline(ch: string): boolean {
  return ch === '\n' || ch === '\r' || ch === '\f'
}

function isInlineWs(ch: string): boolean {
  return ch === ' ' || ch === '\t'
}

function isCssWs(ch: string): boolean {
  return isInlineWs(ch) || isCssNewline(ch)
}

function isNonPrintable(ch: string): boolean {
  const code = ch.charCodeAt(0)

  return code <= 0x08 || code === 0x0b || (code >= 0x0e && code <= 0x1f) || code === 0x7f
}

function isBadUnquotedUrlChar(ch: string): boolean {
  return ch === '"' || ch === "'" || ch === '(' || isNonPrintable(ch)
}

function isIdentChar(ch: string): boolean {
  return ch.length > 0 && (IDENT_ASCII.test(ch) || ch.charCodeAt(0) >= 0x80)
}

function isUrlStart(input: string, i: number): boolean {
  if (i > 0 && isIdentChar(input[i - 1] ?? '')) return false
  const c0 = input[i]
  const c1 = input[i + 1]
  const c2 = input[i + 2]

  return (
    (c0 === 'u' || c0 === 'U') &&
    (c1 === 'r' || c1 === 'R') &&
    (c2 === 'l' || c2 === 'L') &&
    input[i + 3] === '('
  )
}

function skipCssEscape(input: string, slashIdx: number): number {
  const next = input[slashIdx + 1]

  if (!next || isCssNewline(next)) return -1
  if (!HEX_DIGIT.test(next)) return slashIdx + 2
  let j = slashIdx + 2
  const limit = Math.min(input.length, slashIdx + 7)

  while (j < limit && HEX_DIGIT.test(input[j] ?? '')) j += 1
  if (input[j] === '\r' && input[j + 1] === '\n') return j + 2
  if (isCssWs(input[j] ?? '')) return j + 1

  return j
}

/**
 * Consumes a CSS Syntax L3 unquoted `url(...)` token starting after `url(`.
 * Returns `-2` for quoted `url("...")`, `-1` on malformed/unclosed URL, or index after `)`.
 */
function scanUnquotedUrl(input: string, afterParen: number): number {
  let j = afterParen

  while (j < input.length && isCssWs(input[j] ?? '')) j += 1
  if (input[j] === '"' || input[j] === "'") return -2
  let seenTrailingWs = false

  while (j < input.length) {
    const ch = input[j] ?? ''

    if (ch === ')') return j + 1
    if (isCssWs(ch)) {
      seenTrailingWs = true
      j += 1
      continue
    }
    if (seenTrailingWs || isBadUnquotedUrlChar(ch)) return -1
    const next = ch === '\\' ? skipCssEscape(input, j) : j + 1

    if (next < 0) return -1
    j = next
  }

  return -1
}

function scanCssString(input: string, start: number): number {
  const quote = input[start]
  let i = start + 1

  while (i < input.length) {
    const ch = input[i] ?? ''

    if (ch === quote) return i + 1
    if (isCssNewline(ch)) return -1
    if (ch === '\\') {
      if (i + 1 >= input.length) return -1
      i += input[i + 1] === '\r' && input[i + 2] === '\n' ? 3 : 2
      continue
    }
    i += 1
  }

  return -1
}

function scanSpecialToken(input: string, i: number): SpecialTokenResult {
  const ch = input[i] ?? ''

  if (ch === '\\') return { kind: 'invalid' }
  if (ch === '"' || ch === "'") {
    const next = scanCssString(input, i)

    return next < 0
      ? { kind: 'invalid' }
      : { kind: 'token', token: { kind: 'string', value: input.slice(i, next) }, next }
  }
  if (ch === '/' && input[i + 1] === '*') {
    const end = input.indexOf('*/', i + 2)

    return end < 0
      ? { kind: 'invalid' }
      : { kind: 'token', token: { kind: 'text', value: ' ' }, next: end + 2 }
  }
  if (isUrlStart(input, i)) {
    const next = scanUnquotedUrl(input, i + 4)

    if (next === -2) return { kind: 'none' }

    return next < 0
      ? { kind: 'invalid' }
      : { kind: 'token', token: { kind: 'url', value: input.slice(i, next) }, next }
  }
  if (CSS_PUNCT.has(ch)) {
    return { kind: 'token', token: { kind: 'punct', value: ch }, next: i + 1 }
  }

  return { kind: 'none' }
}

/**
 * Linear CSS lexer: tracks quoted strings, CSS Syntax L3 unquoted `url(...)` tokens, and block
 * comments outside strings/URLs; fails closed (`null`) on unclosed/malformed tokens or escapes.
 */
export function tokenizeCss(input: string): CssToken[] | null {
  const tokens: CssToken[] = []
  let i = 0
  let textStart = 0

  while (i < input.length) {
    const res = scanSpecialToken(input, i)

    if (res.kind === 'invalid') return null
    if (res.kind === 'none') {
      i += 1
      continue
    }
    if (i > textStart) tokens.push({ kind: 'text', value: input.slice(textStart, i) })
    tokens.push(res.token)
    i = res.next
    textStart = i
  }
  if (i > textStart) tokens.push({ kind: 'text', value: input.slice(textStart, i) })

  return tokens
}

/** Joins tokens in `[start, end)` while replacing string/URL literals with inert placeholders. */
export function renderNoStringsRange(
  tokens: readonly CssToken[],
  start: number,
  end: number,
): string {
  let out = ''

  for (let i = start; i < end; i += 1) {
    const tok = tokens[i]

    if (!tok) continue
    if (tok.kind === 'string') out += '""'
    else if (tok.kind === 'url') out += 'url("")'
    else out += tok.value
  }

  return out
}

function findTopLevelColon(tokens: readonly CssToken[], start: number, end: number): number {
  let parenDepth = 0
  let colonIdx = -1

  for (let i = start; i < end; i += 1) {
    const tok = tokens[i]

    if (tok?.kind !== 'punct') continue
    if (tok.value === '(' || tok.value === ')') {
      parenDepth += tok.value === '(' ? 1 : -1
      if (parenDepth < 0) return -1
    } else if (tok.value === ':' && parenDepth === 0 && colonIdx < 0) {
      colonIdx = i
    }
  }

  return parenDepth === 0 ? colonIdx : -1
}

/** Zero-slice parser for a CSS `property: value` declaration in token range `[start, end)`. */
export function parseDeclarationRange(
  tokens: readonly CssToken[],
  start: number,
  end: number,
  lower: (value: string) => string,
): ParsedDecl {
  if (!renderNoStringsRange(tokens, start, end).trim()) return { kind: 'empty' }
  const colonIdx = findTopLevelColon(tokens, start, end)

  if (colonIdx < 0) return { kind: 'invalid' }
  for (let i = start; i < colonIdx; i += 1) {
    const kind = tokens[i]?.kind

    if (kind === 'string' || kind === 'url') return { kind: 'invalid' }
  }
  const prop = lower(renderNoStringsRange(tokens, start, colonIdx)).trim()

  if (!prop) return { kind: 'invalid' }

  return {
    kind: 'decl',
    decl: { prop, val: renderNoStringsRange(tokens, colonIdx + 1, end).trim() },
  }
}

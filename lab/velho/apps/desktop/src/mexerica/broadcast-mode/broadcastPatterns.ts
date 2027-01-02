// Pure visual detection engine for Desktop Broadcast Mode (MEP-1203).
// Returns sorted, non-overlapping character ranges to mask on screen.
// This is a visual privacy layer only — it never alters underlying text,
// clipboard contents, drafts, or messages sent to servers.

export type BroadcastRange = {
  start: number
  end: number
}

// RFC-bounded email pattern to satisfy `sonarjs/super-linear-regex`.
// TLD requires ASCII letters so package versions like `lodash@4.17.21` aren't masked.
const EMAIL_RE = /[A-Z0-9._%+-]{1,64}@[A-Z0-9-]{1,63}(?:\.[A-Z0-9-]{1,63}){0,126}\.[A-Z]{2,63}\b/gi

// Known API key / token / credential prefixes (reusing shapes from
// `detectSecret.ts` and `reportRedaction.ts`), split into focused regexes.
const KNOWN_SECRET_PATTERNS: readonly RegExp[] = [
  /\bsk-ant-[\w-]{12,200}\b/g,
  /\bsk-[\w-]{12,200}\b/g,
  /\bgithub_pat_\w{20,120}\b/g,
  /\bgh[pousr]_[A-Za-z0-9]{20,80}\b/g,
  /\bglpat-[\w-]{12,80}\b/g,
  /\bxox[abprs]-[A-Za-z0-9-]{10,200}\b/g,
  /\bAIza[\w-]{35}\b/g,
  /\b(?:AKIA|ASIA)[A-Z0-9]{16}\b/g,
  /\bnpm_[A-Za-z0-9]{16,80}\b/g,
  /\bhf_[A-Za-z0-9]{20,80}\b/g,
  /\bphc_[\w-]{12,120}\b/g,
  /\b(?:nup|nus)[-_][\w-]{8,120}\b/g,
]

// JWT (3 base64url segments starting with eyJ).
const JWT_RE = /\beyJ[\w-]{5,2048}\.eyJ[\w-]{5,4096}\.[\w-]{8,4096}\b/g

// Authorization headers: Bearer <token> and Basic <token> (mask the token only).
// Case-sensitive scheme + token shape check prevents masking prose like
// "Basic configuration steps" or "Bearer authentication flow".
const AUTH_SCHEME_RE = /\b(Bearer|Basic)(\s+)([\w.~+/=-]{8,2048})/g

// Secret key=value or key: value assignments (mask the value only).
// Matches exact names and compound suffixes (e.g. DATABASE_PASSWORD, GITHUB_TOKEN, X-Api-Key).
const SECRET_FIELD_PREFIX_RE = /\b([a-z][a-z0-9_-]{0,63})(["']?\s*[:=]\s*)/gi
const SECRET_FIELD_SUFFIXES = [
  'access_token',
  'api_key',
  'apikey',
  'client_secret',
  'passphrase',
  'passwd',
  'password',
  'private_key',
  'refresh_token',
  'secret',
  'secret_key',
  'token',
] as const

function isSecretFieldName(normalized: string): boolean {
  for (const suffix of SECRET_FIELD_SUFFIXES) {
    if (normalized === suffix || normalized.endsWith(`_${suffix}`)) return true
  }

  return false
}

function looksLikeToken(value: string): boolean {
  return (
    value.length >= 16 ||
    /[\d._+=/\\-]/.test(value) ||
    (/[a-z]/.test(value) && /[A-Z]/.test(value.slice(1)))
  )
}

// IPv4 candidate: exactly 4 dotted 1-3 digit octets. Validated per octet below.
// Allows a trailing sentence period (`10.0.0.1.`) while rejecting 5+ octets (`1.2.3.4.5`),
// 3-part semver (`1.2.3`), and prefixed/suffixed versions (`v1.2.3.4`, `1.2.3.4-beta`).
// Bare 4-octet dotted quads (`1.2.3.4`) are intentionally masked as valid IPv4 addresses.
const IPV4_RE = /(?<![\w.-])(\d{1,3})\.(\d{1,3})\.(\d{1,3})\.(\d{1,3})(?![\w-]|\.\d)/g

// IPv6 candidate (full or compressed forms). Filtered to avoid matching timestamps
// like `12:34:56` or `09:15:00` or short colon-separated tokens.
const IPV6_RE = /(?<![A-Za-z0-9:])(?:[0-9A-Fa-f]{0,4}:){2,7}[0-9A-Fa-f]{0,4}(?![A-Za-z0-9:])/g

// Monetary values: currency prefix (R$, US$, $, €, £, ¥) followed by digits,
// or digits followed by a currency code/symbol (USD, BRL, EUR, GBP, US$, R$).
// Bounded grouping quantifier `{0,6}` keeps matching linear on long digit runs.
// Bare `$1`..`$99` without decimals are skipped to avoid masking shell positional args ($1, $2).
const CURRENCY_NUMBER = String.raw`(?:\d{1,3}(?:[.,]\d{3}){0,6}(?:[.,]\d{1,2})?|\d{1,18}(?:[.,]\d{1,2})?)`
const CURRENCY_PREFIX_RE = new RegExp(
  String.raw`(?<!\w)(?:R\$|US\$|[$€£¥])[ \t]{0,2}${CURRENCY_NUMBER}(?!\w)`,
  'g',
)
const CURRENCY_SUFFIX_RE = new RegExp(
  String.raw`(?<!\w)${CURRENCY_NUMBER}[ \t]{1,2}(?:USD|BRL|EUR|GBP|US\$|R\$)\b`,
  'gi',
)

function isValidIpv4Octet(part: string): boolean {
  if (part.length > 1 && part.startsWith('0')) return false
  const n = Number(part)

  return Number.isInteger(n) && n >= 0 && n <= 255
}

function isPlausibleIpv6(candidate: string): boolean {
  const hasDoubleColon = candidate.includes('::')
  const parts = candidate.split(':')

  if (candidate.startsWith(':::') || candidate.endsWith(':::')) return false
  if (candidate.split('::').length > 2) return false
  if (!hasDoubleColon) {
    return parts.length === 8 && parts.every((p) => p.length >= 1 && p.length <= 4)
  }
  const nonEmpty = parts.filter((p) => p.length > 0)

  if (nonEmpty.length === 0 || nonEmpty.length > 7) return false
  if (!nonEmpty.every((p) => p.length <= 4)) return false
  // Reject trivial `::` or port-like `::80` while keeping loopback `::1`.
  if (candidate === '::') return false
  if (candidate.startsWith('::') && nonEmpty.length === 1 && /^\d+$/.test(nonEmpty[0])) {
    return nonEmpty[0] === '1'
  }

  return true
}

function pushRange(out: BroadcastRange[], start: number, end: number) {
  if (end > start) out.push({ start, end })
}

function collectSecretAssignments(text: string, out: BroadcastRange[]) {
  let unquotedEnd = 0

  for (const match of text.matchAll(SECRET_FIELD_PREFIX_RE)) {
    const normalized = match[1].toLowerCase().replaceAll('-', '_')

    if (!isSecretFieldName(normalized)) continue
    const sep = match[2]
    const valueStart = match.index + match[0].length
    const quote = text[valueStart]
    let valueEnd = valueStart

    if (quote === '"' || quote === "'") {
      let escaped = false

      valueEnd += 1
      const innerStart = valueEnd

      while (valueEnd < text.length && text[valueEnd] !== '\n' && text[valueEnd] !== '\r') {
        const ch = text[valueEnd]

        if (escaped) escaped = false
        else if (ch === '\\') escaped = true
        else if (ch === quote) break
        valueEnd += 1
      }
      pushRange(out, innerStart, valueEnd)
    } else {
      // A name inside an unquoted value ends where that value does.
      valueEnd = Math.max(valueStart, unquotedEnd)
      while (valueEnd < text.length && !/[\s"',;&}\]]/.test(text[valueEnd])) valueEnd += 1
      unquotedEnd = valueEnd
      const rawValue = text.slice(valueStart, valueEnd)

      // For `:` prose like `Password: keep it safe`, skip short plain-word values
      // followed by more words unless they look like a token/credential.
      const isColonWithProse =
        sep.includes(':') &&
        !sep.includes('=') &&
        text[valueEnd] === ' ' &&
        !looksLikeToken(rawValue)

      if (!isColonWithProse) pushRange(out, valueStart, valueEnd)
    }
  }
}

function mergeRanges(ranges: BroadcastRange[]): BroadcastRange[] {
  if (ranges.length <= 1) return ranges
  ranges.sort((a, b) => a.start - b.start || b.end - a.end)
  const merged: BroadcastRange[] = [ranges[0]]

  for (let i = 1; i < ranges.length; i += 1) {
    const prev = merged[merged.length - 1]
    const next = ranges[i]

    if (next.start <= prev.end) {
      if (next.end > prev.end) prev.end = next.end
    } else {
      merged.push(next)
    }
  }

  return merged
}

/**
 * Finds all visually sensitive ranges in `text` (emails, plausible IPv4/IPv6,
 * API keys/tokens/JWTs/auth headers/secret assignments, and monetary values).
 * Returned ranges are sorted by `start` and strictly non-overlapping.
 */
export function findBroadcastRanges(text: string, customTerms?: RegExp | null): BroadcastRange[] {
  if (!text) return []
  const ranges: BroadcastRange[] = []

  for (const m of text.matchAll(EMAIL_RE)) pushRange(ranges, m.index, m.index + m[0].length)
  for (const re of KNOWN_SECRET_PATTERNS) {
    for (const m of text.matchAll(re)) pushRange(ranges, m.index, m.index + m[0].length)
  }
  for (const m of text.matchAll(JWT_RE)) pushRange(ranges, m.index, m.index + m[0].length)
  for (const m of text.matchAll(AUTH_SCHEME_RE)) {
    if (!looksLikeToken(m[3])) continue
    const tokenStart = m.index + m[1].length + m[2].length

    pushRange(ranges, tokenStart, tokenStart + m[3].length)
  }
  collectSecretAssignments(text, ranges)

  for (const m of text.matchAll(IPV4_RE)) {
    if (
      isValidIpv4Octet(m[1]) &&
      isValidIpv4Octet(m[2]) &&
      isValidIpv4Octet(m[3]) &&
      isValidIpv4Octet(m[4])
    ) {
      pushRange(ranges, m.index, m.index + m[0].length)
    }
  }
  for (const m of text.matchAll(IPV6_RE)) {
    if (isPlausibleIpv6(m[0])) pushRange(ranges, m.index, m.index + m[0].length)
  }
  for (const m of text.matchAll(CURRENCY_PREFIX_RE)) {
    if (m[0].startsWith('$') && /^\$\d{1,2}$/.test(m[0])) continue
    pushRange(ranges, m.index, m.index + m[0].length)
  }
  for (const m of text.matchAll(CURRENCY_SUFFIX_RE)) {
    pushRange(ranges, m.index, m.index + m[0].length)
  }
  if (customTerms) {
    customTerms.lastIndex = 0
    for (let m = customTerms.exec(text); m; m = customTerms.exec(text)) {
      pushRange(ranges, m.index, customTerms.lastIndex)
      // Two terms may overlap. Continue at the following code point, even in an astral script.
      customTerms.lastIndex = m.index + (text.codePointAt(m.index)! > 0xffff ? 2 : 1)
    }
  }

  return mergeRanges(ranges)
}

const WINDOW_LENGTH = 65_536
// Longer than every bounded pattern above (a JWT, about 10,000 characters) plus its context.
const WINDOW_OVERLAP = 16_384
// What a match needs to see before it: a field name or scheme, and the lookbehinds.
const WINDOW_CONTEXT = 1024

/**
 * Finds the sensitive ranges of one window of a long `text`, and where the next window starts.
 * Each match belongs to the window that sees its context; a value cut by the window's end is
 * masked to the end of its line. Ranges of neighbouring windows may overlap.
 */
export function scanBroadcastWindow(
  text: string,
  from: number,
  customTerms?: RegExp | null,
): { ranges: BroadcastRange[]; next: number } {
  const to = Math.min(from + WINDOW_LENGTH, text.length)
  const last = to === text.length
  const next = last ? to : to - WINDOW_OVERLAP
  const ownFrom = from === 0 ? 0 : from + WINDOW_CONTEXT
  const ownTo = last ? to : next + WINDOW_CONTEXT
  const ranges: BroadcastRange[] = []

  for (const range of findBroadcastRanges(text.slice(from, to), customTerms)) {
    const start = Math.max(range.start + from, ownFrom)
    let end = range.end + from

    if (start >= ownTo) break
    if (end === to && !last) {
      const lineEnd = text.indexOf('\n', to)

      end = lineEnd === -1 ? text.length : lineEnd
    }
    pushRange(ranges, start, end)
  }

  return { ranges, next }
}

/** Returns true if `text` contains at least one sensitive range. */
export function hasBroadcastMatch(text: string, customTerms?: RegExp | null): boolean {
  if (customTerms) {
    customTerms.lastIndex = 0
    if (customTerms.test(text)) return true
  }

  return findBroadcastRanges(text).length > 0
}

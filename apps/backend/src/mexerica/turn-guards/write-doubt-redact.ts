import { createHash } from 'node:crypto'

import { redactSignedTokens } from '@/lib/claude-code-preview/mcp-token'

import { hasRealArguments, stableJson } from './repeat-detector'
import { MAX_ARG_SUMMARY_CHARS, MAX_INPUT_BUDGET_BYTES, MAX_JSON_DEPTH } from './write-doubt-types'

const SENSITIVE_TOKEN_RE = /pass(?:word|phrase)?|secret|token|cookie|bearer/iu
const SENSITIVE_AUTH_RE =
  /api[-_]?key|auth(?:orization)?|private[-_]?key|credential|session[-_]?id/iu
const CONTROL_CHARS = /\p{Cc}+/gu
const INLINE_BEARER_RE = /\bbearer\s+[^\s"']{6,}/giu
const INLINE_URL_CREDS_RE = /(\b[a-z][a-z0-9+.-]{0,19}:\/\/)[^/\s]{1,256}@/giu
const INLINE_HEADER_KEY_RE =
  /\b(x-api-key|x-auth-token|x-secret-key|x-api-secret)\s*:\s*(?:"[^"]*"|'[^']*'|[^\s"',}]+)/giu
const INLINE_HEADER_AUTH_PREFIX_RE = /\b((?:proxy-)?authorization)\s*:/giu
const INLINE_HEADER_COOKIE_RE = /\b((?:set-)?cookie)\s*:\s*(?:"[^"]*"|'[^']*'|[^"'\r\n}]+)/giu
const INLINE_ASSIGN_TOKEN_RE =
  /\b(\w*(?:key|token|secret)\w*)\s*=\s*(?:"[^"]*"|'[^']*'|[^\s"']+)/giu
const INLINE_ASSIGN_PASS_RE =
  /\b(\w*(?:password|passphrase|credential|auth)\w*)\s*=\s*(?:"[^"]*"|'[^']*'|[^\s"']+)/giu
const INLINE_FLAG_TOKEN_RE =
  /(--(?:api-key|api_key|key|token|user)[=\s]+)(?:"[^"]*"|'[^']*'|[^\s"']+)/giu
const INLINE_FLAG_SECRET_RE = /(--(?:secret|password|auth)[=\s]+)(?:"[^"]*"|'[^']*'|[^\s"']+)/giu
const INLINE_FLAG_USER_QUOTED_RE =
  /((?:^|\s)-u)(\s*)(?:"((?:\\.|[^"\\\r\n]){1,256})"|'((?:\\.|[^'\\\r\n]){1,256})')/gu
const INLINE_FLAG_USER_BARE_RE = /((?:^|\s)-u\s?)([^\s"':]{1,64}:[^\s"']+)/gu
const JSON_KV_DQ_RE = /"([\w-]{1,64})"\s*:\s*"(?:\\.|[^"\\\r\n]){1,512}"/gu
const JSON_KV_ESC_RE = /\\"([\w-]{1,64})\\"\s*:\s*\\"[^"\r\n]{1,512}\\"/gu
const JSON_KV_SQ_RE = /'([\w-]{1,64})'\s*:\s*'(?:\\.|[^'\\\r\n]){1,512}'/gu
const ARGV_SECRET_FLAG_RE = /^--(?:api-key|api_key|key|token|user|secret|password|auth)$/iu
const ARGV_DB_CMD_RE = /(?:^|[/\\])(?:mysql\w*|mariadb\w*|mongo(?:sh)?)(?:\.exe)?$/iu
const MYSQL_CMD_RE = /\b(?:mysql|mariadb)/iu
const MYSQL_PASS_FLAG_RE = /(\s-p)(?:"[^"]*"|'[^']*'|[^\s"'-][^\s"']*)/gu
const JSON_ESCAPED_REDACTED_RE = /^\s*\[redacted\]\\"/iu

function redactJsonKeyValues(text: string): string {
  return text
    .replace(JSON_KV_DQ_RE, (m, key: string) => (isSensitiveKey(key) ? `"${key}":"[redacted]"` : m))
    .replace(JSON_KV_ESC_RE, (m, key: string) =>
      isSensitiveKey(key) ? `\\"${key}\\":\\"[redacted]\\"` : m,
    )
    .replace(JSON_KV_SQ_RE, (m, key: string) => (isSensitiveKey(key) ? `'${key}':'[redacted]'` : m))
}

function findAuthValueEnd(text: string, start: number, quote: string | null): number {
  if (quote) {
    const limit = Math.min(text.length, start + 512)

    for (let i = start; i < limit; i++) {
      if (text[i] === '\\') {
        i++
        continue
      }
      if (text[i] === quote) return i
      if (text[i] === '\r' || text[i] === '\n') break
    }
  }
  let end = start

  while (end < text.length && text[end] !== '\r' && text[end] !== '\n') end++

  return end
}

function redactHeaderAuth(text: string): string {
  INLINE_HEADER_AUTH_PREFIX_RE.lastIndex = 0
  let out = ''
  let cursor = 0
  let match = INLINE_HEADER_AUTH_PREFIX_RE.exec(text)

  while (match) {
    const start = match.index
    const after = start + match[0].length
    const prev = text[start - 1] ?? ''
    const jsonQuoted = start >= 2 && text.slice(start - 2, start) === '\\"'

    if (!jsonQuoted || !JSON_ESCAPED_REDACTED_RE.test(text.slice(after))) {
      const quote = (prev === '"' || prev === "'") && !jsonQuoted ? prev : null
      const end = findAuthValueEnd(text, after, quote)

      out += `${text.slice(cursor, start)}${match[1] ?? match[0]}: [redacted]`
      cursor = end
      INLINE_HEADER_AUTH_PREFIX_RE.lastIndex = end
    }
    match = INLINE_HEADER_AUTH_PREFIX_RE.exec(text)
  }

  return cursor === 0 ? text : `${out}${text.slice(cursor)}`
}

export function redactInlineSecrets(text: string): string {
  const step1 = redactJsonKeyValues(redactSignedTokens(text))
    .replace(INLINE_BEARER_RE, 'Bearer [redacted]')
    .replace(INLINE_URL_CREDS_RE, '$1[redacted]@')
    .replace(INLINE_HEADER_KEY_RE, '$1: [redacted]')
  const out = redactHeaderAuth(step1)
    .replace(INLINE_HEADER_COOKIE_RE, '$1: [redacted]')
    .replace(INLINE_ASSIGN_TOKEN_RE, '$1=[redacted]')
    .replace(INLINE_ASSIGN_PASS_RE, '$1=[redacted]')
    .replace(INLINE_FLAG_TOKEN_RE, '$1[redacted]')
    .replace(INLINE_FLAG_SECRET_RE, '$1[redacted]')
    .replace(
      INLINE_FLAG_USER_QUOTED_RE,
      (m, prefix: string, sp: string, dq: string | undefined, sq: string | undefined) => {
        const inner = dq ?? sq ?? ''

        return sp === '' || inner.includes(':') ? `${prefix}${sp}[redacted]` : m
      },
    )
    .replace(INLINE_FLAG_USER_BARE_RE, '$1[redacted]')

  return MYSQL_CMD_RE.test(out) ? out.replace(MYSQL_PASS_FLAG_RE, '$1[redacted]') : out
}

const isSensitiveKey = (key: string): boolean =>
  SENSITIVE_TOKEN_RE.test(key) || SENSITIVE_AUTH_RE.test(key)

function redactObject(
  fields: Record<string, unknown>,
  budget: { remaining: number },
  depth: number,
): { ok: boolean; value: Record<string, unknown> } {
  const out: Record<string, unknown> = {}

  for (const key of Object.keys(fields)) {
    budget.remaining -= key.length
    if (budget.remaining < 0) return { ok: false, value: out }
    if (isSensitiveKey(key)) {
      out[key] = '[redacted]'
      continue
    }
    const next = redactAndBound(fields[key], budget, depth + 1)

    out[key] = next.value
    if (!next.ok) return { ok: false, value: out }
  }

  return { ok: true, value: out }
}

function isNextArgvSecret(flag: unknown, nextVal: unknown, dbCmdSeen: boolean): boolean {
  if (typeof flag !== 'string' || typeof nextVal !== 'string') return false
  if (ARGV_SECRET_FLAG_RE.test(flag)) return true
  if (flag === '-u') return nextVal.includes(':')
  if (flag === '-p') return dbCmdSeen

  return false
}

function redactArray(
  items: unknown[],
  budget: { remaining: number },
  depth: number,
): { ok: boolean; value: unknown[] } {
  if (items.length > budget.remaining) return { ok: false, value: ['[truncated]'] }
  const out: unknown[] = []
  let dbCmdSeen = false

  for (let i = 0; i < items.length; i++) {
    const item = items[i]

    if (typeof item === 'string' && ARGV_DB_CMD_RE.test(item)) dbCmdSeen = true
    const next = redactAndBound(item, budget, depth + 1)

    out.push(next.value)
    if (!next.ok) return { ok: false, value: out }
    if (i + 1 < items.length && isNextArgvSecret(item, items[i + 1], dbCmdSeen)) {
      budget.remaining -= '[redacted]'.length
      out.push('[redacted]')
      i++
      if (budget.remaining < 0) return { ok: false, value: out }
    }
  }

  return { ok: true, value: out }
}

function redactAndBound(
  value: unknown,
  budget: { remaining: number },
  depth: number,
): { ok: boolean; value: unknown } {
  if (--budget.remaining < 0 || depth > MAX_JSON_DEPTH) return { ok: false, value: '[truncated]' }
  if (value == null || typeof value === 'number' || typeof value === 'boolean')
    return { ok: true, value }
  if (typeof value === 'string') {
    const redacted = redactInlineSecrets(value).replace(CONTROL_CHARS, ' ')

    budget.remaining -= redacted.length
    if (budget.remaining < 0) return { ok: false, value: `${redacted.slice(0, 128)}…` }

    return { ok: true, value: redacted }
  }
  if (Array.isArray(value)) return redactArray(value, budget, depth)
  if (typeof value === 'object') {
    return redactObject(value as Record<string, unknown>, budget, depth)
  }
  if (typeof value === 'bigint') return { ok: true, value: value.toString() }
  if (typeof value === 'symbol') return { ok: true, value: value.description ?? '[symbol]' }
  if (typeof value === 'function') return { ok: true, value: '[function]' }

  return { ok: true, value: '[unknown]' }
}

export function fingerprintToolInput(rawInput: unknown): string {
  if (!hasRealArguments(rawInput)) {
    return createHash('sha256').update('empty').digest('hex').slice(0, 16)
  }
  const bounded = redactAndBound(rawInput, { remaining: MAX_INPUT_BUDGET_BYTES }, 0)
  const canonical = bounded.ok
    ? stableJson(bounded.value)
    : `truncated:${typeof rawInput}:${stableJson(bounded.value)}`

  return createHash('sha256').update(canonical).digest('hex').slice(0, 16)
}

export function summarizeRedactedArgs(rawInput: unknown): string {
  if (!hasRealArguments(rawInput)) return ''
  const bounded = redactAndBound(rawInput, { remaining: MAX_INPUT_BUDGET_BYTES }, 0)
  const serialized = typeof bounded.value === 'string' ? bounded.value : stableJson(bounded.value)
  const cleaned = redactInlineSecrets(serialized).replace(CONTROL_CHARS, ' ').trim()

  return cleaned.length > MAX_ARG_SUMMARY_CHARS
    ? `${cleaned.slice(0, MAX_ARG_SUMMARY_CHARS - 1)}…`
    : cleaned
}

function hasIndeterminateMarker(
  item: unknown,
  budget: { remaining: number },
  depth: number,
): boolean {
  if (--budget.remaining < 0 || depth > MAX_JSON_DEPTH || item == null) return false
  if (typeof item === 'string') {
    budget.remaining -= item.length
    if (budget.remaining < 0) return false
    if (!item.includes('outcome_unknown') && !item.includes('composio_outcome_unknown'))
      return false
    if (item.trimStart().startsWith('{')) {
      try {
        return hasIndeterminateMarker(JSON.parse(item), budget, depth + 1)
      } catch {
        return false
      }
    }

    return false
  }
  if (Array.isArray(item)) {
    if (item.length > budget.remaining) return false

    return item.some((entry) => hasIndeterminateMarker(entry, budget, depth + 1))
  }
  if (typeof item !== 'object') return false
  const record = item as Record<string, unknown>

  if (record.category === 'outcome_unknown') return true
  if (record.code === 'composio_outcome_unknown' || record.errorCode === 'composio_outcome_unknown')
    return true
  const diagnostic = record.connectorDiagnostic

  if (
    diagnostic &&
    typeof diagnostic === 'object' &&
    !Array.isArray(diagnostic) &&
    (diagnostic as Record<string, unknown>).category === 'outcome_unknown'
  )
    return true

  for (const key of Object.keys(record)) {
    budget.remaining -= key.length
    if (budget.remaining < 0) return false
    if (hasIndeterminateMarker(record[key], budget, depth + 1)) return true
  }

  return false
}

export function isIndeterminateConnectorOutput(rawOutput: unknown): boolean {
  return hasIndeterminateMarker(rawOutput, { remaining: MAX_INPUT_BUDGET_BYTES }, 0)
}

import { createHash } from 'node:crypto'

import { hasRealArguments, stableJson } from './repeat-detector'
import {
  ARGV_DB_CMD_RE,
  ARGV_SECRET_FLAG_RE,
  isSensitiveKey,
  redactInlineSecrets,
} from './write-doubt-redact-patterns'
import { MAX_ARG_SUMMARY_CHARS, MAX_INPUT_BUDGET_BYTES, MAX_JSON_DEPTH } from './write-doubt-types'

export { redactInlineSecrets }

const CONTROL_CHARS = /\p{Cc}+/gu
const FILE_BODY_KEYS = new Set(['content', 'new_string', 'old_string', 'new_source'])

function summarizeBodyString(text: string): string {
  const digest = createHash('sha256').update(text).digest('hex').slice(0, 12)

  return `[${String(text.length)} chars, sha256:${digest}]`
}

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
    const raw = fields[key]

    if (FILE_BODY_KEYS.has(key) && typeof raw === 'string') {
      const summary = summarizeBodyString(raw)

      budget.remaining -= summary.length
      out[key] = summary
      if (budget.remaining < 0) return { ok: false, value: out }
      continue
    }
    const next = redactAndBound(raw, budget, depth + 1)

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
    if (typeof item === 'string' && dbCmdSeen && /^-p.+/u.test(item)) {
      budget.remaining -= '-p[redacted]'.length
      out.push('-p[redacted]')
      if (budget.remaining < 0) return { ok: false, value: out }
      continue
    }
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
  const cleaned = serialized.replace(CONTROL_CHARS, ' ').trim()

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

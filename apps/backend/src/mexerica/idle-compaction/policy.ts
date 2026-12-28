// Idle warm compaction policy (MEP-1208): pure guards deciding whether and when
// a recurring Claude session should run `/compact` while its prompt cache is still warm.

import type { AgentRunOutcome } from '@/lib/agent/turn-runner'

export const DEFAULT_PROMPT_CACHE_TTL_MS = 5 * 60_000
export const EXTENDED_PROMPT_CACHE_TTL_MS = 60 * 60_000
export const DEFAULT_MIN_CONTEXT_TOKENS = 100_000
export const DEFAULT_SHORT_SAFETY_MARGIN_MS = 45_000
export const DEFAULT_LONG_SAFETY_MARGIN_MS = 120_000
export const IDLE_COMPACTION_COMMAND = '/compact'
export const IDLE_COMPACTION_SOURCE = 'mexerica.idle_compaction'
export const IDLE_COMPACTION_RETENTION_MS = 30 * 24 * 60 * 60_000

export function effectiveDeadlineMs(intent: { deadlineAt: Date; expiresAt: Date }): number {
  const deadline = intent.deadlineAt.getTime()
  const expires = intent.expiresAt.getTime()

  return Number.isFinite(deadline) ? Math.min(deadline, expires) : expires
}

export function compactionOutcome(outcome: AgentRunOutcome) {
  if (outcome.status === 'completed')
    return { result: 'completed', status: 'completed', fields: { reason: 'compacted' } } as const
  if (outcome.finishReason === 'cancelled')
    return { result: 'skipped', status: 'cancelled', fields: { reason: 'session_busy' } } as const
  const detail = outcome.finishReason ?? outcome.pauseReason ?? ''

  return {
    result: 'failed',
    status: 'failed',
    fields: { error: `status:${outcome.status}:${detail}` },
  } as const
}

export type ResolvePromptCacheTtlInput = {
  rawUsage?: Record<string, unknown>
}

export type IdleCompactionSkipReason =
  | 'last_turn_was_compact'
  | 'not_recurring_same_session'
  | 'below_min_context_tokens'
  | 'cache_window_expired'
  | 'next_run_within_cache_ttl'

export type IdleCompactionDecision =
  | {
      action: 'schedule'
      compactAt: Date
      /** Hard cutoff (`expiresAt - safetyMarginMs`): never start a compaction at or after this. */
      deadlineAt: Date
      expiresAt: Date
      ttlMs: number
      reason: 'next_run_after_cache_expiry'
    }
  | {
      action: 'skip'
      reason: IdleCompactionSkipReason
    }

export type EvaluateIdleWarmCompactionInput = {
  lastTurnText?: string
  nextScheduledRunAt: Date | null | undefined
  contextTokens: number
  lastTurnCompletedAt: Date
  now: Date
  rawUsage?: Record<string, unknown>
}

function readPositiveNumber(value: unknown): number | undefined {
  return typeof value === 'number' && Number.isFinite(value) && value > 0 ? value : undefined
}

function hasExtendedCacheUsage(rawUsage: Record<string, unknown> | undefined): boolean {
  if (!rawUsage) return false
  if ((readPositiveNumber(rawUsage.ephemeral_1h_input_tokens) ?? 0) > 0) return true
  const cacheCreation = rawUsage.cache_creation

  if (cacheCreation && typeof cacheCreation === 'object' && !Array.isArray(cacheCreation)) {
    const record = cacheCreation as Record<string, unknown>

    if ((readPositiveNumber(record.ephemeral_1h_input_tokens) ?? 0) > 0) return true
  }
  const nestedRaw = rawUsage.raw

  if (nestedRaw && typeof nestedRaw === 'object' && !Array.isArray(nestedRaw)) {
    return hasExtendedCacheUsage(nestedRaw as Record<string, unknown>)
  }

  return false
}

export function resolvePromptCacheTtlMs(input: ResolvePromptCacheTtlInput): number {
  if (hasExtendedCacheUsage(input.rawUsage)) {
    return EXTENDED_PROMPT_CACHE_TTL_MS
  }

  return DEFAULT_PROMPT_CACHE_TTL_MS
}

export function defaultSafetyMarginMs(ttlMs: number): number {
  const raw =
    ttlMs >= EXTENDED_PROMPT_CACHE_TTL_MS
      ? DEFAULT_LONG_SAFETY_MARGIN_MS
      : DEFAULT_SHORT_SAFETY_MARGIN_MS

  return Math.min(raw, Math.floor(ttlMs / 2))
}

export function isCompactCommandText(text: string | undefined): boolean {
  return /^\/compact(?:\s|$)/iu.test(text?.trim() ?? '')
}

export function evaluateIdleWarmCompaction(
  input: EvaluateIdleWarmCompactionInput,
): IdleCompactionDecision {
  if (isCompactCommandText(input.lastTurnText)) {
    return { action: 'skip', reason: 'last_turn_was_compact' }
  }

  const nextRunMs = input.nextScheduledRunAt?.getTime() ?? Number.NaN

  if (!Number.isFinite(nextRunMs)) {
    return { action: 'skip', reason: 'not_recurring_same_session' }
  }

  if (!Number.isFinite(input.contextTokens) || input.contextTokens < DEFAULT_MIN_CONTEXT_TOKENS) {
    return { action: 'skip', reason: 'below_min_context_tokens' }
  }

  const completedMs = input.lastTurnCompletedAt.getTime()
  const nowMs = input.now.getTime()

  if (!Number.isFinite(completedMs) || !Number.isFinite(nowMs)) {
    return { action: 'skip', reason: 'cache_window_expired' }
  }

  const ttlMs = resolvePromptCacheTtlMs(input)
  const safetyMarginMs = defaultSafetyMarginMs(ttlMs)
  const expiresMs = completedMs + ttlMs
  const hardDeadlineMs = expiresMs - safetyMarginMs

  if (nowMs >= hardDeadlineMs) {
    return { action: 'skip', reason: 'cache_window_expired' }
  }

  if (nextRunMs <= expiresMs) {
    return { action: 'skip', reason: 'next_run_within_cache_ttl' }
  }

  // Since the next scheduled run is after cache expiry, compact promptly while still warm.
  return {
    action: 'schedule',
    compactAt: new Date(nowMs),
    deadlineAt: new Date(hardDeadlineMs),
    expiresAt: new Date(expiresMs),
    ttlMs,
    reason: 'next_run_after_cache_expiry',
  }
}

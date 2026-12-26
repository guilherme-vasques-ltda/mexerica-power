import { logError, logEvent } from '@/lib/observability'

import { costOf, measured } from './ai-gateway-budget'
import { aiErrorResponse } from './ai-gateway-errors'
import { L2_PRESSURE_BYTES } from './context-budget'
import { isObject } from './context-budget-content'

import type { AiReservation, AiUsage, ForwardInput } from './ai-gateway'
import type { GatewayPrefixStats } from './cache-prefix'
import type { ContextBudgetStats } from './context-budget'

type Json = Record<string, unknown>
const tokenCount = (value: unknown) =>
  typeof value === 'number' && Number.isSafeInteger(value) && value >= 0 ? value : undefined

function usageForLog(usage: Json | undefined) {
  const prompt = tokenCount(usage?.prompt_tokens)
  const completion = tokenCount(usage?.completion_tokens)
  const total = tokenCount(usage?.total_tokens)

  if (prompt === undefined || completion === undefined) return {}
  if (usage?.total_tokens !== undefined && (total === undefined || total < prompt + completion)) {
    return {}
  }
  const details = usage?.prompt_tokens_details
  const cached = isObject(details) ? tokenCount(details.cached_tokens) : undefined

  return cached !== undefined && cached <= prompt
    ? { prompt_tokens: prompt, cached_tokens: cached }
    : { prompt_tokens: prompt }
}

type Refusal = 'too_large' | 'limit' | 'exhausted' | 'busy'
type ContextL2Outcome =
  | { delivery: 'refused'; success: false; refusal: Refusal }
  | { delivery: 'responded' | 'unconfirmed'; success: boolean; retries?: number }

function recordContextL2(stats: ContextBudgetStats, outcome: ContextL2Outcome, usage?: Json): void {
  if (stats.before_bytes < L2_PRESSURE_BYTES) return

  try {
    logEvent('info', 'mexerica_ai.context_l2', {
      ...stats,
      ...outcome,
      ...(outcome.success ? usageForLog(usage) : {}),
    })
  } catch {
    // Logging is best effort.
  }
}

function recordCachePrefix(
  prefixStats: GatewayPrefixStats | undefined,
  outcome: { delivery: 'responded' | 'unconfirmed'; success: boolean },
  usage?: Json,
): void {
  if (!prefixStats?.enabled) return

  try {
    logEvent('info', 'mexerica_ai.cache_prefix', {
      ...prefixStats,
      ...outcome,
      ...(outcome.success ? usageForLog(usage) : {}),
    })
  } catch {
    // Logging is best effort.
  }
}

export function refuseChatCompletion(
  stats: ContextBudgetStats,
  refusal: Refusal,
  headers?: Record<string, string>,
): Response {
  recordContextL2(stats, { delivery: 'refused', success: false, refusal })

  return aiErrorResponse(refusal === 'too_large' ? 'tooLarge' : refusal, headers)
}

type Settlement = {
  input: ForwardInput
  reservation: AiReservation
  route: string
  started: Date
  id: string
  hosted: boolean
  stats?: ContextBudgetStats
  prefixStats?: GatewayPrefixStats
}

export function chatSettlement({
  input,
  reservation,
  route,
  started,
  id,
  hosted,
  stats,
  prefixStats,
}: Settlement) {
  const { caller, settings, store } = input
  let recorded = false

  return async (status: number, usage: Json | undefined, responded: boolean, retries = 0) => {
    if (recorded) return
    recorded = true
    const { usageKnown, ...used } = measured(usage, status, reservation, hosted)
    const retryField = retries > 0 ? { retries } : {}
    const entry: AiUsage = {
      requestId: id,
      userId: caller.userId,
      teamId: caller.teamId,
      plan: caller.plan,
      route,
      status,
      ...used,
      // A request whose usage never arrived — hosted ones always settle this way — keeps the
      // whole hold it reserved, in USD as in tokens; releasing it would refund that hold.
      costUsd: usageKnown
        ? costOf(settings, used.promptTokens, used.completionTokens)
        : reservation.usd,
      usageKnown,
      ...retryField,
      createdAt: started,
    }

    await store.record(entry, reservation).catch((error: unknown) => {
      logError('mexerica_ai.usage_record.failed', error, { request_id: id })
    })
    void input.meter?.(entry, caller)
    const outcome = {
      delivery: responded ? ('responded' as const) : ('unconfirmed' as const),
      success: status >= 200 && status < 300,
      ...retryField,
    }

    if (stats) recordContextL2(stats, outcome, usage)
    recordCachePrefix(prefixStats, outcome, usage)
  }
}

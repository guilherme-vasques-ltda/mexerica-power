import { logError, logEvent } from '@/lib/observability'

import { costOf, measured } from './ai-gateway-budget'
import { L2_PRESSURE_BYTES } from './context-budget'
import { isObject } from './context-budget-content'

import type { AiReservation, AiUsage, ForwardInput } from './ai-gateway'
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

function recordContextL2(
  stats: ContextBudgetStats,
  responded: boolean,
  status: number,
  usage: Json | undefined,
): void {
  if (stats.before_bytes < L2_PRESSURE_BYTES) return
  const success = status >= 200 && status < 300

  try {
    logEvent('info', 'mexerica_ai.context_l2', {
      ...stats,
      delivery: responded ? 'responded' : 'unconfirmed',
      success,
      ...(success ? usageForLog(usage) : {}),
    })
  } catch {
    // Logging is best effort. The request has already settled.
  }
}

type Settlement = {
  input: ForwardInput
  reservation: AiReservation
  route: string
  started: Date
  id: string
  hosted: boolean
  stats: ContextBudgetStats
}

export function chatSettlement({
  input,
  reservation,
  route,
  started,
  id,
  hosted,
  stats,
}: Settlement) {
  const { caller, settings, store } = input
  let recorded = false

  return async (status: number, usage: Json | undefined, responded: boolean) => {
    if (recorded) return
    recorded = true
    const { usageKnown, ...used } = measured(usage, status, reservation, hosted)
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
      createdAt: started,
    }

    await store.record(entry, reservation).catch((error: unknown) => {
      logError('mexerica_ai.usage_record.failed', error, { request_id: id })
    })
    void input.meter?.(entry, caller)
    recordContextL2(stats, responded, status, usage)
  }
}

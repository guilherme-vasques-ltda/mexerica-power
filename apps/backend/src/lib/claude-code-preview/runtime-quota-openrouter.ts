// What is left of an OpenRouter key, read by the computer that holds the key (MEP-794).
// OpenRouter answers `GET /api/v1/key` with the key's own spending cap and, separately, the
// free-model requests the account may still make today. Both become usage windows here; the
// HTTP read, and the key, stay on that computer.
import { z } from 'zod'

import { clampPercent, unavailable } from './runtime-quota-shape'

import type { RuntimeInstance } from './runtime-instances'
import type { RuntimeQuota, RuntimeQuotaWindow } from './runtime-quota-shape'

export const OPENROUTER_BUDGET_WINDOW = 'openrouter_budget'
export const OPENROUTER_FREE_DAILY_WINDOW = 'openrouter_free_daily'

const usd = z.number().finite()
const spend = usd.nonnegative()
const count = z.number().int().nonnegative().max(Number.MAX_SAFE_INTEGER)

/** A field that does not fit is dropped alone, so the windows that do still count. */
const loose = <T extends z.ZodTypeAny>(schema: T) => schema.optional().catch(undefined)

/** The allowlisted figures of OpenRouter's `data`; anything else, labels included, is dropped. */
export const openRouterUsageDataSchema = z.object({
  limit: loose(usd.nullable()),
  limit_remaining: loose(usd.nullable()),
  limit_reset: loose(z.enum(['daily', 'weekly', 'monthly']).nullable()),
  usage: loose(spend),
  usage_daily: loose(spend),
  usage_weekly: loose(spend),
  usage_monthly: loose(spend),
  include_byok_in_limit: loose(z.boolean()),
  byok_usage: loose(spend),
  byok_usage_daily: loose(spend),
  byok_usage_weekly: loose(spend),
  byok_usage_monthly: loose(spend),
  is_free_tier: loose(z.boolean()),
  free_model_daily_requests: loose(
    z
      .object({
        limit: count.positive(),
        remaining: loose(count),
        used: loose(count),
      })
      .nullable(),
  ),
})

export type OpenRouterUsageData = z.infer<typeof openRouterUsageDataSchema>

const envelopeSchema = z.object({ data: openRouterUsageDataSchema })

type Reset = NonNullable<OpenRouterUsageData['limit_reset']>

/** The next 00:00 UTC strictly after `from`. */
export function nextUtcMidnight(from: Date): Date {
  return new Date(Date.UTC(from.getUTCFullYear(), from.getUTCMonth(), from.getUTCDate() + 1))
}

/** The next Monday 00:00 UTC strictly after `from`. */
export function nextUtcMonday(from: Date): Date {
  const daysAhead = ((8 - from.getUTCDay()) % 7) + (from.getUTCDay() === 1 ? 7 : 0)

  return new Date(
    Date.UTC(from.getUTCFullYear(), from.getUTCMonth(), from.getUTCDate() + daysAhead),
  )
}

/** The first day of the next month, 00:00 UTC. */
export function nextUtcMonth(from: Date): Date {
  return new Date(Date.UTC(from.getUTCFullYear(), from.getUTCMonth() + 1, 1))
}

/** When a period OpenRouter counts in UTC starts over, from the instant the key was read. */
export function openRouterResetAt(reset: Reset | null | undefined, fetchedAt: string) {
  const from = new Date(fetchedAt)

  if (Number.isNaN(from.getTime()) || !reset) return null
  const next = { daily: nextUtcMidnight, weekly: nextUtcMonday, monthly: nextUtcMonth }[reset]

  return next(from).toISOString()
}

const PERIOD_SPEND = {
  lifetime: ['usage', 'byok_usage'],
  daily: ['usage_daily', 'byok_usage_daily'],
  weekly: ['usage_weekly', 'byok_usage_weekly'],
  monthly: ['usage_monthly', 'byok_usage_monthly'],
} as const

/** What the cap still allows: OpenRouter's own figure when it sends one, else the period's
 *  spending (with BYOK only when the cap counts it). Undefined when it cannot be known. */
function remainingBudget(data: OpenRouterUsageData, limit: number): number | undefined {
  const reported = data.limit_remaining

  if (typeof reported === 'number') return Math.max(0, Math.min(limit, reported))
  // Absent, the reset is unknown; null is a cap that never resets.
  if (data.limit_reset === undefined) return undefined
  const [own, byok] = PERIOD_SPEND[data.limit_reset ?? 'lifetime']
  const spent = data[own]

  if (spent === undefined || data.include_byok_in_limit === undefined) return undefined
  const external = data.include_byok_in_limit ? data[byok] : 0

  if (external === undefined) return undefined

  return Math.max(0, limit - (spent + external))
}

function budgetWindow(data: OpenRouterUsageData, fetchedAt: string): RuntimeQuotaWindow | null {
  const { limit } = data

  // No cap (null), or none that can be a denominator: never an endless or untouched budget.
  if (typeof limit !== 'number' || limit <= 0) return null
  const remainingUsd = remainingBudget(data, limit)

  if (remainingUsd === undefined) return null

  return {
    id: OPENROUTER_BUDGET_WINDOW,
    label: 'Key budget',
    usedPercent: clampPercent(((limit - remainingUsd) / limit) * 100),
    resetsAt: openRouterResetAt(data.limit_reset, fetchedAt),
    limitUsd: limit,
    remainingUsd,
  }
}

/** The free-model requests left today, only as OpenRouter counts them; never inferred from the
 *  account's tier or the deprecated per-minute `rate_limit`. */
function freeDailyWindow(data: OpenRouterUsageData, fetchedAt: string): RuntimeQuotaWindow | null {
  const daily = data.free_model_daily_requests

  if (!daily) return null
  const { limit, remaining, used } = daily
  let remainingRequests: number

  if (remaining !== undefined) remainingRequests = Math.min(limit, remaining)
  else if (used !== undefined) remainingRequests = Math.max(0, limit - used)
  else return null

  return {
    id: OPENROUTER_FREE_DAILY_WINDOW,
    label: 'Free models · Daily',
    usedPercent: clampPercent(((limit - remainingRequests) / limit) * 100),
    resetsAt: openRouterResetAt('daily', fetchedAt),
    limitRequests: limit,
    remainingRequests,
  }
}

/** An OpenRouter key's budget and today's free-model requests, as windows of the runtime that
 *  spends the key. Pure: `fetchedAt` is when that computer read the key, never now. */
export function normalizeOpenRouterUsage(
  instance: RuntimeInstance,
  body: unknown,
  fetchedAt: string,
): RuntimeQuota {
  const parsed = envelopeSchema.safeParse(body)

  if (!parsed.success)
    return {
      ...unavailable(instance, fetchedAt, 'Unrecognized usage response'),
      source: 'openrouter',
    }
  const windows = [
    budgetWindow(parsed.data.data, fetchedAt),
    freeDailyWindow(parsed.data.data, fetchedAt),
  ].filter((window): window is RuntimeQuotaWindow => window !== null)

  if (windows.length === 0)
    return {
      ...unavailable(instance, fetchedAt, 'No usage windows reported'),
      source: 'openrouter',
    }

  return {
    runtimeId: instance.id,
    provider: instance.provider,
    source: 'openrouter',
    fetchedAt,
    available: true,
    plan: 'OpenRouter',
    windows,
  }
}

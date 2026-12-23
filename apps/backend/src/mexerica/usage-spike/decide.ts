// Whether a person's day is far above their own normal. Pure: days in, a verdict out (MEP-1775).
import { USAGE_SPIKE_RULE } from '@/config/mexerica-usage-spike'

/** One calendar day of the person's use; no `costUsd` when any model used had no known price. */
export type UsageDay = { day: string; tokens: number; costUsd?: number }

export type UsageSpike = {
  /** `cost` is an estimate at list prices; `tokens` when any day compared lacks a price. */
  unit: 'cost' | 'tokens'
  multiple: number
  average: number
  today: number
}

export type SpikeRule = typeof USAGE_SPIKE_RULE

/** The calendar day `count` days before `day` (`YYYY-MM-DD`). */
export function dayBefore(day: string, count: number): string {
  return new Date(Date.parse(`${day}T00:00:00Z`) - count * 86_400_000).toISOString().slice(0, 10)
}

/** The spike `today` is, or null on a normal day or with too little to compare. */
export function decideSpike(
  days: readonly UsageDay[],
  today: string,
  rule: SpikeRule = USAGE_SPIKE_RULE,
): UsageSpike | null {
  const first = dayBefore(today, rule.days)
  const used = days.filter(
    ({ day, tokens, costUsd }) =>
      day >= first && day <= today && (tokens > 0 || (costUsd ?? 0) > 0),
  )
  // One unit for every day: money only when all of them have a price.
  const unit = used.every((day) => day.costUsd !== undefined) ? 'cost' : 'tokens'
  const amount = (day: UsageDay) => (unit === 'cost' ? (day.costUsd ?? 0) : day.tokens)
  const current = used.find((day) => day.day === today)
  const before = used.filter((day) => day.day !== today && amount(day) > 0)

  if (!current || before.length < rule.minDaysUsed) return null
  const average = before.reduce((sum, day) => sum + amount(day), 0) / before.length
  const amountToday = amount(current)
  const floor = unit === 'cost' ? rule.floorUsd : rule.floorTokens
  // The slack keeps a day at exactly the factor from being lost to rounding.
  const multiple = amountToday / average + 1e-9

  if (amountToday < floor || multiple < rule.factor) return null

  return { unit, multiple: Math.round(multiple * 10) / 10, average, today: amountToday }
}

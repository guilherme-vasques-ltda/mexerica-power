import type { AgentTrigger } from '@/lib/agent/trigger-db'
import type { Filter } from 'mongodb'

export const MAX_PAGE_WATCH_RUNS_PER_DAY = 4

export type PageWatchBudget = {
  utcDay: string
  spent: number
}

type PageWatchPlan = {
  status: 'baseline' | 'limited' | 'dispatch'
  budgetGuard: Filter<AgentTrigger>
  budget?: PageWatchBudget
}

/** A watch charges admission, even if starting a turn fails. A retry with the same delivery
 * key on the same day stays the same admission. The counter guards the claim as well as changes A → B → A. */
export function planPageWatch(
  trigger: AgentTrigger,
  now: Date,
  reclaimingSameHash: boolean,
): PageWatchPlan | null {
  if (trigger.precheck?.watchPage !== true) return null
  const previous = trigger.precheckState?.pageWatchBudget
  const utcDay = now.toISOString().slice(0, 10)
  const spent = previous?.utcDay === utcDay ? previous.spent : 0
  const budgetGuard: Filter<AgentTrigger> = previous
    ? {
        'precheckState.pageWatchBudget.utcDay': previous.utcDay,
        'precheckState.pageWatchBudget.spent': previous.spent,
      }
    : { 'precheckState.pageWatchBudget': { $exists: false } }

  if (!trigger.precheckState?.lastHash) return { status: 'baseline', budgetGuard }
  if (reclaimingSameHash && previous?.utcDay === utcDay) return { status: 'dispatch', budgetGuard }
  if (spent >= MAX_PAGE_WATCH_RUNS_PER_DAY) return { status: 'limited', budgetGuard }

  return { status: 'dispatch', budgetGuard, budget: { utcDay, spent: spent + 1 } }
}

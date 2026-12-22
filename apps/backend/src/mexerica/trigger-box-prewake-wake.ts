// Mexerica (MEP-1570): the early wake itself. It wakes the Box only where the fire would run,
// and carries that check down to the machine start: right before the provider starts it, under
// the team's start lease, the Trigger and its placement are read again, and the Trigger once more
// last, so a change, a reschedule or a lost right of use while it waited starts nothing.
import { AppError } from '@/lib/errors'
import { logError, logEvent } from '@/lib/observability'

import type { PrewakeDeps } from './trigger-box-prewake'
import type { AgentTrigger } from '@/lib/agent/trigger-db'

export type PrewakeOutcome = 'woken' | 'not-needed' | 'not-due' | 'stale' | 'refused' | 'failed'

/** Whether the slot still applies to the Trigger as read now. */
export type SlotCheck = (trigger: AgentTrigger | null) => 'due' | 'not-due' | 'stale'

/** Any edit, pause or disable of a Trigger bumps it. */
export function revisionOf(trigger: AgentTrigger | null): number | undefined {
  return trigger ? (trigger.configRevision ?? 0) : undefined
}

function refused(triggerId: string, reason: string, at: 'read' | 'start'): false {
  logEvent('info', 'agent.trigger.box_prewake_refused', { trigger_id: triggerId, reason, at })

  return false
}

/** Wakes the Trigger's Box only where its fire would run now, and only while that still holds. */
export async function wakeTarget(
  deps: PrewakeDeps,
  triggerId: string,
  trigger: AgentTrigger,
  slot: SlotCheck,
): Promise<PrewakeOutcome> {
  try {
    const placement = await deps.placement(trigger)

    if ('refused' in placement) return refused(triggerId, placement.refused, 'read') || 'refused'
    if (placement.online || !(await deps.onBox(placement.runtimeId))) return 'not-needed'
    const { runtimeId } = placement
    const admit = async () => {
      const before = await deps.trigger(triggerId)
      const due = slot(before)

      if (due !== 'due' || !before) return refused(triggerId, due, 'start')
      if (revisionOf(before) !== revisionOf(trigger)) return refused(triggerId, 'changed', 'start')
      const again = await deps.placement(before)

      if ('refused' in again) return refused(triggerId, again.refused, 'start')
      if (again.online || again.runtimeId !== runtimeId) return refused(triggerId, 'moved', 'start')
      // The last read before the start: the slot still holds and nothing changed meanwhile.
      const last = await deps.trigger(triggerId)
      const still = slot(last)

      if (still !== 'due' || revisionOf(last) !== revisionOf(trigger))
        return refused(triggerId, still === 'due' ? 'changed' : still, 'start')

      return true
    }

    return (await deps.wake(runtimeId, admit)) ? 'woken' : 'not-needed'
  } catch (error) {
    // The team's limit or the provider said no: the fire meets the same answer and reports it.
    if (
      error instanceof AppError &&
      (error.code === 'box_vcpu_limit' || error.code === 'box_unavailable')
    )
      return 'refused'
    logError('agent.trigger.box_prewake_failed', error, { trigger_id: triggerId })

    return 'failed'
  }
}

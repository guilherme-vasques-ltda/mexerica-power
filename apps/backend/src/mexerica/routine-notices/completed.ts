import { firesBySlot } from '@/lib/agent/trigger-missed-runs'
import { logEvent } from '@/lib/observability'

import { routineEmailAvailable } from './availability'
import { queueRoutineNotice } from './store'

import type { Delivered } from '@/lib/agent/trigger-missed-runs'

/** A completed routine stays successful even if its optional notice could not be queued. */
export async function enqueueCompletionNotice(triggerId: string, sessionId: string, slot: Date) {
  if (!routineEmailAvailable()) return
  await queueRoutineNotice(triggerId, sessionId, slot).catch(() => {
    logEvent('warn', 'routine_notice.queue_failed', { result: 'failed' })
  })
}

export async function enqueueCompletedSlots(sessionId: string, messages: readonly Delivered[]) {
  if (!routineEmailAvailable()) return
  for (const { id, dueAt } of firesBySlot(messages))
    if (dueAt) await enqueueCompletionNotice(id, sessionId, dueAt)
}

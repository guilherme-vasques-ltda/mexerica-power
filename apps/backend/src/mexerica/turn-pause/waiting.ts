// MEP-1574: what keeps a turn from being paused. A turn that waits on a person (an approval, a
// question, a form, a pending decision card, or a tool legitimately running beside others) is
// not looping, so it is never paused while the wait lasts.
import { listPendingPreviewWaits } from '@/lib/claude-code-preview/decision-waiter'
import { conversationWaitsOnHuman } from '@/mexerica/mcp-extras/watchdog-registry'

/** Fails closed: when the pending decisions cannot be read, the turn is not paused. */
export async function turnPauseWaiting(
  teamId: string,
  userId: string,
  sessionId: string,
): Promise<boolean> {
  if (conversationWaitsOnHuman(teamId, sessionId)) return true

  return listPendingPreviewWaits(userId, sessionId).then(
    (waits) => waits.length > 0,
    () => true,
  )
}

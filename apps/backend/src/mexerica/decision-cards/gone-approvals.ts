// Whether the computer still holds an open approval. One that started again forgot it with the turn.
import { mexericaKeptYesEnabled } from '@/config/mexerica-crash-recovery'
import { agentConversations } from '@/lib/agent/db/shared'
import { readPreviewRequest } from '@/lib/claude-code-preview/decision-waiter'
import { logError } from '@/lib/observability'

import { cutApproval } from './kept-yes'
import { markApprovalRuntimeReleased } from './store'

import type { WaitAddress } from './store'

/** Leaves the card for the person once the computer says it has no such request. Rejects when it cannot say. */
export async function cutIfGone(wait: WaitAddress): Promise<boolean> {
  if (!mexericaKeptYesEnabled()) return false
  const { wait: held, decision } = await readPreviewRequest(wait)

  if (held || decision || !(await cutApproval(wait))) return false
  await markApprovalRuntimeReleased(wait)

  return true
}

/** A turn was lost with its computer or its agent: what it was asking stays for the person to answer. */
export async function cutGoneApprovals(sessionId: string): Promise<void> {
  if (!mexericaKeptYesEnabled()) return
  // The minute sweep finds what fails here.
  try {
    const row = await agentConversations().findOne(
      { sessionId },
      { projection: { approvalCards: 1 } },
    )

    for (const { status, actorUserId, waitId } of row?.approvalCards ?? [])
      if (status === 'waiting') await cutIfGone({ sessionId, userId: actorUserId, waitId })
  } catch (error) {
    logError('agent.decision_cards.cut_failed', error, { session_id: sessionId })
  }
}

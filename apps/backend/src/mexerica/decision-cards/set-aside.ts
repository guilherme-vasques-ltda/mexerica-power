import {
  settlePreviewDecision,
  takePreviewDecision,
} from '@/lib/claude-code-preview/decision-waiter'

import { agentConversations } from '@/lib/agent/db/shared'

import { cutIfGone } from './gone-approvals'
import { answerLateApproval } from './late-answer'
import { finishApprovalWait } from './store'

import type { AgentConversation } from '@/lib/agent/db'
import type { ApprovalCard, CardScope } from './store'

/**
 * The two answers that allow nothing: `again` has the Bot ask once more, and `dismiss` closes an
 * expired card. A card still waiting is first ended as its deadline would, so nothing it asked can
 * run; when an answer won in between, that answer stands and this one is refused.
 */
export async function setApprovalAside(
  conversation: AgentConversation,
  card: ApprovalCard,
  choice: 'again' | 'dismiss',
  resolutionId?: string,
) {
  const { sessionId, teamId, userId } = conversation
  const { waitId, toolCallId, actorUserId } = card

  if (choice === 'dismiss')
    return (await dismissTimedOutApproval({ sessionId, teamId, userId }, card))
      ? { ok: true as const, resolved: true }
      : null
  if (card.status === 'waiting') {
    const address = { sessionId, userId: actorUserId, waitId }
    const ended =
      (await settlePreviewDecision({ ...address, payload: {} }, true)) ||
      (await takePreviewDecision(actorUserId, sessionId, waitId))?.timedOut === true ||
      (await cutIfGone(address))

    if (!ended) return null
    await finishApprovalWait(address, 'timed_out')
  }

  return answerLateApproval(conversation, {
    actorUserId,
    toolCallId,
    waitId,
    choice: 'again',
    resolutionId,
  })
}

/** The person sets an expired card aside: nothing runs and the Bot is not told. */
async function dismissTimedOutApproval(
  scope: CardScope,
  card: Pick<ApprovalCard, 'waitId' | 'actorUserId'>,
) {
  const { waitId, actorUserId } = card
  const result = await agentConversations().updateOne(
    { ...scope, approvalCards: { $elemMatch: { waitId, actorUserId, status: 'timed_out' } } },
    {
      $set: { 'approvalCards.$.status': 'finished', 'approvalCards.$.resolvedAt': new Date() },
      $unset: { 'approvalCards.$.action': '' },
    },
  )

  return result.matchedCount > 0
}

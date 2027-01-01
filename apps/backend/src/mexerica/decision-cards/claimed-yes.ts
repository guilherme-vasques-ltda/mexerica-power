// Who owns a yes: the turn that closes the card with it runs the call, and the cleanup takes only
// the yeses no turn owns any more.
import { agentConversations } from '@/lib/agent/db/shared'

import { closeCard } from './store'

import type { PreviewDecision } from '@/lib/claude-code-preview/decision-waiter'
import type { WaitAddress } from './store'

/** How long after it closed its card a turn may still let the call run. The cleanup waits much longer. */
export const YES_LEASE_MS = 60_000

/**
 * Closes the card with its yes and says whether this yes may run its call: only when this write
 * closed it, or when the card was already closed by this same yes, and not long ago.
 */
export async function claimYes(wait: WaitAddress, decision: PreviewDecision) {
  const { resolutionId } = decision.payload
  const now = new Date()
  const { matchedCount } = await closeCard(
    wait,
    'finished',
    { decision: 'allow', ...(typeof resolutionId === 'string' && { resolutionId }) },
    now,
  )
  const until = (at: Date) => at.getTime() + YES_LEASE_MS

  if (matchedCount > 0) return until(now)
  const row = await agentConversations().findOne(
    { sessionId: wait.sessionId, 'approvalCards.waitId': wait.waitId },
    { projection: { 'approvalCards.$': 1 } },
  )
  const card = row?.approvalCards?.[0]

  // A conversation without its document has no card to close, nor one the cleanup could take.
  if (!card) return until(now)

  return card.status === 'finished' &&
    card.decision === 'allow' &&
    card.resolutionId === resolutionId &&
    card.resolvedAt
    ? until(card.resolvedAt)
    : 0
}

/** The computer asks about the call again, so the yes never reached it: a new card takes its place. */
export async function dropUnheardYes(wait: WaitAddress) {
  await agentConversations().updateOne(
    {
      sessionId: wait.sessionId,
      approvalCards: {
        $elemMatch: {
          waitId: wait.waitId,
          actorUserId: wait.userId,
          status: 'finished',
          decision: 'allow',
          runtimeReleased: { $ne: true },
          'payment.usedAt': { $exists: false },
        },
      },
    },
    { $unset: { 'approvalCards.$.decision': '' } },
  )
}

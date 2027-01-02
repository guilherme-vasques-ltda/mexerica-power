// Who owns a yes: the turn that closes the card with it runs the call, and the cleanup takes only
// the yeses no turn owns any more.
import { agentConversations } from '@/lib/agent/db/shared'

import { closeCard, waitingCard } from './store'

import type { WaitAddress } from './store'
import type { PreviewDecision } from '@/lib/claude-code-preview/decision-waiter'

export type YesMarks = {
  /** When the person said yes, until a turn closes the card: their computer forgets it with its turn. */
  yesAt?: Date
  /** A yes nobody can say reached its call, or whose payment `left`: the Agent is told to check. */
  unconfirmed?: 'unknown' | 'left'
}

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
  const closedAt = matchedCount > 0 ? now : await closedByYes(wait, resolutionId, now)

  return closedAt ? closedAt.getTime() + YES_LEASE_MS : 0
}

/** When this same yes closed the card, if it did. */
async function closedByYes(wait: WaitAddress, resolutionId: unknown, now = new Date()) {
  const row = await agentConversations().findOne(
    { sessionId: wait.sessionId, 'approvalCards.waitId': wait.waitId },
    { projection: { 'approvalCards.$': 1 } },
  )
  const card = row?.approvalCards?.[0]

  // A conversation without its document has no card to close, nor one the cleanup could take.
  if (!card) return now

  return card.status === 'finished' &&
    card.decision === 'allow' &&
    card.resolutionId === resolutionId
    ? card.resolvedAt
    : undefined
}

/**
 * Before the person hears that their yes was taken: from here on it is never lost in silence.
 * False when the card closed first, without this yes: it runs nothing, and the person is told so.
 */
export async function noteYes(wait: WaitAddress, resolutionId?: unknown) {
  const { matchedCount } = await agentConversations().updateOne(
    { sessionId: wait.sessionId, approvalCards: { $elemMatch: waitingCard(wait) } },
    {
      $set: {
        'approvalCards.$.yesAt': new Date(),
        ...(typeof resolutionId === 'string' && { 'approvalCards.$.resolutionId': resolutionId }),
      },
    },
  )

  return matchedCount > 0 || Boolean(await closedByYes(wait, resolutionId))
}

/** A turn that ends without its answer closes its card. One with a yes stays for the cleanup to tell. */
export async function closeUnanswered(wait: WaitAddress) {
  const open = { ...waitingCard(wait), yesAt: { $exists: false } }

  await agentConversations().updateOne(
    { sessionId: wait.sessionId, approvalCards: { $elemMatch: open } },
    { $set: { 'approvalCards.$.status': 'finished', 'approvalCards.$.resolvedAt': new Date() } },
  )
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

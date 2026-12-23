import { agentConversations } from '@/lib/agent/db/shared'

/** How many times one card is explained, failures included: each one asks an AI. */
export const APPROVAL_EXPLANATIONS_MAX = 3
/** A server that stopped halfway does not hold the card longer than this. */
const STALE_MS = 90_000

type Address = { userId: string; sessionId: string; waitId: string }

const cardOf = ({ userId, waitId }: Address) => ({ waitId, actorUserId: userId })

/**
 * Takes the one explanation a waiting card may have on its way and says which one it is. Null when
 * another tap has it, on any device, when there were enough, or when the card no longer waits.
 */
export async function claimApprovalExplanation(
  address: Address,
  now = new Date(),
): Promise<number | null> {
  const updated = await agentConversations().findOneAndUpdate(
    {
      sessionId: address.sessionId,
      approvalCards: {
        $elemMatch: {
          ...cardOf(address),
          status: 'waiting',
          'explain.asked': { $not: { $gte: APPROVAL_EXPLANATIONS_MAX } },
          'explain.pendingAt': { $not: { $gt: new Date(now.getTime() - STALE_MS) } },
        },
      },
    },
    {
      $set: { 'approvalCards.$.explain.pendingAt': now },
      $inc: { 'approvalCards.$.explain.asked': 1 },
    },
    { returnDocument: 'after', projection: { approvalCards: 1 } },
  )

  return (
    updated?.approvalCards?.find(({ waitId }) => waitId === address.waitId)?.explain?.asked ?? null
  )
}

export async function releaseApprovalExplanation(address: Address): Promise<void> {
  await agentConversations().updateOne(
    { sessionId: address.sessionId, approvalCards: { $elemMatch: cardOf(address) } },
    { $unset: { 'approvalCards.$.explain.pendingAt': '' } },
  )
}

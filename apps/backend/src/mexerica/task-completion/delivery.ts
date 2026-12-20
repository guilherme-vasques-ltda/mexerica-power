import { agentConversations } from '@/lib/agent/db/shared'

import { taskShape } from './policy'
import { recoverAutoArchiveForAttention } from './restore'

import type { ResourceTurn } from '@/lib/agent/resource-webhook'

const MAX_PENDING_MERGES = 100

export async function holdMergeDelivery(data: ResourceTurn) {
  if (!data.mergedAt) return
  const scope = { sessionId: data.sessionId, ...taskShape }
  const held = await agentConversations().updateOne(
    {
      ...scope,
      $or: [
        { [`taskCompletionPendingMerges.${String(MAX_PENDING_MERGES - 1)}`]: { $exists: false } },
        { taskCompletionPendingMerges: data.messageId },
      ],
    },
    { $addToSet: { taskCompletionPendingMerges: data.messageId } },
  )

  if (!held.matchedCount)
    await agentConversations().updateOne(scope, { $set: { taskCompletionUncertainMerges: true } })
  await recoverAutoArchiveForAttention(data.sessionId)
}

export async function releaseMergeDeliveries(batch: ResourceTurn[]) {
  const ids = batch.filter((data) => data.mergedAt).map((data) => data.messageId)
  const sessionId = batch[0]?.sessionId

  if (sessionId && ids.length)
    await agentConversations().updateOne(
      { sessionId },
      { $pull: { taskCompletionPendingMerges: { $in: ids } } },
    )
}

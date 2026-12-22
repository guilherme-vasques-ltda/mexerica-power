import { agentConversations } from '@/lib/agent/db/shared'

import { EXPLAIN_STALE_MS, EXPLANATIONS_MAX } from './record'

import type { AgentConversation } from '@/lib/agent/db/shared'

type Asker = Pick<AgentConversation, 'sessionId' | 'userId'>

/**
 * Takes the one explanation a question may have on its way. False when another
 * tap, on any device or by anyone, already did, or the question is not open.
 */
export async function claimExplanation(
  { sessionId, userId }: Asker,
  id: string,
  messageId: string,
  now = new Date(),
): Promise<boolean> {
  const stale = new Date(now.getTime() - EXPLAIN_STALE_MS)
  const result = await agentConversations().updateOne(
    {
      sessionId,
      userId,
      inputRequests: {
        $elemMatch: {
          id,
          status: 'open',
          $and: [
            {
              $or: [
                { 'explain.pendingAt': { $exists: false } },
                { 'explain.pendingAt': { $lte: stale } },
              ],
            },
            {
              $or: [
                { 'explain.written': { $exists: false } },
                { 'explain.written': { $lt: EXPLANATIONS_MAX } },
              ],
            },
          ],
        },
      },
    },
    {
      $set: {
        'inputRequests.$.explain.pendingAt': now,
        'inputRequests.$.explain.messageId': messageId,
      },
    },
  )

  return result.matchedCount > 0
}

/** The wake a claim sent is over, or never left: the person may ask again. */
export async function releaseExplanation(
  { sessionId, userId }: Asker,
  id: string,
  messageId: string,
): Promise<void> {
  await agentConversations().updateOne(
    {
      sessionId,
      userId,
      inputRequests: { $elemMatch: { id, 'explain.messageId': messageId } },
    },
    { $unset: { 'inputRequests.$.explain.pendingAt': '' } },
  )
}

/** Its wake still waits in the queue, so the explanation is still on its way. */
export async function keepExplanationPending(
  { sessionId, userId }: Asker,
  id: string,
  messageId: string,
): Promise<void> {
  await agentConversations().updateOne(
    {
      sessionId,
      userId,
      inputRequests: { $elemMatch: { id, 'explain.messageId': messageId } },
    },
    { $set: { 'inputRequests.$.explain.pendingAt': new Date() } },
  )
}

/** Keeps the Bot's explanation beside its question, which it leaves as it was asked. */
export async function writeExplanation(
  { sessionId, userId }: Asker,
  id: string,
  text: string,
): Promise<boolean> {
  const result = await agentConversations().updateOne(
    {
      sessionId,
      userId,
      inputRequests: {
        $elemMatch: { id, status: 'open', 'explain.pendingAt': { $exists: true } },
      },
    },
    {
      $set: { 'inputRequests.$.explain.text': text },
      $inc: { 'inputRequests.$.explain.written': 1 },
      $unset: { 'inputRequests.$.explain.pendingAt': '' },
    },
  )

  return result.matchedCount > 0
}

import { config } from '@/config'

import { agentMessages } from '@/lib/agent/db/shared'

import type { AgentConversation } from '@/lib/agent/db/shared'

const RECENT_POSITIONS = 64

/** Record an exact reply and its sequence in the same update, even with competing completions. */
export function replyActivityUpdate(messageId: string): Record<string, unknown>[] {
  return [
    { $set: { activitySeq: { $add: [{ $ifNull: ['$activitySeq', 0] }, 1] } } },
    {
      $set: {
        mexericaReplyPositions: {
          $cond: [
            {
              $and: [
                { $ne: [{ $ifNull: ['$kind', ''] }, 'channel'] },
                { $eq: [{ $ifNull: ['$avatar', null] }, null] },
              ],
            },
            {
              $slice: [
                {
                  $concatArrays: [
                    { $ifNull: ['$mexericaReplyPositions', []] },
                    [{ seq: '$activitySeq', messageId: { $literal: messageId } }],
                  ],
                },
                -RECENT_POSITIONS,
              ],
            },
            '$$REMOVE',
          ],
        },
      },
    },
  ]
}

function firstUnreadReplyId(conversation: AgentConversation, userId: string) {
  if (
    !config.mexericaReopenUnreadReply ||
    conversation.userId !== userId ||
    conversation.kind === 'channel' ||
    conversation.avatar != null
  )
    return undefined

  const readSeq = conversation.readSeq ?? 0

  if (readSeq >= (conversation.activitySeq ?? 0)) return undefined
  // A whole-conversation mark also wins. A missing boundary is never guessed from the transcript.
  if (readSeq < (conversation.mexericaUnreadMark?.seq ?? 0)) return undefined

  return conversation.mexericaReplyPositions?.find(({ seq }) => seq === readSeq + 1)?.messageId
}

/** A retracted or rewound message is no longer a usable opening position. */
export async function firstUnreadReplyPosition(conversation: AgentConversation, userId: string) {
  const messageId = firstUnreadReplyId(conversation, userId)

  if (!messageId) return undefined
  const reply = await agentMessages().findOne(
    {
      sessionId: conversation.sessionId,
      userId,
      messageId,
      role: 'assistant',
      'parts.0': { $exists: true },
    },
    { projection: { index: 1 } },
  )

  return reply ? { messageId, index: reply.index } : undefined
}

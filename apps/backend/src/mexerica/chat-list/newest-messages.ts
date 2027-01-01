import { agentConversations, agentMessages } from '@/lib/agent/db/shared'

import type { Document } from 'mongodb'

/**
 * The newest messages of each chat, newest first, by session: one read for a whole page of chats.
 * A session belongs to one conversation, and only its owner's messages are read, as when a chat
 * is read alone: the session by itself could show another user's.
 */
export async function newestMessagesOf<T extends Document>(
  chats: { sessionId: string; userId: string; teamId?: string }[],
  { shown = {}, limit, fields }: { shown?: Document; limit: number; fields: Document },
): Promise<Map<string, T[]>> {
  if (chats.length === 0) return new Map()
  const rows = await agentConversations()
    .aggregate<{ sessionId: string; userId: string; teamId?: string; newest: T[] }>([
      { $match: { sessionId: { $in: chats.map(({ sessionId }) => sessionId) } } },
      { $project: { _id: 0, sessionId: 1, userId: 1, teamId: 1 } },
      {
        $lookup: {
          from: agentMessages().collectionName,
          let: { sessionId: '$sessionId', userId: '$userId' },
          pipeline: [
            {
              $match: {
                $expr: {
                  $and: [{ $eq: ['$userId', '$$userId'] }, { $eq: ['$sessionId', '$$sessionId'] }],
                },
                ...shown,
              },
            },
            { $sort: { index: -1 } },
            { $limit: limit },
            { $project: fields },
          ],
          as: 'newest',
        },
      },
    ])
    .toArray()

  // The owner may have changed between listing the page and reading its messages.
  const listed = new Map(chats.map((chat) => [chat.sessionId, chat]))
  const result = new Map<string, T[]>()

  for (const row of rows) {
    const chat = listed.get(row.sessionId)

    if (chat && chat.userId === row.userId && chat.teamId === row.teamId)
      result.set(row.sessionId, row.newest)
  }

  return result
}

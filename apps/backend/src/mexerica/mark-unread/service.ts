import { readableConversationScope } from '@/lib/agent/db/access'
import { conversationReadState, isBot, readField, underBot } from '@/lib/agent/db/read-state'
import { agentConversations, agentMessages, withTeamScope } from '@/lib/agent/db/shared'
import { AppError } from '@/lib/errors'

import { unreadMarkField } from './mark'

import type { ConversationReadState } from '@/lib/agent/db/read-state'

const PROJECTION = {
  userId: 1,
  kind: 1,
  activitySeq: 1,
  readSeq: 1,
  memberReadSeq: 1,
  mexericaUnreadMark: 1,
  mexericaMemberUnreadMarks: 1,
} as const

/**
 * Makes the conversation unread again for `userId` alone, from `messageId` when one is given.
 * One write: the read marker goes to just before the latest activity, never forward, and the
 * mark's version goes up with it. Null when they may not read the conversation.
 */
export async function markConversationUnread(
  sessionId: string,
  userId: string,
  teamId: string | undefined,
  messageId?: string,
): Promise<ConversationReadState | null> {
  const own = withTeamScope({ sessionId, userId }, teamId)
  const channel = readableConversationScope({ sessionId, kind: 'channel' }, userId, teamId)
  const current =
    (await agentConversations().findOne(own, { projection: PROJECTION })) ??
    (await agentConversations().findOne(channel, { projection: PROJECTION }))

  if (!current) return null
  if (messageId && !(await agentMessages().findOne({ sessionId, messageId })))
    throw new AppError(404, 'message_not_found', 'Message not found in this conversation')
  const read = readField(current, userId)
  const mark = unreadMarkField(current, userId)
  const updated =
    current.kind !== 'channel' && (await underBot(sessionId, userId))
      ? null
      : await agentConversations().findOneAndUpdate(
          { sessionId, userId: current.userId, activitySeq: { $gt: 0 } },
          [
            {
              $set: {
                [read]: {
                  $min: [{ $ifNull: [`$${read}`, 0] }, { $subtract: ['$activitySeq', 1] }],
                },
                [mark]: {
                  version: { $add: [{ $ifNull: [`$${mark}.version`, 0] }, 1] },
                  seq: '$activitySeq',
                  messageId: messageId ? { $literal: messageId } : '$$REMOVE',
                },
              },
            },
          ],
          { returnDocument: 'after', projection: PROJECTION },
        )

  if (!updated)
    throw new AppError(409, 'mark_unread_unsupported', 'This conversation cannot be marked unread')

  return conversationReadState(updated, userId)
}

type Row = {
  sessionId?: unknown
  userId?: unknown
  kind?: string
  avatar?: string | null
  parentSessionId?: string
  activitySeq?: number
}

/**
 * The conversations among `rows` the viewer may mark unread, which announces the action to the
 * apps: theirs or a channel, with counted activity, and not a Bot's own work, which is read as it
 * happens. Parents are looked up only when the rows do not bring them.
 */
export async function markableUnread(
  rows: readonly Row[],
  viewerId: string,
): Promise<ReadonlySet<unknown>> {
  const known = new Map<unknown, Row | null>(rows.map((row) => [row.sessionId, row]))
  const markable = new Set<unknown>()
  let climbing = rows
    .filter((row) => (row.activitySeq ?? 0) > 0)
    .filter((row) => row.userId === viewerId || row.kind === 'channel')
    .map((row) => ({ id: row.sessionId, at: row }))

  // Bounded like the walk up the same chain in underBot.
  let depth = 0

  while (climbing.length > 0) {
    const higher = climbing.filter(({ id, at }) => {
      if (at.sessionId !== id && isBot(at)) return false
      if (at.parentSessionId && at.kind !== 'channel' && !isBot(at) && depth < 10) return true
      markable.add(id)

      return false
    })
    const missing = [
      ...new Set(higher.map(({ at }) => at.parentSessionId!).filter((id) => !known.has(id))),
    ]

    if (missing.length > 0) {
      for (const id of missing) known.set(id, null)
      const parents = await agentConversations()
        .find(
          { sessionId: { $in: missing } },
          { projection: { sessionId: 1, parentSessionId: 1, kind: 1, avatar: 1 } },
        )
        .toArray()

      for (const parent of parents) known.set(parent.sessionId, parent as Row)
    }
    climbing = higher.flatMap(({ id, at }) => {
      const parent = known.get(at.parentSessionId)

      if (!parent) markable.add(id)

      return parent ? [{ id, at: parent }] : []
    })
    depth += 1
  }

  return markable
}

/** The same announcement, for one conversation's detail. */
export const canMarkUnreadField = async (row: Row, viewerId: string) =>
  (await markableUnread([row], viewerId)).size > 0 && { canMarkUnread: true as const }

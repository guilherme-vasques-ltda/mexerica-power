import { agentConversations } from '@/lib/agent/db/shared'
import { conversationParticipantIds } from '@/lib/agent/db/participants'

/** The keys of a field that holds a record; one that holds anything else counts as having one. */
const keysOf = (field: string) => ({
  $cond: [
    { $eq: [{ $type: field }, 'object'] },
    { $objectToArray: field },
    { $cond: [{ $in: [{ $type: field }, ['missing', 'null']] }, [], [{ k: '', v: 0 }]] },
  ],
})

const some = (list: object) => ({ $expr: { $gt: [{ $size: list }, 0] } })

/**
 * What only a chat that is, or once was, more than its owner and one Bot carries. A chat started
 * as a group before groups were marked has no mark, so it is told by these: a name, a lead, a
 * photo, a guest Bot now or before, another member's read marker, or a read marker of a Bot that
 * is not the one in it. Any of them and the chat is not the private one, whatever it is now.
 */
const LOOKS_LIKE_GROUP = [
  { $expr: { $ne: [{ $ifNull: ['$title', ''] }, ''] } },
  { leadAgentSessionId: { $exists: true } },
  { groupPhoto: { $exists: true } },
  { 'guestAgentIds.0': { $exists: true } },
  { 'guestSpans.0': { $exists: true } },
  some(keysOf('$memberReadSeq')),
  some({
    $filter: {
      input: keysOf('$agentReadIndex'),
      cond: { $not: [{ $in: ['$$this.k', { $ifNull: ['$agentSessionIds', []] }] }] },
    },
  }),
]

// Callers also check conversationParticipantIds after the query.
export function privateChatFilter(owner: string) {
  return {
    userId: owner,
    kind: 'channel' as const,
    group: { $ne: true as const },
    generalAccess: 'none' as const,
    external: { $exists: false },
    archivedAt: { $exists: false },
    $nor: LOOKS_LIKE_GROUP,
  }
}

/**
 * The owner's one private chat with this Bot, and only that: a private channel whose only members
 * are the two, that was not started as a group and shows no sign of ever having been one. A group
 * is never it, even while the owner and the Bot are alone there, since anyone may be brought in;
 * nor does it make the 1:1 ambiguous. When in doubt it is not the private chat: nothing is posted.
 */
export async function oneToOneChat(botId: string, owner: string): Promise<string | undefined> {
  const chats = (
    await agentConversations()
      .find(
        {
          ...privateChatFilter(owner),
          agentSessionIds: [botId],
        },
        { projection: { sessionId: 1, userId: 1, participantIds: 1 } },
      )
      .toArray()
  ).filter((chat) => conversationParticipantIds(chat).length === 1)

  return chats.length === 1 ? chats[0]!.sessionId : undefined
}

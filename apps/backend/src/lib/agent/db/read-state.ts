// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
import { withoutHiddenSessions } from '@/lib/identity/token-team-scope'
import { noNewerMark, unreadMarkField, unreadMarkState } from '@/mexerica/mark-unread/mark'

import { readableConversationScope } from './access'
import { agentConversations, withTeamScope } from './shared'

import type { UnreadMarkState } from '@/mexerica/mark-unread/mark'

export type ConversationReadState = {
  activitySeq: number
  readSeq: number
  unread: boolean
} & UnreadMarkState

function seq(value: unknown): number {
  return typeof value === 'number' && Number.isFinite(value) && value > 0 ? Math.floor(value) : 0
}

/** The owner's marker is `readSeq`; each other member of a channel keeps their own. */
export function readField(conversation: Readonly<Record<string, unknown>>, viewerId?: string) {
  return viewerId === undefined || conversation.userId === viewerId
    ? 'readSeq'
    : `memberReadSeq.${viewerId}`
}

export function conversationReadState(
  conversation: Readonly<Record<string, unknown>>,
  viewerId?: string,
): ConversationReadState {
  const activitySeq = seq(conversation.activitySeq)
  const field = readField(conversation, viewerId)
  const marker =
    field === 'readSeq'
      ? conversation.readSeq
      : (conversation.memberReadSeq as Record<string, unknown> | undefined)?.[viewerId ?? '']
  const readSeq = Math.min(seq(marker), activitySeq)

  return {
    activitySeq,
    readSeq,
    unread: activitySeq > readSeq,
    ...unreadMarkState(conversation, viewerId, readSeq),
  }
}

/** A Bot: an agent conversation with a face. A chat carries one too, and is not a Bot. */
export const isBot = (conversation: { kind?: string; avatar?: string | null } | null) =>
  Boolean(conversation && conversation.kind !== 'channel' && conversation.avatar != null)

/** One of `userId`'s Bots in `teamId`, not archived: what a Bot token is minted for and speaks as. */
export const isLiveBotOf = <
  T extends { kind?: string; avatar?: string | null; archivedAt?: unknown; userId: string },
>(
  bot: (T & { teamId?: string }) | null,
  userId: string,
  teamId: string | undefined,
): bot is T & { teamId: string } =>
  Boolean(
    isBot(bot) && !bot?.archivedAt && bot?.userId === userId && teamId && bot.teamId === teamId,
  )

/**
 * `isBot` as a filter: matches anything but a Bot. A Bot is a tree of its own:
 * nested under another conversation, it is still never part of that one's
 * subtree, so archiving, credentials and watching never reach it through its parent.
 */
export const NOT_A_BOT = {
  $nor: [{ kind: { $ne: 'channel' as const }, avatar: { $type: 'string' as const } }],
}

/**
 * A Task below a Bot, through any of its parents (the Bot's work, as withoutBotWork
 * and the sidebar say); it has no unread state of its own.
 */
export async function underBot(sessionId: string, userId: string): Promise<boolean> {
  const projection = { parentSessionId: 1, kind: 1, avatar: 1 }
  let row = await agentConversations().findOne({ sessionId, userId }, { projection })

  if (isBot(row)) return false
  // Bounded like withoutBotWork's walk up the same chain.
  for (let depth = 0; row?.parentSessionId && depth < 10; depth += 1) {
    row = await agentConversations().findOne({ sessionId: row.parentSessionId }, { projection })
    if (isBot(row)) return true
  }

  return false
}

/** A turn boundary. In a Task under a Bot it is read as it happens, so no surface shows it unread. */
export async function bumpConversationActivity(sessionId: string, userId: string): Promise<void> {
  const filter = { sessionId, userId }

  if (!(await underBot(sessionId, userId))) {
    await agentConversations().updateOne(filter, { $inc: { activitySeq: 1 } })

    return
  }
  await agentConversations().updateOne(filter, [
    { $set: { activitySeq: { $add: [{ $ifNull: ['$activitySeq', 0] }, 1] } } },
    { $set: { readSeq: '$activitySeq' } },
  ])
}

type MentionEntry = { messageId?: unknown; by?: unknown }

/**
 * A reader caught up with all activity in a channel has seen the @mention that
 * brought them, so its Inbox entry goes as a post's does (#5812). A channel post
 * moves the activity before it writes the mention, so catching up covers it. An
 * agent conversation moves it only when a turn ends, after the mention, so there
 * the entry still goes only when its reader posts. An invite (`by`) stays: it is
 * not a message to read. Only the entry seen is dropped, never a newer one.
 */
async function clearSeenMention(
  sessionId: string,
  ownerId: string,
  conversation: Readonly<Record<string, unknown>>,
  userId: string,
): Promise<void> {
  const entry = (conversation.mentions as Record<string, MentionEntry> | undefined)?.[userId]

  if (conversation.kind !== 'channel') return
  if (!entry || entry.by !== undefined || typeof entry.messageId !== 'string') return
  if (conversationReadState(conversation, userId).unread) return
  await agentConversations().updateOne(
    {
      sessionId,
      userId: ownerId,
      kind: 'channel',
      [`mentions.${userId}.messageId`]: entry.messageId,
      [`mentions.${userId}.by`]: { $exists: false },
    },
    { $unset: { [`mentions.${userId}`]: '' } },
  )
}

/**
 * The owner's, or a channel member's own. The requested marker is clamped to the activity
 * the server has recorded and merged with `$max`, so a late or replayed
 * request can neither skip ahead of real activity nor move the marker back.
 * In a channel, reaching the latest activity also clears the reader's @mention entry.
 * Mexerica (MEP-1774): a client that names the unread mark it knew of (`markVersion`) reads
 * nothing when a newer one exists. An older app names none, and reads as it always did.
 */
export async function markConversationRead(
  sessionId: string,
  userId: string,
  teamId: string | undefined,
  requestedSeq: number,
  markVersion?: number,
): Promise<ConversationReadState | null> {
  const projection = {
    userId: 1,
    kind: 1,
    activitySeq: 1,
    readSeq: 1,
    memberReadSeq: 1,
    mexericaUnreadMark: 1,
    mexericaMemberUnreadMarks: 1,
    [`mentions.${userId}`]: 1,
  }
  const current =
    (await agentConversations().findOne(withTeamScope({ sessionId, userId }, teamId), {
      projection,
    })) ??
    (await agentConversations().findOne(
      readableConversationScope({ sessionId, kind: 'channel' }, userId, teamId),
      { projection },
    ))

  if (!current) return null
  const target = Math.min(seq(requestedSeq), seq(current.activitySeq))
  const conversation = { sessionId, userId: current.userId }
  const updated = await agentConversations().findOneAndUpdate(
    markVersion === undefined
      ? conversation
      : { ...conversation, ...noNewerMark(unreadMarkField(current, userId), markVersion) },
    { $max: { [readField(current, userId)]: target } },
    { returnDocument: 'after', projection },
  )

  if (!updated && markVersion !== undefined) {
    const marked = await agentConversations().findOne(conversation, { projection })

    return marked && conversationReadState(marked, userId)
  }

  await clearSeenMention(sessionId, current.userId, updated ?? current, userId)

  return conversationReadState(updated ?? current, userId)
}

/**
 * The app badge: the owner's unread conversations they watch, archived ones
 * excluded. Read markers are the owner's alone, so a teammate's conversation
 * a user watches alerts them but never counts here. A Bot with an active 1:1
 * chat is listed only as that chat, which is what gets read, so the Bot's own
 * turns never count; a Bot only in a group, guest, or external chat still has
 * its own row and still counts.
 */
export async function countUnreadConversations(userId: string, teamId?: string): Promise<number> {
  const unread = {
    userId,
    ...(teamId ? { teamId } : {}),
    archivedAt: { $exists: false },
    botTopicOf: { $exists: false },
    watcherIds: userId,
    ...withoutHiddenSessions(),
    $expr: { $gt: [{ $ifNull: ['$activitySeq', 0] }, { $ifNull: ['$readSeq', 0] }] },
  }
  const bots = await agentConversations().distinct('sessionId', {
    ...unread,
    kind: { $ne: 'channel' },
    avatar: { $type: 'string' },
  })
  const chatted = bots.length
    ? await agentConversations().distinct('agentSessionIds', {
        userId,
        ...(teamId ? { teamId } : {}),
        kind: 'channel',
        external: { $exists: false },
        group: { $ne: true },
        botToBot: { $ne: true },
        agentSessionIds: { $in: bots, $size: 1 },
        participantIds: { $not: { $elemMatch: { $ne: userId } } },
        archivedAt: { $exists: false },
      })
    : []

  return await agentConversations().countDocuments({
    ...unread,
    sessionId: { $nin: bots.filter((bot) => chatted.includes(bot)) },
  })
}

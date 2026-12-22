// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
import { AppError } from '@/lib/errors'
import { getTeamMembership } from '@/lib/identity'
import { isPublicBot, publicBotsEnabled } from '@/mexerica/public-bots'
import {
  guestBotsOpen,
  outsideSpans,
  publicBotsCut,
  readableSpans,
} from '@/mexerica/public-bots-state'

import { agentConversations, agentMessages } from './shared'

import type { AgentConversation } from './shared'

/** A chat its owner is not in. */
export const ownerAbsent = (
  chat: Pick<AgentConversation, 'userId' | 'participantIds'>,
  ownerId: string,
) => chat.userId !== ownerId && !(chat.participantIds ?? []).includes(ownerId)

/**
 * A Bot a teammate brought into a chat: it answers there only while public (#5683), and as a guest
 * even with its owner there, until its owner adds it themselves (MEP-207).
 */
export const guestOf = (chat: Pick<AgentConversation, 'guestAgentIds'>, agentSessionId: string) =>
  Boolean(chat.guestAgentIds?.includes(agentSessionId))

export type GuestChat = Pick<
  AgentConversation,
  'userId' | 'participantIds' | 'guestAgentIds' | 'guestSpans'
>

/**
 * Off, or back on before a sweep closed what was posted while off, a Bot reads nothing where it is
 * or was only a guest, even before the sweep takes it out or moves its read cursor (MEP-207).
 */
export async function guestShutOut(chat: GuestChat, agentSessionId: string, ownerId: string) {
  return guestChat(chat, agentSessionId, ownerId) && !(await guestBotsOpen())
}

/**
 * Where a Bot is only a guest, or was one and its owner is not there: only its guest turn goes
 * there, never its own turns (MEP-207).
 */
export const guestChat = (chat: GuestChat, agentSessionId: string, ownerId: string) =>
  guestOf(chat, agentSessionId) ||
  (Boolean(chat.guestSpans?.some((span) => span.agentSessionId === agentSessionId)) &&
    ownerAbsent(chat, ownerId))

/** Of the chats a Bot is in, those its own turns may know of: none it is only a guest in. */
export async function ownChats<T extends GuestChat>(chats: T[], agentSessionId: string) {
  if (!chats.some((chat) => chat.guestAgentIds?.length || chat.guestSpans?.length)) return chats
  const bot = await agentConversations().findOne(
    { sessionId: agentSessionId },
    { projection: { userId: 1 } },
  )

  return chats.filter((chat) => bot && !guestChat(chat, agentSessionId, bot.userId))
}

/**
 * Where a Bot is or was only a guest, the posts it never reads, whatever its read cursor says: all
 * of them while public Bots are off, else those outside what its owner may read (MEP-207). The cut
 * is read before the chat, so a sweep finishing in between never leaves a span open past it.
 */
export async function guestHiddenPosts(channelId: string, agentSessionId: string, ownerId: string) {
  const cut = await publicBotsCut()
  const chat = await agentConversations().findOne(
    { sessionId: channelId },
    { projection: { userId: 1, participantIds: 1, guestAgentIds: 1, guestSpans: 1 } },
  )

  if (!chat || !guestChat(chat, agentSessionId, ownerId)) return undefined
  if (!publicBotsEnabled()) return [{}]
  const spans = (chat.guestSpans ?? []).filter((span) => span.agentSessionId === agentSessionId)

  return outsideSpans(readableSpans(spans, cut))
}

/** Nor does it post there. */
export async function assertGuestPostAllowed(
  chat: GuestChat,
  agentSessionId: string,
  ownerId: string,
) {
  if (await guestShutOut(chat, agentSessionId, ownerId))
    throw new AppError(403, 'public_bots_disabled', 'Public Bots are turned off on this server')
}

/**
 * The posts a reader gets, oldest first, and whether it gets none: its own session, where it is only
 * a guest as the chat stands now. Judged once the posts are in hand, so a change made meanwhile
 * still yields nothing; a chat gone counts as one. Only a guest turn reads there (MEP-207).
 */
export async function ownRead<T>(
  chat: Pick<AgentConversation, 'sessionId'>,
  agentSessionId: string,
  ownerId: string,
  asGuest: boolean,
  found: T[],
  newestFirst: boolean,
): Promise<[T[], boolean]> {
  const ordered = newestFirst ? found.toReversed() : found

  if (asGuest) return [ordered, false]
  const now = await agentConversations().findOne(
    { sessionId: chat.sessionId },
    { projection: { userId: 1, participantIds: 1, guestAgentIds: 1, guestSpans: 1 } },
  )
  const shut = !now || guestChat(now, agentSessionId, ownerId)

  return [shut ? [] : ordered, shut]
}

/** A Bot's own turns, tools and scripts never read or post in a chat it is only a guest in. */
export function assertNotGuestChat(chat: GuestChat, agentSessionId: string, ownerId: string) {
  if (guestChat(chat, agentSessionId, ownerId))
    throw new AppError(403, 'guest_chat', 'A Bot answers here only in its guest turn')
}

/** Whether a Bot is still in any chat a teammate brought it into without its owner. */
export async function guestSomewhere(agentSessionId: string, ownerId: string, teamId: string) {
  const chat = await agentConversations().findOne(
    {
      teamId,
      kind: 'channel',
      agentSessionIds: agentSessionId,
      guestAgentIds: agentSessionId,
      userId: { $ne: ownerId },
      participantIds: { $ne: ownerId },
    },
    { projection: { _id: 1 } },
  )

  return Boolean(chat)
}

/** A guest leaving ends what its owner may read there. */
export async function closeGuestSpan(channelId: string, agentSessionId: string) {
  await agentConversations().updateOne(
    {
      sessionId: channelId,
      guestSpans: { $elemMatch: { agentSessionId, to: { $exists: false } } },
    },
    { $set: { 'guestSpans.$.to': new Date() } },
  )
}

/**
 * Who may bring a Bot into a chat: its owner, or any teammate when the Bot is
 * public (#5683) and its owner is still on the team.
 */
export async function mayAddChannelAgent(agentSessionId: string, userId: string, teamId: string) {
  const agent = await agentConversations().findOne({ sessionId: agentSessionId })

  if (!agent || agent.teamId !== teamId || agent.kind === 'channel')
    throw new AppError(404, 'not_found', 'Agent conversation not found')
  if (agent.userId === userId) return true

  return Boolean(
    isPublicBot(agent) &&
    (await guestBotsOpen()) &&
    agent.avatar &&
    !agent.archivedAt &&
    (await getTeamMembership(agent.userId, teamId)),
  )
}

/** What a guest is told of a quoted post it may not read. */
export const UNAVAILABLE_QUOTE = 'Message unavailable'

/** Of the posts quoted by id, those a guest may read, kept from it by `hidden`. */
export async function readableQuotes(
  channel: Pick<AgentConversation, 'sessionId' | 'userId'>,
  ids: string[],
  hidden: object[],
): Promise<Set<string>> {
  if (!ids.length) return new Set()
  const docs = await agentMessages()
    .find(
      {
        $nor: hidden,
        sessionId: channel.sessionId,
        userId: channel.userId,
        messageId: { $in: ids },
      },
      { projection: { messageId: 1 } },
    )
    .toArray()

  return new Set(docs.map((doc) => doc.messageId))
}

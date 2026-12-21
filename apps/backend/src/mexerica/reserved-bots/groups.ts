import { agentConversations } from '@/lib/agent/db/shared'
import { AppError } from '@/lib/errors'

import type { AgentConversation } from '@/lib/agent/db/shared'
import type { Filter, UpdateFilter } from 'mongodb'

/** A reserved Bot is in no chat that holds another Bot, and no Bot joins a chat that holds a reserved one. */
export const reservedGroup = () =>
  new AppError(
    409,
    'reserved_bot_group',
    'A reserved Bot does not share a chat with other Bots. Remove one of them first.',
  )

/** Before a Bot enters a chat. */
export async function guardReservedJoin(channelId: string, botId: string): Promise<void> {
  const chat = await agentConversations().findOne(
    { sessionId: channelId },
    { projection: { agentSessionIds: 1 } },
  )
  const others = (chat?.agentSessionIds ?? []).filter((id) => id !== botId)

  if (others.length === 0) return
  const reserved = await agentConversations()
    .find(
      { sessionId: { $in: [botId, ...others] }, reservedFromBots: true },
      { projection: { sessionId: 1 } },
    )
    .toArray()

  if (reserved.length) throw reservedGroup()
}

/**
 * What the write that brings a Bot into a chat must also say, so that the check and the entry are one
 * step: a reserved Bot enters only a chat with nobody else in it and marks the chat; any other Bot enters
 * only a chat that is not marked. Two entries at once cannot both land.
 */
export async function reservedJoinTerms(botId: string): Promise<{
  where: Filter<AgentConversation>
  /** The same terms for a guest entry, which also needs the Bot not to be in the chat yet. */
  whereNew: Filter<AgentConversation>
  mark: UpdateFilter<AgentConversation>
}> {
  const bot = await agentConversations().findOne(
    { sessionId: botId },
    { projection: { reservedFromBots: 1 } },
  )

  if (bot?.reservedFromBots !== true) {
    return {
      where: { reservedMemberId: { $exists: false } },
      whereNew: { reservedMemberId: { $exists: false }, agentSessionIds: { $ne: botId } },
      mark: {},
    }
  }
  const alone = { $not: { $elemMatch: { $ne: botId } } }
  const unmarked = { $in: [null, botId] } as never

  return {
    where: { agentSessionIds: alone, reservedMemberId: unmarked },
    whereNew: { agentSessionIds: { ...alone, $ne: botId }, reservedMemberId: unmarked },
    mark: { $set: { reservedMemberId: botId } },
  }
}

/** A Bot that leaves a chat takes its mark with it. */
export async function clearReservedMember(channelId: string, botId: string): Promise<void> {
  await agentConversations().updateOne(
    { sessionId: channelId, reservedMemberId: botId },
    { $unset: { reservedMemberId: '' } },
  )
}

/** The Bot is let out of the marks it left on chats, once its owner releases it. */
export async function clearReservedMarks(botId: string): Promise<void> {
  await agentConversations().updateMany(
    { reservedMemberId: botId },
    { $unset: { reservedMemberId: '' } },
  )
}

/** Chats where the Bot sits beside another Bot: what must be cleared before it can be reserved. */
export async function groupsWithOtherBots(botId: string): Promise<string[]> {
  const chats = await agentConversations()
    .find(
      { kind: 'channel', agentSessionIds: botId },
      { projection: { sessionId: 1, agentSessionIds: 1 } },
    )
    .toArray()

  return chats
    .filter((chat) => (chat.agentSessionIds ?? []).some((id) => id !== botId))
    .map((chat) => chat.sessionId)
}

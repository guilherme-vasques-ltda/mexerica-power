import { agentConversations } from '@/lib/agent/db/shared'
import { AppError } from '@/lib/errors'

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

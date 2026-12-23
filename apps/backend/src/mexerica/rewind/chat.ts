// MEP-1787: rewinding the owner's 1:1 chat with a Bot. What is shown is the chat; what the Bot
// remembers of it is in the Bot's own conversation (bot-memory.ts).
import { mexericaRewindEnabled } from '@/config/mexerica-rewind'
import { isBotChat } from '@/lib/agent/db/archive'
import { agentConversations, agentMessages } from '@/lib/agent/db/shared'
import { getSlackAgentThreadBySessionId } from '@/lib/slack/agent-bot'
import { oneToOneChat } from '@/mexerica/one-to-one-chat'

import { isRewindable } from './rules'
import { serializeRewinds } from './view'

import type { Rewindable } from './rules'
import type { AgentConversation, AgentMessage } from '@/lib/agent/db/shared'
import type { ClientSession } from 'mongodb'

/**
 * The Bot of this chat when it is its owner's one private chat with their own Bot, and never was
 * anything else. Null for a group, a guest, Berga, or a Bot that another app writes to.
 */
export async function botOfChat(chat: AgentConversation): Promise<Rewindable | null> {
  const botId = chat.agentSessionIds?.[0]

  if (!botId || !chat.teamId || !isBotChat(chat)) return null
  if ((await oneToOneChat(botId, chat.userId)) !== chat.sessionId) return null
  const bot = await agentConversations().findOne({
    sessionId: botId,
    userId: chat.userId,
    teamId: chat.teamId,
  })
  const linked = (await getSlackAgentThreadBySessionId(botId)) !== null

  return bot && isRewindable(bot, linked) ? bot : null
}

/** One of the Bot's replies: in a chat, its own post there. */
export const isReply = (message: AgentMessage, bot?: Rewindable) =>
  bot
    ? message.metadata?.sender.type === 'agent' && message.metadata.sender.id === bot.sessionId
    : message.role === 'assistant'

/** Whether every message after `index` is the owner's, this Bot's, or the server's own. */
export async function onlyTheirs(
  chat: Rewindable,
  bot: Rewindable,
  index: number,
  session: ClientSession,
): Promise<boolean> {
  const others = await agentMessages().findOne(
    {
      sessionId: chat.sessionId,
      userId: chat.userId,
      index: { $gt: index },
      $nor: [
        { 'metadata.sender.type': 'user', 'metadata.sender.id': chat.userId },
        { 'metadata.sender.type': 'agent', 'metadata.sender.id': bot.sessionId },
        { 'metadata.sender.type': 'system' },
      ],
    },
    { projection: { _id: 1 }, session },
  )

  return others === null
}

/** What the owner's app reads of it, as rewindFields does for a Task. */
export async function chatRewindFields(chat: AgentConversation, viewerId: string) {
  if (chat.kind !== 'channel' || chat.userId !== viewerId || !mexericaRewindEnabled()) return {}
  if (!(await botOfChat(chat).catch(() => null))) return {}
  const rewinds = serializeRewinds(chat.mexericaRewinds)

  return { canRewind: true as const, ...(rewinds.length > 0 ? { rewinds } : {}) }
}

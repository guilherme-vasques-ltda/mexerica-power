import { api } from '../../api'
import { isBotRow } from '../../lib/agentAvatarChoices'
import { privateBot, privateDestination } from '../chat/private-bot'

import type { ChannelAgent } from '../../api'
import type { Chat } from '../chat/private-bot'

export type TodoistDraftDestination = {
  teamId: string
  userId: string
  channelId: string
  botId: string
  botName: string
}

function ownTodoistBot(bot: Chat | undefined, teamId: string, userId: string) {
  return Boolean(
    bot &&
    isBotRow(bot) &&
    bot.teamId === teamId &&
    bot.isOwner === true &&
    bot.owner?.id === userId &&
    !bot.archivedAt &&
    !bot.berga &&
    !bot.external &&
    !bot.externalBotDirect,
  )
}

export function todoistDraftDestination(
  teamId: string,
  userId: string,
  chat: Chat | null,
  row: Chat | undefined,
  agents: ChannelAgent[],
): TodoistDraftDestination | undefined {
  if (!chat || chat.externalBotDirect || chat.activitySource?.linkedSlackThread) return
  const botId = privateBot(chat, teamId, userId)
  const agent = agents[0]

  if (
    !botId ||
    agents.length !== 1 ||
    agent?.sessionId !== botId ||
    agent.ownerId !== userId ||
    agent.externalLinkId ||
    row?.sessionId !== botId ||
    !ownTodoistBot(row, teamId, userId)
  )
    return

  return { teamId, userId, channelId: chat.sessionId, botId, botName: agent.title || row.title }
}

export async function checkDraftDestination(scope: TodoistDraftDestination) {
  const { teamId, userId, channelId, botId } = scope
  const [destination, bot] = await Promise.all([
    privateDestination(teamId, userId, channelId, true),
    api.agentGetConversation(botId, teamId, { tail: 1, messages: 'omit', runtimeState: 'omit' }),
  ])

  return destination === botId && bot.sessionId === botId && ownTodoistBot(bot, teamId, userId)
}

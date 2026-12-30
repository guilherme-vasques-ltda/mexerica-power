// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
import { config } from '@/config'
import { isBotChat } from '@/lib/agent/db/archive'
import { isLiveBotOf } from '@/lib/agent/db/read-state'
import { agentConversations } from '@/lib/agent/db/shared'
import { listOwnLocalRuntimes } from '@/lib/claude-code-preview/local-runtime-catalog'

import { ENGINE } from '../engine/report'
import { externalLinks, internal } from '../internal-audience'
import { eligible } from '../next-prompt/replies/models'
import { oneToOneChat } from '../one-to-one-chat'
import { answersWithoutTools } from '../own-ai-answer'

import type { SummaryScope } from '../chat-summary/service'
import type { AgentConversation } from '@/lib/agent/db/shared'
import type { ConversationChatRuntime } from '@/lib/claude-code-preview/conversation-chat-route'

const bridge = (room: AgentConversation) =>
  room.externalBotDirectLink !== undefined || room.externalBotPrivateRoom === true

export const directExcerptDeps = {
  enabled: () => config.mexericaDirectExcerptQuestion,
  canonicalChat: oneToOneChat,
  bot: (sessionId: string, { userId, teamId }: SummaryScope): Promise<AgentConversation | null> =>
    agentConversations().findOne({ sessionId, userId, teamId }),
  externalLinks,
  runtimes: listOwnLocalRuntimes,
}

function privateChat(
  chat: AgentConversation & { botToBot?: true },
  { sessionId, userId, teamId }: SummaryScope,
  botId: string,
) {
  return (
    chat.sessionId === sessionId &&
    chat.userId === userId &&
    chat.teamId === teamId &&
    chat.agentSessionIds?.[0] === botId &&
    chat.generalAccess === 'none' &&
    isBotChat(chat) &&
    !bridge(chat) &&
    !chat.botToBot
  )
}

function placedAgent(
  bot: AgentConversation | null,
  { userId, teamId }: SummaryScope,
  botId: string,
): bot is AgentConversation {
  return (
    isLiveBotOf(bot, userId, teamId) &&
    bot.sessionId === botId &&
    !bot.botTopicOf &&
    !bot.external &&
    !bridge(bot) &&
    Boolean(bot.runtimeId) &&
    answersWithoutTools(bot.agentRuntime)
  )
}

/** Only the owner's one private channel with this Agent, with its own placed, isolated AI. */
export async function directExcerptBot(
  chat: AgentConversation,
  scope: SummaryScope,
  botId: string | undefined,
  deps = directExcerptDeps,
) {
  if (!botId || !deps.enabled() || !privateChat(chat, scope, botId)) return null

  const [canonical, bot] = await Promise.all([
    deps.canonicalChat(botId, scope.userId),
    deps.bot(botId, scope),
  ])

  if (canonical !== chat.sessionId || !placedAgent(bot, scope, botId)) return null

  const [links, supported] = await Promise.all([
    deps.externalLinks([chat.sessionId, botId]),
    bot.agentRuntime === ENGINE
      ? deps
          .runtimes(scope.teamId, scope.userId)
          .then((runtimes) =>
            runtimes.some(
              (runtime) => runtime.id === bot.runtimeId && eligible(runtime, scope.userId),
            ),
          )
      : true,
  ])

  return supported && internal(chat, scope.teamId, links) && !links.has(botId) ? bot : null
}

/** The connected runtime must still match the Agent placement and allow isolated answers. */
export function matchesDirectExcerptRuntime(
  bot: AgentConversation,
  { runtime, runtimeId, endpoint }: ConversationChatRuntime,
) {
  return (
    runtime === bot.agentRuntime &&
    runtimeId === bot.runtimeId &&
    (runtime !== ENGINE || endpoint.engineKind === 'card')
  )
}

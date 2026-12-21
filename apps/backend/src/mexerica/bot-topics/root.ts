import { isLiveBotOf } from '@/lib/agent/db/read-state'
import { agentConversations } from '@/lib/agent/db/shared'
import { OPENAB_PROVIDERS } from '@/lib/claude-code-preview/runtime-provider'
import { inTokenTeamScope } from '@/lib/identity/token-team-scope'
import { isBerga } from '@/mexerica/berga/marker'
import { externalLinks } from '@/mexerica/internal-audience'

import type { AgentConversation } from '@/lib/agent/db/shared'

export type BotTopicScope = { userId: string; teamId: string }

export function isTopicProvider(provider: string | undefined) {
  return OPENAB_PROVIDERS.some((entry) => entry === provider)
}

export function isBotTopicRoot(
  bot: (AgentConversation & { managerIds?: string[]; botToBot?: true }) | null,
  { userId, teamId }: BotTopicScope,
): bot is AgentConversation & { teamId: string } {
  return (
    isLiveBotOf(bot, userId, teamId) &&
    isTopicProvider(bot.agentRuntime) &&
    bot.generalAccess === 'none' &&
    !bot.public &&
    !bot.external &&
    !bot.externalBotDirectLink &&
    !bot.externalBotPrivateRoom &&
    !bot.group &&
    !bot.botToBot &&
    !bot.meeting &&
    !bot.botTopicOf &&
    !bot.parentSessionId &&
    !bot.delegation &&
    !bot.webhookId &&
    !bot.webhookDispatched &&
    !bot.originChannelIds?.length &&
    !bot.managerIds?.length &&
    !bot.agentSessionIds?.length &&
    !bot.guestAgentIds?.length &&
    !bot.participantIds?.some((id) => id !== userId) &&
    !isBerga(bot) &&
    (!bot.metadata?.source || bot.metadata.source === 'app')
  )
}

export async function getBotTopicRoot(sessionId: string, scope: BotTopicScope) {
  if (!inTokenTeamScope(scope.teamId)) return null
  const bot = await agentConversations().findOne({ sessionId, ...scope })

  if (!isBotTopicRoot(bot, scope)) return null

  return (await externalLinks([sessionId])).has(sessionId) ? null : bot
}

export async function resolveBotTopicRoot(
  topic: Pick<AgentConversation, 'botTopicOf' | 'sessionId' | 'userId' | 'teamId'>,
): Promise<AgentConversation | null> {
  if (!topic.botTopicOf || topic.botTopicOf === topic.sessionId || !topic.teamId) return null

  return getBotTopicRoot(topic.botTopicOf, { userId: topic.userId, teamId: topic.teamId })
}

export async function isBotTopicSession(sessionId: string): Promise<boolean> {
  return Boolean(
    await agentConversations().findOne(
      { sessionId, botTopicOf: { $exists: true } },
      { projection: { _id: 1 } },
    ),
  )
}

import { isLiveBotOf } from '@/lib/agent/db/read-state'
import { agentConversations } from '@/lib/agent/db/shared'
import { OPENAB_PROVIDERS } from '@/lib/claude-code-preview/runtime-provider'
import { inTokenTeamScope } from '@/lib/identity/token-team-scope'
import { isBerga } from '@/mexerica/berga/marker'
import { ENGINE } from '@/mexerica/engine/report'
import { liveNativeTopicProfile, ownNativeProfile } from '@/mexerica/engine/topic-host'
import { externalLinks, internal } from '@/mexerica/internal-audience'
import { isProjectBot } from '@/mexerica/projects/bot-marker'

import type { AgentConversation } from '@/lib/agent/db/shared'

export type BotTopicScope = { userId: string; teamId: string }

export function isTopicProvider(provider: string | undefined) {
  return OPENAB_PROVIDERS.some((entry) => entry === provider)
}

export function supportsTopicRuntime(
  conversation: Pick<AgentConversation, 'agentRuntime' | 'runtimeId' | 'userId'>,
) {
  return conversation.agentRuntime === ENGINE
    ? liveNativeTopicProfile(conversation.userId, conversation.runtimeId).then(Boolean)
    : Promise.resolve(isTopicProvider(conversation.agentRuntime))
}

export function isBotTopicRoot(
  bot: (AgentConversation & { managerIds?: string[]; botToBot?: true }) | null,
  { userId, teamId }: BotTopicScope,
): bot is AgentConversation & { teamId: string } {
  return (
    isLiveBotOf(bot, userId, teamId) &&
    (isTopicProvider(bot.agentRuntime) ||
      (bot.agentRuntime === ENGINE &&
        !bot.workspace &&
        Boolean(ownNativeProfile(userId, bot.runtimeId)))) &&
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
    // Its side work is the project's Trabalhos, which keep the project (MEP-1974).
    !isProjectBot(bot) &&
    (!bot.metadata?.source || bot.metadata.source === 'app')
  )
}

export async function getBotTopicRoot(
  sessionId: string,
  { userId, teamId }: BotTopicScope,
  live = true,
) {
  if (!inTokenTeamScope(teamId)) return null
  const bot = await agentConversations().findOne({ sessionId, userId, teamId })

  if (!isBotTopicRoot(bot, { userId, teamId })) return null
  if (live && !(await supportsTopicRuntime(bot))) return null

  return (await externalLinks([sessionId])).has(sessionId) ? null : bot
}

export async function resolveBotTopicRoot(
  topic: Pick<AgentConversation, 'botTopicOf' | 'sessionId' | 'userId' | 'teamId'>,
  live = true,
): Promise<AgentConversation | null> {
  if (!topic.botTopicOf || topic.botTopicOf === topic.sessionId || !topic.teamId) return null

  return getBotTopicRoot(topic.botTopicOf, { userId: topic.userId, teamId: topic.teamId }, live)
}

export async function ownNativeTopic(
  sessionId: string,
  { userId, teamId }: BotTopicScope,
  runtimeId: string,
) {
  const topic = await agentConversations().findOne({
    sessionId,
    userId,
    teamId,
    runtimeId,
    agentRuntime: ENGINE,
    botTopicOf: { $exists: true },
    archivedAt: { $exists: false },
    generalAccess: 'none',
    kind: { $exists: false },
    workspace: { $exists: false },
    parentSessionId: { $exists: false },
  })

  if (
    !topic ||
    !internal(topic, teamId, await externalLinks([sessionId])) ||
    topic.avatar ||
    topic.group ||
    topic.delegation ||
    topic.meeting ||
    topic.originChannelIds?.length ||
    topic.agentSessionIds?.length ||
    topic.participantIds?.some((participant) => participant !== userId) ||
    topic.externalBotDirectLink ||
    topic.externalBotPrivateRoom
  )
    return null
  const root = await resolveBotTopicRoot(topic)

  return root?.agentRuntime === ENGINE && root.runtimeId === runtimeId ? topic : null
}

export async function isBotTopicSession(sessionId: string): Promise<boolean> {
  return Boolean(
    await agentConversations().findOne(
      { sessionId, botTopicOf: { $exists: true } },
      { projection: { _id: 1 } },
    ),
  )
}

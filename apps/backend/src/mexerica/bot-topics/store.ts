import { randomUUID } from 'node:crypto'

import { upsertConversationShell } from '@/lib/agent/db/conversations'
import { noConversationCredentials } from '@/lib/agent/db/credential-access'
import { agentConversations, liveAttachment } from '@/lib/agent/db/shared'
import { storedPick } from '@/lib/claude-code-preview/session-config-options'
import { ENGINE } from '@/mexerica/engine/report'
import { liveNativeTopicProfile } from '@/mexerica/engine/topic-host'

import { visibleTopicDecisions } from './decisions'
import { topicModelRuntime, topicModelUnavailable } from './model'

import type { AgentConversation } from '@/lib/agent/db/shared'
import type { BotTopicScope } from './root'

export type BotTopicSummary = Pick<AgentConversation, 'sessionId' | 'title'>
export { getBotTopicRoot, isBotTopicRoot, resolveBotTopicRoot } from './root'

export async function listBotTopics(botTopicOf: string, scope: BotTopicScope) {
  const topics = await agentConversations()
    .find({ botTopicOf, ...scope, archivedAt: { $exists: false } })
    .project<BotTopicSummary & Pick<AgentConversation, 'inputRequests'>>({
      _id: 0,
      sessionId: 1,
      title: 1,
      inputRequests: 1,
    })
    .sort({ createdAt: 1, _id: 1 })
    .toArray()

  return await Promise.all(
    topics.map(async ({ sessionId, title, inputRequests }) => {
      const decisions = await visibleTopicDecisions({
        sessionId,
        userId: scope.userId,
        inputRequests,
      })

      return { sessionId, title, ...(decisions.length ? { decisions } : {}) }
    }),
  )
}

export async function createBotTopic(
  bot: AgentConversation & { teamId: string },
  {
    locale,
    model,
    instructions,
  }: {
    locale?: string
    model?: NonNullable<AgentConversation['botTopicModel']>
    instructions?: string
  } = {},
): Promise<BotTopicSummary> {
  const sessionId = randomUUID()
  const pick = model ?? (await nativeDefaultPick(bot))
  const instance = pick ? await topicModelRuntime(bot, pick) : undefined

  if (
    instance?.provider === ENGINE &&
    (bot.agentRuntime !== ENGINE || bot.runtimeId !== instance.id)
  )
    throw topicModelUnavailable()

  await upsertConversationShell({
    sessionId,
    userId: bot.userId,
    teamId: bot.teamId,
    botTopicOf: bot.sessionId,
    botTopicInstructions: instructions,
    botTopicModel: pick,
    title: '',
    firstMessage: '',
    source: 'app',
    credentialAccess: noConversationCredentials(bot.userId),
    locale,
    agentRuntime: instance?.provider ?? bot.agentRuntime,
    runtimeId: instance?.id ?? bot.runtimeId,
    runtimeLabel: instance?.label ?? bot.runtimeLabel,
    initialModel: pick?.modelId,
  })

  return { sessionId, title: '' }
}

async function nativeDefaultPick(bot: AgentConversation) {
  if (bot.agentRuntime !== ENGINE) return
  const { userId, runtimeId } = bot
  const profile = await liveNativeTopicProfile(userId, runtimeId)

  if (!runtimeId || !profile) throw topicModelUnavailable()
  const modelId =
    storedPick(liveAttachment(bot) ?? undefined).model ??
    bot.initialSessionConfig?.model ??
    profile.model

  return { runtimeId, modelId }
}

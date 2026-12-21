import { randomUUID } from 'node:crypto'

import { upsertConversationShell } from '@/lib/agent/db/conversations'
import { noConversationCredentials } from '@/lib/agent/db/credential-access'
import { agentConversations } from '@/lib/agent/db/shared'

import { visibleTopicDecisions } from './decisions'
import { topicModelRuntime } from './model'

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
  const instance = model ? await topicModelRuntime(bot, model) : undefined

  await upsertConversationShell({
    sessionId,
    userId: bot.userId,
    teamId: bot.teamId,
    botTopicOf: bot.sessionId,
    botTopicInstructions: instructions,
    botTopicModel: model,
    title: '',
    firstMessage: '',
    source: 'app',
    credentialAccess: noConversationCredentials(bot.userId),
    locale,
    agentRuntime: instance?.provider ?? bot.agentRuntime,
    runtimeId: instance?.id ?? bot.runtimeId,
    runtimeLabel: instance?.label ?? bot.runtimeLabel,
    initialModel: model?.modelId,
  })

  return { sessionId, title: '' }
}

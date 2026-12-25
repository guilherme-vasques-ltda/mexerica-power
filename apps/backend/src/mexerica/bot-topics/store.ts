import { randomUUID } from 'node:crypto'

import { upsertConversationShell } from '@/lib/agent/db/conversations'
import { noConversationCredentials } from '@/lib/agent/db/credential-access'
import { agentConversations, liveAttachment } from '@/lib/agent/db/shared'
import { developmentRuntimeEndpoint } from '@/lib/claude-code-preview/runtime-catalog'
import { storedPick } from '@/lib/claude-code-preview/session-config-options'
import { AppError } from '@/lib/errors'
import { ENGINE } from '@/mexerica/engine/report'
import { liveNativeTopicProfile } from '@/mexerica/engine/topic-host'
import { assertNoSecretInInstructions } from '@/mexerica/instruction-secrets'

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

/** The connection a chosen model runs on, only as far as this Bot and its owner may use it. */
export async function topicPickRuntime(
  bot: AgentConversation & { teamId: string },
  pick: NonNullable<AgentConversation['botTopicModel']>,
) {
  const instance = await topicModelRuntime(bot, pick)

  if (
    instance.provider === ENGINE &&
    (bot.agentRuntime !== ENGINE || bot.runtimeId !== instance.id)
  )
    throw topicModelUnavailable()

  return instance
}

export async function createBotTopic(
  bot: AgentConversation & { teamId: string },
  {
    locale,
    model,
    from,
    instructions,
  }: {
    locale?: string
    model?: NonNullable<AgentConversation['botTopicModel']>
    /** Another topic of this Bot, whose model the new one starts on. */
    from?: string
    instructions?: string
  } = {},
): Promise<BotTopicSummary> {
  await assertNoSecretInInstructions(instructions)
  const sessionId = randomUUID()
  const source = !model && from ? await sourceTopic(bot, from) : undefined
  const pick = model ?? source?.botTopicModel ?? (await botModelPick(source ?? bot))
  const instance = pick ? await topicPickRuntime(bot, pick) : undefined

  if (!model && !source && instance && instance.provider !== bot.agentRuntime)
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

async function sourceTopic(bot: AgentConversation & { teamId: string }, from: string) {
  const topic = await agentConversations().findOne({
    sessionId: from,
    userId: bot.userId,
    teamId: bot.teamId,
    botTopicOf: bot.sessionId,
    archivedAt: { $exists: false },
  })

  if (!topic) throw new AppError(404, 'not_found', 'Conversation not found')

  return topic
}

async function botModelPick(bot: AgentConversation) {
  const attachment = liveAttachment(bot)
  const savedModel = storedPick(attachment ?? undefined).model ?? bot.initialSessionConfig?.model
  const exactModel = savedModel === 'default' ? undefined : savedModel

  if (bot.agentRuntime === ENGINE) {
    const profile = await liveNativeTopicProfile(bot.userId, bot.runtimeId)

    if (!bot.runtimeId || !profile) throw topicModelUnavailable()

    return { runtimeId: bot.runtimeId, modelId: exactModel ?? profile.model }
  }
  if (!exactModel) return
  if (bot.runtimeId) return { runtimeId: bot.runtimeId, modelId: exactModel }
  const development = bot.agentRuntime && developmentRuntimeEndpoint(bot.agentRuntime)

  if (!development || (attachment && attachment.runtimeUrl !== development.url))
    throw topicModelUnavailable()

  return { runtimeId: development.runtimeId, modelId: exactModel }
}

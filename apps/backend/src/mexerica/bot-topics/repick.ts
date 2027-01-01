// The model of a topic that has not started (MEP-1539): until its first message the owner may move
// it to another connection and model the Bot could have opened it on. It holds the session's run
// claim while it writes, so no turn starts over a half-changed topic; a send that had already read
// the topic is refused by `assertTopicPickCurrent` once it holds that claim. A topic whose model is
// gone (engine/pi-switch.ts) may move too, started or not: what waits in its queue then goes on.
import { updateConversationSettings } from '@/lib/agent/db/settings-history'
import { agentConversations, agentMessages } from '@/lib/agent/db/shared'
import { parseLocalRuntimeId } from '@/lib/agent/devices/local-runtime/address'
import { hasPendingUserMessages } from '@/lib/agent/pending-messages'
import { claimAgentRunForSession } from '@/lib/agent/run-admission'
import { refusal } from '@/lib/claude-code-preview/runtime-refusal'
import { AppError } from '@/lib/errors'
import { heldOnPi } from '@/mexerica/engine/pi-switch'
import { ENGINE } from '@/mexerica/engine/report'
import { place } from '@/mexerica/engine/switch'

import { topicModelRuntime, topicModelUnavailable } from './model'
import { whileTopicsHeld } from './reserve'
import { topicPickRuntime } from './store'

import type { AgentConversation } from '@/lib/agent/db/shared'
import type { RuntimeInstance } from '@/lib/claude-code-preview/runtime-instances'

type ModelPick = NonNullable<AgentConversation['botTopicModel']>

const started = () =>
  new AppError(409, 'topic_started', 'This topic already started and keeps its model.')

export const setBotTopicModel = (
  bot: AgentConversation & { teamId: string },
  topicId: string,
  pick: ModelPick,
) => whileTopicsHeld(bot, (now) => changeModel(now, topicId, pick))

const address = ({ id, label, provider }: RuntimeInstance) => ({
  runtimeId: id,
  runtimeLabel: label,
  agentRuntime: provider,
})

/** The owner's choice for a topic its Pi no longer answers: its history goes along. */
async function leavePi(topic: AgentConversation, pick: ModelPick, instance: RuntimeInstance) {
  if (instance.local?.modelOff) throw topicModelUnavailable()
  const from = parseLocalRuntimeId(topic.runtimeId ?? '')
  const sameComputer = from !== undefined && from?.deviceId === instance.local?.deviceId

  await place(
    topic,
    { selection: address(instance), config: { model: pick.modelId } },
    {
      filter: { botTopicOf: topic.botTopicOf },
      set: { botTopicModel: pick },
      unset: {
        mexericaPiMove: '',
        // A folder is of one computer, and the built-in engine runs in none.
        ...(sameComputer && instance.provider !== ENGINE ? {} : { workspace: '' as const }),
      },
    },
  )
}

async function changeModel(
  bot: AgentConversation & { teamId: string },
  topicId: string,
  pick: ModelPick,
) {
  const scope = {
    sessionId: topicId,
    userId: bot.userId,
    teamId: bot.teamId,
    botTopicOf: bot.sessionId,
    archivedAt: { $exists: false },
  }

  if (!(await agentConversations().findOne(scope, { projection: { _id: 1 } })))
    throw new AppError(404, 'not_found', 'Conversation not found')
  // Asked before the claim: a connection may take a while to list its models.
  const instance = await topicPickRuntime(bot, pick)
  const release = await claimAgentRunForSession(bot.userId, topicId)

  if (!release) throw started()
  try {
    const topic = await agentConversations().findOne(scope)

    if (topic && (await heldOnPi(topic))) {
      await leavePi(topic, pick, instance)

      return address(instance)
    }

    if (
      !topic ||
      (await hasPendingUserMessages(bot.userId, topicId)) ||
      (await agentMessages().findOne({ sessionId: topicId }, { projection: { _id: 1 } }))
    )
      throw started()
    // Effort and speed belong to a connection's own list: they stay only on the same one.
    const kept = topic.runtimeId === instance.id ? topic.initialSessionConfig : undefined
    const written = await updateConversationSettings(
      { ...scope, messageCount: 0, claudeCodePreview: { $exists: false } },
      {
        $set: {
          botTopicModel: pick,
          agentRuntime: instance.provider,
          runtimeId: instance.id,
          runtimeLabel: instance.label,
          initialSessionConfig: { ...kept, model: pick.modelId },
        },
        // A connection the person chose is no longer where a move of the Bot left the topic.
        ...(topic.runtimeId !== instance.id && { $unset: { mexericaPiMove: '' as const } }),
      },
      // What a new chat starts on, not a change in it: the chip shows it, not a line in the chat.
      { actorId: bot.userId, via: 'new_chat' },
    )

    if (!written.matchedCount) throw started()
  } finally {
    release()
  }

  return address(instance)
}

/**
 * Called once a send holds the session claim, with the topic as that send first read it: a model
 * changed in between refuses it, so a turn never mixes one connection with another's model. On the
 * first send a model that can no longer be used refuses it too, before the message is stored, so
 * another one can still be picked.
 */
export async function assertTopicPickCurrent(seen: AgentConversation | null | undefined) {
  if (!seen?.botTopicOf || seen.messageCount) return
  const now = await agentConversations().findOne(
    { sessionId: seen.sessionId, userId: seen.userId },
    { projection: { _id: 0, runtimeId: 1, agentRuntime: 1, botTopicModel: 1 } },
  )

  if (
    now?.runtimeId !== seen.runtimeId ||
    now?.agentRuntime !== seen.agentRuntime ||
    now?.botTopicModel?.modelId !== seen.botTopicModel?.modelId
  )
    throw refusal('This topic’s model changed. Send again.')
  if (now?.botTopicModel && seen.teamId)
    await topicModelRuntime({ teamId: seen.teamId, userId: seen.userId }, now.botTopicModel)
}

import { agentConversations } from '@/lib/agent/db/shared'
import { requireRuntimeInstance } from '@/lib/claude-code-preview/runtime-catalog'
import { OpenAbRpcError } from '@/lib/claude-code-preview/openab-acp-errors'
import { runtimeModelCatalog } from '@/lib/claude-code-preview/runtime-models'
import { parseSessionConfigOptions } from '@/lib/claude-code-preview/session-config-options'
import { AppError } from '@/lib/errors'
import { ENGINE } from '@/mexerica/engine/report'
import { liveNativeTopicProfile } from '@/mexerica/engine/topic-host'

import { isTopicProvider } from './root'

import type { AgentConversation } from '@/lib/agent/db/shared'
import type { OpenAbAcpClient } from '@/lib/claude-code-preview/openab-acp-client'
import type { SessionConfigSelection } from '@/lib/claude-code-preview/session-config-options'

const SESSION_NOT_RUNNING = -32004

type ModelPick = NonNullable<AgentConversation['botTopicModel']>
type Scope = { teamId: string; userId: string }

export function topicModelUnavailable() {
  return new AppError(409, 'model_unavailable', 'The selected model is not available.')
}

export function assertTopicModelSelection(model?: ModelPick, selection?: SessionConfigSelection) {
  if (model && selection?.configId === 'model' && selection.value !== model.modelId)
    throw topicModelUnavailable()
}

export async function topicModelRuntime(
  { teamId, userId }: Scope,
  { runtimeId, modelId }: ModelPick,
) {
  if (modelId === 'default') throw topicModelUnavailable()
  const instance = await requireRuntimeInstance(teamId, runtimeId, userId).catch(() => null)

  if (
    instance?.id !== runtimeId ||
    (!isTopicProvider(instance.provider) && instance.provider !== ENGINE) ||
    (instance.kind === 'local' &&
      (!instance.local?.online || instance.local.shared || instance.local.signedIn === false))
  )
    throw topicModelUnavailable()
  if (instance.provider === ENGINE && !(await liveNativeTopicProfile(userId, runtimeId)))
    throw topicModelUnavailable()
  const catalog = await runtimeModelCatalog(teamId, runtimeId, modelId, userId).catch(() => null)

  if (!catalog?.models.some(({ id }) => id === modelId)) throw topicModelUnavailable()

  return instance
}

export async function readTopicModel(scope: Scope & { sessionId: string }) {
  const conversation = await agentConversations().findOne(
    { ...scope, botTopicOf: { $exists: true }, botTopicModel: { $exists: true } },
    { projection: { _id: 0, botTopicModel: 1 } },
  )

  return conversation?.botTopicModel
}

/**
 * Before each prompt, the session is on the topic's model or nothing is sent. An agent that is not
 * running (never prompted, or reaped since) has nothing to ask: the prompt starts it with the model
 * as its setting, so the connection is asked instead whether it still offers it.
 */
export async function confirmTopicPromptModel(
  client: Pick<OpenAbAcpClient, 'getSessionConfigOptions' | 'setSessionConfigOption'>,
  sessionId: string,
  scope: Scope,
  pick: ModelPick,
) {
  const { modelId } = pick

  try {
    const current = parseSessionConfigOptions(
      (await client.getSessionConfigOptions(sessionId)).configOptions,
    ).find((option) => option.kind === 'model')

    if (current?.options.some(({ value }) => value === modelId)) {
      if (current.currentValue === modelId) return
      const applied = parseSessionConfigOptions(
        (await client.setSessionConfigOption(sessionId, current.id, modelId)).configOptions,
      )

      if (applied.some((option) => option.kind === 'model' && option.currentValue === modelId))
        return
    }
  } catch (error) {
    if (!(error instanceof OpenAbRpcError && error.code === SESSION_NOT_RUNNING))
      throw topicModelUnavailable()
    await topicModelRuntime(scope, pick)

    return
  }
  throw topicModelUnavailable()
}

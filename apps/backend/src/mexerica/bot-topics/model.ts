import { agentConversations } from '@/lib/agent/db/shared'
import { OpenAbRpcError } from '@/lib/claude-code-preview/openab-acp-errors'
import { requireRuntimeInstance } from '@/lib/claude-code-preview/runtime-catalog'
import { runtimeModelCatalog } from '@/lib/claude-code-preview/runtime-models'
import { parseSessionConfigOptions } from '@/lib/claude-code-preview/session-config-options'
import { AppError } from '@/lib/errors'
import { ENGINE } from '@/mexerica/engine/report'
import { liveNativeTopicProfile } from '@/mexerica/engine/topic-host'

import { isTopicProvider } from './root'

import type { AgentConversation } from '@/lib/agent/db/shared'
import type { OpenAbAcpClient } from '@/lib/claude-code-preview/openab-acp-client'
import type { SessionConfigSelection } from '@/lib/claude-code-preview/session-config-options'

export const SESSION_NOT_RUNNING = -32004
export const SESSION_BUSY = -32005

/** The runtime could not put the session on `dev.openab/requiredModel`; nothing was sent to it. */
export const REQUIRED_MODEL_REFUSED = -32011

type ModelPick = NonNullable<AgentConversation['botTopicModel']>
type Scope = { teamId: string; userId: string }

export function topicModelUnavailable() {
  return new AppError(409, 'model_unavailable', 'The selected model is not available.')
}

/** A runtime that cannot say which model an agent will start on. */
export function topicRuntimeOutdated() {
  return new AppError(
    409,
    'topic_runtime_outdated',
    'This agent needs an update before it can use the chosen model.',
  )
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

export async function readPromptModel(scope: Scope & { sessionId: string }) {
  const conversation = await agentConversations().findOne(
    {
      ...scope,
      $or: [
        { botTopicOf: { $exists: true }, botTopicModel: { $exists: true } },
        { 'delegation.requiredReviewer': { $exists: true } },
        { mexericaChromeReadAt: { $exists: true } },
      ],
    },
    {
      projection: {
        _id: 0,
        botTopicOf: 1,
        botTopicModel: 1,
        delegation: 1,
        mexericaChromeReadAt: 1,
      },
    },
  )
  const reviewer = conversation?.delegation?.requiredReviewer

  return {
    pick: reviewer ?? (conversation?.botTopicOf ? conversation.botTopicModel : undefined),
    strict: Boolean(reviewer),
    readChrome: Boolean(conversation?.mexericaChromeReadAt),
  }
}

/** A restore context whose session may only be started on `modelId`. */
export function requiringModel(context: Record<string, unknown>, modelId: string) {
  return {
    ...context,
    _meta: { ...(context._meta as object), 'dev.openab/requiredModel': modelId },
  }
}

type TopicModelClient = Pick<
  OpenAbAcpClient,
  'getSessionConfigOptions' | 'setSessionConfigOption'
> &
  Partial<Pick<OpenAbAcpClient, 'supportsRequiredModel'>>

/** True once the running agent confirms `modelId`; false when no agent is running to ask. */
async function onRunningAgent(client: TopicModelClient, sessionId: string, modelId: string) {
  try {
    const current = parseSessionConfigOptions(
      (await client.getSessionConfigOptions(sessionId)).configOptions,
    ).find((option) => option.kind === 'model')

    if (current?.options.some(({ value }) => value === modelId)) {
      if (current.currentValue === modelId) return true
      const applied = parseSessionConfigOptions(
        (await client.setSessionConfigOption(sessionId, current.id, modelId)).configOptions,
      )

      if (applied.some((option) => option.kind === 'model' && option.currentValue === modelId))
        return true
    }
  } catch (error) {
    const code = error instanceof OpenAbRpcError ? error.code : undefined

    if (code === SESSION_NOT_RUNNING) return false
    // A turn is running: the prompt carries the requirement, or is refused as busy.
    if (code === SESSION_BUSY) return true
    throw topicModelUnavailable()
  }
  throw topicModelUnavailable()
}

async function startAgent(
  client: TopicModelClient,
  sessionId: string,
  restore: Record<string, unknown>,
) {
  try {
    await client.getSessionConfigOptions(sessionId, restore, { prepare: true })
  } catch (error) {
    // Any other failure to start is the prompt's to report; it holds the agent to the model too.
    if (error instanceof OpenAbRpcError && error.code === REQUIRED_MODEL_REFUSED)
      throw topicModelUnavailable()
  }
}

/**
 * Before each prompt, the session is on the topic's model or nothing is sent.
 *
 * A runtime with `dev.openab/requiredModel` holds the prompt to the model itself, also on an agent
 * it starts or recreates; `prepare` starts that agent now, so a send is refused before anything is
 * stored. An older runtime can only vouch for an agent that is running: a saved session is restored
 * to ask it, and a session that never ran is refused.
 */
export async function confirmTopicPromptModel(
  client: TopicModelClient,
  sessionId: string,
  scope: Scope,
  pick: ModelPick,
  {
    restore,
    prepare,
    strict,
  }: {
    restore: () => Promise<Record<string, unknown>>
    prepare?: boolean
    strict?: boolean
  },
) {
  const { modelId } = pick

  if (strict && !client.supportsRequiredModel) throw topicRuntimeOutdated()
  if (await onRunningAgent(client, sessionId, modelId)) return
  // No agent to ask: the connection says whether the model can still be used.
  const { provider } = await topicModelRuntime(scope, pick)

  if (client.supportsRequiredModel) {
    if (prepare) await startAgent(client, sessionId, await restore())

    return
  }
  // Mexerica Engine keeps the model on its own session.
  if (provider === ENGINE) return
  const restored = await restore()
    .then((context) => client.getSessionConfigOptions(sessionId, context))
    .then(
      () => true,
      () => false,
    )

  if (!restored || !(await onRunningAgent(client, sessionId, modelId))) throw topicRuntimeOutdated()
}

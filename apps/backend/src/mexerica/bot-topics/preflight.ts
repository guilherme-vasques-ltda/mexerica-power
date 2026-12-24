// A send to a topic with a chosen model is checked before anything is stored (MEP-1539): a refusal
// leaves the text with its author and, on a topic that has not started, the model still open to
// change. A session that never ran is checked on a throwaway one, so the topic gains no session.
import { liveAttachment } from '@/lib/agent/db/shared'
import { sameRuntimeUrl } from '@/lib/agent/devices/local-runtime/address'
import { resolveConversationChatRuntime } from '@/lib/claude-code-preview/conversation-chat-route'
import { OpenAbAcpClient } from '@/lib/claude-code-preview/openab-acp-client'
import { sessionConfigRestoreContext } from '@/lib/claude-code-preview/session-config-restore'
import { RUNTIME_CWD } from '@/lib/claude-code-preview/team-openab-runtime'
import { AppError } from '@/lib/errors'
import { logError } from '@/lib/observability'

import {
  confirmTopicPromptModel,
  requiringModel,
  topicModelUnavailable,
  topicRuntimeOutdated,
} from './model'
import { isTopicProvider } from './root'

import type { AgentConversation } from '@/lib/agent/db/shared'

const MODEL_REFUSALS = new Set([topicModelUnavailable().code, topicRuntimeOutdated().code])

/**
 * Refuses only what is known about the model: a runtime that cannot be reached, or an agent that
 * fails to start for another reason, is the turn's to report, as for any send. An aborted `signal`
 * ends the wait without a verdict.
 */
export async function assertTopicModelReady(
  conversation: AgentConversation | null | undefined,
  signal?: AbortSignal,
) {
  const pick = conversation?.botTopicModel
  const teamId = conversation?.teamId

  // Mexerica Engine keeps the model on its own session: the check before the prompt is enough.
  if (!conversation?.botTopicOf || !pick || !teamId || !isTopicProvider(conversation.agentRuntime))
    return
  try {
    await askRuntime(conversation, teamId, pick, signal)
  } catch (error) {
    if (error instanceof AppError && MODEL_REFUSALS.has(error.code)) throw error
    logError('agent.bot_topic.preflight_failed', error)
  }
}

async function askRuntime(
  conversation: AgentConversation,
  teamId: string,
  pick: NonNullable<AgentConversation['botTopicModel']>,
  signal: AbortSignal | undefined,
) {
  let client: OpenAbAcpClient | undefined
  let scratch: string | undefined
  const ask = async () => {
    const { endpoint } = await resolveConversationChatRuntime(teamId, conversation)
    const attachment = liveAttachment(conversation)
    const saved =
      attachment && sameRuntimeUrl(endpoint.url, attachment.runtimeUrl)
        ? attachment.openabSessionId
        : undefined

    client = await OpenAbAcpClient.connect({ ...endpoint, callTimeoutMs: 100_000 })
    if (signal?.aborted) return client.close()
    await client.initialize()
    // Attached to this connection, so that it may close it; session/new starts no agent.
    if (!saved) scratch = (await client.createSession(RUNTIME_CWD)).sessionId
    await confirmTopicPromptModel(
      client,
      saved ?? scratch!,
      { teamId, userId: conversation.userId },
      pick,
      {
        restore: async () =>
          requiringModel(await sessionConfigRestoreContext(conversation, endpoint), pick.modelId),
        prepare: true,
      },
    )
  }

  try {
    await unlessAborted(ask(), signal)
  } finally {
    // Not awaited: on a dropped connection the close would hold the send for the whole call timeout.
    if (client) void leave(client, scratch)
  }
}

function unlessAborted(work: Promise<void>, signal: AbortSignal | undefined) {
  return new Promise<void>((resolve, reject) => {
    if (signal?.aborted) resolve()
    signal?.addEventListener('abort', () => resolve(), { once: true })
    work.then(resolve, reject)
  })
}

async function leave(client: OpenAbAcpClient, scratch: string | undefined) {
  if (scratch)
    await client
      .closeSession(scratch)
      .catch((error: unknown) => logError('agent.bot_topic.preflight_close_failed', error))
  client.close()
}

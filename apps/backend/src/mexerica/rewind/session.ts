import { liveAttachment } from '@/lib/agent/db/shared'
import { sameRuntimeUrl } from '@/lib/agent/devices/local-runtime/address'
import { sessionsByConversation } from '@/lib/claude-code-preview/agent-chat-registry'
import { resolveConversationChatRuntime } from '@/lib/claude-code-preview/conversation-chat-route'
import { OpenAbAcpClient } from '@/lib/claude-code-preview/openab-acp-client'
import { conversationExecutionState } from '@/lib/claude-code-preview/session-execution-state'
import { sessionWorking } from '@/lib/claude-code-preview/team-openab-runtime'
import { logError } from '@/lib/observability'
import { fileTouchIndex } from '@/mexerica/file-touch'

import type { AgentConversation } from '@/lib/agent/db/shared'

const CLOSE_TIMEOUT_MS = 3_000

const sessionKey = (conversation: AgentConversation) =>
  `${conversation.teamId}:${conversation.sessionId}`

/** Whether the agent still works in the conversation, a turn it started on its own included. */
export async function agentWorking(conversation: AgentConversation): Promise<boolean> {
  const session = sessionsByConversation.get(sessionKey(conversation))

  if (session && sessionWorking(session)) return true
  if (!liveAttachment(conversation)) return false

  return (await conversationExecutionState(conversation)).state === 'active'
}

/**
 * Ends the agent session that still holds the messages taken out. The conversation already names
 * no session, so none can resume it; this only frees it, and a computer that is offline keeps it
 * until its own idle sweep.
 */
export async function endAgentSession(conversation: AgentConversation): Promise<void> {
  const key = sessionKey(conversation)
  const session = sessionsByConversation.get(key)
  const attachment = liveAttachment(conversation)
  const { teamId } = conversation

  if (session) {
    session.stopObserving?.()
    sessionsByConversation.delete(key)
    fileTouchIndex.release(session.teamId, session.conversationId, session.openabSessionId)
  }
  try {
    if (session) await session.client.closeSession(session.openabSessionId)
    else if (attachment && teamId) await closeRemotely(conversation, teamId, attachment)
  } catch (error) {
    logError('mexerica.rewind.session_close_failed', error, { session_id: conversation.sessionId })
  }
}

async function closeRemotely(
  conversation: AgentConversation,
  teamId: string,
  attachment: NonNullable<ReturnType<typeof liveAttachment>>,
) {
  const { endpoint } = await resolveConversationChatRuntime(teamId, conversation, {
    purpose: 'control',
  })

  if (!endpoint || !sameRuntimeUrl(endpoint.url, attachment.runtimeUrl)) return
  const client = await OpenAbAcpClient.connect({
    ...endpoint,
    connectTimeoutMs: CLOSE_TIMEOUT_MS,
    callTimeoutMs: CLOSE_TIMEOUT_MS,
  })

  try {
    await client.initialize()
    await client.closeSession(attachment.openabSessionId)
  } finally {
    client.close()
  }
}

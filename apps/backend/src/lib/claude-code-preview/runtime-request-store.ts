// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
import { controlRegistry } from './agent-chat-registry'
import { resolveConversationChatRuntime } from './conversation-chat-route'

import { agentConversations } from '@/lib/agent/db/shared'
import { sameRuntimeUrl } from '@/lib/agent/devices/local-runtime/address'
import { askAgainAfterMove } from '@/mexerica/calm-shutdown/ask-again'

/** The runtime owns pending requests and decisions; this module only routes RPC. */
export async function runtimeRequestStore(
  sessionId: string,
  params: Record<string, unknown>,
): Promise<Record<string, unknown>> {
  const conversation = await agentConversations().findOne({ sessionId })

  if (!conversation?.claudeCodePreview) {
    if (params.operation === 'list') return { waits: [] }
    if (params.operation === 'read') return { wait: null, decision: null }
    throw new Error('Runtime session is not attached')
  }
  if (!conversation.teamId) throw new Error('Runtime session is missing its workspace')
  const { endpoint } = await resolveConversationChatRuntime(conversation.teamId, conversation, {
    purpose: 'control',
  })

  if (!endpoint || !sameRuntimeUrl(endpoint.url, conversation.claudeCodePreview.runtimeUrl))
    throw new Error('Runtime placement changed')
  const { teamId } = conversation
  const { openabSessionId } = conversation.claudeCodePreview

  return askAgainAfterMove(
    async (request) => {
      const client = await controlRegistry.acquire(teamId, endpoint)

      return client.sessionRequests(openabSessionId, request)
    },
    params,
    endpoint.local,
  )
}

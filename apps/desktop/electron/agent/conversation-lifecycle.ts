// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
import { callJson, teamQuery } from './http.ts'

import type {
  ConversationLifecycleChange,
  ConversationLifecycleResponse,
  ConversationLifecycleStatus,
} from '../../shared/mexerica/conversation-lifecycle.ts'

export async function setConversationLifecycle(
  sessionId: string,
  change: ConversationLifecycleChange,
  teamId?: string,
): Promise<ConversationLifecycleResponse> {
  return callJson<ConversationLifecycleResponse>(
    'PUT',
    `/agent/conversations/${encodeURIComponent(sessionId)}/lifecycle${teamQuery(teamId)}`,
    change,
  )
}

export async function getConversationLifecycle(
  sessionId: string,
  teamId?: string,
  taskCompletion?: boolean,
): Promise<ConversationLifecycleStatus> {
  const query = teamQuery(teamId)
  const separator = query ? '&' : '?'
  const completion = taskCompletion === true ? `${separator}taskCompletion=true` : ''

  return callJson<ConversationLifecycleStatus>(
    'GET',
    `/agent/conversations/${encodeURIComponent(sessionId)}/lifecycle${query}${completion}`,
  )
}

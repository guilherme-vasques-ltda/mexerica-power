import { api } from '../../api.ts'

import type {
  ConversationLifecycleChange,
  ConversationLifecycleResponse,
  ConversationLifecycleStatus,
} from './contract'
import type { AgentConversation, AgentConversationsPage } from '../../api/agent-types'

/** The renderer side of the lifecycle contract: PUT/GET and the list filter param. */
export const conversationLifecycleApi = {
  set: (
    sessionId: string,
    change: ConversationLifecycleChange,
    teamId?: string,
  ): Promise<ConversationLifecycleResponse> =>
    api.agentSetConversationLifecycle(sessionId, change, teamId),
  get: (sessionId: string, teamId?: string): Promise<ConversationLifecycleStatus> =>
    api.agentGetConversationLifecycle(sessionId, teamId),
  list: (
    teamId: string,
    options?: {
      lifecycle?: import('./contract').ConversationLifecycleFilter
      archived?: 'exclude' | 'only'
      cursor?: string
      limit?: number
      scope?: 'mine' | 'team' | 'shared'
      sort?: 'activity' | 'created' | 'archived'
      kind?: 'channel'
    },
  ): Promise<AgentConversationsPage> => api.agentListConversations(teamId, options),
}

/** Whether any listed row announced the lifecycle field (MEP-52: presence is the announcement). */
export function hasLifecycleField(rows: readonly AgentConversation[] | undefined): boolean {
  return Boolean(rows?.some((row) => row.lifecycle !== undefined))
}

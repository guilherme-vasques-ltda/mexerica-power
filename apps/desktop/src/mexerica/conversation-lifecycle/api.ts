import { api } from '../../api.ts'

import type { AgentConversation, AgentConversationsPage } from '../../api/agent-types'
import type {
  ConversationLifecycleChange,
  ConversationLifecycleResponse,
  ConversationLifecycleStatus,
} from './contract'

/** The renderer side of the lifecycle contract: PUT/GET and the list filter param. */
export const conversationLifecycleApi = {
  set: (
    sessionId: string,
    change: ConversationLifecycleChange,
    teamId?: string,
  ): Promise<ConversationLifecycleResponse> =>
    api.agentSetConversationLifecycle(sessionId, change, teamId),
  get: (
    sessionId: string,
    teamId?: string,
    taskCompletion?: boolean,
  ): Promise<ConversationLifecycleStatus> =>
    api.agentGetConversationLifecycle(sessionId, teamId, taskCompletion),
  list: (
    teamId: string,
    options?: {
      lifecycle?: import('./contract').ConversationLifecycleFilter
      taskCompletion?: boolean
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

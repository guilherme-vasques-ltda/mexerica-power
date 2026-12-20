import type {
  TaskCompletionReply,
  TaskCompletionRequest,
} from '../../../shared/mexerica/task-completion.ts'
import type {
  ConversationLifecycleChange,
  ConversationLifecycleResponse,
  ConversationLifecycleStatus,
} from './contract.ts'

/** The renderer calls, spread into the agent API so `api` carries them. */
export const conversationLifecycleAgentApi = {
  agentSetConversationLifecycle: (
    sessionId: string,
    change: ConversationLifecycleChange,
    teamId?: string,
  ): Promise<ConversationLifecycleResponse> =>
    window.api.agentSetConversationLifecycle(sessionId, change, teamId),
  agentGetConversationLifecycle: (
    sessionId: string,
    teamId?: string,
    taskCompletion?: boolean,
  ): Promise<ConversationLifecycleStatus> =>
    taskCompletion === true
      ? window.api.agentGetConversationLifecycle(sessionId, teamId, true)
      : window.api.agentGetConversationLifecycle(sessionId, teamId),
  mexericaTaskCompletion: (request: TaskCompletionRequest): Promise<TaskCompletionReply> =>
    window.api.mexericaTaskCompletion(request),
}

import type {
  TaskCompletionReply,
  TaskCompletionRequest,
} from '../../../shared/mexerica/task-completion.ts'
import type {
  ConversationLifecycleChange,
  ConversationLifecycleResponse,
  ConversationLifecycleStatus,
} from './contract.ts'

/** Done for now, Snooze and the archive warning (MEP-1385), in the Desktop window API. */
export type ConversationLifecycleWindowApi = {
  agentSetConversationLifecycle(
    sessionId: string,
    change: ConversationLifecycleChange,
    teamId?: string,
  ): Promise<ConversationLifecycleResponse>
  agentGetConversationLifecycle(
    sessionId: string,
    teamId?: string,
    taskCompletion?: boolean,
  ): Promise<ConversationLifecycleStatus>
  mexericaTaskCompletion(request: TaskCompletionRequest): Promise<TaskCompletionReply>
}

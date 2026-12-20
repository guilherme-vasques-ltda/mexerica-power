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
  ): Promise<ConversationLifecycleStatus> =>
    window.api.agentGetConversationLifecycle(sessionId, teamId),
}

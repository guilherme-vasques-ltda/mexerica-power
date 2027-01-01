import type { ConversationMoveOptions, ProjectChangeFile } from '../../api/agent-types.ts'

export const conversationMoveApi = {
  agentMoveConversationRuntime: (
    sessionId: string,
    teamId: string,
    runtimeId: string,
    grantComputerUse?: boolean,
    carryFiles?: boolean,
    projectChanges?: ProjectChangeFile[],
    options?: ConversationMoveOptions,
  ) =>
    window.api.agentMoveConversationRuntime(
      sessionId,
      teamId,
      runtimeId,
      grantComputerUse,
      carryFiles,
      projectChanges,
      options,
    ),
  agentCheckConversationMove: (sessionId: string, teamId: string, runtimeId: string) =>
    window.api.agentCheckConversationMove(sessionId, teamId, runtimeId),
  agentGetConversationMoveFiles: (sessionId: string, teamId: string) =>
    window.api.agentGetConversationMoveFiles(sessionId, teamId),
  agentRetryConversationMoveFiles: (sessionId: string, teamId: string) =>
    window.api.agentRetryConversationMoveFiles(sessionId, teamId),
}

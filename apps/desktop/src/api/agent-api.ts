// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
import { receiveAgentAvatars } from '../lib/agentAvatarChoices.ts'
import { publishRuntimeStates } from '../lib/agentRuntimeStates.ts'
import { receiveConversationReadStates } from '../lib/agentUnreadSessions.ts'
import { queryClient } from '../lib/query/client.ts'
import { queryKeys } from '../lib/query/keys.ts'
import { receiveSubAgents } from '../lib/subAgentIds.ts'
import { conversationLifecycleAgentApi } from '../mexerica/conversation-lifecycle/agent-api.ts'
import { triggerItemsAgentApi } from '../mexerica/trigger-editor/agent-api.ts'

import type { LocalSessionSource } from '../../shared/types/app-types.ts'
import type { CloudCliProvider } from '../lib/cloudCli.ts'
import type { AgentProvider } from '../types/runtime.ts'
import type { AgentAuditListArgs, AgentMemoryScope } from './agent-audit-types.ts'
import type { ToolApprovalChoice, ToolApprovalIdentity, DecisionAnswer } from './agent-chat-types'
import type { CreateAgentTriggerInput, UpdateAgentTriggerInput } from './agent-trigger-types.ts'
import type {
  AgentCredentialSelection,
  AgentPersistedMessage,
  GeneralAccess,
} from './agent-types.ts'
import type { WindowAgentApi } from './window-agent.ts'

export const agentApi = {
  ...conversationLifecycleAgentApi,
  agentResolveDecision: (
    sessionId: string,
    toolCallId: string,
    teamId?: string,
    resolution?: 'answered' | 'dismissed',
    reason?: string,
  ) => window.api.agentResolveDecision(sessionId, toolCallId, teamId, resolution, reason),
  agentNativeCuaSummary: (sessionId: string, approvalId: string, teamId?: string) =>
    window.api.agentNativeCuaSummary(sessionId, approvalId, teamId),
  agentDecideToolApproval: (
    sessionId: string,
    toolCallId: string,
    teamId: string | undefined,
    decision: ToolApprovalChoice,
    identity?: ToolApprovalIdentity,
  ) => window.api.agentDecideToolApproval(sessionId, toolCallId, teamId, decision, identity),
  agentSnoozeDecision: (
    sessionId: string,
    requestId: string,
    teamId: string | undefined,
    until: string | null,
  ) => window.api.agentSnoozeDecision(sessionId, requestId, teamId, until),
  agentExplainDecision: (sessionId: string, requestId: string, teamId: string | undefined) =>
    window.api.agentExplainDecision(sessionId, requestId, teamId),
  agentExplainToolApproval: (...args: Parameters<WindowAgentApi['agentExplainToolApproval']>) =>
    window.api.agentExplainToolApproval(...args),
  agentAnswerDecision: (
    sessionId: string,
    requestId: string,
    teamId: string | undefined,
    answer: DecisionAnswer,
  ) => window.api.agentAnswerDecision(sessionId, requestId, teamId, answer),
  agentGetSessionResources: (sessionId: string, teamId: string) =>
    window.api.agentGetSessionResources(sessionId, teamId),
  agentUnlinkSessionResource: (sessionId: string, teamId: string, resourceId: string) =>
    window.api.agentUnlinkSessionResource(sessionId, teamId, resourceId),
  agentSetSessionResourceWatch: (
    sessionId: string,
    teamId: string,
    resourceId: string,
    enabled: boolean,
  ) => window.api.agentSetSessionResourceWatch(sessionId, teamId, resourceId, enabled),
  cloudProbeCliVersion: (provider: CloudCliProvider, probeId?: string) =>
    window.api.cloudProbeCliVersion(provider, probeId),
  cloudProbeCli: (provider: CloudCliProvider) => window.api.cloudProbeCli(provider),
  agentMoveConversationRuntime: (
    sessionId: string,
    teamId: string,
    runtimeId: string,
    grantComputerUse?: boolean,
    carryFiles?: boolean,
  ) =>
    window.api.agentMoveConversationRuntime(
      sessionId,
      teamId,
      runtimeId,
      grantComputerUse,
      carryFiles,
    ),
  agentCheckConversationMove: (sessionId: string, teamId: string, runtimeId: string) =>
    window.api.agentCheckConversationMove(sessionId, teamId, runtimeId),
  agentGetConversationMoveFiles: (sessionId: string, teamId: string) =>
    window.api.agentGetConversationMoveFiles(sessionId, teamId),
  agentRetryConversationMoveFiles: (sessionId: string, teamId: string) =>
    window.api.agentRetryConversationMoveFiles(sessionId, teamId),
  agentImportLocalSession: (args: {
    source: LocalSessionSource
    id: string
    teamId: string
    runtimeId: string
    agentRuntime: AgentProvider
    withChildren?: boolean
  }) => window.api.agentImportLocalSession(args),
  agentGetSessionConfig: (sessionId: string, teamId: string, writing?: boolean) =>
    window.api.agentGetSessionConfig(sessionId, teamId, writing),
  agentGetConversationParticipants: (sessionId: string, teamId?: string) =>
    window.api.agentGetConversationParticipants(sessionId, teamId),
  agentInviteConversationParticipants: (
    sessionId: string,
    teamId: string,
    userIds: string[],
    grantComputerUse = false,
  ) => window.api.agentInviteConversationParticipants(sessionId, teamId, userIds, grantComputerUse),
  agentSetConversationGeneralAccess: (
    sessionId: string,
    teamId: string,
    generalAccess: GeneralAccess,
  ) => window.api.agentSetConversationGeneralAccess(sessionId, teamId, generalAccess),
  agentRemoveConversationParticipant: (sessionId: string, teamId: string, userId: string) =>
    window.api.agentRemoveConversationParticipant(sessionId, teamId, userId),
  agentSetSessionConfig: (
    sessionId: string,
    teamId: string,
    selection: { configId: string; value: string },
  ) => window.api.agentSetSessionConfig(sessionId, teamId, selection),
  agentReportFailure: (streamId: string, payload: Record<string, unknown>) =>
    window.api.agentReportFailure(streamId, payload),
  agentListConversations: async (
    teamId: string,
    options?: Parameters<WindowAgentApi['agentListConversations']>[1],
  ) => {
    const requestedAt = Date.now()
    const page = await window.api.agentListConversations(teamId, options)

    publishRuntimeStates(
      page.conversations.flatMap((conversation) =>
        conversation.runtimeState
          ? [[conversation.sessionId, conversation.runtimeState] as const]
          : [],
      ),
    )
    receiveConversationReadStates(page.conversations)
    receiveAgentAvatars(page.conversations, requestedAt)
    receiveSubAgents(page.conversations)

    return page
  },
  agentRenameConversation: (sessionId: string, title: string, teamId?: string) =>
    window.api.agentRenameConversation(sessionId, title, teamId),
  agentSetConversationAvatar: (
    sessionId: string,
    avatar: string | null,
    teamId?: string,
    background?: string,
  ) => window.api.agentSetConversationAvatar(sessionId, avatar, teamId, background),
  agentSetSuggestedBotFace: (sessionId: string, avatar: string, teamId: string) =>
    window.api.agentSetSuggestedBotFace(sessionId, avatar, teamId),
  agentSetGroupPhoto: (sessionId: string, image: Uint8Array | null, teamId: string) =>
    window.api.agentSetGroupPhoto(sessionId, image, teamId),
  agentUploadConversationAvatar: (sessionId: string, image: Uint8Array, teamId?: string) =>
    window.api.agentUploadConversationAvatar(sessionId, image, teamId),
  agentSetBotInstructions: (sessionId: string, instructions: string, teamId?: string) =>
    window.api.agentSetBotInstructions(sessionId, instructions, teamId),
  agentSetConversationArchived: (sessionId: string, archived: boolean, teamId?: string) =>
    window.api.agentSetConversationArchived(sessionId, archived, teamId),
  agentSetConversationWatched: (sessionId: string, watching: boolean, teamId?: string) =>
    window.api.agentSetConversationWatched(sessionId, watching, teamId),
  agentUnlinkConversationParent: (sessionId: string, teamId?: string) =>
    window.api.agentUnlinkConversationParent(sessionId, teamId),
  agentRecordFork: (sessionId: string, forkSessionId: string, teamId?: string) =>
    window.api.agentRecordFork(sessionId, forkSessionId, teamId),
  agentRecordEditFork: (sessionId: string, forkSessionId: string, teamId?: string) =>
    window.api.agentRecordEditFork(sessionId, forkSessionId, teamId),
  agentCancelRuntime: (sessionId: string, teamId?: string) =>
    window.api.agentCancelRuntime(sessionId, teamId),
  agentRetractMessage: (sessionId: string, messageId: string, teamId?: string) =>
    window.api.agentRetractMessage(sessionId, messageId, teamId),
  agentSteerConversation: (
    sessionId: string,
    text: string,
    teamId?: string,
    groupId?: string,
    queuedId?: string,
  ) => window.api.agentSteerConversation(sessionId, text, teamId, groupId, queuedId),
  agentSaveSecret: (sessionId: string, name: string, value: string, teamId?: string) =>
    window.api.agentSaveSecret(sessionId, name, value, teamId),
  agentListQueue: (sessionId: string, teamId?: string) =>
    window.api.agentListQueue(sessionId, teamId),
  agentUnqueueMessage: (sessionId: string, messageId: string, teamId?: string) =>
    window.api.agentUnqueueMessage(sessionId, messageId, teamId),
  agentReorderQueue: (sessionId: string, ids: string[], teamId?: string) =>
    window.api.agentReorderQueue(sessionId, ids, teamId),
  agentSlackPickup: (sessionId: string, teamId?: string) =>
    window.api.agentSlackPickup(sessionId, teamId),
  agentGetConversation: async (
    sessionId: string,
    teamId?: string,
    options?: { tail?: number; runtimeState?: 'omit'; messages?: 'omit' },
  ) => {
    const requestedAt = Date.now()
    const detail = await window.api.agentGetConversation(sessionId, teamId, options)

    receiveConversationReadStates([detail], true)
    receiveAgentAvatars([detail], requestedAt)
    // Only a parent it names is trusted here; the list says when one is gone.
    if (detail.parentSessionId) receiveSubAgents([detail])

    return detail
  },
  agentMarkConversationRead: (...args: Parameters<typeof window.api.agentMarkConversationRead>) =>
    window.api.agentMarkConversationRead(...args),
  agentGetConversationMessages: (
    sessionId: string,
    args: { before: number; limit?: number },
    teamId?: string,
  ) => window.api.agentGetConversationMessages(sessionId, args, teamId),
  agentGetJournal: (sessionId: string, teamId?: string) =>
    window.api.agentGetJournal(sessionId, teamId),
  agentListJournalConversations: (args: AgentAuditListArgs) =>
    window.api.agentListJournalConversations(args),
  agentListJournalEvents: (args: AgentAuditListArgs) => window.api.agentListJournalEvents(args),
  agentExportJournal: (args: AgentAuditListArgs) => window.api.agentExportJournal(args),
  agentGetCredentialOptions: (teamId?: string) => window.api.agentGetCredentialOptions(teamId),
  agentUpdateConversationCredentials: (args: {
    sessionId: string
    teamId?: string
    credentialAccess: AgentCredentialSelection
  }) => window.api.agentUpdateConversationCredentials(args),
  agentSyncConversationTranscript: async (args: {
    agentRuntime?: AgentProvider
    runtimeId?: string
    sessionId: string
    teamId?: string
    title: string
    messages: AgentPersistedMessage[]
    baseIndex?: number
    import?: boolean
    workspace?: { kind: 'folder'; path: string }
    permissionMode?: 'auto' | 'bypass'
  }) => {
    await window.api.agentSyncConversationTranscript(args)
    if (args.import && args.teamId)
      void queryClient.invalidateQueries({ queryKey: queryKeys.agentSessions(args.teamId) })
  },
  agentDeleteConversation: (sessionId: string, teamId?: string) =>
    window.api.agentDeleteConversation(sessionId, teamId),
  agentSendMessageFeedback: (args: {
    sessionId: string
    messageId: string
    rating: 'up' | 'down' | null
    comment?: string
    teamId?: string
  }) => window.api.agentSendMessageFeedback(args),
  agentSetMessageReaction: (args: {
    sessionId: string
    messageId: string
    emoji: string
    add: boolean
    teamId?: string
  }) => window.api.agentSetMessageReaction(args),
  agentListMemories: (
    cursor?: string,
    limit?: number,
    teamId?: string,
    scope?: AgentMemoryScope,
    state?: 'live' | 'removed',
    freshness?: 'stale' | 'soon',
  ) => window.api.agentListMemories(cursor, limit, teamId, scope, state, freshness),
  agentGetMemory: (memoryId: string, teamId?: string, scope?: AgentMemoryScope) =>
    window.api.agentGetMemory(memoryId, teamId, scope),
  agentGetMemoryIngestEvent: (sessionId: string, teamId?: string, eventId?: string) =>
    window.api.agentGetMemoryIngestEvent(sessionId, teamId, eventId),
  agentGetMemoryAttribution: (sessionId: string, teamId?: string, turnKey?: string) =>
    window.api.agentGetMemoryAttribution(sessionId, teamId, turnKey),
  agentGetMemoryScorecard: (teamId?: string, ids?: string[]) =>
    window.api.agentGetMemoryScorecard(teamId, ids),
  agentDeleteMemory: (
    memoryId: string,
    teamId?: string,
    scope?: AgentMemoryScope,
    reason?: string,
  ) => window.api.agentDeleteMemory(memoryId, teamId, scope, reason),
  agentRestoreMemory: (memoryId: string, teamId?: string, scope?: AgentMemoryScope) =>
    window.api.agentRestoreMemory(memoryId, teamId, scope),
  agentGetAutoModeBypass: (sessionId: string) => window.api.agentGetAutoModeBypass(sessionId),
  agentSetAutoModeBypass: (sessionId: string, bypass: boolean) =>
    window.api.agentSetAutoModeBypass(sessionId, bypass),
  agentGetPlan: (planId: string, teamId?: string) => window.api.agentGetPlan(planId, teamId),
  readRoutineAgenda: (...args: Parameters<typeof window.api.readRoutineAgenda>) =>
    window.api.readRoutineAgenda(...args),
  chooseRoutineAgenda: (...args: Parameters<typeof window.api.chooseRoutineAgenda>) =>
    window.api.chooseRoutineAgenda(...args),
  agentListTriggers: (teamId?: string, targetSessionId?: string) =>
    window.api.agentListTriggers(teamId, targetSessionId),
  agentGetTrigger: (triggerId: string, teamId?: string) =>
    window.api.agentGetTrigger(triggerId, teamId),
  agentUpdateTrigger: (triggerId: string, patch: UpdateAgentTriggerInput, teamId?: string) =>
    window.api.agentUpdateTrigger(triggerId, patch, teamId),
  agentCreateTrigger: (input: CreateAgentTriggerInput, teamId: string) =>
    window.api.agentCreateTrigger(input, teamId),
  agentRunTrigger: (triggerId: string, requestId: string, teamId?: string) =>
    window.api.agentRunTrigger(triggerId, requestId, teamId),
  ...triggerItemsAgentApi,
}

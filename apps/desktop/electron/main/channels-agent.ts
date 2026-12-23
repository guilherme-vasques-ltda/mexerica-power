// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
import { BrowserWindow, dialog } from 'electron'

import * as agent from '../agent'
import { writeComplianceExportZip } from '../complianceExport'
import { deleteConversationWithImages } from '../mexerica/chat-images'
import { catalogApproval } from '../mexerica/mcp-catalog'
import { refreshNoticeSilence } from '../mexerica/notice-silence.ts'

import { agentTriggerChannels } from './channels-agent-triggers'

import type { IpcMainInvokeEvent } from 'electron'

export const agentChannels = {
  'agent:nativeCuaSummary': (_e: unknown, ...args: Parameters<typeof agent.nativeCuaSummary>) =>
    agent.nativeCuaSummary(...args),
  'agent:resolveDecision': (_e: unknown, ...args: Parameters<typeof agent.resolveDecision>) =>
    agent.resolveDecision(...args),
  'agent:decideToolApproval': (_e: unknown, ...args: Parameters<typeof agent.decideToolApproval>) =>
    agent.decideToolApproval(...args),
  'agent:catalogApproval': (_e: unknown, ...args: Parameters<typeof catalogApproval>) =>
    catalogApproval(...args),
  'agent:explainDecision': (_e: unknown, ...args: Parameters<typeof agent.explainDecision>) =>
    agent.explainDecision(...args),
  'agent:explainToolApproval': (
    _e: unknown,
    ...args: Parameters<typeof agent.explainToolApproval>
  ) => agent.explainToolApproval(...args),
  'agent:snoozeDecision': (_e: unknown, ...args: Parameters<typeof agent.snoozeDecision>) =>
    agent.snoozeDecision(...args),
  'agent:getSessionConfig': (_e: unknown, sessionId: string, teamId: string) =>
    agent.getSessionConfig(sessionId, teamId),
  'agent:setSessionConfig': (
    _e: unknown,
    sessionId: string,
    teamId: string,
    selection: { configId: string; value: string },
  ) => agent.setSessionConfig(sessionId, teamId, selection),
  'agent:start': (
    e: IpcMainInvokeEvent,
    args: {
      streamId: string
      sessionId: string
      teamId?: string
      messages: unknown[]
      decisionReplyTo?: string
      offlineComputerPolicy?: 'ask'
      attachmentScope?: string
      responsesAttachments?: { version: 1; receipt: string; turnId: string }
      keepUnsent?: 'first' | 'turn'
      baseIndex?: number
      locale?: string
      url?: string
      kubeContext?: string
      canvasContext?: string
      resume?: boolean
      resumeFrom?: number
      continueAfterInterruption?: boolean
      resumeReason?: 'permission-decision' | 'approval-decision' | 'client-tool'
      credentialAccess?: agent.AgentCredentialSelection
    },
  ) => {
    void agent.startChat(args).catch((err: unknown) => {
      // The window may be gone; sending to destroyed WebContents would reject.
      if (e.sender.isDestroyed()) return
      const message = err instanceof Error ? err.message : String(err)

      e.sender.send('agent:event', {
        streamId: args.streamId,
        event: { type: 'error', error: message },
      })
      e.sender.send('agent:event', { streamId: args.streamId, event: { type: 'end' } })
    })
  },
  'agent:setVisibleSessions': (e: IpcMainInvokeEvent, sessionIds: string[]) =>
    agent.setVisibleSessions(e.sender, sessionIds),
  'agent:notifyStopped': async (
    e: IpcMainInvokeEvent,
    args: {
      title: string
      body: string
      sessionId: string
      teamId?: string
      target?: unknown
      kind?: unknown
      owner?: unknown
    },
  ) => {
    const parentWindow = BrowserWindow.fromWebContents(e.sender)

    await refreshNoticeSilence()
    agent.notifyAgentStopped({ ...args, parentWindow })
  },
  'agent:abort': (_e: unknown, streamId: string) => agent.abortChat(streamId),
  'agent:followChanges': (_e: unknown, teamId: string) => agent.followAgentChanges(teamId),
  'agent:waitForRunEnd': (
    _e: unknown,
    args: { sessionId: string; teamId: string; streamId: string },
  ) => agent.waitForRunEnd(args),
  'agent:stopWaitingForRunEnd': (_e: unknown, streamId: string) =>
    agent.stopWaitingForRunEnd(streamId),
  'agent:reportFailure': (_e: unknown, streamId: string, payload: Record<string, unknown>) =>
    agent.reportFailure(streamId, payload),
  'agent:abortClientTools': (_e: unknown, sessionId: string) => agent.abortClientTools(sessionId),
  'agent:executeClientTool': (
    e: IpcMainInvokeEvent,
    args: { sessionId: string; toolCallId: string; toolName: string; input: unknown },
  ) => agent.executeClientTool({ ...args, parentWindow: BrowserWindow.fromWebContents(e.sender) }),
  'agent:listConversations': (
    _e: unknown,
    teamId: string,
    options?: {
      cursor?: string
      limit?: number
      scope?: agent.ConversationsScope
      ownerId?: string
      search?: string
      archived?: agent.ConversationsArchivedFilter
      lifecycle?: agent.ConversationsLifecycleFilter
      sort?: agent.ConversationsSort
      pendingDecision?: boolean
    },
  ) => agent.listConversations(teamId, options),
  'agent:moveConversationRuntime': (
    _e: unknown,
    sessionId: string,
    teamId: string,
    runtimeId: string,
    grantComputerUse?: boolean,
    carryFiles?: boolean,
  ) => agent.moveConversationRuntime(sessionId, teamId, runtimeId, grantComputerUse, carryFiles),
  'agent:retryConversationMoveFiles': (_e: unknown, sessionId: string, teamId: string) =>
    agent.retryConversationMoveFiles(sessionId, teamId),
  'agent:renameConversation': (_e: unknown, sessionId: string, title: string, teamId?: string) =>
    agent.renameConversation(sessionId, title, teamId),
  'agent:setConversationArchived': (
    _e: unknown,
    sessionId: string,
    archived: boolean,
    teamId?: string,
  ) => agent.setConversationArchived(sessionId, archived, teamId),
  'agent:setConversationLifecycle': (
    _e: unknown,
    sessionId: string,
    change: import('../../shared/mexerica/conversation-lifecycle.ts').ConversationLifecycleChange,
    teamId?: string,
  ) => agent.setConversationLifecycle(sessionId, change, teamId),
  'agent:getConversationLifecycle': (
    _e: unknown,
    sessionId: string,
    teamId?: string,
    taskCompletion?: boolean,
  ) => agent.getConversationLifecycle(sessionId, teamId, taskCompletion),
  'agent:setConversationWatched': (
    _e: unknown,
    sessionId: string,
    watching: boolean,
    teamId?: string,
  ) => agent.setConversationWatched(sessionId, watching, teamId),
  'agent:unlinkConversationParent': (_e: unknown, sessionId: string, teamId?: string) =>
    agent.unlinkConversationParent(sessionId, teamId),
  'agent:cancelRuntime': (_e: unknown, sessionId: string, teamId?: string) =>
    agent.cancelRuntime(sessionId, teamId),
  'agent:retractMessage': (_e: unknown, sessionId: string, messageId: string, teamId?: string) =>
    agent.retractMessage(sessionId, messageId, teamId),
  'agent:steerConversation': (_e: unknown, ...args: Parameters<typeof agent.steerConversation>) =>
    agent.steerConversation(...args),
  'agent:saveSecret': (_e: unknown, ...args: Parameters<typeof agent.saveConversationSecret>) =>
    agent.saveConversationSecret(...args),
  'agent:listQueue': (_e: unknown, ...args: Parameters<typeof agent.listConversationQueue>) =>
    agent.listConversationQueue(...args),
  'agent:unqueueMessage': (_e: unknown, ...args: Parameters<typeof agent.unqueueMessage>) =>
    agent.unqueueMessage(...args),
  'agent:reorderQueue': (_e: unknown, ...args: Parameters<typeof agent.reorderQueue>) =>
    agent.reorderQueue(...args),
  'agent:slackPickup': (_e: unknown, sessionId: string, teamId?: string) =>
    agent.pickUpConversationInSlack(sessionId, teamId),
  'agent:getConversation': (
    _e: unknown,
    sessionId: string,
    teamId?: string,
    options?: { tail?: number; runtimeState?: 'omit'; messages?: 'omit' },
  ) => agent.getConversation(sessionId, teamId, options),
  'agent:getConversationMessages': (
    _e: unknown,
    sessionId: string,
    args: { before: number; limit?: number },
    teamId?: string,
  ) => agent.getConversationMessages(sessionId, args, teamId),
  'agent:getJournal': (_e: unknown, sessionId: string, teamId?: string) =>
    agent.getJournal(sessionId, teamId),
  'agent:listJournalConversations': (_e: unknown, args: agent.AgentAuditListArgs) =>
    agent.listJournalConversations(args ?? {}),
  'agent:listJournalEvents': (_e: unknown, args: agent.AgentAuditListArgs) =>
    agent.listJournalEvents(args ?? {}),
  'agent:exportJournal': async (e: IpcMainInvokeEvent, args: agent.AgentAuditListArgs) => {
    const stamp = new Date()
      .toISOString()
      .replaceAll(':', '-')
      .replace(/\.\d{3}Z$/, 'Z')
    const parentWindow = BrowserWindow.fromWebContents(e.sender) ?? undefined
    const result = await dialog.showSaveDialog(
      parentWindow && !parentWindow.isDestroyed() ? parentWindow : (undefined as never),
      {
        title: 'Export compliance audit records',
        defaultPath: `mexerica-compliance-audit-${stamp}.zip`,
        filters: [{ name: 'ZIP archive', extensions: ['zip'] }],
      },
    )

    if (result.canceled || !result.filePath) return { saved: false as const }
    const bundle = await agent.getComplianceExport(args ?? {})
    const output = await writeComplianceExportZip(bundle, result.filePath)

    return {
      saved: true as const,
      path: result.filePath,
      sessionCount: bundle.selection.sessionCount,
      eventCount: bundle.selection.agentEventCount + bundle.selection.resourceEventCount,
      fileCount: output.fileCount,
    }
  },
  'agent:getCredentialOptions': (_e: unknown, teamId?: string) =>
    agent.getCredentialOptions(teamId),
  'agent:updateConversationCredentials': (
    _e: unknown,
    args: {
      sessionId: string
      teamId?: string
      credentialAccess: agent.AgentCredentialSelection
    },
  ) => agent.updateConversationCredentials(args),
  'agent:syncConversationTranscript': (
    _e: unknown,
    args: Parameters<typeof agent.syncConversationTranscript>[0],
  ) => agent.syncConversationTranscript(args),
  'agent:deleteConversation': (_e: unknown, sessionId: string, teamId?: string) =>
    deleteConversationWithImages(sessionId, teamId),
  'agent:sendMessageFeedback': (
    _e: unknown,
    args: {
      sessionId: string
      messageId: string
      rating: 'up' | 'down' | null
      comment?: string
      teamId?: string
    },
  ) => agent.sendMessageFeedback(args),
  'agent:setMessageReaction': (
    _e: unknown,
    args: { sessionId: string; messageId: string; emoji: string; add: boolean; teamId?: string },
  ) => agent.setMessageReaction(args),
  'agent:listMemories': (
    _e: unknown,
    cursor?: string,
    limit?: number,
    teamId?: string,
    scope?: agent.MemoryScope,
    state?: 'live' | 'removed',
    freshness?: 'stale' | 'soon',
  ) => agent.listMemories(cursor, limit, teamId, scope, state, freshness),
  'agent:getMemory': (_e: unknown, memoryId: string, teamId?: string, scope?: agent.MemoryScope) =>
    agent.getMemory(memoryId, teamId, scope),
  'agent:getMemoryIngestEvent': (
    _e: unknown,
    sessionId: string,
    teamId?: string,
    eventId?: string,
  ) => agent.getMemoryIngestEvent(sessionId, teamId, eventId),
  'agent:getMemoryAttribution': (
    _e: unknown,
    sessionId: string,
    teamId?: string,
    turnKey?: string,
  ) => agent.getMemoryAttribution(sessionId, teamId, turnKey),
  'agent:getMemoryScorecard': (_e: unknown, teamId?: string, ids?: string[]) =>
    agent.getMemoryScorecard(teamId, ids),
  'agent:deleteMemory': (
    _e: unknown,
    memoryId: string,
    teamId?: string,
    scope?: agent.MemoryScope,
    reason?: string,
  ) => agent.deleteMemory(memoryId, teamId, scope, reason),
  'agent:restoreMemory': (
    _e: unknown,
    memoryId: string,
    teamId?: string,
    scope?: agent.MemoryScope,
  ) => agent.restoreMemory(memoryId, teamId, scope),
  'agent:listPlans': (
    _e: unknown,
    args: { teamId?: string; mine?: boolean; cursor?: string; limit?: number },
  ) => agent.listPlans(args ?? {}),
  'agent:getPlan': (_e: unknown, planId: string, teamId?: string) => agent.getPlan(planId, teamId),
  ...agentTriggerChannels,
  'agent:getAutoModeBypass': (_e: unknown, sessionId: string) => agent.getAutoModeBypass(sessionId),
  'agent:setAutoModeBypass': (_e: unknown, sessionId: string, bypass: boolean) =>
    agent.setAutoModeBypass(sessionId, bypass),
} as const

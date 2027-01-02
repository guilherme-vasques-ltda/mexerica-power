// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
export { conversationStoppedSince, markConversationStopped } from './db/conversation-stop'
export { getAdminConversations, getAdminConversationStats } from './db/admin'
export { getAdminConversationWithMessages, getAdminFeedback } from './db/admin-feedback'
export {
  getConversation,
  getConversationBySessionId,
  getConversationMemoryProvider,
  getConversationMessages,
  getConversationWithMessages,
  getLatestAssistantMessage,
  getReadableConversation,
  setConversationPreviewContext,
  setMessageFeedback,
  stampConversationMemoryProvider,
  updateConversationCredentialAccess,
  upsertConversationShell,
} from './db/conversations'
export {
  acquireConversationHandoffAdoption,
  clearConversationHandedOffTurn,
  confirmConversationHandoffAdoption,
  releaseConversationHandoffAdoption,
} from '@/mexerica/handoff-turn-fence'
export {
  releasableConversations,
  clearConversationPreviewLocalTools,
  clearConversationPreviewTurn,
  consumeConversationRetracted,
  consumeConversationWorkLost,
  forgetConversationPreviewSession,
  getConversationPreviewAttachment,
  isConversationArchived,
  isTurnRevoked,
  markConversationRetracted,
  markConversationWorkLost,
  openConversationPromptSuggestion,
  setConversationPreviewAttachment,
  setConversationPromptSuggestion,
  stampConversationAgentRuntime,
  stampConversationRuntimeInstance,
  setConversationInstructionsDigest,
} from './db/conversations-runtime'
export { restartOnSavedPick } from './db/restart-on-saved-pick'
export { listAgentEvents, recordAgentEvent, setupAgentIndexes } from './db/events'
export {
  getCompactionSummary,
  updateConversationTitle,
  renameConversation,
  setConversationAvatar,
  setConversationParent,
  updateBotSelf,
  botChange,
  claimBotAvatar,
} from './db/maintenance'
export { resolveInputRequest, resolvePlanInputRequests } from './db/pending-decision'
export {
  bumpConversationActivity,
  conversationReadState,
  countUnreadConversations,
  markConversationRead,
} from './db/read-state'
export { resourceLinks, storeResource } from './db/resource-links'
export { agentConversations, agentMessages } from './db/shared'
export {
  appendAutonomousConversationTurn,
  appendConversationMessages,
} from './db/transcript-autonomous'
export {
  hasBeenAnswered,
  getConversationTranscriptForAgent,
  liveTurnTranscriptLine,
} from './db/transcript-read'
export { recordMessageEditedInFork } from './db/message-edit'
export {
  retractTrailingUserMessage,
  unstoreFailedReply,
  unstoreRequeuedMessages,
} from './db/transcript-retract'
export {
  appendTranscriptMessages,
  getConversationMessagesHead,
  syncConversationTranscript,
} from './db/transcript'
export { getConversations } from './db/conversations-list'
export { restoreArchivedConversation, setConversationArchived } from './db/archive'
export { archiveConversationAs, setMemberArchived } from './db/member-archive'
export { setConversationWatched } from './db/watch'

export type {
  AgentClientMeta,
  AgentConversation,
  AgentCredentialAccess,
  AgentMessage,
  AgentMessageReaction,
  BackgroundWorkLoss,
} from './db/shared'
export type { ConversationsArchivedFilter, ConversationsSort } from './db/conversations-list'
export { setConversationCredentialFields } from './db/credential-fields'
export { credentialHeirs, credentialSource, credentialSourceOf } from './db/credential-source'

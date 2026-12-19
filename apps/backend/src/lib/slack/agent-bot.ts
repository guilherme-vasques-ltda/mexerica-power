// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
export {
  SLACK_THREAD_WINDOW,
  slackAgentThreads,
  slackAssistantThreadContexts,
  slackChannelMappings,
  slackProcessedEvents,
  slackReplyFeedback,
  slackUserMappings,
} from '@/lib/slack/agent-bot/collections'
export {
  claimSlackEvent,
  getSlackAssistantThreadContext,
  markSlackEvent,
  refreshSlackEventClaim,
  setSlackAssistantThreadContext,
  upsertSlackReplyFeedback,
} from '@/lib/slack/agent-bot/events'
export { setupSlackAgentIndexes } from '@/lib/slack/agent-bot/indexes'
export {
  claimSlackUserMapping,
  deleteSlackChannelMapping,
  deleteSlackUserMapping,
  getAnySlackChannelMapping,
  getCrossWorkspaceChannelMapping,
  getSlackChannelMapping,
  getSlackChannelMappingByExternalChat,
  setSlackChannelExternalChat,
  getAnySlackUserMapping,
  getSlackUserMapping,
  getSlackUserMappingForNuphosUser,
  listSlackChannelMappings,
  upsertSlackChannelMapping,
  upsertSlackUserMapping,
} from '@/lib/slack/agent-bot/mappings'
export {
  insertAutoSlackUserMapping,
  isConfirmedSlackUserMapping,
  slackMappingPairKey,
} from '@/mexerica/slack-user-mapping-auto'
export { bindSlackAgentThread } from '@/lib/slack/agent-bot/thread-binding'
export {
  appendSlackThreadMessage,
  getOrCreateSlackAgentThread,
  getSlackAgentThread,
  getSlackAgentThreadBySessionId,
  getSlackAgentThreadsBySessionIds,
} from '@/lib/slack/agent-bot/threads'

export type {
  SlackAgentThread,
  SlackAgentThreadSummary,
  SlackAssistantThreadContext,
  SlackChannelMapping,
  SlackProcessedEvent,
  SlackReplyFeedback,
  SlackThreadMessageRecord,
  SlackUserMapping,
} from '@/lib/slack/agent-bot/collections'

// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
import './agent/routes-chat'
import '@/mexerica/device-apps/human-turn-gate'
import './agent/routes-chat-post'
import './agent/routes-memories'
import './agent/routes-memories-control'
import './agent/routes-memories-insights'
import './agent/routes-memories-item'
import './agent/routes-personal-message-memory'
import './agent/routes-conversations'
import './agent/routes-session-resources'
import './agent/routes-suggestions'
import './agent/routes-conversations-mutations'
import './agent/routes-conversation-title'
import './agent/routes-plan-first'
import '@/mexerica/reactions/gate'
import './agent/routes-message-reactions'
import './agent/routes-conversation-move'
import './agent/routes-history'
import './agent/routes-conversations-avatar'
import './agent/routes-bot-guest-chats'
import './agent/routes-conversations-slack-pickup'
import './agent/routes-conversations-read'
import './agent/routes-conversations-watch'
import './agent/routes-conversation-queue'
import './agent/routes-conversation-decisions'
import './agent/routes-tool-approvals'
import './agent/routes-conversation-browser'
import './agent/routes-plans'
import './agent/routes-auto-mode'
import './agent/routes-devices'
import './agent/routes-device-runtime'
import './agent/routes-desktop-restart'
import './agent/routes-group-photo'

import { resolveMcpExtrasScope } from './agent/mcp-extras-scope'
import { agent } from './agent/router'
import { createBotChatPlanRoutes } from './agent/routes-bot-chat-plan'
import { createBotTopicRoutes } from './agent/routes-bot-topics'
import { channelRoutes } from './agent/routes-channels'
import { conversationParticipantsRoutes } from './agent/routes-conversation-participants'
import { createDeviceAccessAuditRoutes } from './agent/routes-devices-access-audit'
import { createDeviceShareRoutes } from './agent/routes-devices-share'
import { scheduledGroupQuestions } from './agent/scheduled-group-questions'

import { readTeamIdCandidate, resolveVerifiedTeamId } from './agent/team-scope'
import { createNotebookRoutes, createMethodRoutes } from '@/lib/agent/memory-slots/routes'
import { createAnswerSuggestionRoutes } from '@/mexerica/berga/answer-suggestion-routes'
import { isAgentCaller } from '@/mexerica/berga/guard'
import { createBotStorageRoutes } from '@/mexerica/bot-storage/routes'
import { createComputerWaitRoutes } from '@/mexerica/computer-wait/routes'
import { createDeviceAppsRoutes } from '@/mexerica/device-apps/routes'
import { createGmailReviewRoutes } from '@/mexerica/gmail-review-routes'
import { createMarkUnreadRoutes } from '@/mexerica/mark-unread/routes'
import { createMcpExtrasRoutes, liveMcpExtrasDeps } from '@/mexerica/mcp-extras/routes'
import { createMessageQueueRoutes } from '@/mexerica/message-queue-routes'
import { createReactionRoutes } from '@/mexerica/reactions/routes'
import { createChatUiRoutes } from '@/mexerica/chat-ui/ui-catalog-capabilities'
import { createConversationLifecycleRoutes } from '@/mexerica/conversation-lifecycle/routes'
import { createNextPromptRoutes } from '@/mexerica/next-prompt/routes'
import { createManualCompactionRoutes } from '@/mexerica/manual-compaction/routes'
import { createRewindRoutes } from '@/mexerica/rewind/routes'
import { createSessionRecentsRoutes } from '@/mexerica/session-recents/routes'
import { createSharedProjectRoutes } from '@/mexerica/shared-projects/routes'
import { createAutomationDraftRoutes } from '@/mexerica/automation-draft/routes'
import { createBotInterviewRoutes } from '@/mexerica/bot-interview/routes'
import { createInstructionCompareRoutes } from '@/mexerica/instruction-compare/routes'
import { createInstructionVersionRoutes } from '@/mexerica/instruction-versions/routes'
import { createPagesRoutes } from '@/mexerica/pages/routes'
import { createModerationRoutes } from '@/mexerica/moderation/routes'
import { createSupportChatRoutes } from '@/mexerica/support-chat/routes'
import { createSupportTicketRoutes } from '@/mexerica/support-tickets/routes'
import { createBotPackageRoutes } from '@/mexerica/bot-packages/routes'
import { createBotPackRoutes } from '@/mexerica/bot-packs/routes'
import { createTranscriptionRoutes } from '@/mexerica/transcription/routes'
import { fromSignedInApp } from '@/mexerica/owner-typed'
import { turnPauseActive } from '@/mexerica/turn-pause/active'
import { livePauseActions } from '@/mexerica/turn-pause/live'
import { createTurnPauseRoutes } from '@/mexerica/turn-pause/routes'

import { stopConversationTurn } from './agent/run-cancel'
import { publicSearchRoutes } from './agent/routes-public-search'
import { sessionConfigRoutes } from './agent/routes-session-config'
import { createWorkPlanRoutes } from './agent/routes-work-plan'

import type { AuthVariables } from '@/middleware/auth'
import type { Context } from 'hono'

agent.route('/', conversationParticipantsRoutes)
agent.route('/', createBotTopicRoutes())
agent.route('/', sessionConfigRoutes)
agent.route('/', createDeviceShareRoutes())
agent.route('/', createDeviceAccessAuditRoutes())
agent.route('/', channelRoutes)
agent.route('/', scheduledGroupQuestions)
agent.route('/', createBotChatPlanRoutes())
agent.route('/', createWorkPlanRoutes())
agent.route('/', publicSearchRoutes)
agent.route('/', createMessageQueueRoutes())
agent.route('/', createComputerWaitRoutes())
agent.route(
  '/',
  createTurnPauseRoutes({
    enabled: turnPauseActive,
    actions: livePauseActions(stopConversationTurn),
    identify: async (c: Context<{ Variables: AuthVariables }>) => ({
      userId: c.get('userId'),
      teamId: await resolveVerifiedTeamId(c, readTeamIdCandidate(c)),
      human: fromSignedInApp(c) && !c.get('previewTurnKey'),
    }),
  }),
)
agent.route('/', createBotStorageRoutes())
agent.route('/', createPagesRoutes())
agent.route('/', createDeviceAppsRoutes())
agent.route('/', createNotebookRoutes())
agent.route('/', createMethodRoutes())
agent.route('/', createSharedProjectRoutes())
agent.route('/', createReactionRoutes())
agent.route('/', createChatUiRoutes())
agent.route(
  '/',
  createNextPromptRoutes<{ Variables: AuthVariables }>((c) =>
    resolveVerifiedTeamId(c, readTeamIdCandidate(c)),
  ),
)
agent.route(
  '/',
  createConversationLifecycleRoutes((c, teamId) =>
    resolveVerifiedTeamId(c, readTeamIdCandidate(c, teamId)),
  ),
)
agent.route(
  '/',
  createAnswerSuggestionRoutes((c) => resolveVerifiedTeamId(c, readTeamIdCandidate(c))),
)
agent.route(
  '/',
  createRewindRoutes<{ Variables: AuthVariables }>({
    resolveTeam: (c, teamId) => resolveVerifiedTeamId(c, readTeamIdCandidate(c, teamId)),
    isAgent: isAgentCaller,
  }),
)
agent.route(
  '/',
  createManualCompactionRoutes<{ Variables: AuthVariables }>({
    resolveTeam: (c) => resolveVerifiedTeamId(c, readTeamIdCandidate(c)),
    isAgent: isAgentCaller,
  }),
)
agent.route(
  '/',
  createMarkUnreadRoutes<{ Variables: AuthVariables }>((c, teamId) =>
    resolveVerifiedTeamId(c, readTeamIdCandidate(c, teamId)),
  ),
)
agent.route('/', createSessionRecentsRoutes())
agent.route('/', createTranscriptionRoutes())
agent.route('/', createBotPackRoutes())
agent.route('/', createBotPackageRoutes())
agent.route('/', createGmailReviewRoutes())
agent.route('/', createSupportTicketRoutes())
agent.route(
  '/',
  createModerationRoutes((c) => resolveVerifiedTeamId(c, readTeamIdCandidate(c))),
)
agent.route(
  '/',
  createBotInterviewRoutes({
    teamOf: (c, bodyTeamId) => resolveVerifiedTeamId(c, readTeamIdCandidate(c, bodyTeamId)),
  }),
)
agent.route(
  '/',
  createInstructionCompareRoutes({
    teamOf: (c, bodyTeamId) => resolveVerifiedTeamId(c, readTeamIdCandidate(c, bodyTeamId)),
  }),
)
agent.route(
  '/',
  createInstructionVersionRoutes((c, bodyTeamId) =>
    resolveVerifiedTeamId(c, readTeamIdCandidate(c, bodyTeamId)),
  ),
)
agent.route(
  '/',
  createAutomationDraftRoutes((c, bodyTeamId) =>
    resolveVerifiedTeamId(c, readTeamIdCandidate(c, bodyTeamId)),
  ),
)
agent.route('/', createSupportChatRoutes())
agent.route('/', createMcpExtrasRoutes(liveMcpExtrasDeps(resolveMcpExtrasScope)))

export { chatSurfaceMessage } from './agent/chat-surface'
export { launchQueuedChatTurn } from './agent/session-queue-turn'
export { stopConversationTurn } from './agent/run-cancel'
export { resolveTriggerCredentialAccess } from './agent/credential-access'
export { renderAgentCredentialPrompt } from './agent/credential-prompt'
export { resolveAgentCredentialAccess } from './agent/credential-resolve'
export { renderPermissionWallPrompt } from './agent/permission-wall'
export { agent } from './agent/router'
export { drainInFlightAgentRuns } from './agent/run-frames'
export { startAgentRunStallSweeper } from './agent/run-stall'
export {
  admitChannelTurn,
  claimAgentRunForSession,
  claimAgentRunOrEnqueue,
  hasActiveAgentRunForSession,
} from './agent/run-registry'
export { resolveVerifiedTeamId } from './agent/team-scope'
export { runAgentForTrigger } from './agent/trigger-run'

export type { AgentRunOutcome } from './agent/run-pump-helpers'
export type { ClaimOrEnqueueResult } from './agent/run-registry'
export type { AgentRunFrameSink, TriggerRunParams } from './agent/trigger-run'

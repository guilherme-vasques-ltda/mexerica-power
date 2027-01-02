// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
import { openInputRequests } from '@/lib/agent/db/pending-decision'
import { withCostUsd } from '@/lib/agent/model-pricing'
import { waitingNotes } from '@/lib/agent/waiting-answers'
import { canAttachAnswers, privateAnswerConversation } from '@/mexerica/decision-answer-files/scope'
import { closedOptionDetails } from '@/mexerica/option-images/closed'
import { withoutOptionImages } from '@/mexerica/option-images/shown'
import { publicExplanation } from '@/mexerica/question-explain/record'
import { serializeSessionCheckpoint } from '@/mexerica/session-checkpoint'
import { workExecutionOf } from '@/mexerica/work-executor/view'
import { shownStatus } from '@/mexerica/decision-cards/shown-cut'

import type { ClosedInputRequest } from '@/lib/agent/db/closed-input-requests'
import type { ConversationInputRequests } from '@/lib/agent/db/pending-decision'
import type { AgentConversation, ConversationPreviewContext } from '@/lib/agent/db/shared'
import type { AgentTokenUsageSummary } from '@/lib/agent/token-usage'
import type { ApprovalCard } from '@/mexerica/decision-cards/store'

export function serializeConversationDoc(
  conversation: Record<string, unknown>,
  answering?: ReadonlySet<string>,
  viewerId?: string,
) {
  const {
    _id,
    runtimeOperation: _runtimeOperation,
    runtimeMigration: _runtimeMigration,
    mexericaTaskPlan: _mexericaTaskPlan,
    mexericaChromeAsks: _mexericaChromeAsks,
    mexericaBotPass: _mexericaBotPass,
    mexericaQuestionRefusals: _mexericaQuestionRefusals,
    mexericaChromeStops: _mexericaChromeStops,
    mexericaChromeReadAt: _mexericaChromeReadAt,
    mexericaSavedAnswers: _mexericaSavedAnswers,
    mexericaOthersAnswerAt: _mexericaOthersAnswerAt,
    mexericaUsedAnswers: _mexericaUsedAnswers,
    mexericaGoogleReadAt: _mexericaGoogleReadAt,
    mexericaOpensPages: _mexericaOpensPages,
    // Sent to a signed-in person as `role` (mexerica/channels/role.ts).
    mexericaBotRole: _mexericaBotRole,
    // Sent to the owner as `rewinds` (mexerica/rewind/view.ts).
    mexericaRewinds: _mexericaRewinds,
    mexericaRewoundAt: _mexericaRewoundAt,
    mexericaIndexFloor: _mexericaIndexFloor,
    // Sent per viewer with the read state (mexerica/mark-unread/mark.ts).
    mexericaUnreadMark: _mexericaUnreadMark,
    mexericaMemberUnreadMarks: _mexericaMemberUnreadMarks,
    // Sent as the failed runtime state (forgotten-failure.ts).
    forgottenFailure: _forgottenFailure,
    previousRuntimeUrls: _previousRuntimeUrls,
    mexericaPreviousEngine: _mexericaPreviousEngine,
    mexericaPiMove: _mexericaPiMove,
    // Raw ids; the detail route sends them rendered (conversation-timeline.ts).
    timelineEvents: _timelineEvents,
    // Sent per viewer as `watching` (conversation-view.ts).
    watcherIds: _watcherIds,
    memberArchivedAt: _memberArchivedAt,
    memberSettledAt: _memberSettledAt,
    memberSnoozedUntil: _memberSnoozedUntil,
    memberSnoozeWoke: _memberSnoozeWoke,
    taskCompletion: _taskCompletion,
    taskCompletionNever: _taskCompletionNever,
    taskCompletionAttention: _taskCompletionAttention,
    taskCompletionPendingMerges: _taskCompletionPendingMerges,
    taskCompletionUncertainMerges: _taskCompletionUncertainMerges,
    groupPhoto: _groupPhoto,
    jobStopPoints: _jobStopPoints,
    queueDelivery: _queueDelivery,
    mexericaWorkRequest,
    mexericaLastTurn,
    mexericaHandedTurn: _handedTurn,
    mexericaLineDropped: _lineDropped,
    mexericaTaskYeses: _taskYeses,
    // Send only open requests. Legacy pendingDecision is no longer read or sent.
    pendingDecision: _pendingDecision,
    inputRequests: _inputRequests,
    closedInputRequests,
    approvalCards, // The viewer serializer publishes only public card fields.
    composerCardReceipts: _composerCardReceipts,
    pluginReadAt: _pluginReadAt,
    externalBotDirectLink,
    externalBotBridgeFence: _externalBotBridgeFence,
    // Sent as the line each answered card shows, never the answer it holds.
    waitingAnswers,
    checkpoint,
    ...rest
  } = conversation
  const serializedCheckpoint = serializeSessionCheckpoint(checkpoint)

  if (serializedCheckpoint) rest.checkpoint = serializedCheckpoint

  const workExecution = workExecutionOf(mexericaWorkRequest, mexericaLastTurn)

  if (workExecution) rest.workExecution = workExecution

  // A turn that ends after nobody approved its step did not do it: the lists must not say Done.
  if (
    (approvalCards as ApprovalCard[] | undefined)?.some((card) => shownStatus(card) === 'timed_out')
  )
    rest.expiredApproval = true

  // Mexerica (MEP-1782): the points a running turn is under are the owner's automation text.
  if (rest.claudeCodePreviewContext) {
    const { runStopPoints: _points, ...context } =
      rest.claudeCodePreviewContext as ConversationPreviewContext

    rest.claudeCodePreviewContext = context
  }
  if (externalBotDirectLink) rest.externalBotDirect = true
  const requests = openInputRequests(conversation as ConversationInputRequests)

  rest.openAnswerRequestIds = requests
    .filter((request) => request.category === 'preference')
    .map((request) => request.id)
  const open = requests
    .filter((request) => !answering?.has(request.id))
    .map(
      ({
        slackMessages: _slackMessages,
        slackPublishPending: _slackPublishPending,
        runStopPoints: _runStopPoints,
        explain: _explain,
        revision,
        ...publicRequest
        // Mexerica (MEP-1782): always sent, so an app knows this server takes it back with an answer.
      }) => ({ ...publicRequest, revision: revision ?? 0 }),
    )

  // Mexerica (MEP-1740): its presence tells an app this server can explain the question.
  for (const request of open) {
    const stored = (conversation as ConversationInputRequests).inputRequests?.find(
      ({ id }) => id === request.id,
    )
    const explain = stored && publicExplanation(stored, conversation.botTopicOf)

    if (explain) Object.assign(request, { explain })
    if (
      viewerId &&
      stored &&
      canAttachAnswers(stored) &&
      privateAnswerConversation(conversation as AgentConversation, viewerId)
    ) {
      Object.assign(request, { answerFiles: true })
    }
  }

  // A picture is the owner's to read, so no one else is handed its reference; nor the names of
  // the Vault keys a card asks for.
  if (open.length > 0)
    rest.inputRequests =
      viewerId === conversation.userId
        ? open
        : withoutOptionImages(open.map(({ cloudKeys: _cloudKeys, ...request }) => request))
  const pictured =
    viewerId === conversation.userId
      ? closedOptionDetails(closedInputRequests as ClosedInputRequest[] | undefined)
      : []

  if (pictured.length > 0) rest.closedOptionDetails = pictured
  const answeredInChat = (closedInputRequests as ClosedInputRequest[] | undefined)
    ?.filter((request) => request.outcome === 'answered_in_chat')
    .map(({ id: requestId, messageId }) => ({ requestId, messageId }))

  if (answeredInChat?.length) rest.answeredInChat = answeredInChat
  const waiting = waitingNotes(waitingAnswers, conversation.runtimeLabel)

  if (waiting.length > 0) rest.waitingAnswers = waiting

  if (rest.tokenUsage && typeof rest.tokenUsage === 'object') {
    rest.tokenUsage = withCostUsd(rest.tokenUsage as AgentTokenUsageSummary)
  }

  return rest
}

import { getConversationBySessionId } from '@/lib/agent/db'
import { answerWithSameScreen } from '@/lib/agent/decision-same-screen'
import { createMessageMetadata } from '@/lib/agent/message-attribution'
import { AppError } from '@/lib/errors'
import { logError, logEvent } from '@/lib/observability'
import { createInteractionRepliers } from '@/routes/slack/interaction-replies'

import {
  DECISION_REPLIER_EVENTS,
  authorizeDecisionClick,
  failDecisionClick,
} from './slack-decision-auth'
import {
  OWNER_ONLY_DECISION_CATEGORIES,
  buildResolvedCopy,
  buildSlackAnsweredCopy,
  canAnswerInlineInSlack,
  isSensitiveSecretRequest,
  matchesRecordedSlackMessage,
  refreshSingleSlackDecisionCard,
  updateVerifiedSlackDecisionMessages,
} from './slack-decision-cards'

import type { AuthorizedDecisionClick, DecisionChoiceInteractionArgs } from './slack-decision-auth'
import type { AgentConversation } from '@/lib/agent/db'
import type { InputRequest } from '@/lib/agent/db/pending-decision'
import type { InteractionRepliers } from '@/routes/slack/interaction-replies'

export type { DecisionChoiceInteractionArgs } from './slack-decision-auth'

const clickedRefOf = (auth: AuthorizedDecisionClick) => ({
  workspaceId: auth.thread.slackWorkspaceId,
  channel: auth.channelId,
  ts: auth.messageTs,
  threadTs: auth.threadTs,
  teamId: auth.thread.teamId,
})

const baseDecisionUpdateArgs = (auth: AuthorizedDecisionClick, repliers: InteractionRepliers) => ({
  botToken: auth.botToken,
  botNuphosTeamId: auth.botNuphosTeamId,
  slackWorkspaceId: auth.thread.slackWorkspaceId,
  teamId: auth.thread.teamId,
  sessionId: auth.sessionId,
  ownerUserId: auth.conversation.userId,
  clickedTarget: { channel: auth.channelId, ts: auth.messageTs },
  repliers,
  requestId: auth.requestId,
})

async function refreshStaleCard(
  auth: AuthorizedDecisionClick,
  request: InputRequest,
  repliers: InteractionRepliers,
): Promise<null> {
  const clicked = clickedRefOf(auth)
  const meta = { session_id: auth.sessionId, request_id: auth.requestId }

  if (matchesRecordedSlackMessage(request.slackMessages, clicked)) {
    await refreshSingleSlackDecisionCard({
      sessionId: auth.sessionId,
      ownerUserId: auth.conversation.userId,
      requestId: auth.requestId,
      teamId: auth.thread.teamId,
      ref: clicked,
    }).catch((error: unknown) => {
      logError('slack.decision.refresh_stale_error', error, { session_id: auth.sessionId })
    })
  }

  return failDecisionClick(
    repliers,
    'stale_revision',
    'This decision was updated after that card was posted. The card has been refreshed — please choose again.',
    meta,
  )
}

async function handleClosedOutcome(
  auth: AuthorizedDecisionClick,
  conversation: AgentConversation | null,
  repliers: InteractionRepliers,
): Promise<null> {
  const closed = conversation?.closedInputRequests?.find((entry) => entry.id === auth.requestId)

  if (!closed) {
    return failDecisionClick(repliers, 'already_closed', 'This question is no longer open.', {
      session_id: auth.sessionId,
      request_id: auth.requestId,
    })
  }
  const copy = buildResolvedCopy({
    resolution: closed.resolution,
    outcome: closed.outcome,
    question: closed.question,
  })

  if (matchesRecordedSlackMessage(closed.slackMessages, clickedRefOf(auth))) {
    await updateVerifiedSlackDecisionMessages({
      ...baseDecisionUpdateArgs(auth, repliers),
      recordedRefs: closed.slackMessages ?? [],
      ...copy,
      fallbackResolution: closed.resolution,
    })
  }

  return failDecisionClick(repliers, 'already_closed', copy.ephemeralText, {
    session_id: auth.sessionId,
    request_id: auth.requestId,
  })
}

async function rejectExpiredRequest(
  auth: AuthorizedDecisionClick,
  request: InputRequest,
  repliers: InteractionRepliers,
): Promise<null> {
  const sensitive = isSensitiveSecretRequest(request)
  const fallbackResolution = {
    source: 'mexerica' as const,
    kind: 'expired' as const,
    ...(sensitive ? { sensitive } : {}),
  }

  await updateVerifiedSlackDecisionMessages({
    ...baseDecisionUpdateArgs(auth, repliers),
    recordedRefs: request.slackMessages ?? [],
    question: sensitive ? undefined : request.question,
    sensitive,
    statusText: 'Expired in Mexerica',
    fallbackText: 'Expired in Mexerica',
    fallbackResolution,
  })

  return failDecisionClick(repliers, 'request_expired', 'This question has expired.', {
    session_id: auth.sessionId,
    request_id: auth.requestId,
  })
}

async function resolveOpenChoice(
  auth: AuthorizedDecisionClick,
  repliers: InteractionRepliers,
): Promise<{ request: InputRequest; chosenOption: string } | null> {
  const { conversation, isOwner, sessionId, requestId } = auth
  const fail = (reason: string, text: string, extra?: Record<string, unknown>) =>
    failDecisionClick(repliers, reason, text, {
      session_id: sessionId,
      request_id: requestId,
      ...extra,
    })

  if (conversation.archivedAt)
    return fail('conversation_archived', 'This conversation is archived.')
  const request = conversation.inputRequests?.find((entry) => entry.id === requestId)

  if (!request) return handleClosedOutcome(auth, conversation, repliers)
  if (!matchesRecordedSlackMessage(request.slackMessages, clickedRefOf(auth)))
    return fail(
      'unrecognized_card_message',
      'This decision button is not linked to an active card.',
    )
  if (OWNER_ONLY_DECISION_CATEGORIES.has(request.category) && !isOwner)
    return fail('owner_only_decision', 'Only the conversation owner can answer this decision.', {
      category: request.category,
    })
  if (request.expiresAt && new Date(request.expiresAt).getTime() <= Date.now()) {
    return rejectExpiredRequest(auth, request, repliers)
  }
  if ((request.revision ?? 0) !== auth.revision) return refreshStaleCard(auth, request, repliers)
  if (!canAnswerInlineInSlack(request, sessionId))
    return fail('not_inline_answerable', 'This decision must be answered in the Mexerica app.')
  const chosenOption = request.options?.[auth.optionIndex]

  if (!chosenOption)
    return fail('invalid_option', 'That option is no longer valid for this decision.', {
      option_index: auth.optionIndex,
    })

  return { request, chosenOption }
}

async function handleAnswerConflict(
  auth: AuthorizedDecisionClick,
  repliers: InteractionRepliers,
): Promise<void> {
  const fresh = await getConversationBySessionId(auth.sessionId).catch(() => null)

  if (fresh?.archivedAt) {
    await failDecisionClick(repliers, 'conversation_archived', 'This conversation is archived.', {
      session_id: auth.sessionId,
      request_id: auth.requestId,
    })

    return
  }
  const freshOpen = fresh?.inputRequests?.find((entry) => entry.id === auth.requestId)

  if (freshOpen && (freshOpen.revision ?? 0) !== auth.revision) {
    await refreshStaleCard(auth, freshOpen, repliers)
  } else {
    await handleClosedOutcome(auth, fresh, repliers)
  }
}

export async function handleDecisionChoiceInteraction(
  args: DecisionChoiceInteractionArgs,
): Promise<void> {
  const repliers = createInteractionRepliers({
    slackWorkspaceId: args.slackWorkspaceId,
    slackUserId: args.slackUserId,
    responseUrl: args.responseUrl,
    channelId: args.channelId,
    threadTs: args.threadTs,
    events: DECISION_REPLIER_EVENTS,
  })
  const auth = await authorizeDecisionClick(args, repliers)

  if (!auth) return
  const resolved = await resolveOpenChoice(auth, repliers)

  if (!resolved) return
  const { request, chosenOption } = resolved

  try {
    const { sender } = await createMessageMetadata(auth.nuphosUserId, 'slack')

    await answerWithSameScreen({
      conversation: auth.conversation,
      requestId: auth.requestId,
      answer: { choices: [chosenOption] },
      actor: {
        id: auth.nuphosUserId,
        displayName: sender.displayName,
        avatarURL: sender.avatarURL,
      },
      teamId: auth.conversation.teamId,
      expectedRevision: auth.revision,
      requireUnarchived: true,
      skipSlackReconcile: true,
      resolution: {
        source: 'slack',
        kind: 'answered',
        slackUserId: args.slackUserId,
        chosenOption,
      },
    })
  } catch (error) {
    if (error instanceof AppError && error.code === 'decision_already_answered') {
      await handleAnswerConflict(auth, repliers)

      return
    }
    logError('slack.decision.answer_failed', error, {
      session_id: auth.sessionId,
      request_id: auth.requestId,
      slack_workspace_id: args.slackWorkspaceId,
      slack_user_id: args.slackUserId,
    })
    await failDecisionClick(
      repliers,
      'answer_failed',
      'Could not record your answer right now. Please try again or answer in Mexerica.',
      { session_id: auth.sessionId, request_id: auth.requestId },
    )

    return
  }

  logEvent('info', 'slack.decision.answered', {
    session_id: auth.sessionId,
    request_id: auth.requestId,
    team_id: auth.thread.teamId,
    slack_workspace_id: args.slackWorkspaceId,
    slack_user_id: args.slackUserId,
    nuphos_user_id: auth.nuphosUserId,
    option_index: auth.optionIndex,
  })
  const copy = buildSlackAnsweredCopy(args.slackUserId, chosenOption)

  await updateVerifiedSlackDecisionMessages({
    ...baseDecisionUpdateArgs(auth, repliers),
    slackWorkspaceId: args.slackWorkspaceId,
    recordedRefs: request.slackMessages ?? [],
    question: request.question,
    ...copy,
    fallbackResolution: {
      source: 'slack',
      kind: 'answered',
      slackUserId: args.slackUserId,
      chosenOption,
    },
  })
}

import { getConversationBySessionId } from '@/lib/agent/db'
import { answerWithSameScreen } from '@/lib/agent/decision-same-screen'
import { canReplyIn } from '@/lib/agent/devices/conversation-computer'
import { createMessageMetadata } from '@/lib/agent/message-attribution'
import { AppError } from '@/lib/errors'
import { getTeamMembership } from '@/lib/identity'
import { logError, logEvent } from '@/lib/observability'
import { getSlackAgentThreadBySessionId } from '@/lib/slack/agent-bot'
import { resolveSlackBotForWorkspace } from '@/lib/slack/installations'
import { escapeSlackMrkdwn } from '@/lib/slack/mrkdwn'
import { resolveSlackUserMapping } from '@/routes/slack/identity'
import { createInteractionRepliers } from '@/routes/slack/interaction-replies'
import { truncatePlain } from '@/routes/slack/shared'

import {
  OWNER_ONLY_DECISION_CATEGORIES,
  canAnswerInlineInSlack,
  parseDecisionChoiceValue,
  updateSlackDecisionMessages,
} from './slack-decision-cards'

import type { AgentConversation } from '@/lib/agent/db'
import type { InputRequest, SlackDecisionMessageRef } from '@/lib/agent/db/pending-decision'
import type { SlackAgentThread } from '@/lib/slack/agent-bot'
import type { InteractionRepliers } from '@/routes/slack/interaction-replies'

export type DecisionChoiceInteractionArgs = {
  slackWorkspaceId: string
  slackUserId: string
  value: string
  responseUrl?: string
  channelId?: string
  messageTs?: string
  threadTs?: string
}

type AuthorizedClick = {
  botToken: string
  thread: SlackAgentThread
  conversation: AgentConversation & { teamId: string }
  nuphosUserId: string
  isOwner: boolean
  sessionId: string
  requestId: string
  optionIndex: number
}

type CardUpdate = {
  question?: string
  recordedRefs?: SlackDecisionMessageRef[]
  statusText: string
  fallbackText?: string
}

type CardUpdater = (opts: CardUpdate) => Promise<void>

async function fail(
  repliers: InteractionRepliers,
  reason: string,
  text: string,
  extra?: Record<string, unknown>,
): Promise<null> {
  await repliers.reject(reason, text, extra)

  return null
}

async function authorizeClick(
  args: DecisionChoiceInteractionArgs,
  repliers: InteractionRepliers,
): Promise<AuthorizedClick | null> {
  const parsed = parseDecisionChoiceValue(args.value)

  if (!parsed) return fail(repliers, 'malformed_value', 'This decision button is malformed.')
  const { sessionId, requestId, optionIndex } = parsed
  const botContext = await resolveSlackBotForWorkspace(args.slackWorkspaceId)

  if (!botContext)
    return fail(repliers, 'workspace_not_installed', 'Mexerica is not fully installed here.')
  repliers.setBotToken(botContext.botToken)
  const thread = await getSlackAgentThreadBySessionId(sessionId)

  if (
    thread?.slackWorkspaceId !== args.slackWorkspaceId ||
    (args.channelId && thread.slackChannelId !== args.channelId)
  )
    return fail(
      repliers,
      'thread_unresolved',
      'This decision no longer belongs to this Slack thread.',
    )
  const { mapping } = await resolveSlackUserMapping(
    args.slackWorkspaceId,
    thread.teamId,
    args.slackUserId,
    botContext.botToken,
  )

  if (!mapping)
    return fail(
      repliers,
      'user_not_linked',
      'Link your Slack account to Mexerica before answering decisions here.',
    )
  if (!(await getTeamMembership(mapping.nuphosUserId, thread.teamId)))
    return fail(repliers, 'not_team_member', 'You are no longer a member of this Mexerica team.')
  const conversation = await getConversationBySessionId(sessionId)

  if (conversation?.teamId !== thread.teamId)
    return fail(repliers, 'conversation_not_found', 'This conversation could not be found.')
  const isOwner = conversation.userId === mapping.nuphosUserId

  if (!isOwner && !(await canReplyIn(conversation, mapping.nuphosUserId)))
    return fail(
      repliers,
      'unauthorized',
      'You do not have permission to answer decisions in this conversation.',
      { session_id: sessionId, request_id: requestId },
    )

  return {
    botToken: botContext.botToken,
    thread,
    conversation: { ...conversation, teamId: thread.teamId },
    nuphosUserId: mapping.nuphosUserId,
    isOwner,
    sessionId,
    requestId,
    optionIndex,
  }
}

async function rejectClosed(
  auth: AuthorizedClick,
  repliers: InteractionRepliers,
  updateCard: CardUpdater,
): Promise<null> {
  const closed = auth.conversation.closedInputRequests?.find((entry) => entry.id === auth.requestId)
  const withdrawn = closed?.outcome === 'withdrawn'
  const statusText = withdrawn ? 'Withdrawn in Mexerica' : '✓ Answered in Mexerica'

  await updateCard({ question: closed?.question, statusText })

  return fail(
    repliers,
    'already_closed',
    withdrawn
      ? 'This question was withdrawn or expired in Mexerica.'
      : 'This question was already answered in Mexerica.',
    { session_id: auth.sessionId, request_id: auth.requestId },
  )
}

async function resolveSelectedOption(
  auth: AuthorizedClick,
  repliers: InteractionRepliers,
  updateCard: CardUpdater,
): Promise<{ request: InputRequest; chosenOption: string } | null> {
  const { conversation, isOwner, sessionId, requestId } = auth
  const request = conversation.inputRequests?.find((entry) => entry.id === requestId)

  if (request?.status !== 'open') return rejectClosed(auth, repliers, updateCard)
  if (OWNER_ONLY_DECISION_CATEGORIES.has(request.category) && !isOwner)
    return fail(
      repliers,
      'owner_only_decision',
      'Only the conversation owner can answer this decision.',
      { session_id: sessionId, request_id: requestId, category: request.category },
    )
  if (request.expiresAt && new Date(request.expiresAt).getTime() <= Date.now()) {
    await updateCard({
      question: request.question,
      recordedRefs: request.slackMessages,
      statusText: 'Withdrawn in Mexerica',
    })

    return fail(repliers, 'request_expired', 'This question has expired.', {
      session_id: sessionId,
      request_id: requestId,
    })
  }
  if (!canAnswerInlineInSlack(request, sessionId))
    return fail(
      repliers,
      'not_inline_answerable',
      'This decision must be answered in the Mexerica app.',
      { session_id: sessionId, request_id: requestId },
    )
  const chosenOption = request.options?.[auth.optionIndex]

  if (!chosenOption)
    return fail(repliers, 'invalid_option', 'That option is no longer valid for this decision.', {
      session_id: sessionId,
      request_id: requestId,
      option_index: auth.optionIndex,
    })

  return { request, chosenOption }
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
    events: {
      noResponseUrl: 'slack.decision.no_response_url',
      responseUrlError: 'slack.decision.response_url_error',
      rejected: 'slack.decision.rejected',
      ephemeralError: 'slack.decision.ephemeral_error',
    },
  })
  const auth = await authorizeClick(args, repliers)

  if (!auth) return
  const { botToken, thread, conversation, nuphosUserId, sessionId, requestId } = auth
  const channelId = args.channelId ?? thread.slackChannelId
  const updateCard: CardUpdater = (opts) =>
    updateSlackDecisionMessages({
      botToken,
      slackWorkspaceId: args.slackWorkspaceId,
      channelId,
      messageTs: args.messageTs,
      recordedRefs: opts.recordedRefs,
      question: opts.question,
      statusText: opts.statusText,
      fallbackText: opts.fallbackText ?? opts.statusText,
      repliers,
      requestId,
    })
  const resolved = await resolveSelectedOption(auth, repliers, updateCard)

  if (!resolved) return
  const { request, chosenOption } = resolved

  try {
    const { sender } = await createMessageMetadata(nuphosUserId, 'slack')

    await answerWithSameScreen({
      conversation,
      requestId,
      answer: { choices: [chosenOption] },
      actor: { id: nuphosUserId, displayName: sender.displayName, avatarURL: sender.avatarURL },
      teamId: conversation.teamId,
      skipSlackReconcile: true,
    })
  } catch (error) {
    if (error instanceof AppError && error.code === 'decision_already_answered') {
      await updateCard({
        question: request.question,
        recordedRefs: request.slackMessages,
        statusText: '✓ Answered in Mexerica',
      })
      await repliers.reject(
        'decision_race_lost',
        'This question was already answered in Mexerica.',
        { session_id: sessionId, request_id: requestId },
      )

      return
    }
    logError('slack.decision.answer_failed', error, {
      session_id: sessionId,
      request_id: requestId,
      slack_workspace_id: args.slackWorkspaceId,
      slack_user_id: args.slackUserId,
    })
    await repliers.reject(
      'answer_failed',
      'Could not record your answer right now. Please try again or answer in Mexerica.',
      { session_id: sessionId, request_id: requestId },
    )

    return
  }

  logEvent('info', 'slack.decision.answered', {
    session_id: sessionId,
    request_id: requestId,
    team_id: thread.teamId,
    slack_workspace_id: args.slackWorkspaceId,
    slack_user_id: args.slackUserId,
    nuphos_user_id: nuphosUserId,
    option_index: auth.optionIndex,
  })
  const safeUser = escapeSlackMrkdwn(args.slackUserId)
  const safeChoice = escapeSlackMrkdwn(truncatePlain(chosenOption, 300))

  await updateCard({
    question: request.question,
    recordedRefs: request.slackMessages,
    statusText: `✓ Answered in Slack by <@${safeUser}>: ${safeChoice}`,
    fallbackText: `✓ Answered in Slack: ${truncatePlain(chosenOption, 200)}`,
  })
}

import { getConversationBySessionId } from '@/lib/agent/db'
import { canReplyIn } from '@/lib/agent/devices/conversation-computer'
import { getTeamMembership } from '@/lib/identity'
import {
  getAnySlackUserMapping,
  getSlackAgentThreadBySessionId,
  getSlackUserMapping,
  isConfirmedSlackUserMapping,
} from '@/lib/slack/agent-bot'
import { resolveSlackBotForWorkspace } from '@/lib/slack/installations'
import { resolveSlackUserMapping } from '@/routes/slack/identity'

import {
  DECISION_CHOICE_ACTION_PREFIX,
  OWNER_ONLY_DECISION_CATEGORIES,
  hasActiveSlackTeamAccess,
  isSensitiveSecretRequest,
  parseDecisionChoiceValue,
} from './slack-decision-cards'

import type { AgentConversation } from '@/lib/agent/db'
import type { SlackAgentThread } from '@/lib/slack/agent-bot'
import type { InteractionRepliers } from '@/routes/slack/interaction-replies'

export type DecisionChoiceInteractionArgs = {
  slackWorkspaceId: string
  slackUserId: string
  actionId: string
  value: string
  responseUrl?: string
  channelId?: string
  messageTs?: string
  threadTs?: string
}

export type AuthorizedDecisionClick = {
  botToken: string
  botNuphosTeamId: string
  thread: SlackAgentThread
  conversation: AgentConversation & { teamId: string }
  channelId: string
  messageTs: string
  threadTs: string
  nuphosUserId: string
  isOwner: boolean
  sessionId: string
  requestId: string
  optionIndex: number
  revision: number
}

export const DECISION_REPLIER_EVENTS = {
  noResponseUrl: 'slack.decision.no_response_url',
  responseUrlError: 'slack.decision.response_url_error',
  rejected: 'slack.decision.rejected',
  ephemeralError: 'slack.decision.ephemeral_error',
} as const

export async function failDecisionClick(
  repliers: InteractionRepliers,
  reason: string,
  text: string,
  extra?: Record<string, unknown>,
): Promise<null> {
  await repliers.reject(reason, text, extra)

  return null
}

async function resolveClickUserMapping(args: {
  slackWorkspaceId: string
  teamId: string
  slackUserId: string
  botToken: string
  conversation: AgentConversation
  requestId: string
  repliers: InteractionRepliers
}) {
  const openRequest = args.conversation.inputRequests?.find((entry) => entry.id === args.requestId)
  const isSensitive = Boolean(
    openRequest &&
    (OWNER_ONLY_DECISION_CATEGORIES.has(openRequest.category) ||
      isSensitiveSecretRequest(openRequest)),
  )
  const existing = await getSlackUserMapping(args.slackWorkspaceId, args.teamId, args.slackUserId)

  if (existing) {
    if ((existing.enabled as unknown) !== true) {
      return failDecisionClick(
        args.repliers,
        'user_mapping_disabled',
        'Your Slack account link is disabled. Re-enable it in Mexerica settings before answering decisions here.',
      )
    }
    if (
      isSensitive &&
      !isConfirmedSlackUserMapping(existing, {
        slackWorkspaceId: args.slackWorkspaceId,
        teamId: args.teamId,
        slackUserId: args.slackUserId,
        nuphosUserId: existing.nuphosUserId,
      })
    ) {
      return failDecisionClick(
        args.repliers,
        'unconfirmed_user_mapping',
        'Confirm your Slack account link in Mexerica settings before answering sensitive decisions here.',
      )
    }

    return existing
  }
  const anyExisting = await getAnySlackUserMapping(
    args.slackWorkspaceId,
    args.teamId,
    args.slackUserId,
  )

  if (anyExisting && (anyExisting.enabled as unknown) !== true) {
    return failDecisionClick(
      args.repliers,
      'user_mapping_disabled',
      'Your Slack account link is disabled. Re-enable it in Mexerica settings before answering decisions here.',
    )
  }
  if (!openRequest || isSensitive) {
    return failDecisionClick(
      args.repliers,
      'user_not_linked',
      'Link your Slack account to Mexerica before answering decisions here.',
    )
  }
  const { mapping } = await resolveSlackUserMapping(
    args.slackWorkspaceId,
    args.teamId,
    args.slackUserId,
    args.botToken,
  )

  if (!mapping || (mapping.enabled as unknown) !== true) {
    return failDecisionClick(
      args.repliers,
      'user_not_linked',
      'Link your Slack account to Mexerica before answering decisions here.',
    )
  }

  return mapping
}

async function resolveBoundContext(
  args: DecisionChoiceInteractionArgs,
  sessionId: string,
  repliers: InteractionRepliers,
) {
  if (!args.channelId || !args.messageTs)
    return failDecisionClick(
      repliers,
      'invalid_message_context',
      'This decision button could not be verified.',
    )
  const botContext = await resolveSlackBotForWorkspace(args.slackWorkspaceId)

  if (!botContext)
    return failDecisionClick(
      repliers,
      'workspace_not_installed',
      'Mexerica is not fully installed here.',
    )
  repliers.setBotToken(botContext.botToken)
  const thread = await getSlackAgentThreadBySessionId(sessionId)

  if (
    thread?.slackWorkspaceId !== args.slackWorkspaceId ||
    thread.slackChannelId !== args.channelId ||
    args.threadTs !== thread.slackThreadTs
  )
    return failDecisionClick(
      repliers,
      'thread_unresolved',
      'This decision no longer belongs to this Slack thread.',
    )
  const accessAllowed = await hasActiveSlackTeamAccess({
    botNuphosTeamId: botContext.nuphosTeamId,
    slackWorkspaceId: args.slackWorkspaceId,
    slackChannelId: thread.slackChannelId,
    threadTeamId: thread.teamId,
  })

  if (!accessAllowed)
    return failDecisionClick(
      repliers,
      'channel_grant_revoked',
      'This channel no longer has Slack access for this Mexerica team.',
    )
  const conversation = await getConversationBySessionId(sessionId)

  if (conversation?.teamId !== thread.teamId)
    return failDecisionClick(
      repliers,
      'conversation_not_found',
      'This conversation could not be found.',
    )

  return {
    botContext,
    thread,
    conversation: { ...conversation, teamId: thread.teamId },
    channelId: args.channelId,
    messageTs: args.messageTs,
    threadTs: args.threadTs,
  }
}

export async function authorizeDecisionClick(
  args: DecisionChoiceInteractionArgs,
  repliers: InteractionRepliers,
): Promise<AuthorizedDecisionClick | null> {
  const parsed = parseDecisionChoiceValue(args.value)

  if (!parsed)
    return failDecisionClick(repliers, 'malformed_value', 'This decision button is malformed.')
  const { sessionId, requestId, optionIndex, revision } = parsed

  if (args.actionId !== `${DECISION_CHOICE_ACTION_PREFIX}${String(optionIndex)}`)
    return failDecisionClick(repliers, 'mismatched_action_id', 'This decision button is malformed.')
  const bound = await resolveBoundContext(args, sessionId, repliers)

  if (!bound) return null
  const { botContext, thread, conversation, channelId, messageTs, threadTs } = bound
  const mapping = await resolveClickUserMapping({
    slackWorkspaceId: args.slackWorkspaceId,
    teamId: thread.teamId,
    slackUserId: args.slackUserId,
    botToken: botContext.botToken,
    conversation,
    requestId,
    repliers,
  })

  if (!mapping) return null
  if (!(await getTeamMembership(mapping.nuphosUserId, thread.teamId)))
    return failDecisionClick(
      repliers,
      'not_team_member',
      'You are no longer a member of this Mexerica team.',
    )
  const isOwner = conversation.userId === mapping.nuphosUserId

  if (!isOwner && !(await canReplyIn(conversation, mapping.nuphosUserId)))
    return failDecisionClick(
      repliers,
      'unauthorized',
      'You do not have permission to answer decisions in this conversation.',
      { session_id: sessionId, request_id: requestId },
    )

  return {
    botToken: botContext.botToken,
    botNuphosTeamId: botContext.nuphosTeamId,
    thread,
    conversation,
    channelId,
    messageTs,
    threadTs,
    nuphosUserId: mapping.nuphosUserId,
    isOwner,
    sessionId,
    requestId,
    optionIndex,
    revision,
  }
}

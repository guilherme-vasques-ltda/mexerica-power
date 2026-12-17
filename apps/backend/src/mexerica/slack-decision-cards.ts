import { getConversationBySessionId } from '@/lib/agent/db'
import { findInputRequest, recordInputRequestSlackMessage } from '@/lib/agent/db/pending-decision'
import { logError, logEvent } from '@/lib/observability'
import { getSlackAgentThreadBySessionId, getSlackChannelMapping } from '@/lib/slack/agent-bot'
import { postSlackMessage, updateSlackMessage } from '@/lib/slack/api'
import { resolveSlackBotForWorkspace } from '@/lib/slack/installations'

import {
  buildDecisionCardBlocks,
  buildDecisionFallbackText,
  isSensitiveSecretRequest,
} from './slack-decision-blocks'
import { buildResolvedCopy, buildResolvedDecisionBlocks } from './slack-decision-reconcile'

import type { DecisionCardRequest } from './slack-decision-blocks'
import type { SlackDecisionMessageRef } from '@/lib/agent/db/pending-decision'

export {
  DECISION_CHOICE_ACTION_PREFIX,
  DECISION_OPEN_ACTION,
  MAX_SLACK_INLINE_OPTIONS,
  OWNER_ONLY_DECISION_CATEGORIES,
  SENSITIVE_DECISION_FALLBACK,
  SENSITIVE_DECISION_TITLE,
  SLACK_MRKDWN_BLOCK_MAX,
  buildDecisionCardBlocks,
  buildDecisionFallbackText,
  canAnswerInlineInSlack,
  clampEscapedMrkdwn,
  decisionOpenUrl,
  encodeDecisionChoiceValue,
  isDecisionChoiceAction,
  isDecisionOpenAction,
  isSensitiveSecretRequest,
  parseDecisionChoiceValue,
} from './slack-decision-blocks'
export {
  buildResolvedCopy,
  buildResolvedDecisionBlocks,
  buildSlackAnsweredCopy,
  matchesRecordedSlackMessage,
  reconcileSlackDecisionCards,
  updateVerifiedSlackDecisionMessages,
} from './slack-decision-reconcile'
export type { DecisionCardRequest, DecisionChoicePayload } from './slack-decision-blocks'

export async function hasActiveSlackTeamAccess(args: {
  botNuphosTeamId: string
  slackWorkspaceId: string
  slackChannelId: string
  threadTeamId: string
  conversationTeamId?: string
}): Promise<boolean> {
  if (args.conversationTeamId && args.conversationTeamId !== args.threadTeamId) return false
  if (args.botNuphosTeamId === args.threadTeamId) return true
  const grant = await getSlackChannelMapping(args.slackWorkspaceId, args.slackChannelId)

  return grant?.teamId === args.threadTeamId
}

async function reconcileOrphanedPost(args: {
  botToken: string
  sessionId: string
  ownerUserId: string
  teamId: string
  request: DecisionCardRequest
  ref: SlackDecisionMessageRef
  allowRefreshOpen: boolean
}): Promise<SlackDecisionMessageRef | null> {
  const fresh = await getConversationBySessionId(args.sessionId)
  const sensitive = isSensitiveSecretRequest(args.request)

  if (args.allowRefreshOpen && fresh && !fresh.archivedAt) {
    const freshOpen = fresh.inputRequests?.find(
      (entry) => entry.id === args.request.id && entry.status === 'open',
    )

    if (freshOpen) {
      const reRecorded = await recordInputRequestSlackMessage(
        args.sessionId,
        args.ownerUserId,
        args.request.id,
        args.ref,
        freshOpen.revision ?? 0,
      )

      if (reRecorded) {
        await updateSlackMessage({
          token: args.botToken,
          channel: args.ref.channel,
          ts: args.ref.ts,
          text: buildDecisionFallbackText(freshOpen),
          blocks: buildDecisionCardBlocks({
            sessionId: args.sessionId,
            teamId: args.teamId,
            request: freshOpen,
          }),
        })

        return args.ref
      }
    }
  }
  const closed = fresh?.closedInputRequests?.find((entry) => entry.id === args.request.id)
  const copy = closed
    ? buildResolvedCopy({
        resolution: closed.resolution,
        outcome: closed.outcome,
        question: closed.question,
        sensitive: sensitive || closed.resolution?.sensitive,
      })
    : {
        question: sensitive ? undefined : args.request.question,
        sensitive,
        statusText: 'This question is no longer open.',
        fallbackText: 'This question is no longer open.',
      }

  await updateSlackMessage({
    token: args.botToken,
    channel: args.ref.channel,
    ts: args.ref.ts,
    text: copy.fallbackText,
    blocks: buildResolvedDecisionBlocks({
      question: copy.question,
      sensitive: copy.sensitive,
      statusText: copy.statusText,
    }),
  })

  return null
}

export async function publishDecisionToSlack(args: {
  sessionId: string
  ownerUserId: string
  teamId?: string
  request: DecisionCardRequest
}): Promise<SlackDecisionMessageRef | null> {
  try {
    const thread = await getSlackAgentThreadBySessionId(args.sessionId)

    if (
      !thread ||
      typeof thread.slackWorkspaceId !== 'string' ||
      !thread.slackWorkspaceId ||
      typeof thread.slackChannelId !== 'string' ||
      !thread.slackChannelId ||
      typeof thread.slackThreadTs !== 'string' ||
      !thread.slackThreadTs
    )
      return null
    const bot = await resolveSlackBotForWorkspace(thread.slackWorkspaceId)

    if (!bot) return null
    const allowed = await hasActiveSlackTeamAccess({
      botNuphosTeamId: bot.nuphosTeamId,
      slackWorkspaceId: thread.slackWorkspaceId,
      slackChannelId: thread.slackChannelId,
      threadTeamId: thread.teamId,
      conversationTeamId: args.teamId,
    })

    if (!allowed) {
      logEvent('warn', 'slack.decision.publish_access_revoked', {
        session_id: args.sessionId,
        request_id: args.request.id,
        slack_workspace_id: thread.slackWorkspaceId,
        slack_channel_id: thread.slackChannelId,
        team_id: thread.teamId,
      })

      return null
    }
    const posted = await postSlackMessage({
      token: bot.botToken,
      channel: thread.slackChannelId,
      threadTs: thread.slackThreadTs,
      text: buildDecisionFallbackText(args.request),
      blocks: buildDecisionCardBlocks({
        sessionId: args.sessionId,
        teamId: thread.teamId || args.teamId,
        request: args.request,
      }),
    })

    if (!posted.ts) return null
    const ref: SlackDecisionMessageRef = {
      workspaceId: thread.slackWorkspaceId,
      channel: thread.slackChannelId,
      ts: posted.ts,
      threadTs: thread.slackThreadTs,
    }
    const recorded = await recordInputRequestSlackMessage(
      args.sessionId,
      args.ownerUserId,
      args.request.id,
      ref,
      args.request.revision ?? 0,
    )

    if (!recorded) {
      return await reconcileOrphanedPost({
        botToken: bot.botToken,
        sessionId: args.sessionId,
        ownerUserId: args.ownerUserId,
        teamId: thread.teamId,
        request: args.request,
        ref,
        allowRefreshOpen: true,
      })
    }
    const verify = await getConversationBySessionId(args.sessionId).catch(() => null)

    if (verify && !verify.inputRequests?.some((entry) => entry.id === args.request.id)) {
      await reconcileOrphanedPost({
        botToken: bot.botToken,
        sessionId: args.sessionId,
        ownerUserId: args.ownerUserId,
        teamId: thread.teamId,
        request: args.request,
        ref,
        allowRefreshOpen: false,
      })
    }

    return ref
  } catch (error) {
    logError('slack.decision.publish_failed', error, {
      session_id: args.sessionId,
      request_id: args.request.id,
    })

    return null
  }
}

export async function refreshSlackDecisionCards(args: {
  sessionId: string
  ownerUserId: string
  teamId?: string
  requestId: string
}): Promise<void> {
  try {
    const request = await findInputRequest(args.sessionId, args.ownerUserId, args.requestId)

    if (!request?.slackMessages?.length) return
    const thread = await getSlackAgentThreadBySessionId(args.sessionId)

    if (!thread) return
    const blocks = buildDecisionCardBlocks({
      sessionId: args.sessionId,
      teamId: thread.teamId || args.teamId,
      request,
    })
    const text = buildDecisionFallbackText(request)
    const seen = new Set<string>()

    for (const ref of request.slackMessages) {
      const key = `${ref.workspaceId}:${ref.channel}:${ref.ts}`

      if (seen.has(key)) continue
      seen.add(key)
      const bot = await resolveSlackBotForWorkspace(ref.workspaceId)

      if (!bot) continue
      const allowed = await hasActiveSlackTeamAccess({
        botNuphosTeamId: bot.nuphosTeamId,
        slackWorkspaceId: ref.workspaceId,
        slackChannelId: ref.channel,
        threadTeamId: thread.teamId,
        conversationTeamId: args.teamId,
      })

      if (!allowed) continue
      await updateSlackMessage({
        token: bot.botToken,
        channel: ref.channel,
        ts: ref.ts,
        text,
        blocks,
      })
    }
  } catch (error) {
    logError('slack.decision.refresh_failed', error, {
      session_id: args.sessionId,
      request_id: args.requestId,
    })
  }
}

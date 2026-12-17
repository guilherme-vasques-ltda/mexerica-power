import { getConversationBySessionId } from '@/lib/agent/db'
import {
  markInputRequestSlackPublishPending,
  recordInputRequestSlackMessage,
} from '@/lib/agent/db/pending-decision'
import { logError, logEvent } from '@/lib/observability'
import { getSlackAgentThreadBySessionId } from '@/lib/slack/agent-bot'
import { postSlackMessage } from '@/lib/slack/api'
import { resolveSlackBotForWorkspace } from '@/lib/slack/installations'

import { buildDecisionCardBlocks, buildDecisionFallbackText } from './slack-decision-blocks'
import { reconcileOrphanedPost } from './slack-decision-refresh'
import { hasActiveSlackTeamAccess } from './slack-decision-sync'

import type { DecisionCardRequest } from './slack-decision-blocks'
import type { SlackDecisionMessageRef } from '@/lib/agent/db/pending-decision'

export * from './slack-decision-blocks'
export {
  buildResolvedCopy,
  buildResolvedDecisionBlocks,
  buildSlackAnsweredCopy,
  matchesRecordedSlackMessage,
} from './slack-decision-format'
export {
  reconcileSlackDecisionCards,
  updateVerifiedSlackDecisionMessages,
} from './slack-decision-reconcile'
export { refreshSingleSlackDecisionCard, refreshSlackDecisionCards } from './slack-decision-refresh'
export {
  canApplyOpenCardUpdate,
  hasActiveSlackTeamAccess,
  isTransientSlackUpdateError,
  noteCardProgress,
  resolveVerifiedBotForTarget,
  runSerializedForCard,
  slackCardKey,
} from './slack-decision-sync'

async function resolveAuthorizedPublishTarget(args: {
  sessionId: string
  ownerUserId: string
  teamId?: string
  requestId: string
}): Promise<{
  thread: {
    slackWorkspaceId: string
    slackChannelId: string
    slackThreadTs: string
    teamId: string
  }
  botToken: string
} | null> {
  const thread = await getSlackAgentThreadBySessionId(args.sessionId)

  if (!thread?.slackWorkspaceId || !thread.slackChannelId || !thread.slackThreadTs) return null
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
      request_id: args.requestId,
      slack_workspace_id: thread.slackWorkspaceId,
      slack_channel_id: thread.slackChannelId,
      team_id: thread.teamId,
    })

    return null
  }
  const markedOpen = await markInputRequestSlackPublishPending(
    args.sessionId,
    args.ownerUserId,
    args.requestId,
  )

  return markedOpen ? { thread, botToken: bot.botToken } : null
}

export async function publishDecisionToSlack(args: {
  sessionId: string
  ownerUserId: string
  teamId?: string
  request: DecisionCardRequest
}): Promise<SlackDecisionMessageRef | null> {
  try {
    const target = await resolveAuthorizedPublishTarget({
      sessionId: args.sessionId,
      ownerUserId: args.ownerUserId,
      teamId: args.teamId,
      requestId: args.request.id,
    })

    if (!target) return null
    const { thread, botToken } = target
    const posted = await postSlackMessage({
      token: botToken,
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
      teamId: thread.teamId,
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

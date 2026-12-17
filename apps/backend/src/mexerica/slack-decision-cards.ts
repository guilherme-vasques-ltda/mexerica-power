import { getConversationBySessionId } from '@/lib/agent/db'
import {
  markInputRequestSlackPublishPending,
  recordInputRequestSlackMessage,
} from '@/lib/agent/db/pending-decision'
import { logError, logEvent } from '@/lib/observability'
import { getSlackAgentThreadBySessionId } from '@/lib/slack/agent-bot'
import { postSlackMessage, updateSlackMessage } from '@/lib/slack/api'
import { resolveSlackBotForWorkspace } from '@/lib/slack/installations'

import {
  buildDecisionCardBlocks,
  buildDecisionFallbackText,
  isSensitiveSecretRequest,
} from './slack-decision-blocks'
import {
  buildResolvedCopy,
  buildResolvedDecisionBlocks,
  canApplyOpenCardUpdate,
  hasActiveSlackTeamAccess,
  noteCardProgress,
  resolveVerifiedBotForTarget,
  runSerializedForCard,
  slackCardKey,
} from './slack-decision-reconcile'

import type { DecisionCardRequest } from './slack-decision-blocks'
import type { SlackDecisionMessageRef } from '@/lib/agent/db/pending-decision'

export * from './slack-decision-blocks'
export {
  buildResolvedCopy,
  buildResolvedDecisionBlocks,
  buildSlackAnsweredCopy,
  canApplyOpenCardUpdate,
  hasActiveSlackTeamAccess,
  isTransientSlackUpdateError,
  matchesRecordedSlackMessage,
  noteCardProgress,
  reconcileSlackDecisionCards,
  resolveVerifiedBotForTarget,
  runSerializedForCard,
  slackCardKey,
  updateVerifiedSlackDecisionMessages,
} from './slack-decision-reconcile'
export { refreshSingleSlackDecisionCard, refreshSlackDecisionCards } from './slack-decision-refresh'

async function tryRefreshOpenOrphan(args: {
  key: string
  botToken: string
  sessionId: string
  ownerUserId: string
  teamId: string
  request: DecisionCardRequest
  ref: SlackDecisionMessageRef
  freshOpen: DecisionCardRequest
}): Promise<boolean> {
  const revision = args.freshOpen.revision ?? 0

  if (!canApplyOpenCardUpdate(args.key, revision)) return false
  const reRecorded = await recordInputRequestSlackMessage(
    args.sessionId,
    args.ownerUserId,
    args.request.id,
    args.ref,
    revision,
  )

  if (!reRecorded) return false
  await updateSlackMessage({
    token: args.botToken,
    channel: args.ref.channel,
    ts: args.ref.ts,
    text: buildDecisionFallbackText(args.freshOpen),
    blocks: buildDecisionCardBlocks({
      sessionId: args.sessionId,
      teamId: args.teamId,
      request: args.freshOpen,
    }),
  })
  noteCardProgress(args.key, { revision })

  return true
}

async function reconcileOrphanedPost(args: {
  sessionId: string
  ownerUserId: string
  teamId: string
  request: DecisionCardRequest
  ref: SlackDecisionMessageRef
  allowRefreshOpen: boolean
}): Promise<SlackDecisionMessageRef | null> {
  const key = slackCardKey(args.ref)

  return runSerializedForCard(key, async () => {
    const fresh = await getConversationBySessionId(args.sessionId)
    const sensitive = isSensitiveSecretRequest(args.request)
    const bot = await resolveVerifiedBotForTarget({
      workspaceId: args.ref.workspaceId,
      channel: args.ref.channel,
      teamId: args.teamId,
      conversationTeamId: fresh?.teamId,
    })

    if (!bot) {
      logEvent('warn', 'slack.decision.orphan_reconcile_access_revoked', {
        session_id: args.sessionId,
        request_id: args.request.id,
        slack_workspace_id: args.ref.workspaceId,
        slack_channel_id: args.ref.channel,
        team_id: args.teamId,
      })

      return null
    }
    const freshOpen =
      args.allowRefreshOpen && fresh && !fresh.archivedAt
        ? fresh.inputRequests?.find((entry) => entry.id === args.request.id)
        : undefined

    if (
      freshOpen &&
      (await tryRefreshOpenOrphan({
        key,
        botToken: bot.botToken,
        sessionId: args.sessionId,
        ownerUserId: args.ownerUserId,
        teamId: args.teamId,
        request: args.request,
        ref: args.ref,
        freshOpen,
      }))
    ) {
      return args.ref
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
          chosenOption: undefined,
          fallbackText: 'This question is no longer open.',
        }

    await updateSlackMessage({
      token: bot.botToken,
      channel: args.ref.channel,
      ts: args.ref.ts,
      text: copy.fallbackText,
      blocks: buildResolvedDecisionBlocks({
        question: copy.question,
        sensitive: copy.sensitive,
        statusText: copy.statusText,
        chosenOption: copy.chosenOption,
      }),
    })
    noteCardProgress(key, { closed: true })

    return null
  })
}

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

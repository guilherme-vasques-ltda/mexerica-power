import { getConversationBySessionId } from '@/lib/agent/db'
import {
  findInputRequest,
  markInputRequestSlackPublishPending,
  recordInputRequestSlackMessage,
} from '@/lib/agent/db/pending-decision'
import { logError, logEvent } from '@/lib/observability'
import { getSlackAgentThreadBySessionId } from '@/lib/slack/agent-bot'
import { postSlackMessage } from '@/lib/slack/api'
import { resolveSlackBotForWorkspace } from '@/lib/slack/installations'

import { buildDecisionCardBlocks, buildDecisionFallbackText } from './slack-decision-blocks'
import { hasActiveSlackTeamAccess } from './slack-decision-bot-access'
import { extractRetryAfterMs, isDefinitiveSlackApiRefusal } from './slack-decision-errors'
import { PUBLISH_INTENT_DELAY_MS, enqueuePublishIntent } from './slack-decision-publish-intent'
import { reconcileOrphanedPost, refreshSingleSlackDecisionCard } from './slack-decision-refresh'
import { bumpPublishIntentDelay } from './slack-decision-retry-schedule'
import { deleteSlackDecisionReconcileJob } from './slack-decision-retry-store'
import { runSerializedForSessionAndRequest, slackCardKey } from './slack-decision-sync'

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
export { refreshSingleSlackDecisionCard } from './slack-decision-refresh'
export { hasActiveSlackTeamAccess, resolveVerifiedBotForTarget } from './slack-decision-bot-access'
export {
  canApplyOpenCardUpdate,
  isTransientSlackUpdateError,
  noteCardProgress,
  runSerializedForCard,
  slackCardKey,
} from './slack-decision-sync'

export async function refreshSlackDecisionCards(args: {
  sessionId: string
  ownerUserId: string
  teamId?: string
  requestId: string
}): Promise<void> {
  try {
    const initial = await findInputRequest(args.sessionId, args.ownerUserId, args.requestId)

    if (!initial?.slackMessages?.length) return
    const thread = await getSlackAgentThreadBySessionId(args.sessionId)

    if (!thread) return
    const seen = new Set<string>()

    for (const ref of initial.slackMessages) {
      const key = slackCardKey(ref)

      if (seen.has(key)) continue
      seen.add(key)
      await refreshSingleSlackDecisionCard({
        sessionId: args.sessionId,
        ownerUserId: args.ownerUserId,
        requestId: args.requestId,
        teamId: thread.teamId || (args.teamId ?? ''),
        ref,
      })
    }
  } catch (error) {
    logError('slack.decision.refresh_failed', error, {
      session_id: args.sessionId,
      request_id: args.requestId,
    })
  }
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

async function isLiveOpenPublishRequest(
  sessionId: string,
  ownerUserId: string,
  requestId: string,
): Promise<boolean> {
  const live = await getConversationBySessionId(sessionId)

  if (!live || live.archivedAt || live.userId !== ownerUserId) return false
  if (live.closedInputRequests?.some((entry) => entry.id === requestId)) return false

  return Boolean(live.inputRequests?.some((entry) => entry.id === requestId))
}

async function recordOrReconcilePostedRef(args: {
  sessionId: string
  ownerUserId: string
  teamId: string
  request: DecisionCardRequest
  ref: SlackDecisionMessageRef
  strictHandoff: boolean
}): Promise<SlackDecisionMessageRef | null> {
  const recorded = await recordInputRequestSlackMessage(
    args.sessionId,
    args.ownerUserId,
    args.request.id,
    args.ref,
    args.request.revision ?? 0,
  ).catch((error: unknown) => {
    logError('slack.decision.record_ref_error', error, {
      session_id: args.sessionId,
      request_id: args.request.id,
    })

    return false
  })

  if (!recorded) return await reconcileOrphanedPost({ ...args, allowRefreshOpen: true })
  const verify = await getConversationBySessionId(args.sessionId).catch(() => null)

  if (verify && !verify.inputRequests?.some((entry) => entry.id === args.request.id)) {
    await reconcileOrphanedPost({ ...args, allowRefreshOpen: false })
  }

  return args.ref
}

const clearIntentJob = (id: string) =>
  deleteSlackDecisionReconcileJob(id).catch(() => {
    // Best-effort cleanup of resolved publish intent.
  })

async function handleInitialPostError(
  error: unknown,
  leaseLost: boolean,
  intentId: string,
  persisted: boolean,
): Promise<void> {
  if (leaseLost) return
  if (isDefinitiveSlackApiRefusal(error)) {
    await clearIntentJob(intentId)

    return
  }
  const retryAfterMs = persisted ? extractRetryAfterMs(error) : undefined

  if (retryAfterMs !== undefined) {
    await bumpPublishIntentDelay(intentId, Math.max(PUBLISH_INTENT_DELAY_MS, retryAfterMs))
  }
}

export async function publishDecisionToSlack(args: {
  sessionId: string
  ownerUserId: string
  teamId?: string
  request: DecisionCardRequest
}): Promise<SlackDecisionMessageRef | null> {
  try {
    return await runSerializedForSessionAndRequest(
      args.sessionId,
      args.request.id,
      async (lease) => {
        const target = await resolveAuthorizedPublishTarget({
          sessionId: args.sessionId,
          ownerUserId: args.ownerUserId,
          teamId: args.teamId,
          requestId: args.request.id,
        })

        if (!target) return null
        if (!(await isLiveOpenPublishRequest(args.sessionId, args.ownerUserId, args.request.id))) {
          return null
        }
        if (!(await lease.verifyLease()) || lease.isLost()) return null
        const { thread, botToken } = target
        const { correlationId, intentId, persisted } = await enqueuePublishIntent({
          sessionId: args.sessionId,
          ownerUserId: args.ownerUserId,
          request: args.request,
          thread,
        })

        if (!(await lease.verifyLease()) || lease.isLost()) return null
        let posted: Awaited<ReturnType<typeof postSlackMessage>>

        try {
          posted = await postSlackMessage({
            token: botToken,
            channel: thread.slackChannelId,
            threadTs: thread.slackThreadTs,
            text: buildDecisionFallbackText(args.request),
            blocks: buildDecisionCardBlocks({
              sessionId: args.sessionId,
              teamId: thread.teamId || args.teamId,
              request: args.request,
              correlationId,
            }),
            signal: lease.signal,
          })
        } catch (error) {
          await handleInitialPostError(error, lease.isLost(), intentId, persisted)
          throw error
        }

        // Never write to MongoDB under a lost lease or drop intent when ts is missing; outbox sweep recovers.
        if (lease.isLost() || !posted.ts) return null
        const ref: SlackDecisionMessageRef = {
          workspaceId: thread.slackWorkspaceId,
          channel: thread.slackChannelId,
          ts: posted.ts,
          threadTs: thread.slackThreadTs,
          teamId: thread.teamId,
        }
        const result = await recordOrReconcilePostedRef({
          sessionId: args.sessionId,
          ownerUserId: args.ownerUserId,
          teamId: thread.teamId,
          request: args.request,
          ref,
          strictHandoff: persisted,
        })

        if (!lease.isLost()) await clearIntentJob(intentId)

        return result
      },
    )
  } catch (error) {
    logError('slack.decision.publish_failed', error, {
      session_id: args.sessionId,
      request_id: args.request.id,
    })

    return null
  }
}

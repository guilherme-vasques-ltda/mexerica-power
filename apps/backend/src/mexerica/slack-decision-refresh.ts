import { getConversationBySessionId } from '@/lib/agent/db'
import { findInputRequest, recordInputRequestSlackMessage } from '@/lib/agent/db/pending-decision'
import { logError, logEvent } from '@/lib/observability'
import { getSlackAgentThreadBySessionId } from '@/lib/slack/agent-bot'

import {
  buildDecisionCardBlocks,
  buildDecisionFallbackText,
  isSensitiveSecretRequest,
} from './slack-decision-blocks'
import { buildResolvedDecisionBlocks, matchesRecordedSlackMessage } from './slack-decision-format'
import { resolveOrphanClosedCopy } from './slack-decision-retry-payload'
import {
  queueReconcileRetry,
  sendCardWithLeaseGuard,
  shouldRetryCardUpdateError,
} from './slack-decision-retry-store'
import {
  canApplyOpenCardUpdate,
  noteCardProgress,
  resolveVerifiedBotForTarget,
  runSerializedForRequestAndCard,
  slackCardKey,
} from './slack-decision-sync'

import type { DecisionCardRequest } from './slack-decision-blocks'
import type { CardLockOptions, SlackCardLeaseGuard } from './slack-decision-sync'
import type { SlackDecisionMessageRef } from '@/lib/agent/db/pending-decision'

type OpenOrphanArgs = {
  key: string
  botToken: string
  sessionId: string
  ownerUserId: string
  teamId: string
  request: DecisionCardRequest
  ref: SlackDecisionMessageRef
  freshOpen: DecisionCardRequest
  lease: SlackCardLeaseGuard
}

async function tryRefreshOpenOrphan(args: OpenOrphanArgs): Promise<boolean> {
  const revision = args.freshOpen.revision ?? 0

  if (!canApplyOpenCardUpdate(args.key, revision, { liveOpenVerified: true })) return false
  const reRecorded = await recordInputRequestSlackMessage(
    args.sessionId,
    args.ownerUserId,
    args.request.id,
    args.ref,
    revision,
  )

  if (!reRecorded) return false
  const sent = await sendCardWithLeaseGuard({
    lease: args.lease,
    token: args.botToken,
    ref: args.ref,
    text: buildDecisionFallbackText(args.freshOpen),
    blocks: buildDecisionCardBlocks({
      sessionId: args.sessionId,
      teamId: args.teamId,
      request: args.freshOpen,
    }),
    retry: {
      requestId: args.request.id,
      sessionId: args.sessionId,
      ownerUserId: args.ownerUserId,
      teamId: args.teamId,
      kind: 'orphan_open',
      ref: args.ref,
    },
  })

  if (!sent) return false
  noteCardProgress(args.key, { closed: false, revision })

  return true
}

async function handleLiveOpenOrphan(
  args: OpenOrphanArgs & { allowRefreshOpen: boolean },
): Promise<SlackDecisionMessageRef | null> {
  const alreadyRecorded = matchesRecordedSlackMessage(args.freshOpen.slackMessages, args.ref)

  if (!args.allowRefreshOpen && alreadyRecorded) return args.ref
  if (await tryRefreshOpenOrphan(args)) return args.ref

  return alreadyRecorded ? args.ref : null
}

export async function reconcileOrphanedPost(args: {
  sessionId: string
  ownerUserId: string
  teamId: string
  request: DecisionCardRequest
  ref: SlackDecisionMessageRef
  allowRefreshOpen: boolean
  lockOptions?: CardLockOptions
}): Promise<SlackDecisionMessageRef | null> {
  const key = slackCardKey(args.ref)
  const sensitive = isSensitiveSecretRequest(args.request)

  try {
    return await runSerializedForRequestAndCard(
      args.sessionId,
      args.request.id,
      key,
      async (lease) => {
        const fresh = await getConversationBySessionId(args.sessionId)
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
        const closed = fresh?.closedInputRequests?.find((entry) => entry.id === args.request.id)
        const freshOpen =
          fresh && !fresh.archivedAt && !closed
            ? fresh.inputRequests?.find((entry) => entry.id === args.request.id)
            : undefined

        if (freshOpen) {
          return await handleLiveOpenOrphan({
            ...args,
            key,
            botToken: bot.botToken,
            freshOpen,
            lease,
          })
        }
        const copy = resolveOrphanClosedCopy(args.request, closed, sensitive)
        const sent = await sendCardWithLeaseGuard({
          lease,
          token: bot.botToken,
          ref: args.ref,
          text: copy.fallbackText,
          blocks: buildResolvedDecisionBlocks(copy),
          retry: {
            requestId: args.request.id,
            sessionId: args.sessionId,
            ownerUserId: args.ownerUserId,
            teamId: args.teamId,
            question: copy.question,
            sensitive: copy.sensitive,
            kind: 'orphan_closed',
            ref: args.ref,
            fallbackResolution: closed?.resolution,
          },
        })

        if (sent) noteCardProgress(key, { closed: true })

        return null
      },
      args.lockOptions,
    )
  } catch (error) {
    if (shouldRetryCardUpdateError(error)) {
      await queueReconcileRetry({
        requestId: args.request.id,
        sessionId: args.sessionId,
        ownerUserId: args.ownerUserId,
        teamId: args.teamId,
        question: sensitive ? undefined : args.request.question,
        sensitive,
        kind: args.allowRefreshOpen ? 'orphan_open' : 'orphan_closed',
        ref: args.ref,
      })

      return null
    }
    throw error
  }
}

export async function refreshSingleSlackDecisionCard(args: {
  sessionId: string
  requestId: string
  teamId: string
  ownerUserId: string
  ref: SlackDecisionMessageRef
  lockOptions?: CardLockOptions
}): Promise<void> {
  const key = slackCardKey(args.ref)
  const effectiveTeamId = args.ref.teamId ?? args.teamId

  try {
    await runSerializedForRequestAndCard(
      args.sessionId,
      args.requestId,
      key,
      async (lease) => {
        const fresh = await getConversationBySessionId(args.sessionId)

        if (!fresh || fresh.archivedAt) return
        if (fresh.closedInputRequests?.some((entry) => entry.id === args.requestId)) return
        const freshOpen = fresh.inputRequests?.find((entry) => entry.id === args.requestId)

        if (!freshOpen || !matchesRecordedSlackMessage(freshOpen.slackMessages, args.ref)) return
        const revision = freshOpen.revision ?? 0

        if (!canApplyOpenCardUpdate(key, revision, { liveOpenVerified: true })) return
        const bot = await resolveVerifiedBotForTarget({
          workspaceId: args.ref.workspaceId,
          channel: args.ref.channel,
          teamId: effectiveTeamId,
          conversationTeamId: fresh.teamId ?? args.teamId,
        })

        if (!bot) return
        const sent = await sendCardWithLeaseGuard({
          lease,
          token: bot.botToken,
          ref: args.ref,
          text: buildDecisionFallbackText(freshOpen),
          blocks: buildDecisionCardBlocks({
            sessionId: args.sessionId,
            teamId: args.teamId,
            request: freshOpen,
          }),
          retry: {
            requestId: args.requestId,
            sessionId: args.sessionId,
            ownerUserId: fresh.userId || args.ownerUserId,
            teamId: effectiveTeamId,
            ref: args.ref,
          },
        })

        if (sent) noteCardProgress(key, { closed: false, revision })
      },
      args.lockOptions,
    )
  } catch (error) {
    if (shouldRetryCardUpdateError(error)) {
      await queueReconcileRetry({
        requestId: args.requestId,
        sessionId: args.sessionId,
        ownerUserId: args.ownerUserId,
        teamId: effectiveTeamId,
        ref: args.ref,
      })

      return
    }
    throw error
  }
}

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

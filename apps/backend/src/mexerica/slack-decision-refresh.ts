import { getConversationBySessionId } from '@/lib/agent/db'
import { recordInputRequestSlackMessage } from '@/lib/agent/db/pending-decision'
import { logEvent } from '@/lib/observability'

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

const MAX_OPEN_ORPHAN_RECORD_ATTEMPTS = 3

type OrphanLockArgs = {
  key: string
  sensitive: boolean
  sessionId: string
  ownerUserId: string
  teamId: string
  request: DecisionCardRequest
  ref: SlackDecisionMessageRef
  allowRefreshOpen: boolean
  lease: SlackCardLeaseGuard
}

async function tryRefreshOpenOrphan(
  args: OrphanLockArgs & { botToken: string; freshOpen: DecisionCardRequest },
): Promise<'sent' | 'not_recorded' | 'retry_queued'> {
  const revision = args.freshOpen.revision ?? 0

  if (!canApplyOpenCardUpdate(args.key, revision, { liveOpenVerified: true })) {
    return 'not_recorded'
  }
  const reRecorded = await recordInputRequestSlackMessage(
    args.sessionId,
    args.ownerUserId,
    args.request.id,
    args.ref,
    revision,
  )

  if (!reRecorded) return 'not_recorded'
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

  if (!sent) return 'retry_queued'
  noteCardProgress(args.key, { closed: false, revision })

  return 'sent'
}

async function sendOrphanClosedCard(
  args: OrphanLockArgs & {
    botToken: string
    closed: Parameters<typeof resolveOrphanClosedCopy>[1]
  },
): Promise<null> {
  const copy = resolveOrphanClosedCopy(args.request, args.closed, args.sensitive)
  const sent = await sendCardWithLeaseGuard({
    lease: args.lease,
    token: args.botToken,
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
      fallbackResolution: args.closed?.resolution,
    },
  })

  if (sent) noteCardProgress(args.key, { closed: true })

  return null
}

async function runOrphanAttempt(
  args: OrphanLockArgs,
): Promise<
  { done: true; ref: SlackDecisionMessageRef | null } | { done: false; recorded: boolean }
> {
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

    return { done: true, ref: null }
  }
  const closed = fresh?.closedInputRequests?.find((entry) => entry.id === args.request.id)
  const freshOpen =
    fresh && !fresh.archivedAt && !closed
      ? fresh.inputRequests?.find((entry) => entry.id === args.request.id)
      : undefined

  if (!freshOpen) {
    return {
      done: true,
      ref: await sendOrphanClosedCard({ ...args, botToken: bot.botToken, closed }),
    }
  }
  const recorded = matchesRecordedSlackMessage(freshOpen.slackMessages, args.ref)

  if (!args.allowRefreshOpen && recorded) return { done: true, ref: args.ref }
  const status = await tryRefreshOpenOrphan({ ...args, botToken: bot.botToken, freshOpen })

  if (status === 'sent') return { done: true, ref: args.ref }
  if (status === 'retry_queued') return { done: true, ref: recorded ? args.ref : null }

  return { done: false, recorded }
}

async function resolveOrphanUnderLock(
  args: OrphanLockArgs,
): Promise<SlackDecisionMessageRef | null> {
  let lastRecorded = false

  for (let attempt = 0; attempt < MAX_OPEN_ORPHAN_RECORD_ATTEMPTS; attempt += 1) {
    const step = await runOrphanAttempt(args)

    if (step.done) return step.ref
    lastRecorded = step.recorded
  }
  await queueReconcileRetry({
    requestId: args.request.id,
    sessionId: args.sessionId,
    ownerUserId: args.ownerUserId,
    teamId: args.teamId,
    kind: 'orphan_open',
    ref: args.ref,
  })

  return lastRecorded ? args.ref : null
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
      (lease) => resolveOrphanUnderLock({ ...args, key, sensitive, lease }),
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

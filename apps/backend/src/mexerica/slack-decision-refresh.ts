import { logEvent } from '@/lib/observability'

import {
  buildDecisionCardBlocks,
  buildDecisionFallbackText,
  isSensitiveSecretRequest,
} from './slack-decision-blocks'
import { resolveVerifiedBotForTarget } from './slack-decision-bot-access'
import { toReconcileDbError } from './slack-decision-errors'
import { buildResolvedDecisionBlocks, matchesRecordedSlackMessage } from './slack-decision-format'
import {
  loadConversationForJob,
  persistOrphanClosedRef,
  persistOrphanOpenRef,
  resolveOrphanClosedCopy,
} from './slack-decision-retry-payload'
import { sendCardWithLeaseGuard } from './slack-decision-retry-send'
import { queueReconcileRetry, shouldRetryCardUpdateError } from './slack-decision-retry-store'
import {
  canApplyOpenCardUpdate,
  noteCardProgress,
  runSerializedForRequestAndCard,
  slackCardKey,
} from './slack-decision-sync'

import type { DecisionCardRequest } from './slack-decision-blocks'
import type { OrphanClosedRecord } from './slack-decision-retry-payload'
import type { ReconcileRetryArgs } from './slack-decision-retry-store'
import type { CardLockOptions, SlackCardLeaseGuard } from './slack-decision-sync'
import type { SlackDecisionMessageRef } from '@/lib/agent/db/pending-decision'

const MAX_OPEN_ORPHAN_RECORD_ATTEMPTS = 3

type ReconcileOrphanArgs = {
  sessionId: string
  ownerUserId: string
  teamId: string
  request: DecisionCardRequest
  ref: SlackDecisionMessageRef
  allowRefreshOpen: boolean
  strictHandoff?: boolean
  lockOptions?: CardLockOptions
}

type OrphanLockArgs = ReconcileOrphanArgs & {
  key: string
  sensitive: boolean
  lease: SlackCardLeaseGuard
  markObservedOpen: () => void
}

const orphanJobRef = ({ sessionId, ownerUserId, request, ref }: ReconcileOrphanArgs) => ({
  sessionId,
  ownerUserId,
  requestId: request.id,
  ref,
})

async function queueOrFailHandoff(retry: ReconcileRetryArgs, strict?: boolean, cause?: unknown) {
  if (!(await queueReconcileRetry(retry)) && strict) {
    throw toReconcileDbError('Failed to persist substitute Slack orphan retry job', cause)
  }
}

async function tryRefreshOpenOrphan(
  args: OrphanLockArgs & { botToken: string; freshOpen: DecisionCardRequest },
): Promise<'sent' | 'not_recorded' | 'retry_queued'> {
  const revision = args.freshOpen.revision ?? 0

  if (!canApplyOpenCardUpdate(args.key, revision, { liveOpenVerified: true })) return 'not_recorded'
  const job = orphanJobRef(args)

  if (!(await persistOrphanOpenRef(job, revision))) return 'not_recorded'
  const blocks = buildDecisionCardBlocks({
    sessionId: args.sessionId,
    teamId: args.teamId,
    request: args.freshOpen,
  })
  const sent = await sendCardWithLeaseGuard({
    lease: args.lease,
    token: args.botToken,
    ref: args.ref,
    text: buildDecisionFallbackText(args.freshOpen),
    blocks,
    retry: { ...job, teamId: args.teamId, kind: 'orphan_open' },
    throwOnEnqueueFailure: args.strictHandoff,
  })

  if (!sent) return 'retry_queued'
  noteCardProgress(args.key, { closed: false, revision })

  return 'sent'
}

async function sendOrphanClosedCard(
  args: OrphanLockArgs & { botToken: string; closed: OrphanClosedRecord | undefined },
): Promise<void> {
  const copy = resolveOrphanClosedCopy(args.request, args.closed, args.sensitive)
  const retry = {
    ...orphanJobRef(args),
    teamId: args.teamId,
    question: copy.question,
    sensitive: copy.sensitive,
    kind: 'orphan_closed' as const,
    fallbackResolution: args.closed?.resolution,
  }

  if (args.closed && !matchesRecordedSlackMessage(args.closed.slackMessages, args.ref)) {
    const ok =
      (await args.lease.verifyLease()) &&
      !args.lease.isLost() &&
      (await persistOrphanClosedRef(orphanJobRef(args)).catch((error: unknown) => {
        if (shouldRetryCardUpdateError(error)) return false
        throw error
      }))

    if (!ok) {
      await queueOrFailHandoff(retry, args.strictHandoff)

      return
    }
  }
  const sent = await sendCardWithLeaseGuard({
    lease: args.lease,
    token: args.botToken,
    ref: args.ref,
    text: copy.fallbackText,
    blocks: buildResolvedDecisionBlocks(copy),
    retry,
    throwOnEnqueueFailure: args.strictHandoff,
  })

  if (sent) noteCardProgress(args.key, { closed: true })
}

type OrphanStep =
  { done: true; ref: SlackDecisionMessageRef | null } | { done: false; recorded: boolean }

async function runOrphanAttempt(args: OrphanLockArgs): Promise<OrphanStep> {
  const fresh = await loadConversationForJob(args.sessionId)

  if (!fresh) return { done: true, ref: null }
  const bot = await resolveVerifiedBotForTarget({
    workspaceId: args.ref.workspaceId,
    channel: args.ref.channel,
    teamId: args.teamId,
    conversationTeamId: fresh.teamId,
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
  const closed = fresh.closedInputRequests?.find((entry) => entry.id === args.request.id)
  const freshOpen =
    !fresh.archivedAt && !closed
      ? fresh.inputRequests?.find((entry) => entry.id === args.request.id)
      : undefined

  if (!freshOpen) {
    await sendOrphanClosedCard({ ...args, botToken: bot.botToken, closed })

    return { done: true, ref: null }
  }
  args.markObservedOpen()
  const recorded = matchesRecordedSlackMessage(freshOpen.slackMessages, args.ref)

  if (!args.allowRefreshOpen && recorded) return { done: true, ref: args.ref }
  const status = await tryRefreshOpenOrphan({ ...args, botToken: bot.botToken, freshOpen })

  if (status === 'sent') return { done: true, ref: args.ref }

  return status === 'retry_queued'
    ? { done: true, ref: recorded ? args.ref : null }
    : { done: false, recorded }
}

async function resolveOrphanUnderLock(args: OrphanLockArgs) {
  let lastRecorded = false

  for (let attempt = 0; attempt < MAX_OPEN_ORPHAN_RECORD_ATTEMPTS; attempt += 1) {
    const step = await runOrphanAttempt(args)

    if (step.done) return step.ref
    lastRecorded = step.recorded
  }
  const retry: ReconcileRetryArgs = {
    ...orphanJobRef(args),
    teamId: args.teamId,
    kind: 'orphan_open',
  }

  await queueOrFailHandoff(retry, args.strictHandoff)

  return lastRecorded ? args.ref : null
}

export async function reconcileOrphanedPost(
  args: ReconcileOrphanArgs,
): Promise<SlackDecisionMessageRef | null> {
  const key = slackCardKey(args.ref)
  const sensitive = isSensitiveSecretRequest(args.request)
  const state = { observedOpen: false }
  const markObservedOpen = () => {
    state.observedOpen = true
  }

  try {
    return await runSerializedForRequestAndCard(
      args.sessionId,
      args.request.id,
      key,
      (lease) => resolveOrphanUnderLock({ ...args, key, sensitive, lease, markObservedOpen }),
      args.lockOptions,
    )
  } catch (error) {
    if (!shouldRetryCardUpdateError(error)) throw error
    await queueOrFailHandoff(
      {
        ...orphanJobRef(args),
        teamId: args.teamId,
        question: sensitive ? undefined : args.request.question,
        sensitive,
        kind: args.allowRefreshOpen || state.observedOpen ? 'orphan_open' : 'orphan_closed',
      },
      args.strictHandoff,
      error,
    )

    return null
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
  const { sessionId, requestId, ownerUserId, ref, lockOptions } = args
  const key = slackCardKey(ref)
  const teamId = ref.teamId ?? args.teamId
  const baseRetry: ReconcileRetryArgs = { sessionId, requestId, ownerUserId, teamId, ref }

  try {
    await runSerializedForRequestAndCard(
      sessionId,
      requestId,
      key,
      async (lease) => {
        const fresh = await loadConversationForJob(sessionId)

        if (!fresh || fresh.archivedAt) return
        if (fresh.closedInputRequests?.some((entry) => entry.id === requestId)) return
        const freshOpen = fresh.inputRequests?.find((entry) => entry.id === requestId)

        if (!freshOpen || !matchesRecordedSlackMessage(freshOpen.slackMessages, ref)) return
        const revision = freshOpen.revision ?? 0

        if (!canApplyOpenCardUpdate(key, revision, { liveOpenVerified: true })) return
        const bot = await resolveVerifiedBotForTarget({
          workspaceId: ref.workspaceId,
          channel: ref.channel,
          teamId,
          conversationTeamId: fresh.teamId ?? args.teamId,
        })

        if (!bot) return
        const sent = await sendCardWithLeaseGuard({
          lease,
          token: bot.botToken,
          ref,
          text: buildDecisionFallbackText(freshOpen),
          blocks: buildDecisionCardBlocks({ sessionId, teamId: args.teamId, request: freshOpen }),
          retry: { ...baseRetry, ownerUserId: fresh.userId || ownerUserId },
        })

        if (sent) noteCardProgress(key, { closed: false, revision })
      },
      lockOptions,
    )
  } catch (error) {
    if (!shouldRetryCardUpdateError(error)) throw error
    await queueReconcileRetry(baseRetry)
  }
}

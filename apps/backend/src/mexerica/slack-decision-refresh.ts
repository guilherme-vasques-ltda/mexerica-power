import { getConversationBySessionId } from '@/lib/agent/db'
import { findInputRequest, recordInputRequestSlackMessage } from '@/lib/agent/db/pending-decision'
import { logError, logEvent } from '@/lib/observability'
import { getSlackAgentThreadBySessionId } from '@/lib/slack/agent-bot'
import { updateSlackMessage } from '@/lib/slack/api'

import {
  buildDecisionCardBlocks,
  buildDecisionFallbackText,
  isSensitiveSecretRequest,
} from './slack-decision-blocks'
import {
  buildResolvedCopy,
  buildResolvedDecisionBlocks,
  canApplyOpenCardUpdate,
  matchesRecordedSlackMessage,
  noteCardProgress,
  resolveVerifiedBotForTarget,
  runSerializedForCard,
  slackCardKey,
} from './slack-decision-reconcile'
import { enqueueSlackDecisionReconcileRetry } from './slack-decision-retry-store'

import type { DecisionCardRequest } from './slack-decision-blocks'
import type { SlackCardLeaseGuard } from './slack-decision-sync'
import type { DecisionClosureMeta } from '@/lib/agent/db/closed-input-requests'
import type { SlackDecisionMessageRef } from '@/lib/agent/db/pending-decision'

async function sendCardWithLeaseGuard(args: {
  lease: SlackCardLeaseGuard
  token: string
  ref: SlackDecisionMessageRef
  text: string
  blocks: unknown[]
  retry: Parameters<typeof enqueueSlackDecisionReconcileRetry>[0]
}): Promise<boolean> {
  if (!(await args.lease.verifyLease())) {
    await enqueueSlackDecisionReconcileRetry(args.retry)

    return false
  }
  await updateSlackMessage({
    token: args.token,
    channel: args.ref.channel,
    ts: args.ref.ts,
    text: args.text,
    blocks: args.blocks,
  })
  if (args.lease.isLost()) {
    await enqueueSlackDecisionReconcileRetry(args.retry)

    return false
  }

  return true
}

async function tryRefreshOpenOrphan(args: {
  key: string
  botToken: string
  sessionId: string
  ownerUserId: string
  teamId: string
  request: DecisionCardRequest
  ref: SlackDecisionMessageRef
  freshOpen: DecisionCardRequest
  lease: SlackCardLeaseGuard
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
      teamId: args.teamId,
      ref: args.ref,
    },
  })

  if (!sent) return false
  noteCardProgress(args.key, { revision })

  return true
}

function resolveOrphanClosedCopy(
  request: DecisionCardRequest,
  closed:
    | {
        question?: string
        outcome?: 'answered' | 'withdrawn' | 'answered_in_chat'
        resolution?: DecisionClosureMeta
      }
    | undefined,
  sensitive: boolean,
) {
  if (closed) {
    return buildResolvedCopy({
      resolution: closed.resolution,
      outcome: closed.outcome,
      question: closed.question,
      sensitive: sensitive || closed.resolution?.sensitive,
    })
  }

  return {
    question: sensitive ? undefined : request.question,
    sensitive,
    statusText: 'This question is no longer open.',
    chosenOption: undefined,
    fallbackText: 'This question is no longer open.',
  }
}

export async function reconcileOrphanedPost(args: {
  sessionId: string
  ownerUserId: string
  teamId: string
  request: DecisionCardRequest
  ref: SlackDecisionMessageRef
  allowRefreshOpen: boolean
}): Promise<SlackDecisionMessageRef | null> {
  const key = slackCardKey(args.ref)

  return runSerializedForCard(key, async (lease) => {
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
      (await tryRefreshOpenOrphan({ ...args, key, botToken: bot.botToken, freshOpen, lease }))
    ) {
      return args.ref
    }
    const closed = fresh?.closedInputRequests?.find((entry) => entry.id === args.request.id)
    const copy = resolveOrphanClosedCopy(args.request, closed, sensitive)
    const sent = await sendCardWithLeaseGuard({
      lease,
      token: bot.botToken,
      ref: args.ref,
      text: copy.fallbackText,
      blocks: buildResolvedDecisionBlocks({
        question: copy.question,
        sensitive: copy.sensitive,
        statusText: copy.statusText,
        chosenOption: copy.chosenOption,
      }),
      retry: {
        requestId: args.request.id,
        sessionId: args.sessionId,
        teamId: args.teamId,
        question: copy.question,
        sensitive: copy.sensitive,
        ref: args.ref,
        fallbackResolution: closed?.resolution,
      },
    })

    if (sent) noteCardProgress(key, { closed: true })

    return null
  })
}

export async function refreshSingleSlackDecisionCard(args: {
  sessionId: string
  requestId: string
  teamId: string
  ref: SlackDecisionMessageRef
  lockOptions?: {
    leaseMs?: number
    renewIntervalMs?: number
    waitBudgetMs?: number
    owner?: string
  }
}): Promise<void> {
  const key = slackCardKey(args.ref)

  await runSerializedForCard(
    key,
    async (lease) => {
      const fresh = await getConversationBySessionId(args.sessionId)

      if (!fresh || fresh.archivedAt) return
      const freshOpen = fresh.inputRequests?.find((entry) => entry.id === args.requestId)

      if (!freshOpen || !matchesRecordedSlackMessage(freshOpen.slackMessages, args.ref)) return
      const revision = freshOpen.revision ?? 0

      if (!canApplyOpenCardUpdate(key, revision)) return
      const effectiveTeamId = args.ref.teamId ?? args.teamId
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
          teamId: effectiveTeamId,
          ref: args.ref,
        },
      })

      if (sent) noteCardProgress(key, { revision })
    },
    args.lockOptions,
  )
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

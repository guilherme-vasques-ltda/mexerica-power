import { getConversationBySessionId } from '@/lib/agent/db'
import { logError, logEvent } from '@/lib/observability'
import { updateSlackMessage } from '@/lib/slack/api'

import { buildResolvedCopy, buildResolvedDecisionBlocks } from './slack-decision-format'
import {
  queueReconcileRetry,
  sendCardWithLeaseGuard,
  shouldRetryCardUpdateError,
} from './slack-decision-retry-store'
import {
  collectUniqueSlackCardTargets,
  noteCardProgress,
  resolveVerifiedBotForTarget,
  runSerializedForRequestAndCard,
  slackCardKey,
  tryClickedResponseUrlFallback,
} from './slack-decision-sync'

import type { ReconcileRetryArgs } from './slack-decision-retry-store'
import type { CardLockOptions, ResolvedSlackBot, SlackCardLeaseGuard } from './slack-decision-sync'
import type { DecisionClosureMeta } from '@/lib/agent/db/closed-input-requests'
import type { SlackDecisionMessageRef } from '@/lib/agent/db/pending-decision'
import type { InteractionRepliers } from '@/routes/slack/interaction-replies'

export { isTransientSlackUpdateError } from './slack-decision-sync'
export type { CardLockOptions } from './slack-decision-sync'

async function isReopenedOpenRequest(sessionId: string, requestId: string): Promise<boolean> {
  const fresh = await getConversationBySessionId(sessionId).catch(() => null)

  return Boolean(
    fresh &&
    !fresh.archivedAt &&
    fresh.inputRequests?.some((entry) => entry.id === requestId) &&
    !fresh.closedInputRequests?.some((entry) => entry.id === requestId),
  )
}

async function handleVerifiedTargetError(args: {
  error: unknown
  lease: SlackCardLeaseGuard
  isClicked: boolean
  slackWorkspaceId: string
  target: { channel: string; ts: string; teamId: string }
  conversationTeamId: string
  requestId: string
  key: string
  fallbackText: string
  blocks: unknown[]
  repliers: InteractionRepliers
  retryPayload: ReconcileRetryArgs
}): Promise<void> {
  logError('slack.decision.update_error', args.error, {
    slack_workspace_id: args.slackWorkspaceId,
    slack_channel_id: args.target.channel,
    slack_message_ts: args.target.ts,
    request_id: args.requestId,
  })
  const fallback = args.isClicked
    ? await tryClickedResponseUrlFallback({
        error: args.error,
        lease: args.lease,
        slackWorkspaceId: args.slackWorkspaceId,
        channel: args.target.channel,
        teamId: args.target.teamId,
        conversationTeamId: args.conversationTeamId,
        requestId: args.requestId,
        key: args.key,
        fallbackText: args.fallbackText,
        blocks: args.blocks,
        repliers: args.repliers,
      })
    : 'skip'

  if (fallback === 'sent' || fallback === 'revoked') return
  if (fallback === 'retry' || shouldRetryCardUpdateError(args.error, args.lease.isLost())) {
    await queueReconcileRetry(args.retryPayload)
  }
}

export async function updateVerifiedSlackDecisionMessages(args: {
  botToken: string
  botNuphosTeamId: string
  slackWorkspaceId: string
  teamId: string
  sessionId: string
  ownerUserId: string
  clickedTarget: { channel: string; ts: string }
  recordedRefs: readonly SlackDecisionMessageRef[]
  question?: string
  sensitive?: boolean
  statusText: string
  chosenOption?: string
  fallbackText: string
  fallbackResolution?: DecisionClosureMeta
  repliers: InteractionRepliers
  requestId: string
  lockOptions?: CardLockOptions
}): Promise<void> {
  const blocks = buildResolvedDecisionBlocks(args)
  const targets = collectUniqueSlackCardTargets(
    args.slackWorkspaceId,
    args.teamId,
    args.clickedTarget,
    args.recordedRefs,
  )

  for (const target of targets) {
    const ref: SlackDecisionMessageRef = {
      workspaceId: args.slackWorkspaceId,
      channel: target.channel,
      ts: target.ts,
      teamId: target.teamId,
    }
    const key = slackCardKey(ref)
    const isClicked =
      target.channel === args.clickedTarget.channel && target.ts === args.clickedTarget.ts
    const retryPayload: ReconcileRetryArgs = {
      requestId: args.requestId,
      sessionId: args.sessionId,
      ownerUserId: args.ownerUserId,
      teamId: target.teamId,
      question: args.question,
      sensitive: args.sensitive,
      ref,
      fallbackResolution: args.fallbackResolution,
    }

    try {
      await runSerializedForRequestAndCard(
        args.sessionId,
        args.requestId,
        key,
        async (lease) => {
          if (await isReopenedOpenRequest(args.sessionId, args.requestId)) return
          const bot = await resolveVerifiedBotForTarget({
            workspaceId: args.slackWorkspaceId,
            channel: target.channel,
            teamId: target.teamId,
            conversationTeamId: args.teamId,
          })

          if (!bot?.botToken) {
            logEvent('warn', 'slack.decision.update_access_revoked', {
              request_id: args.requestId,
              slack_workspace_id: args.slackWorkspaceId,
              slack_channel_id: target.channel,
              team_id: target.teamId,
            })

            return
          }
          if (!(await lease.verifyLease()) || lease.isLost()) {
            await queueReconcileRetry(retryPayload)

            return
          }
          try {
            await updateSlackMessage({
              token: bot.botToken,
              channel: target.channel,
              ts: target.ts,
              text: args.fallbackText,
              blocks,
              signal: lease.signal,
            })
            if (lease.isLost()) {
              await queueReconcileRetry(retryPayload)

              return
            }
            noteCardProgress(key, { closed: true })
          } catch (error) {
            await handleVerifiedTargetError({
              error,
              lease,
              isClicked,
              slackWorkspaceId: args.slackWorkspaceId,
              target,
              conversationTeamId: args.teamId,
              requestId: args.requestId,
              key,
              fallbackText: args.fallbackText,
              blocks,
              repliers: args.repliers,
              retryPayload,
            })
          }
        },
        args.lockOptions,
      )
    } catch (error) {
      logError('slack.decision.update_error', error, {
        slack_workspace_id: args.slackWorkspaceId,
        slack_channel_id: target.channel,
        slack_message_ts: target.ts,
        request_id: args.requestId,
      })
      if (shouldRetryCardUpdateError(error)) await queueReconcileRetry(retryPayload)
    }
  }
}

export async function reconcileSlackDecisionCards(
  request: {
    id: string
    sessionId: string
    ownerUserId: string
    teamId?: string
    question?: string
    slackMessages?: SlackDecisionMessageRef[]
    sensitive?: boolean
  },
  resolution: DecisionClosureMeta,
  lockOptions?: CardLockOptions,
): Promise<void> {
  const refs = request.slackMessages

  if (!refs?.length) return
  const copy = buildResolvedCopy({
    resolution,
    question: request.question,
    sensitive: request.sensitive ?? resolution.sensitive,
  })
  const blocks = buildResolvedDecisionBlocks(copy)
  const seen = new Set<string>()
  const botCache = new Map<string, ResolvedSlackBot | null>()

  for (const ref of refs) {
    const key = slackCardKey(ref)

    if (seen.has(key)) continue
    seen.add(key)
    const effectiveTeamId = ref.teamId ?? request.teamId
    const retryPayload: ReconcileRetryArgs = {
      requestId: request.id,
      sessionId: request.sessionId,
      ownerUserId: request.ownerUserId,
      teamId: effectiveTeamId,
      question: request.question,
      sensitive: copy.sensitive,
      ref,
      fallbackResolution: resolution,
    }

    try {
      await runSerializedForRequestAndCard(
        request.sessionId,
        request.id,
        key,
        async (lease) => {
          if (await isReopenedOpenRequest(request.sessionId, request.id)) return
          const bot = await resolveVerifiedBotForTarget({
            workspaceId: ref.workspaceId,
            channel: ref.channel,
            teamId: effectiveTeamId,
            conversationTeamId: request.teamId,
            botCache,
          })

          if (!bot) {
            logEvent('warn', 'slack.decision.reconcile_access_revoked', {
              request_id: request.id,
              slack_workspace_id: ref.workspaceId,
              slack_channel_id: ref.channel,
              team_id: effectiveTeamId,
            })

            return
          }
          const sent = await sendCardWithLeaseGuard({
            lease,
            token: bot.botToken,
            ref,
            text: copy.fallbackText,
            blocks,
            retry: retryPayload,
          })

          if (sent) noteCardProgress(key, { closed: true })
        },
        lockOptions,
      )
    } catch (error) {
      logError('slack.decision.reconcile_update_error', error, {
        slack_workspace_id: ref.workspaceId,
        slack_channel_id: ref.channel,
        slack_message_ts: ref.ts,
        request_id: request.id,
      })
      if (shouldRetryCardUpdateError(error)) await queueReconcileRetry(retryPayload)
    }
  }
}

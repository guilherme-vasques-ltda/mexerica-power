import { logError, logEvent } from '@/lib/observability'
import { updateSlackMessage } from '@/lib/slack/api'

import { resolveVerifiedBotForTarget } from './slack-decision-bot-access'
import { buildResolvedCopy, buildResolvedDecisionBlocks } from './slack-decision-format'
import { loadConversationForJob } from './slack-decision-retry-payload'
import { handleVerifiedTargetError, sendCardWithLeaseGuard } from './slack-decision-retry-send'
import { queueReconcileRetry, shouldRetryCardUpdateError } from './slack-decision-retry-store'
import {
  collectUniqueSlackCardTargets,
  noteCardProgress,
  runSerializedForRequestAndCard,
  slackCardKey,
} from './slack-decision-sync'

import type { ReconcileRetryArgs } from './slack-decision-retry-store'
import type { CardLockOptions, ResolvedSlackBot } from './slack-decision-sync'
import type { ClosedInputRequest, DecisionClosureMeta } from '@/lib/agent/db/closed-input-requests'
import type { SlackDecisionMessageRef } from '@/lib/agent/db/pending-decision'
import type { InteractionRepliers } from '@/lib/slack/interaction-replies'

export { isTransientSlackUpdateError } from './slack-decision-sync'
export type { CardLockOptions } from './slack-decision-sync'

function buildCopyForClosedRecord(
  closed: ClosedInputRequest,
  fallback: { question?: string; sensitive?: boolean; resolution?: DecisionClosureMeta },
) {
  return buildResolvedCopy({
    resolution: closed.resolution ?? fallback.resolution,
    outcome: closed.outcome,
    question: closed.question || fallback.question,
    sensitive: fallback.sensitive ?? closed.resolution?.sensitive ?? fallback.resolution?.sensitive,
  })
}

async function resolveClosedCardPayloadUnderLock(args: {
  sessionId: string
  requestId: string
  fallbackQuestion?: string
  fallbackSensitive?: boolean
  fallbackResolution?: DecisionClosureMeta
  fallbackCopy?: Parameters<typeof buildResolvedDecisionBlocks>[0] & { fallbackText: string }
}): Promise<{ fallbackText: string; blocks: unknown[] } | null> {
  const fresh = await loadConversationForJob(args.sessionId)

  if (!fresh) return null
  const closed = fresh.closedInputRequests?.find((entry) => entry.id === args.requestId)
  const isLiveOpen =
    !closed &&
    Boolean(!fresh.archivedAt && fresh.inputRequests?.some((e) => e.id === args.requestId))

  if (isLiveOpen) return null
  const copy = closed
    ? buildCopyForClosedRecord(closed, {
        question: args.fallbackQuestion,
        sensitive: args.fallbackSensitive,
        resolution: args.fallbackResolution,
      })
    : (args.fallbackCopy ??
      buildResolvedCopy({
        resolution: args.fallbackResolution,
        question: args.fallbackQuestion,
        sensitive: args.fallbackSensitive ?? args.fallbackResolution?.sensitive,
      }))

  return { fallbackText: copy.fallbackText, blocks: buildResolvedDecisionBlocks(copy) }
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
          const payload = await resolveClosedCardPayloadUnderLock({
            sessionId: args.sessionId,
            requestId: args.requestId,
            fallbackQuestion: args.question,
            fallbackSensitive: args.sensitive,
            fallbackResolution: args.fallbackResolution,
            fallbackCopy: args,
          })

          if (!payload) return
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
              text: payload.fallbackText,
              blocks: payload.blocks,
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
              fallbackText: payload.fallbackText,
              blocks: payload.blocks,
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
  const sensitive = Boolean(request.sensitive ?? resolution.sensitive)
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
      sensitive,
      ref,
      fallbackResolution: resolution,
    }

    try {
      await runSerializedForRequestAndCard(
        request.sessionId,
        request.id,
        key,
        async (lease) => {
          const payload = await resolveClosedCardPayloadUnderLock({
            sessionId: request.sessionId,
            requestId: request.id,
            fallbackQuestion: request.question,
            fallbackSensitive: sensitive,
            fallbackResolution: resolution,
          })

          if (!payload) return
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
            text: payload.fallbackText,
            blocks: payload.blocks,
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

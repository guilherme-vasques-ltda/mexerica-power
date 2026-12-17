import { AppError } from '@/lib/errors'
import { logError, logEvent } from '@/lib/observability'
import { updateSlackMessage } from '@/lib/slack/api'

import { buildResolvedCopy, buildResolvedDecisionBlocks } from './slack-decision-format'
import { enqueueSlackDecisionReconcileRetry } from './slack-decision-retry-store'
import {
  isSlackCardLockError,
  isTransientSlackUpdateError,
  noteCardProgress,
  resolveVerifiedBotForTarget,
  runSerializedForCard,
  slackCardKey,
  tryClickedResponseUrlFallback,
} from './slack-decision-sync'

import type { ResolvedSlackBot } from './slack-decision-sync'
import type { DecisionClosureMeta } from '@/lib/agent/db/closed-input-requests'
import type { SlackDecisionMessageRef } from '@/lib/agent/db/pending-decision'
import type { InteractionRepliers } from '@/routes/slack/interaction-replies'

export {
  buildResolvedCopy,
  buildResolvedDecisionBlocks,
  buildSlackAnsweredCopy,
  matchesRecordedSlackMessage,
} from './slack-decision-format'
export {
  canApplyOpenCardUpdate,
  hasActiveSlackTeamAccess,
  isTransientSlackUpdateError,
  noteCardProgress,
  resolveVerifiedBotForTarget,
  runSerializedForCard,
  slackCardKey,
} from './slack-decision-sync'

function collectUniqueTargets(
  slackWorkspaceId: string,
  teamId: string,
  clickedTarget: { channel: string; ts: string },
  recordedRefs: readonly SlackDecisionMessageRef[],
): { channel: string; ts: string; teamId: string }[] {
  const targets: { channel: string; ts: string; teamId: string }[] = []
  const seen = new Set<string>()
  const pushTarget = (channel: string, ts: string, targetTeamId: string) => {
    const key = `${channel}:${ts}`

    if (seen.has(key)) return
    seen.add(key)
    targets.push({ channel, ts, teamId: targetTeamId })
  }

  pushTarget(clickedTarget.channel, clickedTarget.ts, teamId)
  for (const ref of recordedRefs) {
    if (ref.workspaceId === slackWorkspaceId) {
      pushTarget(ref.channel, ref.ts, ref.teamId ?? teamId)
    }
  }

  return targets
}

export async function updateVerifiedSlackDecisionMessages(args: {
  botToken: string
  botNuphosTeamId: string
  slackWorkspaceId: string
  teamId: string
  clickedTarget: { channel: string; ts: string }
  recordedRefs: readonly SlackDecisionMessageRef[]
  question?: string
  sensitive?: boolean
  statusText: string
  chosenOption?: string
  fallbackText: string
  repliers: InteractionRepliers
  requestId: string
}): Promise<void> {
  const blocks = buildResolvedDecisionBlocks({
    question: args.question,
    sensitive: args.sensitive,
    statusText: args.statusText,
    chosenOption: args.chosenOption,
  })
  const targets = collectUniqueTargets(
    args.slackWorkspaceId,
    args.teamId,
    args.clickedTarget,
    args.recordedRefs,
  )

  for (const target of targets) {
    const key = slackCardKey({
      workspaceId: args.slackWorkspaceId,
      channel: target.channel,
      ts: target.ts,
    })
    const isClicked =
      target.channel === args.clickedTarget.channel && target.ts === args.clickedTarget.ts

    try {
      await runSerializedForCard(key, async (lease) => {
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
        if (!(await lease.verifyLease())) return
        try {
          await updateSlackMessage({
            token: bot.botToken,
            channel: target.channel,
            ts: target.ts,
            text: args.fallbackText,
            blocks,
          })
          noteCardProgress(key, { closed: true })
        } catch (error) {
          logError('slack.decision.update_error', error, {
            slack_workspace_id: args.slackWorkspaceId,
            slack_channel_id: target.channel,
            slack_message_ts: target.ts,
            request_id: args.requestId,
          })
          if (isClicked) {
            await tryClickedResponseUrlFallback({
              error,
              slackWorkspaceId: args.slackWorkspaceId,
              channel: target.channel,
              teamId: target.teamId,
              conversationTeamId: args.teamId,
              requestId: args.requestId,
              key,
              fallbackText: args.fallbackText,
              blocks,
              repliers: args.repliers,
            })
          }
        }
      })
    } catch (error) {
      logError('slack.decision.update_error', error, {
        slack_workspace_id: args.slackWorkspaceId,
        slack_channel_id: target.channel,
        slack_message_ts: target.ts,
        request_id: args.requestId,
      })
    }
  }
}

async function queueReconcileRetry(args: {
  requestId: string
  sessionId?: string
  teamId?: string
  question?: string
  sensitive?: boolean
  ref: SlackDecisionMessageRef
  resolution: DecisionClosureMeta
}): Promise<void> {
  try {
    await enqueueSlackDecisionReconcileRetry({
      requestId: args.requestId,
      sessionId: args.sessionId,
      teamId: args.teamId,
      question: args.question,
      sensitive: args.sensitive,
      ref: args.ref,
      fallbackResolution: args.resolution,
    })
  } catch (retryError) {
    logError('slack.decision.reconcile_enqueue_error', retryError, { request_id: args.requestId })
  }
}

export async function reconcileSlackDecisionCards(
  request: {
    id: string
    sessionId?: string
    teamId?: string
    question?: string
    slackMessages?: SlackDecisionMessageRef[]
    sensitive?: boolean
  },
  resolution: DecisionClosureMeta,
  lockOptions?: {
    leaseMs?: number
    renewIntervalMs?: number
    waitBudgetMs?: number
    owner?: string
  },
): Promise<void> {
  const refs = request.slackMessages

  if (!refs?.length) return
  const copy = buildResolvedCopy({
    resolution,
    question: request.question,
    sensitive: request.sensitive ?? resolution.sensitive,
  })
  const blocks = buildResolvedDecisionBlocks({
    question: copy.question,
    sensitive: copy.sensitive,
    statusText: copy.statusText,
    chosenOption: copy.chosenOption,
  })
  const seen = new Set<string>()
  const botCache = new Map<string, ResolvedSlackBot | null>()

  for (const ref of refs) {
    const key = slackCardKey(ref)

    if (seen.has(key)) continue
    seen.add(key)
    const effectiveTeamId = ref.teamId ?? request.teamId
    const retryPayload = {
      requestId: request.id,
      sessionId: request.sessionId,
      teamId: effectiveTeamId,
      question: request.question,
      sensitive: copy.sensitive,
      ref,
      resolution,
    }

    try {
      await runSerializedForCard(
        key,
        async (lease) => {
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
          if (!(await lease.verifyLease())) {
            throw new AppError(409, 'slack_card_lock_lost', `Lost Slack card lock (${key})`)
          }
          await updateSlackMessage({
            token: bot.botToken,
            channel: ref.channel,
            ts: ref.ts,
            text: copy.fallbackText,
            blocks,
          })
          if (lease.isLost()) {
            await queueReconcileRetry(retryPayload)

            return
          }
          noteCardProgress(key, { closed: true })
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
      if (isSlackCardLockError(error) || isTransientSlackUpdateError(error)) {
        await queueReconcileRetry(retryPayload)
      }
    }
  }
}

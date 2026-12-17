import { logError } from '@/lib/observability'
import { updateSlackMessage } from '@/lib/slack/api'
import { resolveSlackBotForWorkspace } from '@/lib/slack/installations'
import { escapeSlackMrkdwn } from '@/lib/slack/mrkdwn'
import { truncatePlain } from '@/routes/slack/shared'

import {
  QUESTION_TEXT_MAX,
  SENSITIVE_DECISION_TITLE,
  SLACK_MRKDWN_BLOCK_MAX,
  clampEscapedMrkdwn,
} from './slack-decision-blocks'

import type { ClosedInputRequest, DecisionClosureMeta } from '@/lib/agent/db/closed-input-requests'
import type { SlackDecisionMessageRef } from '@/lib/agent/db/pending-decision'
import type { InteractionRepliers } from '@/routes/slack/interaction-replies'

export function buildSlackAnsweredCopy(slackUserId: string, chosenOption: string) {
  const safeUser = escapeSlackMrkdwn(slackUserId)
  const safeChoice = escapeSlackMrkdwn(truncatePlain(chosenOption, 300))
  const safeFallbackChoice = escapeSlackMrkdwn(truncatePlain(chosenOption, 200))

  return {
    statusText: `✓ Answered in Slack by <@${safeUser}>: ${safeChoice}`,
    fallbackText: `✓ Answered in Slack by <@${safeUser}>: ${safeFallbackChoice}`,
  }
}

export function buildResolvedCopy(args: {
  resolution?: DecisionClosureMeta
  outcome?: ClosedInputRequest['outcome']
  question?: string
  sensitive?: boolean
}): {
  question?: string
  sensitive: boolean
  statusText: string
  fallbackText: string
  ephemeralText: string
} {
  const sensitive = Boolean(args.sensitive ?? args.resolution?.sensitive)
  const resolution = args.resolution
  const question = sensitive ? undefined : args.question

  if (resolution?.source === 'slack' && resolution.slackUserId && resolution.chosenOption) {
    const copy = buildSlackAnsweredCopy(resolution.slackUserId, resolution.chosenOption)

    return {
      question,
      sensitive,
      ...copy,
      ephemeralText: 'This question was already answered in Slack.',
    }
  }
  if (resolution?.kind === 'dismissed') {
    return {
      question,
      sensitive,
      statusText: 'Dismissed in Mexerica',
      fallbackText: 'Dismissed in Mexerica',
      ephemeralText: 'This question was dismissed in Mexerica.',
    }
  }
  if (resolution?.kind === 'expired') {
    return {
      question,
      sensitive,
      statusText: 'Expired in Mexerica',
      fallbackText: 'Expired in Mexerica',
      ephemeralText: 'This question has expired.',
    }
  }
  if (resolution?.kind === 'withdrawn' || args.outcome === 'withdrawn') {
    return {
      question,
      sensitive,
      statusText: 'Withdrawn in Mexerica',
      fallbackText: 'Withdrawn in Mexerica',
      ephemeralText: 'This question was withdrawn in Mexerica.',
    }
  }

  return {
    question,
    sensitive,
    statusText: '✓ Answered in Mexerica',
    fallbackText: '✓ Answered in Mexerica',
    ephemeralText: 'This question was already answered in Mexerica.',
  }
}

export function buildResolvedDecisionBlocks(args: {
  question?: string
  statusText: string
  sensitive?: boolean
}): unknown[] {
  let header = ''

  if (args.sensitive) {
    header = `*${SENSITIVE_DECISION_TITLE}*\n`
  } else if (args.question) {
    header = `*${escapeSlackMrkdwn(truncatePlain(args.question, QUESTION_TEXT_MAX))}*\n`
  }

  return [
    {
      type: 'section',
      text: {
        type: 'mrkdwn',
        text: clampEscapedMrkdwn(`${header}${args.statusText}`, SLACK_MRKDWN_BLOCK_MAX),
      },
    },
  ]
}

export function matchesRecordedSlackMessage(
  refs: readonly SlackDecisionMessageRef[] | undefined,
  target: { workspaceId: string; channel: string; ts: string; threadTs?: string },
): boolean {
  return Boolean(
    refs?.some(
      (ref) =>
        ref.workspaceId === target.workspaceId &&
        ref.channel === target.channel &&
        ref.ts === target.ts &&
        (!ref.threadTs || ref.threadTs === target.threadTs),
    ),
  )
}

export async function updateVerifiedSlackDecisionMessages(args: {
  botToken: string
  slackWorkspaceId: string
  clickedTarget: { channel: string; ts: string }
  recordedRefs: readonly SlackDecisionMessageRef[]
  question?: string
  sensitive?: boolean
  statusText: string
  fallbackText: string
  repliers: InteractionRepliers
  requestId: string
}): Promise<void> {
  const blocks = buildResolvedDecisionBlocks({
    question: args.question,
    sensitive: args.sensitive,
    statusText: args.statusText,
  })
  const targets: { channel: string; ts: string }[] = []
  const seen = new Set<string>()
  const pushTarget = (channel: string, ts: string) => {
    const key = `${channel}:${ts}`

    if (seen.has(key)) return
    seen.add(key)
    targets.push({ channel, ts })
  }

  pushTarget(args.clickedTarget.channel, args.clickedTarget.ts)
  for (const ref of args.recordedRefs) {
    if (ref.workspaceId === args.slackWorkspaceId) pushTarget(ref.channel, ref.ts)
  }

  let clickedUpdated = false

  for (const target of targets) {
    try {
      await updateSlackMessage({
        token: args.botToken,
        channel: target.channel,
        ts: target.ts,
        text: args.fallbackText,
        blocks,
      })
      if (target.channel === args.clickedTarget.channel && target.ts === args.clickedTarget.ts) {
        clickedUpdated = true
      }
    } catch (error) {
      logError('slack.decision.update_error', error, {
        slack_workspace_id: args.slackWorkspaceId,
        slack_channel_id: target.channel,
        slack_message_ts: target.ts,
        request_id: args.requestId,
      })
    }
  }

  if (!clickedUpdated) {
    await args.repliers.reply({ replace_original: true, text: args.fallbackText, blocks })
  }
}

export async function reconcileSlackDecisionCards(
  request: {
    id: string
    question?: string
    slackMessages?: SlackDecisionMessageRef[]
    sensitive?: boolean
  },
  resolution: DecisionClosureMeta,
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
  })
  const seen = new Set<string>()
  const botTokens = new Map<string, string | null>()

  for (const ref of refs) {
    const key = `${ref.workspaceId}:${ref.channel}:${ref.ts}`

    if (seen.has(key)) continue
    seen.add(key)
    try {
      let token = botTokens.get(ref.workspaceId)

      if (token === undefined) {
        token = (await resolveSlackBotForWorkspace(ref.workspaceId))?.botToken ?? null
        botTokens.set(ref.workspaceId, token)
      }
      if (!token) continue
      await updateSlackMessage({
        token,
        channel: ref.channel,
        ts: ref.ts,
        text: copy.fallbackText,
        blocks,
      })
    } catch (error) {
      logError('slack.decision.reconcile_update_error', error, {
        slack_workspace_id: ref.workspaceId,
        slack_channel_id: ref.channel,
        slack_message_ts: ref.ts,
        request_id: request.id,
      })
    }
  }
}

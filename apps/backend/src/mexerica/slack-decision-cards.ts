import { recordInputRequestSlackMessage } from '@/lib/agent/db/pending-decision'
import { logError } from '@/lib/observability'
import { getSlackAgentThreadBySessionId } from '@/lib/slack/agent-bot'
import { postSlackMessage, updateSlackMessage } from '@/lib/slack/api'
import { resolveSlackBotForWorkspace } from '@/lib/slack/installations'

import {
  buildDecisionCardBlocks,
  buildDecisionFallbackText,
  buildResolvedDecisionBlocks,
} from './slack-decision-blocks'

import type { DecisionCardRequest } from './slack-decision-blocks'
import type { InputRequest, SlackDecisionMessageRef } from '@/lib/agent/db/pending-decision'
import type { InteractionRepliers } from '@/routes/slack/interaction-replies'

export {
  DECISION_CHOICE_ACTION_PREFIX,
  DECISION_OPEN_ACTION,
  MAX_SLACK_INLINE_OPTIONS,
  OWNER_ONLY_DECISION_CATEGORIES,
  buildDecisionCardBlocks,
  buildDecisionFallbackText,
  buildResolvedDecisionBlocks,
  canAnswerInlineInSlack,
  decisionOpenUrl,
  encodeDecisionChoiceValue,
  isDecisionChoiceAction,
  isDecisionOpenAction,
  parseDecisionChoiceValue,
} from './slack-decision-blocks'
export type { DecisionCardRequest, DecisionChoicePayload } from './slack-decision-blocks'

export async function publishDecisionToSlack(args: {
  sessionId: string
  ownerUserId: string
  teamId?: string
  request: DecisionCardRequest
}): Promise<SlackDecisionMessageRef | null> {
  try {
    const thread = await getSlackAgentThreadBySessionId(args.sessionId)

    if (
      !thread ||
      typeof thread.slackWorkspaceId !== 'string' ||
      !thread.slackWorkspaceId ||
      typeof thread.slackChannelId !== 'string' ||
      !thread.slackChannelId ||
      typeof thread.slackThreadTs !== 'string' ||
      !thread.slackThreadTs
    )
      return null
    const bot = await resolveSlackBotForWorkspace(thread.slackWorkspaceId)

    if (!bot) return null
    const posted = await postSlackMessage({
      token: bot.botToken,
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
    }

    await recordInputRequestSlackMessage(args.sessionId, args.ownerUserId, args.request.id, ref)

    return ref
  } catch (error) {
    logError('slack.decision.publish_failed', error, {
      session_id: args.sessionId,
      request_id: args.request.id,
    })

    return null
  }
}

export async function updateSlackDecisionMessages(args: {
  botToken: string
  slackWorkspaceId: string
  channelId: string
  messageTs?: string
  recordedRefs?: SlackDecisionMessageRef[]
  question?: string
  statusText: string
  fallbackText: string
  repliers: InteractionRepliers
  requestId: string
}): Promise<void> {
  const blocks = buildResolvedDecisionBlocks({
    question: args.question,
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

  if (args.messageTs) pushTarget(args.channelId, args.messageTs)
  for (const ref of args.recordedRefs ?? []) {
    if (ref.workspaceId === args.slackWorkspaceId) pushTarget(ref.channel, ref.ts)
  }

  if (targets.length === 0) {
    await args.repliers.reply({ replace_original: true, text: args.fallbackText, blocks })

    return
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
      if (target.channel === args.channelId && target.ts === args.messageTs) clickedUpdated = true
    } catch (error) {
      logError('slack.decision.update_error', error, {
        slack_workspace_id: args.slackWorkspaceId,
        slack_channel_id: target.channel,
        slack_message_ts: target.ts,
        request_id: args.requestId,
      })
    }
  }

  if (args.messageTs && !clickedUpdated) {
    await args.repliers.reply({ replace_original: true, text: args.fallbackText, blocks })
  }
}

export async function reconcileSlackDecisionCards(
  request: Pick<InputRequest, 'id' | 'question' | 'slackMessages'>,
  outcome: 'answered' | 'dismissed',
): Promise<void> {
  const refs = request.slackMessages

  if (!refs?.length) return
  const statusText = outcome === 'dismissed' ? 'Dismissed in Mexerica' : '✓ Answered in Mexerica'
  const blocks = buildResolvedDecisionBlocks({ question: request.question, statusText })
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
        text: statusText,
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

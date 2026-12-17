import { getConversationBySessionId } from '@/lib/agent/db'
import { findInputRequest } from '@/lib/agent/db/pending-decision'
import { logError } from '@/lib/observability'
import { getSlackAgentThreadBySessionId } from '@/lib/slack/agent-bot'
import { updateSlackMessage } from '@/lib/slack/api'

import { buildDecisionCardBlocks, buildDecisionFallbackText } from './slack-decision-blocks'
import {
  canApplyOpenCardUpdate,
  matchesRecordedSlackMessage,
  noteCardProgress,
  resolveVerifiedBotForTarget,
  runSerializedForCard,
  slackCardKey,
} from './slack-decision-reconcile'

import type { SlackDecisionMessageRef } from '@/lib/agent/db/pending-decision'

export async function refreshSingleSlackDecisionCard(args: {
  sessionId: string
  requestId: string
  teamId: string
  ref: SlackDecisionMessageRef
}): Promise<void> {
  const key = slackCardKey(args.ref)

  await runSerializedForCard(key, async () => {
    const fresh = await getConversationBySessionId(args.sessionId)

    if (!fresh || fresh.archivedAt) return
    const freshOpen = fresh.inputRequests?.find((entry) => entry.id === args.requestId)

    if (!freshOpen || !matchesRecordedSlackMessage(freshOpen.slackMessages, args.ref)) return
    const revision = freshOpen.revision ?? 0

    if (!canApplyOpenCardUpdate(key, revision)) return
    const bot = await resolveVerifiedBotForTarget({
      workspaceId: args.ref.workspaceId,
      channel: args.ref.channel,
      teamId: args.ref.teamId ?? args.teamId,
      conversationTeamId: fresh.teamId ?? args.teamId,
    })

    if (!bot) return
    await updateSlackMessage({
      token: bot.botToken,
      channel: args.ref.channel,
      ts: args.ref.ts,
      text: buildDecisionFallbackText(freshOpen),
      blocks: buildDecisionCardBlocks({
        sessionId: args.sessionId,
        teamId: args.teamId,
        request: freshOpen,
      }),
    })
    noteCardProgress(key, { revision })
  })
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

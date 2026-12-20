// Mexerica (MEP-901): sending a card update and falling back to a retry, kept apart from the retry
// queue in slack-decision-retry-store.ts so lib/agent/db can queue a retry without the Slack API.
import { logError } from '@/lib/observability'
import { updateSlackMessage } from '@/lib/slack/api'

import { tryClickedResponseUrlFallback } from './slack-decision-bot-access'
import { toReconcileDbError } from './slack-decision-errors'
import { queueReconcileRetry, shouldRetryCardUpdateError } from './slack-decision-retry-store'

import type { ReconcileRetryArgs } from './slack-decision-retry-store'
import type { SlackCardLeaseGuard } from './slack-decision-sync'
import type { SlackDecisionMessageRef } from '@/lib/agent/db/pending-decision'
import type { InteractionRepliers } from '@/lib/slack/interaction-replies'

export async function sendCardWithLeaseGuard(args: {
  lease: SlackCardLeaseGuard
  token: string
  ref: SlackDecisionMessageRef
  text: string
  blocks: unknown[]
  retry: ReconcileRetryArgs
  throwOnEnqueueFailure?: boolean
}): Promise<boolean> {
  const queueOrThrow = async (cause?: unknown): Promise<false> => {
    if (!(await queueReconcileRetry(args.retry)) && args.throwOnEnqueueFailure) {
      throw toReconcileDbError(
        'Failed to enqueue Slack decision card reconciliation retry',
        cause ?? new Error('retry_enqueue_failed'),
      )
    }

    return false
  }

  if (!(await args.lease.verifyLease()) || args.lease.isLost()) return queueOrThrow()
  try {
    await updateSlackMessage({
      token: args.token,
      channel: args.ref.channel,
      ts: args.ref.ts,
      text: args.text,
      blocks: args.blocks,
      signal: args.lease.signal,
    })
  } catch (error) {
    if (shouldRetryCardUpdateError(error, args.lease.isLost())) return queueOrThrow(error)
    throw error
  }
  if (args.lease.isLost()) return queueOrThrow()

  return true
}

export async function handleVerifiedTargetError(args: {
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
        ...args,
        channel: args.target.channel,
        teamId: args.target.teamId,
      })
    : 'skip'

  if (fallback === 'sent' || fallback === 'revoked') return
  if (fallback === 'retry' || shouldRetryCardUpdateError(args.error, args.lease.isLost())) {
    await queueReconcileRetry(args.retryPayload)
  }
}

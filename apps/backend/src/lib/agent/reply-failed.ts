// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.

import { claudeNotice } from '@/lib/claude-code-preview/acp-refusal-notice'
import { withOutdatedHint } from '@/lib/claude-code-preview/host-minimum-version'
import {
  runtimeUsageExhaustedMessage,
  turnFailureCause,
} from '@/lib/claude-code-preview/openab-acp-errors'
import { historyBeyondCompaction, userSetupFailure } from '@/lib/claude-code-preview/plain-failure'
import { runtimeLabel } from '@/lib/claude-code-preview/runtime-provider'
import { outOfUsageUntilReset } from '@/lib/claude-code-preview/runtime-refusal'
import { AppError } from '@/lib/errors'
import { notifyNudge } from '@/lib/push/notify-entry'
import { logError } from '@/lib/observability'
import { BRAND_NAME } from '@/mexerica/brand'
import { isChromeModelRefused } from '@/mexerica/chrome-extension/model-refusal'
import { accountLanguage, fillTemplate, pushTemplate } from '@/mexerica/push-copy'
import { replyFailureReason } from '@/mexerica/reply-failure/reason'

import { getConversationBySessionId } from './db'
import { clearReplyFailed, pushTimelineEvent } from './db/participants'
import { agentConversations } from './db/shared'

import type { AgentConversation } from './db'
import type { Collection } from 'mongodb'

/** How long a Bot's owner, once told its agent is signed out, is not told again. */
const SIGNED_OUT_NOTICE_MS = 6 * 3_600_000

/** The one field this file keeps on a Bot: when its owner was last told it is signed out. */
const signedOutNotices = () =>
  agentConversations() as unknown as Collection<{ sessionId: string; signedOutNoticeAt?: Date }>

/**
 * #4179: a channel reply failed because the Bot is signed out, and its owner may not be in
 * that channel. They are told the way a Trigger paused for a sign-in tells its owner (#3195),
 * once, and not again for SIGNED_OUT_NOTICE_MS however often the channel wakes it.
 */
async function tellOwnerSignedOut(
  agent: AgentConversation,
  error: unknown,
  notify: typeof notifyNudge,
) {
  if (!agent.teamId) return
  const now = new Date()
  const claimed = await signedOutNotices().updateOne(
    {
      sessionId: agent.sessionId,
      $or: [
        { signedOutNoticeAt: { $exists: false } },
        { signedOutNoticeAt: { $lt: new Date(now.getTime() - SIGNED_OUT_NOTICE_MS) } },
      ],
    },
    { $set: { signedOutNoticeAt: now } },
  )

  if (claimed.modifiedCount === 0) return
  const label = agent.agentRuntime ? `${runtimeLabel(agent.agentRuntime)} ` : ''
  const reason = withOutdatedHint(`its ${label}sign-in is no longer valid.`, error)
  const agentName = agent.title || `${BRAND_NAME} agent`

  const language = await accountLanguage(agent.userId)

  notify([agent.userId], {
    kind: 'needs_you',
    sessionId: agent.sessionId,
    teamId: agent.teamId,
    title: pushTemplate(language, 'botSignedOutTitle'),
    body: fillTemplate(pushTemplate(language, 'botSignedOutBody'), {
      agent: agentName,
      reason: reason ?? '',
    }),
  })
}

/** When the agent's spent usage is back, if its runtime reports it. */
export async function usageResetsAtOf(
  agent: Pick<AgentConversation, 'teamId' | 'userId' | 'runtimeId'>,
): Promise<string | undefined> {
  if (!agent.teamId || !agent.runtimeId) return undefined
  // Lazy so importing this does not pull in the runtime graph.
  const { usageResetsAt } = await import('@/lib/claude-code-preview/runtime-catalog')

  return usageResetsAt(agent.teamId, agent.userId, agent.runtimeId)
}

/** How long after such a failure a post does not wake the agent: another try then finds it fixed or fails once more. */
const QUIET_MS = 10 * 60_000

/**
 * Whether the agent's last turn in the channel failed a moment ago as the next would: too long for
 * its model (#6296), until it is moved or its session is replaced, rejected by its provider, on a
 * runtime that is gone, or out of usage no wait of the queue ends. A post does not wake it to fail
 * again, and nothing has to clear the record for it to be woken. A person's post still tries the
 * last three: they may have fixed it, and they wait for an answer.
 */
export const lastTurnFailsAgain = (
  channel: Pick<AgentConversation, 'timelineEvents'>,
  agentId: string,
  fromAgent: boolean,
) =>
  channel.timelineEvents?.some(
    (event) =>
      event.kind === 'agent_reply_failed' &&
      event.agentId === agentId &&
      (event.cause === 'context_too_long' ||
        (fromAgent &&
          (event.cause === 'provider_rejected' ||
            event.cause === 'runtime_gone' ||
            event.cause === 'usage_limit'))) &&
      Date.now() - new Date(event.at).getTime() < QUIET_MS,
  ) === true

/**
 * A provider's rejection that names no status or reason, as OpenCode relays it once it will not
 * retry. It may be a request we built wrong, so it stays reported as a failure.
 */
const PROVIDER_REJECTED = /^request rejected by model provider$/iu

/** What the record says of the failure, when something later depends on it. */
function recordedCause(error: unknown, gaveUp: boolean) {
  // A history beyond compaction had its session replaced, so the next post must wake the agent.
  if (userSetupFailure(error) === 'context_too_long' && !historyBeyondCompaction(error))
    return 'context_too_long' as const
  // A limit that resets holds the queue instead, and the Bot's presence reads that, until the
  // queue gives up on it.
  if (runtimeUsageExhaustedMessage(error) && (gaveUp || !outOfUsageUntilReset(error)))
    return 'usage_limit' as const
  if (PROVIDER_REJECTED.test(claudeNotice(error) ?? '')) return 'provider_rejected' as const
  if (error instanceof AppError && error.code === 'runtime_not_found')
    return 'runtime_gone' as const

  return undefined
}

/**
 * An agent a post woke could not reply: the channel keeps one record per agent, the latest, so
 * moving the agent wakes it there again (wakeWhereReplyFailed). A signed-out Bot's owner is told.
 */
export async function noteReplyFailed(
  channelId: string,
  agentId: string,
  error: unknown,
  notify = notifyNudge,
  gaveUp = false,
) {
  const cause = recordedCause(error, gaveUp)

  try {
    await clearReplyFailed(channelId, agentId)
    await agentConversations().updateOne(
      { sessionId: channelId },
      {
        $push: pushTimelineEvent({
          kind: 'agent_reply_failed',
          at: new Date(),
          actorId: 'system',
          agentId,
          ...(cause && { cause }),
          reason: replyFailureReason(error),
        }),
      },
    )
  } catch {
    // The failure itself is already logged; a lost record must not fail the post.
  }
  if (isChromeModelRefused(error)) {
    const { postModelRefusal } = await import('@/mexerica/chrome-extension/refusal-post')

    await postModelRefusal(channelId, agentId, error.code).catch((cause: unknown) => {
      logError('agent.channel.model_refusal_post_failed', cause, { channel_id: channelId })
    })
  }
  // A CLI that cannot start is not a sign-in to renew.
  if (userSetupFailure(error) === 'agent_cli_unstartable' || turnFailureCause(error) !== 'auth')
    return
  const agent = await getConversationBySessionId(agentId).catch(() => null)

  if (agent) await tellOwnerSignedOut(agent, error, notify).catch(() => undefined)
}

/**
 * Mexerica (MEP-430): the agent's computer dropped mid-turn and the turn is not sent again, so
 * each channel that woke it keeps the record, as for any other reply that failed.
 */
export async function noteIfComputerDropped(
  finishReason: string | undefined,
  channelIds: readonly (string | undefined)[],
  agentId: string,
) {
  if (finishReason !== 'local-connection-lost') return
  for (const channelId of new Set(channelIds))
    if (channelId)
      await noteReplyFailed(
        channelId,
        agentId,
        new AppError(503, 'runtime_offline', 'The computer is offline.'),
      )
}

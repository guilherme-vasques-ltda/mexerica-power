// MEP-796: expiration belongs to the timeline, outside the model transcript.
import { pushTimelineEvent } from '@/lib/agent/db/participants'
import { agentConversations } from '@/lib/agent/db/shared'
import { AppError } from '@/lib/errors'
import { logEvent } from '@/lib/observability'

import { computerWaits } from './store'
import { findComputerWait, settleComputerWait } from './transitions'

import type { ComputerWait } from './store'
import type { PendingUserMessage } from '@/lib/agent/pending-message-types'

/** Independently retryable after the terminal state commits. */
export async function publishComputerWaitExpiry(wait: ComputerWait): Promise<void> {
  if (wait.status !== 'expired' || wait.noticedAt || !wait.terminalAt) return
  await agentConversations().updateOne(
    {
      sessionId: wait.sessionId,
      userId: wait.ownerUserId,
      teamId: wait.teamId,
      'timelineEvents.waitId': { $ne: wait._id },
    },
    {
      $push: pushTimelineEvent({
        kind: 'computer_wait_expired',
        waitId: wait._id,
        at: wait.terminalAt,
        actorId: wait.actorUserId,
      }),
    },
  )
  await computerWaits().updateOne({ _id: wait._id }, { $set: { noticedAt: new Date() } })
  logEvent('info', 'agent.computer_wait.expired', { wait_id: wait._id, session_id: wait.sessionId })
}

export async function keepUndeliveredComputerWait(
  message: PendingUserMessage & { computerWait: NonNullable<PendingUserMessage['computerWait']> },
  reason: string,
  now = new Date(),
): Promise<void> {
  const wait = await findComputerWait(message.computerWait.waitId)

  if (!wait || wait.status !== 'waiting') return
  const expired = wait.expiresAt <= now
  const ended = await settleComputerWait(
    wait._id,
    expired ? 'expired' : 'failed',
    expired ? 'computer_wait_deadline' : reason,
    now,
  )

  if (ended) await publishComputerWaitExpiry(ended)
}

const PERMANENT_WAIT_REJECTIONS = new Set([
  'computer_wait_unsupported',
  'computer_wait_target_changed',
  'conversation_read_only',
])

export async function rejectWaitingComputerWait(
  message: PendingUserMessage,
  error: unknown,
  now = new Date(),
): Promise<boolean> {
  if (!message.computerWait || !(error instanceof AppError)) return false
  if (!PERMANENT_WAIT_REJECTIONS.has(error.code)) return false
  await keepUndeliveredComputerWait(
    message as PendingUserMessage & {
      computerWait: NonNullable<PendingUserMessage['computerWait']>
    },
    error.code,
    now,
  )

  return true
}

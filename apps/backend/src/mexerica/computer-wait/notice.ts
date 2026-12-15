// MEP-796: a held send that will not run is said once in its conversation. Unlike an
// ordinary undelivered send, the message itself is not written there: it never reached
// the agent, so it must not join what the agent reads next. Its sender gets it back as a
// draft from the record instead.
import { appendConversationMessages } from '@/lib/agent/db'
import { systemSender } from '@/lib/agent/message-metadata'
import { logError, logEvent } from '@/lib/observability'

import { findComputerWait, settleComputerWait } from './transitions'

import type { PendingUserMessage } from '@/lib/agent/pending-message-types'

export const COMPUTER_WAIT_EXPIRED_REASON =
  'was not sent: the computer running this agent did not come back within 24 hours.'

const DRAFT_HINT = 'Its sender can prepare a draft to send it again.'

/**
 * Settles the record of a held send that will not run, expired when its deadline passed and
 * failed otherwise, and says so in the conversation. Whoever settles it says it, so a sweep and
 * a queue racing for the same send write one notice.
 */
export async function keepUndeliveredComputerWait(
  data: { userId: string; teamId?: string; targetSessionId: string },
  message: PendingUserMessage & { computerWait: NonNullable<PendingUserMessage['computerWait']> },
  reason: string,
  now = new Date(),
): Promise<void> {
  const { waitId, expiresAt } = message.computerWait
  const expired = Date.parse(expiresAt) <= now.getTime()
  const settled = await settleComputerWait(
    waitId,
    expired ? 'expired' : 'failed',
    expired ? 'computer_wait_deadline' : reason,
    now,
  )

  // Another path settled it first and said so; a record that is gone is still said here.
  if (!settled && (await findComputerWait(waitId))) return
  await sayComputerWaitUndelivered(data, { waitId, messageId: message.id }, expired, reason)
}

/** The conversation's one line about a held send that did not run, by whoever settled it. */
export async function sayComputerWaitUndelivered(
  data: { userId: string; teamId?: string; targetSessionId: string },
  sent: { waitId: string; messageId: string },
  expired: boolean,
  reason = COMPUTER_WAIT_EXPIRED_REASON,
): Promise<void> {
  const { waitId, messageId } = sent

  logEvent('info', expired ? 'agent.computer_wait.expired' : 'agent.computer_wait.failed', {
    wait_id: waitId,
    session_id: data.targetSessionId,
    message_id: messageId,
  })
  if (!data.teamId) return
  const text = expired
    ? `A message ${COMPUTER_WAIT_EXPIRED_REASON} ${DRAFT_HINT}`
    : `A message held for this agent's computer ${reason} ${DRAFT_HINT}`

  await appendConversationMessages({
    sessionId: data.targetSessionId,
    userId: data.userId,
    teamId: data.teamId,
    messages: [
      {
        id: `${messageId}-undelivered`,
        role: 'user',
        parts: [{ type: 'text', text }],
        metadata: systemSender('nuphos', 'Nuphos'),
      },
    ],
  }).catch((error: unknown) => {
    logError('agent.computer_wait.notice_failed', error, {
      session_id: data.targetSessionId,
      wait_id: waitId,
    })
  })
}

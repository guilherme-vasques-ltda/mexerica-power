// MEP-796 §7.2/§12.4: an ordinary send already queued for an offline computer, still in its
// short grace or waiting behind one, becomes a 24-hour held send at its own sender's request.
// It keeps its place and its id: the queue entry is swapped for the held reference in place,
// only if it is still exactly as read. The session claim is held throughout, so no turn can
// start the ordinary copy meanwhile; a launch that read it earlier finds the record and stops
// (session-queue-turn.ts). If the swap loses, the record closes without a draft: the
// message went its ordinary way.
import { agentMessages } from '@/lib/agent/db'
import { canReplyIn, usableConversationComputer } from '@/lib/agent/devices/conversation-computer'
import { parseLocalRuntimeId } from '@/lib/agent/devices/local-runtime/address'
import { listPendingUserMessages } from '@/lib/agent/pending-queue'
import { replacePendingEntry } from '@/lib/agent/pending-replace'
import { openSignInRequest } from '@/lib/agent/sign-in-request'
import { turnRunner } from '@/lib/agent/turn-runner'
import { AppError } from '@/lib/errors'
import { logEvent } from '@/lib/observability'

import { computerWaitNotEligible } from './admission'
import { releaseAttachments, retainAttachments, uploadParts } from './attachments'
import { nextQueueSequence } from './sequence'
import {
  COMPUTER_WAIT_DRAFT_RETENTION_MS,
  COMPUTER_WAIT_MAX_MS,
  acceptComputerWait,
  computerWaitConflict,
  computerWaits,
  settled,
  stampComputerWait,
} from './store'

import type { ComputerWait } from './store'
import type { AgentConversation } from '@/lib/agent/db'
import type { PendingUserMessage } from '@/lib/agent/pending-message-types'

const alreadyStarted = () =>
  new AppError(409, 'computer_wait_already_started', 'This message has already started sending')

const receipt = (wait: ComputerWait) => ({
  status: 'queued' as const,
  waitId: wait._id,
  intentId: wait.intentId,
  messageId: wait.messageId,
  expiresAt: wait.expiresAt.toISOString(),
  serverNow: new Date().toISOString(),
})

/** A queued send its sender may hold: theirs, from the app, a new message, nothing answered. */
function promotable(item: PendingUserMessage | undefined, owner: string, userId: string) {
  if (!item) throw new AppError(404, 'not_found', 'This message is no longer waiting')
  const parts = item.chat?.message.parts ?? []

  if (
    item.source !== 'app' ||
    !item.chat ||
    item.computerWait ||
    item.answers ||
    item.chat.decisionReplyTo ||
    (item.actorUserId ?? owner) !== userId ||
    parts.length === 0 ||
    parts.some(({ type }: { type: string }) => type !== 'text' && type !== 'transfer-upload')
  )
    throw computerWaitNotEligible()

  return item as PendingUserMessage & { chat: NonNullable<PendingUserMessage['chat']> }
}

/**
 * Its place in the durable order. A send queued before sequencing takes a place just ahead of
 * the first sequenced entry behind it, so a restore from its record lands where it is now.
 */
async function placeOf(
  item: PendingUserMessage,
  queue: PendingUserMessage[],
  scope: { owner: string; sessionId: string; teamId: string },
) {
  if (typeof item.queueSequence === 'number') return item.queueSequence
  const behind = queue
    .slice(queue.indexOf(item) + 1)
    .find((entry) => typeof entry.queueSequence === 'number')?.queueSequence

  return typeof behind === 'number'
    ? behind - 0.5
    : await nextQueueSequence(scope.owner, scope.sessionId, scope.teamId)
}

async function abandon(wait: ComputerWait) {
  const now = new Date()
  const closed = await computerWaits().findOneAndUpdate(
    { _id: wait._id, status: 'waiting' },
    {
      $set: { status: 'failed', terminalReason: 'promotion_conflict', ...settled(now) },
      $unset: { item: '' },
    },
  )

  if (closed) await releaseAttachments(closed, now)
}

export async function promoteQueuedSend(args: {
  conversation: AgentConversation
  userId: string
  messageId: string
  intentId: string
  expectedRuntimeId?: string
}) {
  const { conversation, userId, messageId, intentId } = args
  const { teamId, runtimeId, sessionId, userId: owner } = conversation

  if (
    !teamId ||
    !runtimeId ||
    !parseLocalRuntimeId(runtimeId) ||
    (args.expectedRuntimeId && args.expectedRuntimeId !== runtimeId) ||
    openSignInRequest(conversation)
  )
    throw computerWaitNotEligible()
  if (
    !(await canReplyIn(conversation, userId)) ||
    !(await usableConversationComputer(conversation, userId))
  )
    throw new AppError(403, 'conversation_read_only', 'You can only view this conversation')
  const prior = await computerWaits().findOne({ teamId, sessionId, actorUserId: userId, intentId })

  if (prior) {
    if (prior.messageId !== messageId) throw computerWaitConflict()
    if (prior.terminalReason === 'promotion_conflict') throw alreadyStarted()

    return receipt(prior)
  }
  // No turn starts while this holds the session: the ordinary copy cannot run under it.
  const release = await turnRunner.claimAgentRunForSession(owner, sessionId)

  if (!release)
    throw new AppError(
      409,
      'computer_wait_session_busy',
      'The agent is busy with another message. Try again when it finishes.',
    )
  try {
    const queue = await listPendingUserMessages(owner, sessionId)
    const item = promotable(
      queue.find((entry) => entry.id === messageId),
      owner,
      userId,
    )

    if (
      await agentMessages().findOne(
        { sessionId, userId: owner, messageId },
        { projection: { _id: 1 } },
      )
    )
      throw alreadyStarted()
    const until = new Date(Date.now() + COMPUTER_WAIT_MAX_MS + COMPUTER_WAIT_DRAFT_RETENTION_MS)
    const attachments = await retainAttachments(
      { teamId, sessionId, actorUserId: userId, messageId },
      uploadParts(item.chat.message.parts),
      until,
    )
    // The short grace's bookkeeping stays behind: the held send keeps its own deadline.
    const {
      offlineSince: _offline,
      attempts: _attempts,
      retryAfter: _retry,
      refusedAt: _refused,
      usageHold: _usage,
      ...rest
    } = item
    const wait = await acceptComputerWait({
      teamId,
      sessionId,
      ownerUserId: owner,
      actorUserId: userId,
      intentId,
      runtimeId,
      runtimeLabel: conversation.runtimeLabel,
      item: { ...rest, chat: { ...item.chat, localTools: false } },
      queueSequence: await placeOf(item, queue, { owner, sessionId, teamId }),
      attachments,
      promoted: true,
    })

    if (!(await replacePendingEntry(owner, sessionId, item, stampComputerWait(wait.item!, wait)))) {
      await abandon(wait)
      throw alreadyStarted()
    }
    logEvent('info', 'agent.computer_wait.promoted', {
      wait_id: wait._id,
      session_id: sessionId,
      runtime_id: runtimeId,
    })

    return receipt(wait)
  } finally {
    // Letting go starts the queue again, now with the held reference in its place.
    release()
  }
}

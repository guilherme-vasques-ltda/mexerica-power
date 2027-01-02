// MEP-796 §7.2/§12.4: an ordinary send already queued for an offline computer, still in its
// short grace or waiting behind one, becomes a 24-hour held send at its own sender's request.
// It keeps its place and its id: the queue entry is swapped for the held reference in place,
// only if it is still exactly as read. The session claim is held throughout, so no turn can
// start the ordinary copy meanwhile; a launch that read it earlier finds the record and stops
// (session-queue-turn.ts). If the swap loses, the record closes without a draft: the
// message went its ordinary way.
import { MongoServerError } from 'mongodb'

import { agentMessages, getConversationBySessionId } from '@/lib/agent/db'
import { canReplyIn, usableConversationComputer } from '@/lib/agent/devices/conversation-computer'
import { parseLocalRuntimeId } from '@/lib/agent/devices/local-runtime/address'
import { listPendingUserMessages } from '@/lib/agent/pending-queue'
import { ackAndVerifyStamp, readMoveEpoch, replacePendingEntry } from '@/lib/agent/pending-replace'
import { openSignInRequest } from '@/lib/agent/sign-in-request'
import { turnRunner } from '@/lib/agent/turn-runner'
import { mongo } from '@/lib/db'
import { AppError } from '@/lib/errors'
import { logEvent } from '@/lib/observability'

import { computerWaitNotEligible } from './admission'
import { readyUploadParts, retainAttachments, uploadParts } from './attachments'
import {
  abandonPromotion,
  alreadyStarted,
  notWaiting,
  queuedStampState,
  receipt,
  resolvePriorPromotion,
  sessionBusy,
  throwIfCancelledOrStarted,
} from './promotion-guards'
import { settleStampedPromotion } from './reorder-fence'
import {
  isEligibleWaitPart,
  promotionOriginalOf,
  restorePromotedItem,
  unwrapUploadPart,
} from './rules'
import { nextQueueSequence } from './sequence'
import {
  COMPUTER_WAIT_DRAFT_RETENTION_MS,
  COMPUTER_WAIT_MAX_MS,
  acceptComputerWait,
  computerWaitConflict,
  computerWaits,
  stampComputerWait,
} from './store'

import type { AgentConversation } from '@/lib/agent/db'
import type { PendingUserMessage } from '@/lib/agent/pending-message-types'

/** A queued send its sender may hold: theirs, from the app, a new message, nothing answered. */
function promotable(item: PendingUserMessage | undefined, owner: string, userId: string) {
  if (!item) throw notWaiting()
  const parts = item.chat?.message.parts ?? []

  if (
    item.source !== 'app' ||
    !item.chat ||
    item.computerWait ||
    item.answers ||
    item.chat.decisionReplyTo ||
    (item.chat.message.metadata as { turnKind?: unknown } | undefined)?.turnKind ===
      'plan-approval' ||
    (item.actorUserId ?? owner) !== userId ||
    parts.length === 0 ||
    parts.some((part) => !isEligibleWaitPart(part))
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

  if (typeof behind !== 'number')
    return await nextQueueSequence(scope.owner, scope.sessionId, scope.teamId)
  const previous = await computerWaits().findOne(
    {
      teamId: scope.teamId,
      sessionId: scope.sessionId,
      queueSequence: { $gt: behind - 1, $lt: behind },
    },
    { sort: { queueSequence: -1 }, projection: { queueSequence: 1 } },
  )

  return ((previous?.queueSequence ?? behind - 1) + behind) / 2
}

function normalizedMessageParts(
  parts: readonly unknown[],
  uploads: ReturnType<typeof uploadParts>,
  attachments: Awaited<ReturnType<typeof retainAttachments>>,
) {
  const files = readyUploadParts(uploads, attachments)
  let uploadIndex = 0

  return parts.map((part) => (unwrapUploadPart(part) ? files[uploadIndex++] : part))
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
  const priorReceipt = await resolvePriorPromotion({
    teamId,
    sessionId,
    owner,
    userId,
    messageId,
    intentId,
  })

  if (priorReceipt) return priorReceipt
  // No turn starts while this holds the session: the ordinary copy cannot run under it.
  const release = await turnRunner.claimAgentRunForSession(owner, sessionId)

  if (!release) throw sessionBusy()
  try {
    const latest = await getConversationBySessionId(sessionId)

    if (latest?.runtimeId !== runtimeId || latest.userId !== owner || latest.teamId !== teamId)
      throw computerWaitNotEligible()
    const moveEpoch = await readMoveEpoch(owner, sessionId, messageId)

    if (moveEpoch === null)
      throw new AppError(503, 'computer_wait_storage_unavailable', 'Computer waits are unavailable')
    const queue = await listPendingUserMessages(owner, sessionId)
    const existing = queue.find((entry) => entry.id === messageId)
    const item = promotable(existing, owner, userId)

    if (
      await agentMessages().findOne(
        { sessionId, userId: owner, messageId },
        { projection: { _id: 1 } },
      )
    )
      throw alreadyStarted()
    const until = new Date(Date.now() + COMPUTER_WAIT_MAX_MS + COMPUTER_WAIT_DRAFT_RETENTION_MS)
    const uploads = uploadParts(item.chat.message.parts)
    // The short grace's bookkeeping stays behind: the held send keeps its own deadline.
    const {
      offlineSince: _offline,
      awayTries: _away,
      retryAfter: _retry,
      refusedAt: _refused,
      usageHold: _usage,
      memoryHold: _memory,
      ...unmarked
    } = item
    // Its tries stay numbered: the agent may have been about to get one (queue-delivery).
    const rest = { ...unmarked, ...(item.attempts && { awayTries: item.attempts }) }
    const queueSequence = await placeOf(item, queue, { owner, sessionId, teamId })

    if ((await readMoveEpoch(owner, sessionId, messageId)) !== moveEpoch) throw alreadyStarted()
    const wait = await mongo
      .withSession((session) =>
        session.withTransaction(async () => {
          const attachments = await retainAttachments(
            { teamId, sessionId, actorUserId: userId, messageId },
            uploads,
            until,
            session,
          )
          const normalizedParts = normalizedMessageParts(
            item.chat.message.parts,
            uploads,
            attachments,
          )

          return await acceptComputerWait(
            {
              teamId,
              sessionId,
              ownerUserId: owner,
              actorUserId: userId,
              intentId,
              runtimeId,
              runtimeLabel: conversation.runtimeLabel,
              item: {
                ...rest,
                chat: {
                  ...item.chat,
                  message: {
                    ...item.chat.message,
                    parts: normalizedParts as typeof item.chat.message.parts,
                  },
                  localTools: false,
                },
              },
              promotionOriginal: promotionOriginalOf(item),
              queueSequence,
              attachments,
              promoted: true,
              moveEpoch,
            },
            new Date(),
            session,
          )
        }),
      )
      .catch((error: unknown) => {
        if (error instanceof MongoServerError && error.code === 11000) throw computerWaitConflict()
        throw error
      })

    const beforeSwap = await computerWaits().findOne(
      { _id: wait._id },
      { projection: { status: 1 } },
    )

    if (beforeSwap?.status !== 'waiting')
      await throwIfCancelledOrStarted(wait, owner, sessionId, messageId)
    const stamped = stampComputerWait(wait.item!, wait)

    if (
      !(await replacePendingEntry(owner, sessionId, item, stamped, { messageId, epoch: moveEpoch }))
    ) {
      const checkStamp = () => queuedStampState(owner, sessionId, messageId, wait._id)
      const firstCheck = await checkStamp()

      if (firstCheck === 'unknown') throw sessionBusy()
      if (firstCheck === 'missing') {
        if (await abandonPromotion(wait)) {
          await throwIfCancelledOrStarted(wait, owner, sessionId, messageId)
        }
        const secondCheck = await checkStamp()

        if (secondCheck === 'unknown') throw sessionBusy()
        if (secondCheck === 'missing') {
          await throwIfCancelledOrStarted(wait, owner, sessionId, messageId)
        }
      }
    }
    const settledPromotion = await settleStampedPromotion(wait._id, () =>
      ackAndVerifyStamp(owner, sessionId, messageId, wait._id),
    )

    if (settledPromotion.status === 'missing') {
      if (await abandonPromotion(wait)) {
        await throwIfCancelledOrStarted(wait, owner, sessionId, messageId)
      }
      await throwIfCancelledOrStarted(wait, owner, sessionId, messageId)
    }
    if (settledPromotion.status !== 'settled') {
      const current = settledPromotion.wait

      if (current?.status === 'failed' && current.terminalReason === 'promotion_conflict') {
        await replacePendingEntry(owner, sessionId, stamped, restorePromotedItem(current) ?? item)
      }
      if (settledPromotion.status === 'busy') throw sessionBusy()
      await throwIfCancelledOrStarted(wait, owner, sessionId, messageId)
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

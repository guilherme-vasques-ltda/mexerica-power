import { randomUUID } from 'node:crypto'
import { setTimeout as delay } from 'node:timers/promises'

import { removePendingUserMessage } from '@/lib/agent/pending-messages'
import { listPendingUserMessages } from '@/lib/agent/pending-queue'
import { replacePendingEntry } from '@/lib/agent/pending-replace'
import { AppError } from '@/lib/errors'

import { releaseAttachments } from './attachments'
import { computerWaitPinned } from './rules'
import { computerWaitConflict, computerWaits, settled, stampComputerWait } from './store'
import { cancelComputerWait, findComputerWait } from './transitions'

import type { ComputerWait } from './store'
import type { PendingUserMessage } from '@/lib/agent/pending-message-types'

export const alreadyStarted = () =>
  new AppError(409, 'computer_wait_already_started', 'This message has already started sending')

export const notWaiting = () => new AppError(404, 'not_found', 'This message is no longer waiting')

export const expiredWait = () =>
  new AppError(409, 'computer_wait_expired', 'This message waited 24 hours and was not sent')

export const REORDER_FENCE_MS = 10_000

export const reorderFenced = (wait: ComputerWait, wallNow = Date.now()) =>
  Boolean(
    wait.reorderPendingOp &&
    wait.reorderPendingAt &&
    wallNow - wait.reorderPendingAt.getTime() < REORDER_FENCE_MS,
  )

export async function rollbackRepaired(
  wait: ComputerWait,
  ref: PendingUserMessage,
  copy: PendingUserMessage | undefined,
  now: Date,
) {
  const current = await findComputerWait(wait._id)

  if (
    copy &&
    ((current?.status === 'failed' && current.terminalReason === 'promotion_conflict') ||
      (current?.status === 'waiting' && reorderFenced(current)))
  ) {
    await replacePendingEntry(wait.ownerUserId, wait.sessionId, ref, copy)
  } else if (!current || current.status !== 'waiting' || current.expiresAt <= now) {
    await removePendingUserMessage(wait.ownerUserId, wait.sessionId, wait.messageId, wait._id)
  }
}

export async function cancelHeldWait(
  waitId: string,
  userId: string,
  promotionPending = false,
): Promise<boolean> {
  const outcome = await cancelComputerWait(waitId, userId)

  if (outcome === 'expired' || outcome === 'gone') {
    const current = await findComputerWait(waitId)

    if (
      current?.terminalReason === 'promotion_conflict' ||
      (promotionPending && (!current || current.promotionPending))
    )
      return false
  }
  if (outcome === 'gone') throw notWaiting()
  if (outcome === 'started') throw alreadyStarted()
  if (outcome === 'expired') throw expiredWait()

  return true
}

export async function lockReorderedPromotions(
  ownerUserId: string,
  sessionId: string,
  movedIds: readonly string[],
): Promise<string | null> {
  if (movedIds.length === 0) return null
  const committed = await computerWaits().findOne(
    {
      ownerUserId,
      sessionId,
      messageId: { $in: [...movedIds] },
      status: 'waiting',
      promotionPending: { $ne: true },
    },
    { projection: { _id: 1 } },
  )

  if (committed) throw computerWaitPinned()
  const op = randomUUID()
  const res = await computerWaits().updateMany(
    {
      ownerUserId,
      sessionId,
      messageId: { $in: [...movedIds] },
      status: 'waiting',
      promotionPending: true,
    },
    { $set: { reorderPendingOp: op, reorderPendingAt: new Date() } },
  )

  return res.modifiedCount > 0 ? op : null
}

export async function unlockReorderedPromotions(
  ownerUserId: string,
  sessionId: string,
  movedIds: readonly string[],
  op: string | null,
): Promise<void> {
  if (!op || movedIds.length === 0) return
  await computerWaits().updateMany(
    { ownerUserId, sessionId, messageId: { $in: [...movedIds] }, reorderPendingOp: op },
    { $unset: { reorderPendingOp: '', reorderPendingAt: '' } },
  )
}

export async function findCancelableWait(
  teamId: string | undefined,
  sessionId: string,
  userId: string,
  messageId: string,
) {
  if (!teamId) return null

  return await computerWaits().findOne(
    {
      teamId,
      sessionId,
      actorUserId: userId,
      messageId,
      terminalReason: { $ne: 'promotion_conflict' },
      // An expired or failed pre-swap promotion never held the Redis entry.
      $or: [
        { promotionPending: { $ne: true } },
        { status: 'waiting', expiresAt: { $gt: new Date() } },
      ],
    },
    { projection: { _id: 1, promoted: 1, promotionPending: 1 } },
  )
}

export const receipt = (wait: ComputerWait) => ({
  status: 'queued' as const,
  waitId: wait._id,
  intentId: wait.intentId,
  messageId: wait.messageId,
  expiresAt: wait.expiresAt.toISOString(),
  serverNow: new Date().toISOString(),
})

function assertPriorUsable(prior: ComputerWait, messageId: string) {
  if (prior.messageId !== messageId) throw computerWaitConflict()
  if (prior.terminalReason === 'promotion_conflict') throw alreadyStarted()
  if (prior.status === 'cancelled') throw notWaiting()
}

/** Closes a newly committed wait when the Redis swap loses to an ordinary send. */
export async function abandonPromotion(wait: ComputerWait): Promise<boolean> {
  if (wait.item) {
    // Revert any already-stamped queue reference before closing Mongo so deletes see the ordinary copy.
    await replacePendingEntry(
      wait.ownerUserId,
      wait.sessionId,
      stampComputerWait(wait.item, wait),
      wait.item,
    )
  }
  const now = new Date()
  const closed = await computerWaits().findOneAndUpdate(
    { _id: wait._id, status: 'waiting', promotionPending: true },
    {
      $set: { status: 'failed', terminalReason: 'promotion_conflict', ...settled(now) },
      $unset: {
        item: '',
        promotionPending: '',
        queueSequence: '',
        reorderPendingOp: '',
        reorderPendingAt: '',
      },
    },
  )

  if (!closed) return false
  if (closed.item) {
    // If sweeper stamped Redis between step 1 and the atomic close, restore the ordinary entry.
    await replacePendingEntry(
      closed.ownerUserId,
      closed.sessionId,
      stampComputerWait(closed.item, closed),
      closed.item,
    )
  }
  await releaseAttachments(closed, now)

  return true
}

/** Closes stalled pre-swap promotions whose un-stamped queue entries moved to new slots. */
export async function abandonReorderedPromotions(
  ownerUserId: string,
  sessionId: string,
  movedIds: readonly string[],
): Promise<void> {
  if (movedIds.length === 0) return
  const pending = await computerWaits()
    .find({
      ownerUserId,
      sessionId,
      messageId: { $in: [...movedIds] },
      status: 'waiting',
      promotionPending: true,
    })
    .toArray()

  for (const wait of pending) await abandonPromotion(wait)
}

/** Waits briefly for an in-flight promotion of the same intent to finish its Redis swap. */
export async function resolvePriorPromotion(args: {
  teamId: string
  sessionId: string
  owner: string
  userId: string
  messageId: string
  intentId: string
}) {
  const { teamId, sessionId, owner, userId, messageId, intentId } = args
  const filter = { teamId, sessionId, actorUserId: userId, intentId }
  let prior = await computerWaits().findOne(filter)

  if (!prior) return null
  for (
    let attempt = 0;
    attempt < 25 && prior?.status === 'waiting' && prior.promotionPending;
    attempt++
  ) {
    assertPriorUsable(prior, messageId)
    await delay(20)
    prior = await computerWaits().findOne(filter)
  }
  if (!prior) return null
  assertPriorUsable(prior, messageId)
  if (prior.status === 'waiting' && prior.promotionPending) {
    const live = (await listPendingUserMessages(owner, sessionId)).find(
      (entry) => entry.id === messageId,
    )

    if (live?.computerWait?.waitId !== prior._id) {
      prior = await computerWaits().findOne(filter)
      if (!prior) return null
      assertPriorUsable(prior, messageId)
      if (prior.status === 'waiting' && prior.promotionPending) {
        throw new AppError(
          409,
          'computer_wait_session_busy',
          'The agent is busy with another message. Try again when it finishes.',
        )
      }

      return receipt(prior)
    }
    const updated = await computerWaits().findOneAndUpdate(
      { _id: prior._id, status: 'waiting' },
      { $unset: { promotionPending: '' } },
      { returnDocument: 'after' },
    )

    if (updated) return receipt(updated)
    prior = await computerWaits().findOne(filter)
    if (!prior) return null
    assertPriorUsable(prior, messageId)
  }

  return receipt(prior)
}

/** Surfaces cancellation if a wait was cancelled mid-promotion, cleaning Redis only when cancelled. */
export async function throwIfCancelledOrStarted(
  wait: ComputerWait,
  owner: string,
  sessionId: string,
  messageId: string,
): Promise<never> {
  const current = await computerWaits().findOne({ _id: wait._id }, { projection: { status: 1 } })

  if (current?.status === 'cancelled') {
    await removePendingUserMessage(owner, sessionId, messageId, wait._id)
    await removePendingUserMessage(owner, sessionId, messageId)
    throw notWaiting()
  }
  throw alreadyStarted()
}

import { setTimeout as delay } from 'node:timers/promises'

import { removePendingUserMessage } from '@/lib/agent/pending-messages'
import { listPendingUserMessages, readPendingUserMessages } from '@/lib/agent/pending-queue'
import {
  ackAndVerifyStamp,
  replacePendingEntry,
  revertRollbackStamp,
} from '@/lib/agent/pending-replace'
import { AppError } from '@/lib/errors'

import { releaseAttachments } from './attachments'
import {
  REORDER_FENCE_MS,
  lockReorderedPromotions,
  reorderFenced,
  settleStampedPromotion,
  unlockReorderedPromotions,
} from './reorder-fence'
import { computerWaitConflict, computerWaits, settled, stampComputerWait } from './store'
import { cancelComputerWait, findComputerWait } from './transitions'

import type { ComputerWait } from './store'
import type { PendingUserMessage } from '@/lib/agent/pending-message-types'

export { REORDER_FENCE_MS, lockReorderedPromotions, reorderFenced, unlockReorderedPromotions }

export const alreadyStarted = () =>
  new AppError(409, 'computer_wait_already_started', 'This message has already started sending')

export const notWaiting = () => new AppError(404, 'not_found', 'This message is no longer waiting')

export const expiredWait = () =>
  new AppError(409, 'computer_wait_expired', 'This message waited 24 hours and was not sent')

export const sessionBusy = () =>
  new AppError(
    409,
    'computer_wait_session_busy',
    'The agent is busy with another message. Try again when it finishes.',
  )

export async function rollbackRepaired(
  wait: ComputerWait,
  ref: PendingUserMessage,
  copy: PendingUserMessage | undefined,
  now: Date,
) {
  const lockAt = new Date()
  const pendingClaim = await computerWaits().findOneAndUpdate(
    { _id: wait._id, status: 'waiting', promotionPending: true, expiresAt: { $gt: now } },
    { $set: { rollbackFenceAt: lockAt }, $inc: { rollbackSeq: 1 } },
    { returnDocument: 'after' },
  )

  if (pendingClaim) {
    try {
      await revertRollbackStamp(wait.ownerUserId, wait.sessionId, wait._id, ref, copy)
    } finally {
      await computerWaits().updateOne(
        { _id: wait._id, rollbackFenceAt: lockAt },
        { $unset: { rollbackFenceAt: '' } },
      )
    }

    return
  }
  const current = await findComputerWait(wait._id)
  const conflicted = current?.status === 'failed' && current.terminalReason === 'promotion_conflict'

  if (copy && conflicted) {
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
  const now = new Date()
  const closed = await computerWaits().findOneAndUpdate(
    { _id: wait._id, status: 'waiting', promotionPending: true },
    {
      $set: { status: 'failed', terminalReason: 'promotion_conflict', ...settled(now) },
      $unset: { promotionPending: '', queueSequence: '', reorderFences: '' },
    },
  )

  if (!closed) return false
  const rollbackTarget = closed.originalItem ?? closed.item

  if (closed.item && rollbackTarget) {
    // Keep item in Mongo if Redis revert fails so queuedComputerWaitInput can still recover it.
    const reverted = await replacePendingEntry(
      closed.ownerUserId,
      closed.sessionId,
      stampComputerWait(closed.item, closed),
      rollbackTarget,
    )

    if (reverted) {
      await computerWaits().updateOne(
        { _id: closed._id },
        { $unset: { item: '', originalItem: '' } },
      )
    }
  }
  await releaseAttachments(closed, now)

  return true
}

/** Closes stalled pre-swap promotions whose un-stamped queue entries moved to new slots. */
export async function abandonReorderedPromotions(
  ownerUserId: string,
  sessionId: string,
  moved: readonly string[] | ReadonlyMap<string, number>,
): Promise<void> {
  const isMap = moved instanceof Map
  const entries = isMap ? [...moved.entries()].filter(([, epoch]) => epoch > 0) : []
  const ids = isMap ? entries.map(([id]) => id) : [...moved]

  if (ids.length === 0) return
  const filter = {
    ownerUserId,
    sessionId,
    status: 'waiting' as const,
    promotionPending: true as const,
    ...(isMap
      ? {
          $or: entries.map(([messageId, epoch]) => ({
            messageId,
            $or: [{ moveEpoch: { $exists: false } }, { moveEpoch: { $lt: epoch } }],
          })),
        }
      : { messageId: { $in: ids } }),
  }

  if (!(await computerWaits().findOne(filter, { projection: { _id: 1 } }))) return
  const pending = await computerWaits().find(filter).toArray()

  for (const wait of pending) await abandonPromotion(wait)
}

async function loadUsablePrior(
  filter: { teamId: string; sessionId: string; actorUserId: string; intentId: string },
  messageId: string,
) {
  const prior = await computerWaits().findOne(filter)

  if (prior) assertPriorUsable(prior, messageId)

  return prior
}

/** Waits briefly for an in-flight promotion of the same intent to finish its Redis swap. */
export async function queuedStampState(
  owner: string,
  sessionId: string,
  messageId: string,
  waitId: string,
): Promise<'present' | 'missing' | 'unknown'> {
  const queue = await readPendingUserMessages(owner, sessionId)

  if (queue === null) return 'unknown'

  return queue.some((e) => e.id === messageId && e.computerWait?.waitId === waitId)
    ? 'present'
    : 'missing'
}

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
  let prior = await loadUsablePrior(filter, messageId)

  for (let i = 0; i < 25 && prior?.status === 'waiting' && prior.promotionPending; i++) {
    await delay(20)
    prior = await loadUsablePrior(filter, messageId)
  }
  if (!prior) return null
  if (prior.status === 'waiting' && prior.promotionPending) {
    const priorId = prior._id
    const live = (await listPendingUserMessages(owner, sessionId)).find((e) => e.id === messageId)

    if (live?.computerWait?.waitId !== priorId) {
      prior = await loadUsablePrior(filter, messageId)
      if (!prior) return null
      if (prior.status === 'waiting' && prior.promotionPending) throw sessionBusy()

      return receipt(prior)
    }
    const settled = await settleStampedPromotion(priorId, () =>
      ackAndVerifyStamp(owner, sessionId, messageId, priorId),
    )

    if (settled.status === 'missing') {
      prior = await loadUsablePrior(filter, messageId)
      if (!prior) return null
      if (prior.status === 'waiting' && prior.promotionPending) throw sessionBusy()

      return receipt(prior)
    }
    if (settled.status === 'busy') throw sessionBusy()
    if (!settled.wait) return null
    assertPriorUsable(settled.wait, messageId)

    return receipt(settled.wait)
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

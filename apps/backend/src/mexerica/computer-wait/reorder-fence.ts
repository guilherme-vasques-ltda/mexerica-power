import { randomUUID } from 'node:crypto'
import { setTimeout as delay } from 'node:timers/promises'

import { ackAndVerifyStamp, readMoveEpoch } from '@/lib/agent/pending-replace'

import { computerWaitPinned } from './rules'
import { computerWaits } from './store'

import type { ComputerWait } from './store'
import type { PendingUserMessage } from '@/lib/agent/pending-message-types'

export const REORDER_FENCE_MS = 10_000

export const reorderFenced = (wait: ComputerWait, wallNow = Date.now()) =>
  Boolean(wait.reorderFences?.some((f) => wallNow - f.at.getTime() < REORDER_FENCE_MS))

export const rollbackFenced = (wait: ComputerWait, wallNow = Date.now()) =>
  Boolean(wait.rollbackFenceAt && wallNow - wait.rollbackFenceAt.getTime() < REORDER_FENCE_MS)

const unfencedFilter = () => ({
  $not: { $elemMatch: { at: { $gt: new Date(Date.now() - REORDER_FENCE_MS) } } },
})

const noActiveRollbackFilter = () => {
  const staleBefore = new Date(Date.now() - REORDER_FENCE_MS)

  return [{ rollbackFenceAt: { $exists: false } }, { rollbackFenceAt: { $lte: staleBefore } }]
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
  const hasPending = await computerWaits().findOne(
    {
      ownerUserId,
      sessionId,
      messageId: { $in: [...movedIds] },
      status: 'waiting',
      promotionPending: true,
    },
    { projection: { _id: 1 } },
  )

  if (!hasPending) return null
  const now = new Date()
  const staleBefore = new Date(now.getTime() - REORDER_FENCE_MS)
  const op = randomUUID()
  const res = await computerWaits().updateMany(
    {
      ownerUserId,
      sessionId,
      messageId: { $in: [...movedIds] },
      status: 'waiting',
      promotionPending: true,
    },
    [
      {
        $set: {
          reorderFences: {
            $concatArrays: [
              {
                $filter: {
                  input: { $ifNull: ['$reorderFences', []] },
                  cond: { $gt: ['$$this.at', staleBefore] },
                },
              },
              [{ op, at: now }],
            ],
          },
        },
      },
    ],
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
    { ownerUserId, sessionId, messageId: { $in: [...movedIds] } },
    { $pull: { reorderFences: { op } } },
  )
}

export async function withReorderFence<T>(
  ownerUserId: string,
  sessionId: string,
  movedIds: readonly string[],
  run: () => Promise<T>,
): Promise<T> {
  const op =
    movedIds.length > 0 ? await lockReorderedPromotions(ownerUserId, sessionId, movedIds) : null

  try {
    return await run()
  } finally {
    if (op) await unlockReorderedPromotions(ownerUserId, sessionId, movedIds, op)
  }
}

export async function clearPromotionPendingOnce(
  waitId: string,
  rollbackSeq: number,
  now: Date,
): Promise<ComputerWait | null> {
  return await computerWaits().findOneAndUpdate(
    {
      _id: waitId,
      status: 'waiting',
      promotionPending: true,
      expiresAt: { $gt: now },
      reorderFences: unfencedFilter(),
      $or: noActiveRollbackFilter(),
      ...(rollbackSeq ? { rollbackSeq } : { rollbackSeq: { $exists: false } }),
    },
    {
      $unset: {
        promotionPending: '',
        reorderFences: '',
        rollbackFenceAt: '',
        promotionOriginal: '',
        originalItem: '',
      },
    },
    { returnDocument: 'after' },
  )
}

export async function isStalePendingPromotion(
  wait: ComputerWait,
  copy: PendingUserMessage | undefined,
): Promise<'active' | 'stale' | 'ok'> {
  if (reorderFenced(wait) || rollbackFenced(wait)) return 'active'
  const epoch =
    wait.moveEpoch !== undefined
      ? await readMoveEpoch(wait.ownerUserId, wait.sessionId, wait.messageId)
      : undefined

  if (wait.moveEpoch !== undefined && epoch === null) return 'active'
  const moved =
    !copy ||
    (!copy.computerWait &&
      (copy.queueSequence !== wait.item?.queueSequence ||
        copy.receivedAt !== wait.item?.receivedAt)) ||
    (wait.moveEpoch !== undefined && epoch !== wait.moveEpoch)

  return moved ? 'stale' : 'ok'
}

export async function settleRepairedPromotion(
  wait: ComputerWait,
  afterWrite: ComputerWait,
  now: Date,
) {
  const acked = await ackAndVerifyStamp(wait.ownerUserId, wait.sessionId, wait.messageId, wait._id)

  return acked === 'acked'
    ? await clearPromotionPendingOnce(wait._id, afterWrite.rollbackSeq ?? 0, now)
    : null
}

export async function settleStrandedPendingPromotion(waitId: string, now: Date) {
  const current = await computerWaits().findOne({ _id: waitId })

  if (
    current?.status !== 'waiting' ||
    !current.promotionPending ||
    current.expiresAt <= now ||
    now.getTime() - current.acceptedAt.getTime() < 10_000 ||
    reorderFenced(current) ||
    rollbackFenced(current)
  )
    return null

  return await settleRepairedPromotion(current, current, now)
}

export async function settleStampedPromotion(
  waitId: string,
  hasStampInRedis: () => Promise<'acked' | 'missing' | 'unknown'>,
): Promise<{ status: 'settled' | 'missing' | 'busy' | 'closed'; wait: ComputerWait | null }> {
  for (let attempt = 0; attempt < 25; attempt++) {
    const doc = await computerWaits().findOne({ _id: waitId })

    if (!doc || doc.status !== 'waiting') return { status: 'closed', wait: doc }
    if (reorderFenced(doc) || rollbackFenced(doc)) {
      await delay(20)
      continue
    }
    const stamp = await hasStampInRedis()

    if (stamp === 'missing') return { status: 'missing', wait: doc }
    if (stamp === 'unknown') {
      await delay(20)
      continue
    }
    const seq = doc.rollbackSeq ?? 0
    const updated = await computerWaits().findOneAndUpdate(
      {
        _id: waitId,
        status: 'waiting',
        reorderFences: unfencedFilter(),
        $or: noActiveRollbackFilter(),
        ...(seq ? { rollbackSeq: seq } : { rollbackSeq: { $exists: false } }),
      },
      {
        $unset: {
          promotionPending: '',
          reorderFences: '',
          rollbackFenceAt: '',
          promotionOriginal: '',
          originalItem: '',
        },
      },
      { returnDocument: 'after' },
    )

    if (updated) return { status: 'settled', wait: updated }
  }
  const doc = await computerWaits().findOne({ _id: waitId })

  if (!doc || doc.status !== 'waiting') return { status: 'closed', wait: doc }

  return { status: 'busy', wait: doc }
}

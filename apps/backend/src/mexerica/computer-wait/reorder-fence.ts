import { randomUUID } from 'node:crypto'
import { setTimeout as delay } from 'node:timers/promises'

import { computerWaitPinned } from './rules'
import { computerWaits } from './store'

import type { ComputerWait } from './store'

export const REORDER_FENCE_MS = 10_000

export const reorderFenced = (wait: ComputerWait, wallNow = Date.now()) =>
  Boolean(wait.reorderFences?.some((f) => wallNow - f.at.getTime() < REORDER_FENCE_MS))

const unfencedFilter = () => ({
  $not: { $elemMatch: { at: { $gt: new Date(Date.now() - REORDER_FENCE_MS) } } },
})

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

export async function clearPromotionPendingOnce(waitId: string): Promise<ComputerWait | null> {
  return await computerWaits().findOneAndUpdate(
    {
      _id: waitId,
      status: 'waiting',
      promotionPending: true,
      reorderFences: unfencedFilter(),
    },
    { $unset: { promotionPending: '', reorderFences: '' } },
    { returnDocument: 'after' },
  )
}

export async function settlePromotionPending(
  waitId: string,
): Promise<{ status: 'settled' | 'busy' | 'closed'; wait: ComputerWait | null }> {
  for (let attempt = 0; attempt < 25; attempt++) {
    const updated = await computerWaits().findOneAndUpdate(
      { _id: waitId, status: 'waiting', reorderFences: unfencedFilter() },
      { $unset: { promotionPending: '', reorderFences: '' } },
      { returnDocument: 'after' },
    )

    if (updated) return { status: 'settled', wait: updated }
    const current = await computerWaits().findOne({ _id: waitId })

    if (!current || current.status !== 'waiting') return { status: 'closed', wait: current }
    if (reorderFenced(current)) await delay(20)
  }
  const current = await computerWaits().findOne({ _id: waitId })

  if (!current || current.status !== 'waiting') return { status: 'closed', wait: current }

  return { status: 'busy', wait: current }
}

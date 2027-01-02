import { isDuplicateKey } from '@/mexerica/duplicate-key'

import { bergaRequests, isLive, LIMITS } from './dispatch-store'

import type { BergaRequestDoc } from './dispatch-store'

async function trySlots(limit: number, claim: (slot: number) => Promise<boolean>) {
  for (let slot = 0; slot < limit; slot++) {
    try {
      return await claim(slot)
    } catch (error) {
      if (!isDuplicateKey(error)) throw error
    }
  }

  return 'full'
}

export async function parkPaused(doc: BergaRequestDoc) {
  if (!doc.pausedAt || doc.slot === undefined || doc.steps.some(isLive)) return
  const pausedAt = doc.pausedAt

  await trySlots(LIMITS.parkedRequests, async (parkedSlot) => {
    const result = await bergaRequests().updateOne(
      {
        _id: doc._id,
        userId: doc.userId,
        teamId: doc.teamId,
        status: 'running',
        slot: doc.slot,
        pausedAt,
        pauseRevision: doc.pauseRevision,
        expiringAt: { $exists: false },
        'steps.status': { $nin: ['starting', 'running', 'waiting'] },
      },
      { $set: { parkedSlot }, $unset: { slot: '' } },
    )

    return result.modifiedCount > 0
  })
}

export function reserveResume(doc: BergaRequestDoc, pausedAt: Date, revision: number) {
  const remaining = doc.deadlineAt.getTime() - pausedAt.getTime()

  return trySlots(LIMITS.openRequests, async (slot) => {
    const now = new Date()
    const result = await bergaRequests().updateOne(
      {
        _id: doc._id,
        teamId: doc.teamId,
        userId: doc.userId,
        status: 'running',
        pausedAt,
        pauseRevision: revision,
        expiringAt: { $exists: false },
      },
      {
        $set: {
          slot,
          resumedAt: now,
          updatedAt: now,
          deadlineAt: new Date(now.getTime() + remaining),
        },
        $unset: { pausedAt: '', parkedSlot: '' },
        $inc: { pauseRevision: 1 },
      },
    )

    return result.modifiedCount > 0
  })
}

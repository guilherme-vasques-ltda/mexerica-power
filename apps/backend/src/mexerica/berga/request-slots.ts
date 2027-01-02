import { db } from '@/lib/db'
import { AppError } from '@/lib/errors'
import { isDuplicateKey } from '@/mexerica/duplicate-key'

import { LIMITS } from './dispatch-limits'
import { bergaRequests } from './dispatch-store'

import type { BergaRequestDoc } from './dispatch-store'

// The partial index releases a slot as soon as the request finishes. Counting
// and then inserting could let simultaneous turns exceed the owner's limit.
export async function reserveRequest(doc: BergaRequestDoc) {
  for (let slot = 0; slot < LIMITS.openRequests; slot++) {
    try {
      await bergaRequests().insertOne({ ...doc, slot })

      return null
    } catch (error) {
      if (!isDuplicateKey(error)) throw error
      const same = await bergaRequests().findOne({ _id: doc._id })

      if (same) return same
    }
  }
  throw new AppError(
    429,
    'berga_requests_limit',
    `You already have ${String(LIMITS.openRequests)} Berga requests running. Wait for one to finish or stop one.`,
  )
}

// A turn cannot switch to immediate execution while a card is open or after a refusal.
// Keep an opaque turn id, mode and the scope for erasure. A changed proposal needs a new owner turn.
export async function claimReviewMode(
  id: string,
  review: boolean,
  scope: { teamId: string; userId: string },
) {
  const turns = db().collection<{
    _id: string
    review: boolean
    createdAt: Date
    teamId: string
    userId: string
  }>('mexerica_berga_review_modes')

  try {
    const result = await turns.updateOne(
      { _id: id, review },
      { $setOnInsert: { createdAt: new Date(), teamId: scope.teamId, userId: scope.userId } },
      { upsert: true },
    )

    if (!review || result.upsertedCount === 1) return
  } catch (error) {
    if (!isDuplicateKey(error)) throw error
  }
  throw new AppError(
    409,
    'review_required',
    'Start a new request to change or repeat the distribution review.',
  )
}

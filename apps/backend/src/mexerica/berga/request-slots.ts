import { AppError } from '@/lib/errors'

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
      if ((error as { code?: number }).code !== 11000) throw error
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

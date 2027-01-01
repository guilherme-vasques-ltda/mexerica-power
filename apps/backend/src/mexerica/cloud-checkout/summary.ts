// What the management area may read about a sale: its state, a short trail and why it waits.
// No quote, address or billing reference leaves from here.

import { cloudCheckouts } from './store'

export async function saleSummaries(limit = 500) {
  const records = await cloudCheckouts().find().sort({ createdAt: -1 }).limit(limit).toArray()

  return records.map((record) => ({
    orderId: record._id,
    machineId: record.machineId,
    state: record.phase,
    payment: record.confirmedAt ? ('confirmed' as const) : ('unknown' as const),
    blockedBy: record.review ?? null,
    createdAt: record.createdAt,
    checkoutOpenedAt: record.session?.openedAt ?? null,
    confirmedAt: record.confirmedAt ?? null,
    closedAt: record.closedAt ?? null,
  }))
}

// What the management area may read about a sale: its state, a short trail and why it waits.
// No quote, address or billing reference leaves from here.

import { cloudCheckouts } from './store'
import { stockOrders } from '../cloud-stock/store'

export async function saleSummaries(limit = 500) {
  const records = await cloudCheckouts().find().sort({ createdAt: -1 }).limit(limit).toArray()

  const summaries = await Promise.all(
    records.map(async (record) => {
      const units = record.units ?? [
        {
          orderId: record._id,
          unit: 1,
          machineId: record.machineId,
          generation: record.generation,
        },
      ]
      const orders = await stockOrders()
        .find(
          { _id: { $in: units.map(({ orderId }) => orderId) } },
          { projection: { linkIssue: 1 } },
        )
        .toArray()
      const linkIssues = new Map(orders.map((order) => [order._id, order.linkIssue]))

      return units.map((unit) => ({
        orderId: unit.orderId,
        ...(record.units && record.units.length > 1
          ? { purchaseId: record._id, unit: unit.unit }
          : {}),
        machineId: unit.machineId,
        state: record.refundedAt
          ? 'refunded'
          : record.refundRequestedAt
            ? 'refund_requested'
            : record.phase,
        payment: record.confirmedAt ? ('confirmed' as const) : ('unknown' as const),
        blockedBy: record.manualReview ?? record.review ?? linkIssues.get(unit.orderId) ?? null,
        createdAt: record.createdAt,
        checkoutOpenedAt: record.session?.openedAt ?? null,
        confirmedAt: record.confirmedAt ?? null,
        closedAt: record.closedAt ?? null,
      }))
    }),
  )

  return summaries.flat()
}

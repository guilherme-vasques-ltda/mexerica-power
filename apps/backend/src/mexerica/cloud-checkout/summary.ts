// What the management area may read about a sale: its state, a short trail and why it waits.
// No quote, address or billing reference leaves from here.

import { cloudCheckouts } from './store'
import { stockOrders } from '../cloud-stock/store'

/** The newest sales, or only the one asked for. */
export async function saleSummaries(limit = 500, purchaseId?: string) {
  const only = purchaseId === undefined ? {} : { _id: purchaseId }
  const [active, history] = await Promise.all([
    cloudCheckouts()
      .find({ ...only, phase: { $in: ['pending', 'sent', 'open', 'linked'] } })
      .sort({ createdAt: -1 })
      .limit(limit)
      .toArray(),
    cloudCheckouts()
      .find({ ...only, phase: { $in: ['released', 'closed'] } })
      .sort({ createdAt: -1 })
      .limit(limit)
      .toArray(),
  ])
  const records = [...active, ...history]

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
          { projection: { status: 1, linkIssue: 1, deliveryPaused: 1 } },
        )
        .toArray()
      const orderStates = new Map(
        orders.map((order) => [
          order._id,
          {
            status: order.status,
            linkIssue: order.linkIssue,
            deliveryPaused: order.deliveryPaused,
          },
        ]),
      )

      return units.map((unit) => ({
        orderId: unit.orderId,
        ...(record.units && record.units.length > 1
          ? { purchaseId: record._id, unit: unit.unit }
          : {}),
        machineId: unit.machineId,
        state:
          orderStates.get(unit.orderId)?.status === 'closed'
            ? 'closed'
            : record.refundedAt
              ? 'refunded'
              : record.refundRequestedAt
                ? 'refund_requested'
                : record.phase,
        payment: record.confirmedAt ? ('confirmed' as const) : ('unknown' as const),
        blockedBy:
          (record.manualReview === 'partial_delivery'
            ? orderStates.get(unit.orderId)?.deliveryPaused
              ? record.manualReview
              : undefined
            : record.manualReview) ??
          (record.units && record.units.length > 1 && record.review === 'machine_unavailable'
            ? undefined
            : record.review) ??
          orderStates.get(unit.orderId)?.linkIssue ??
          null,
        createdAt: record.createdAt,
        checkoutOpenedAt: record.session?.openedAt ?? null,
        confirmedAt: record.confirmedAt ?? null,
        closedAt: record.closedAt ?? null,
      }))
    }),
  )

  return summaries.flat()
}

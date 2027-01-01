import { withTransaction } from '@/lib/db'

import { ensureCloudHistoryIndexes } from '../cloud-history/store'
import { ordersInPurchase, releaseReservation } from '../cloud-stock/orders'
import { stockOrders } from '../cloud-stock/store'

import { cloudCheckouts, cloudRefundRequests } from './store'
import { recordRefunded } from './refund-history'

class AbortRefund extends Error {}

export async function finishRefund(
  orderId: string,
  now: Date,
): Promise<'refunded' | 'partial_delivery' | 'unchanged'> {
  let outcome: 'refunded' | 'partial_delivery' | 'unchanged' = 'unchanged'

  await ensureCloudHistoryIndexes()
  await withTransaction(async (session) => {
    outcome = 'unchanged'
    const request = await cloudRefundRequests().findOne({ _id: orderId }, { session })

    if (!request) return
    const sale = await cloudCheckouts().findOne({ _id: orderId }, { session })

    if (!sale) {
      await cloudRefundRequests().deleteOne({ _id: orderId }, { session })
      outcome = 'refunded'

      return
    }
    if (sale.manualReview) return
    if (sale.phase === 'open' || sale.phase === 'linked') {
      const units = await ordersInPurchase(orderId, session)
      const delivered = units.filter((unit) => unit.status === 'linked' || unit.status === 'closed')
      const reserved = units.filter((unit) => unit.status === 'reserved')

      if (delivered.length) {
        for (const unit of reserved) {
          await stockOrders().updateOne(
            { _id: unit._id, status: 'reserved' },
            { $set: { deliveryPaused: true } },
            { session },
          )
        }
        await cloudCheckouts().updateOne(
          { _id: orderId, refundedAt: { $exists: false } },
          { $set: { review: 'partial_delivery', manualReview: 'partial_delivery' } },
          { session },
        )
        outcome = 'partial_delivery'

        return
      }
      if (sale.phase !== 'open') return
      const closed = await cloudCheckouts().updateOne(
        {
          _id: orderId,
          phase: 'open',
          refundRequestedAt: { $exists: true },
          refundedAt: { $exists: false },
          manualReview: { $exists: false },
        },
        { $set: { phase: 'released', closedAt: now, refundedAt: now, review: 'refunded' } },
        { session },
      )

      if (!closed.matchedCount) return
      if (units.length && !(await releaseReservation(orderId, session))) throw new AbortRefund()
    } else if (sale.phase === 'released') {
      const closed = await cloudCheckouts().updateOne(
        { _id: orderId, phase: 'released', refundedAt: { $exists: false } },
        { $set: { refundedAt: now, review: 'refunded' } },
        { session },
      )

      if (!closed.matchedCount) return
    } else return

    const units = await ordersInPurchase(orderId, session)

    await recordRefunded(sale, units[0]?.userId, request, now, session)
    await cloudRefundRequests().deleteOne({ _id: orderId }, { session })
    outcome = 'refunded'
  })

  return outcome
}

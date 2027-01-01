import { withTransaction } from '@/lib/db'

import { ensureCloudHistoryIndexes } from '../cloud-history/store'
import { ordersInPurchase, releaseReservation } from '../cloud-stock/orders'
import { stockOrders } from '../cloud-stock/store'

import { cloudCheckouts, cloudRefundRequests } from './store'
import { recordRefunded } from './refund-history'

import type { ClientSession } from 'mongodb'

class AbortRefund extends Error {}

type Outcome = 'refunded' | 'partial_delivery' | 'unchanged'

/** The caller knows the money is back with the customer. */
export async function closeRefund(
  orderId: string,
  now: Date,
  session: ClientSession,
): Promise<Outcome> {
  const request = await cloudRefundRequests().findOne({ _id: orderId }, { session })

  if (!request) return 'unchanged'
  const sale = await cloudCheckouts().findOne({ _id: orderId }, { session })

  if (!sale) {
    await cloudRefundRequests().deleteOne({ _id: orderId }, { session })

    return 'refunded'
  }
  if (sale.manualReview) return 'unchanged'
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

      return 'partial_delivery'
    }
    if (sale.phase !== 'open') return 'unchanged'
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

    if (!closed.matchedCount) return 'unchanged'
    if (units.length && !(await releaseReservation(orderId, session))) throw new AbortRefund()
  } else if (sale.phase === 'released') {
    const closed = await cloudCheckouts().updateOne(
      { _id: orderId, phase: 'released', refundedAt: { $exists: false } },
      { $set: { refundedAt: now, review: 'refunded' } },
      { session },
    )

    if (!closed.matchedCount) return 'unchanged'
  } else return 'unchanged'

  await recordRefunded(sale, request, now, session)
  await cloudRefundRequests().deleteOne({ _id: orderId }, { session })

  return 'refunded'
}

export async function finishRefund(orderId: string, now: Date): Promise<Outcome> {
  let outcome: Outcome = 'unchanged'

  await ensureCloudHistoryIndexes()
  await withTransaction(async (session) => {
    outcome = await closeRefund(orderId, now, session)
  })

  return outcome
}

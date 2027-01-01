import { withTransaction } from '@/lib/db'

import { ensureCloudHistoryIndexes } from '../cloud-history/store'

import { cloudCheckouts, cloudRefundRequests } from './store'
import { recordRefundRequested } from './refund-history'
import { minimalRequest, saveMinimalRequest } from './refund-state'

import type { ProviderCheckout } from './ports'

export async function recordLatePaymentRequest(
  orderId: string,
  now: Date,
  found: ProviderCheckout,
) {
  let requested = false

  await ensureCloudHistoryIndexes()
  await withTransaction(async (session) => {
    const sale = await cloudCheckouts().findOne(
      { _id: orderId, phase: 'released', refundedAt: { $exists: false } },
      { session },
    )

    if (!sale) return
    const paymentConfirmedAt = sale.paymentConfirmedAt ?? found.stripe?.paidAt ?? now

    if (sale.refundRequestedAt) {
      await saveMinimalRequest(sale, now, session, found)
      requested = true

      return
    }
    const marked = await cloudCheckouts().updateOne(
      {
        _id: orderId,
        phase: 'released',
        refundRequestedAt: { $exists: false },
        refundedAt: { $exists: false },
      },
      {
        $set: {
          refundRequestedAt: now,
          paymentConfirmedAt,
          review: 'paid_after_release',
        },
      },
      { session },
    )

    if (!marked.matchedCount) return
    await saveMinimalRequest(
      { ...sale, refundRequestedAt: now, paymentConfirmedAt },
      now,
      session,
      found,
    )
    await recordRefundRequested(sale, undefined, now, session)
    requested = true
  })

  return requested ? 'requested' : 'unavailable'
}

export async function ensureRefundRequest(orderId: string, now: Date) {
  if (await cloudRefundRequests().findOne({ _id: orderId }, { projection: { _id: 1 } }))
    return 'requested' as const
  const sale = await cloudCheckouts().findOne({
    _id: orderId,
    refundRequestedAt: { $exists: true },
    refundedAt: { $exists: false },
  })

  if (!sale) return 'unavailable' as const
  await cloudRefundRequests().updateOne(
    { _id: orderId },
    { $setOnInsert: minimalRequest(sale, now) },
    { upsert: true },
  )

  return 'requested' as const
}

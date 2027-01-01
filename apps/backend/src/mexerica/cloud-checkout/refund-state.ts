import { withTransaction } from '@/lib/db'
import { ObjectId } from 'mongodb'
import { teams } from '@/lib/identity/shared'

import { ensureCloudHistoryIndexes } from '../cloud-history/store'
import { eligibleMachines } from '../cloud-stock/machines'
import { ordersInPurchase } from '../cloud-stock/orders'
import { stockMachines, stockOrders } from '../cloud-stock/store'

import { cloudCheckouts, cloudRefundRequests } from './store'
import { recordRefundRequested } from './refund-history'

import type { CheckoutRecord, CloudRefundRequest } from './store'
import type { ProviderCheckout } from './ports'
import type { ClientSession } from 'mongodb'

class AbortRefund extends Error {}

export type RefundRequestResult = 'requested' | 'partial_delivery' | 'unavailable'

export function minimalRequest(
  sale: CheckoutRecord,
  now: Date,
  found?: ProviderCheckout,
): CloudRefundRequest {
  const checkoutId = sale.session?.checkoutId ?? found?.checkoutId
  const stripeCustomerId = sale.session?.stripeCustomerId ?? found?.stripeCustomerId
  const subscriptionId =
    sale.cycle?.subscriptionId ?? found?.cycle?.subscriptionId ?? found?.stripe?.subscriptionId
  const invoiceId = sale.cycle?.invoiceId ?? found?.cycle?.invoiceId ?? found?.stripe?.invoiceId

  return {
    _id: sale._id,
    ...(checkoutId ? { checkoutId } : {}),
    ...(stripeCustomerId ? { stripeCustomerId } : {}),
    ...(subscriptionId ? { subscriptionId } : {}),
    ...(invoiceId ? { invoiceId } : {}),
    planId: sale.quote.planId,
    planVersion: sale.quote.version,
    paidAt: sale.paymentConfirmedAt ?? found?.stripe?.paidAt ?? sale.confirmedAt ?? now,
    requestedAt: sale.refundRequestedAt ?? now,
  }
}

export function saveMinimalRequest(
  sale: CheckoutRecord,
  now: Date,
  session: ClientSession,
  found?: ProviderCheckout,
) {
  return cloudRefundRequests().updateOne(
    { _id: sale._id },
    { $setOnInsert: minimalRequest(sale, now, found) },
    { upsert: true, session },
  )
}

export async function recordRefundRequest(
  orderId: string,
  now: Date,
  /** Nothing can be delivered any more, whatever the machines are doing. */
  subscriptionEnded = false,
): Promise<RefundRequestResult> {
  let result: RefundRequestResult = 'unavailable'

  await ensureCloudHistoryIndexes()
  try {
    await withTransaction(async (session) => {
      result = 'unavailable'
      const sale = await cloudCheckouts().findOne(
        {
          _id: orderId,
          phase: 'open',
          manualReview: { $exists: false },
          $or: [
            { paymentConfirmedAt: { $lte: now } },
            { paymentConfirmedAt: { $exists: false }, confirmedAt: { $lte: now } },
          ],
        },
        { session },
      )

      if (!sale) return
      if (sale.refundRequestedAt) {
        await saveMinimalRequest(sale, now, session)
        result = 'requested'

        return
      }
      const units = await ordersInPurchase(orderId, session)

      if (!units.length) return
      if (units.some((unit) => unit.status === 'linked' || unit.status === 'closed')) {
        const reserved = units.filter((unit) => unit.status === 'reserved')

        if (reserved.length) {
          for (const unit of reserved) {
            const paused = await stockOrders().updateOne(
              { _id: unit._id, status: 'reserved', refundRequested: { $ne: true } },
              { $set: { deliveryPaused: true } },
              { session },
            )

            if (!paused.matchedCount) throw new AbortRefund()
          }
          const held = await cloudCheckouts().updateOne(
            {
              _id: orderId,
              phase: 'open',
              refundRequestedAt: { $exists: false },
              manualReview: { $exists: false },
            },
            { $set: { review: 'partial_delivery', manualReview: 'partial_delivery' } },
            { session },
          )

          if (!held.matchedCount) throw new AbortRefund()
          result = 'partial_delivery'
        }

        return
      }
      if (
        !subscriptionEnded &&
        (units.some((unit) => unit.linkIssue !== 'machine_unavailable') ||
          (await stockMachines().findOne(eligibleMachines(now), {
            session,
            projection: { _id: 1 },
          })))
      )
        return

      for (const unit of units) {
        const held = await stockOrders().updateOne(
          {
            _id: unit._id,
            status: 'reserved',
            ...(subscriptionEnded ? {} : { linkIssue: 'machine_unavailable' }),
            refundRequested: { $ne: true },
            deliveryPaused: { $ne: true },
          },
          { $set: { refundRequested: true } },
          { session },
        )

        if (!held.matchedCount) throw new AbortRefund()
      }
      const requested = await cloudCheckouts().updateOne(
        {
          _id: orderId,
          phase: 'open',
          refundRequestedAt: { $exists: false },
          manualReview: { $exists: false },
        },
        { $set: { refundRequestedAt: now, review: 'refund_requested' } },
        { session },
      )

      if (!requested.matchedCount) throw new AbortRefund()
      await saveMinimalRequest({ ...sale, refundRequestedAt: now }, now, session)
      await recordRefundRequested(sale, units[0]?.userId, now, session)
      result = 'requested'
    })
  } catch (error) {
    if (!(error instanceof AbortRefund)) throw error
    const units = await ordersInPurchase(orderId)

    if (
      units.some((unit) => unit.status === 'linked') &&
      units.some((unit) => unit.status === 'reserved')
    )
      return 'partial_delivery'
  }

  return result
}

/** Requests refunds for paid, wholly undelivered purchases before team erasure removes their rows. */
export async function requestUndeliveredTeamRefunds(teamId: string, now: Date): Promise<void> {
  if (!ObjectId.isValid(teamId)) return
  const team = await teams().findOne(
    { _id: new ObjectId(teamId), deletedAt: { $exists: true } },
    { projection: { _id: 1 } },
  )

  if (!team) return
  const sales = await cloudCheckouts()
    .find({
      teamId,
      phase: 'open',
      manualReview: { $exists: false },
      $or: [
        { paymentConfirmedAt: { $lte: now } },
        { paymentConfirmedAt: { $exists: false }, confirmedAt: { $lte: now } },
      ],
    })
    .toArray()

  for (const sale of sales) {
    const units = await ordersInPurchase(sale._id)

    if (!units.length || units.some((unit) => unit.status !== 'reserved')) continue
    await recordRefundRequest(sale._id, now, true)
  }
}

export async function holdRefundRequest(
  orderId: string,
  hold: NonNullable<CloudRefundRequest['hold']>,
) {
  const saved = await cloudRefundRequests().updateOne(
    { _id: orderId, hold: { $exists: false } },
    { $set: { hold } },
  )
  const review = hold === 'disputed' ? 'refund_disputed' : 'refund_incomplete'

  await cloudCheckouts().updateOne(
    { _id: orderId, refundRequestedAt: { $exists: true }, refundedAt: { $exists: false } },
    { $set: { review } },
  )

  return saved.modifiedCount === 1
}

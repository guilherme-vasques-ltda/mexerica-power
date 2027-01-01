import { isDeepStrictEqual } from 'node:util'

import { withTransaction } from '@/lib/db'

import { cloudCheckouts, cloudSaleEvents } from '../cloud-checkout/store'

import { ordersInPurchase } from '../cloud-stock/orders'
import { stockOrders } from '../cloud-stock/store'

import { acceptedQuote, requoted } from './resume-quote'
import { reconcileCloudSubscription } from './renewal'
import { readLinkedSubscription } from './renewal-state'
import { renewalRecord } from './renewal-record'

import type { BillingCycle, CheckoutRecord, SaleSource } from '../cloud-checkout/store'
import type { RenewalSnapshot } from './renewal'

export type RenewalPorts = {
  graceMs: number
  keepMs: number
  read: (request: {
    orderId: string
    teamId: string
    stripeCustomerId: string
    current: BillingCycle
  }) => Promise<RenewalSnapshot | null>
}

function canAdvance(sale: CheckoutRecord, now: Date) {
  const state = sale.renewal

  return (
    ['linked', 'open'].includes(sale.phase) &&
    !sale.reclaiming &&
    !!sale.confirmedAt &&
    sale.confirmedAt <= now &&
    (!state || state.checkedAt <= now) &&
    (!state?.delivery || state.delivery.until <= now)
  )
}

async function advance(orderId: string, ports: RenewalPorts, now: Date, eventId?: string) {
  const before = await cloudCheckouts().findOne({ _id: orderId })

  if (!before || !canAdvance(before, now)) return false
  const linked = await readLinkedSubscription(before, ports.graceMs)

  if (!linked) return false
  const snapshot = await ports.read({
    orderId,
    teamId: before.teamId,
    stripeCustomerId: linked.subscription.stripeCustomerId,
    current: structuredClone(linked.subscription.cycle),
  })
  let applied = false

  await withTransaction(async (session) => {
    applied = false
    const sale = await cloudCheckouts().findOne({ _id: orderId }, { session })

    if (!sale || !canAdvance(sale, now) || sale.renewal?.revision !== before.renewal?.revision)
      return
    const fresh = await readLinkedSubscription(sale, ports.graceMs, session)

    if (!fresh || !isDeepStrictEqual(fresh.subscription, linked.subscription)) return
    const quote = acceptedQuote(sale, snapshot)
    const reconcile = ({ subscription, order }: Pick<typeof fresh, 'subscription' | 'order'>) =>
      reconcileCloudSubscription(subscription, order, snapshot, now, ports.graceMs)
    const resumed = quote ? reconcile(requoted(fresh, quote)) : null
    const newQuote = resumed?.subscription.status === 'active' ? quote : null
    const result = newQuote ? resumed : reconcile(fresh)

    if (!result) return
    if (eventId) {
      const claimed = await cloudSaleEvents().updateOne(
        { _id: eventId, orderIds: orderId, renewedOrderIds: { $ne: orderId } },
        { $addToSet: { renewedOrderIds: orderId } },
        { session },
      )

      if (!claimed.modifiedCount) return
    }
    const renewal = renewalRecord(
      sale.renewal,
      result.subscription,
      result.actions,
      now,
      ports.keepMs,
    )
    const resumePaid =
      !!sale.resumeAttempt &&
      sale.resumeAttempt.status !== 'complete' &&
      sale.renewal?.status === 'retained' &&
      sale.resumeAttempt.keepUntil.getTime() === sale.renewal.keepUntil?.getTime() &&
      result.subscription.status === 'active'

    if (newQuote) {
      const units = await ordersInPurchase(orderId, session)

      await stockOrders().updateMany(
        { _id: { $in: units.filter((unit) => unit.status === 'linked').map(({ _id }) => _id) } },
        { $set: { quote: newQuote } },
        { session },
      )
    }
    await cloudCheckouts().updateOne(
      { _id: orderId },
      {
        $set: {
          renewal,
          ...(newQuote ? { quote: newQuote } : {}),
          ...(resumePaid ? { 'resumeAttempt.status': 'complete' } : {}),
        },
        ...(renewal.cycle.invoiceId !== fresh.subscription.cycle.invoiceId
          ? { $unset: { paymentUnappliedAt: '' } }
          : {}),
      },
      { session },
    )
    applied = true
  })

  return applied
}

export function advanceCloudRenewal(orderId: string, ports: RenewalPorts, now: Date) {
  return advance(orderId, ports, now)
}

export async function processRenewalEvent(
  source: SaleSource,
  eventId: string,
  ports: RenewalPorts,
  now: Date,
) {
  const event = await cloudSaleEvents().findOne({ source, eventId })
  const applied: string[] = []

  if (!event || event.receivedAt > now) return applied
  for (const orderId of event.orderIds) {
    if (event.renewedOrderIds?.includes(orderId)) continue
    if (await advance(orderId, ports, now, event._id)) applied.push(orderId)
  }

  return applied
}

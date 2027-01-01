import { isDeepStrictEqual } from 'node:util'

import { withTransaction } from '@/lib/db'

import {
  appendCloudHistory,
  ensureCloudHistoryIndexes,
  paymentQuoteOf,
} from '../cloud-history/store'
import { paymentIdOf } from '../cloud-checkout/payment-id'
import { settledByHand } from '../cloud-checkout/retained-payment'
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

/** An invoice settled by hand pays for nothing here: what is left of it is an ended subscription. */
function afterManagement(
  sale: CheckoutRecord,
  cycle: BillingCycle,
  snapshot: RenewalSnapshot | null,
): RenewalSnapshot | null {
  const stripe = snapshot?.stripe

  if (!stripe) return snapshot
  if (!settledByHand(sale, stripe))
    // Management returned this money on purpose, and a refund changes nothing else.
    return stripe.settlement === 'refunded' &&
      sale.operatorRefunds?.includes(paymentIdOf(stripe.invoiceId))
      ? { ...snapshot, stripe: { ...stripe, settlement: 'paid' } }
      : snapshot

  return {
    ...snapshot,
    cycle,
    stripe: { ...stripe, ...cycle, settlement: 'paid' },
    autumn: null,
  }
}

async function advance(orderId: string, ports: RenewalPorts, now: Date, eventId?: string) {
  const before = await cloudCheckouts().findOne({ _id: orderId })

  if (!before || !canAdvance(before, now)) return false
  const linked = await readLinkedSubscription(before, ports.graceMs)

  if (!linked) return false
  const read = await ports.read({
    orderId,
    teamId: before.teamId,
    stripeCustomerId: linked.subscription.stripeCustomerId,
    current: structuredClone(linked.subscription.cycle),
  })
  const snapshot = afterManagement(before, linked.subscription.cycle, read)

  let applied = false

  await ensureCloudHistoryIndexes()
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
    const operatorPlanChange = Boolean(newQuote && sale.scheduledChange && quote)

    if (newQuote) {
      const units = await ordersInPurchase(orderId, session)

      await stockOrders().updateMany(
        { _id: { $in: units.filter((unit) => unit.status !== 'closed').map(({ _id }) => _id) } },
        { $set: { quote: newQuote } },
        { session },
      )
    }
    const updated = await cloudCheckouts().updateOne(
      { _id: orderId },
      {
        $set: {
          renewal,
          ...(newQuote ? { quote: newQuote } : {}),
          ...(resumePaid ? { 'resumeAttempt.status': 'complete' } : {}),
        },
        ...(renewal.cycle.invoiceId !== fresh.subscription.cycle.invoiceId ||
        operatorPlanChange ||
        resumePaid
          ? {
              $unset: {
                ...(renewal.cycle.invoiceId !== fresh.subscription.cycle.invoiceId
                  ? { paymentUnappliedAt: '' }
                  : {}),
                ...(operatorPlanChange ? { scheduledChange: '' } : {}),
                ...(resumePaid ? { operatorCancellation: '', subscriptionEndedAt: '' } : {}),
              },
            }
          : {}),
      },
      { session },
    )

    if (!updated.matchedCount) return
    const history = {
      purchase: sale._id,
      team: sale.teamId,
      time: now,
      actor: 'provider' as const,
    }
    const invoiceId = snapshot?.stripe?.invoiceId ?? renewal.cycle.invoiceId
    const paymentQuote = snapshot?.stripe ? paymentQuoteOf(snapshot.stripe.quote) : undefined
    const payment = paymentQuote ? { paymentQuote } : {}
    const cycleChanged = renewal.cycle.invoiceId !== fresh.subscription.cycle.invoiceId
    const previously = fresh.subscription.status
    const cancelAt = snapshot?.stripe?.cancelAt
    const cancelled =
      previously !== 'ending' &&
      previously !== 'retained' &&
      (!!cancelAt ||
        renewal.status === 'ending' ||
        renewal.status === 'retained' ||
        (snapshot?.stripe?.settlement === 'paid' && !snapshot.stripe.subscriptionActive))

    if (resumePaid)
      await appendCloudHistory(
        {
          ...history,
          kind: 'resumed',
          idempotencyKey: `resumed:${invoiceId}`,
          ...payment,
        },
        session,
      )
    else if (cycleChanged)
      await appendCloudHistory(
        {
          ...history,
          kind: 'renewed',
          idempotencyKey: `renewed:${invoiceId}`,
          ...payment,
        },
        session,
      )
    if (newQuote && !operatorPlanChange)
      await appendCloudHistory(
        {
          ...history,
          kind: 'plan_changed',
          actor: 'customer',
          idempotencyKey: `plan_changed:${invoiceId}`,
          ...payment,
        },
        session,
      )
    if (snapshot?.stripe?.settlement === 'failed')
      await appendCloudHistory(
        { ...history, kind: 'payment_failed', idempotencyKey: `payment_failed:${invoiceId}` },
        session,
      )
    if (renewal.status === 'suspended' && sale.renewal?.status !== 'suspended')
      await appendCloudHistory(
        {
          ...history,
          kind: 'suspended',
          actor: 'system',
          idempotencyKey: `suspended:${invoiceId}`,
        },
        session,
      )
    if (renewal.status === 'retained' && sale.renewal?.status !== 'retained' && renewal.keepUntil)
      await appendCloudHistory(
        {
          ...history,
          kind: 'kept',
          actor: 'system',
          keepUntil: renewal.keepUntil,
          idempotencyKey: `kept:${renewal.keepUntil.toISOString()}`,
        },
        session,
      )
    if (cancelled && !sale.operatorCancellation)
      await appendCloudHistory(
        {
          ...history,
          kind: 'cancelled',
          idempotencyKey: `cancelled:${cancelAt?.toISOString() ?? renewal.cycle.invoiceId}`,
        },
        session,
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

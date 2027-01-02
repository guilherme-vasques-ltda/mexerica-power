import { cloudCheckouts } from '../cloud-checkout/store'
import { SETTLING_MS } from '../cloud-commerce/renewal'
import { readLinkedSubscription } from '../cloud-commerce/renewal-state'
import { ordersInPurchase, teamOrder, purchaseIdOf } from '../cloud-stock/orders'

import type { CheckoutRecord } from '../cloud-checkout/store'
import type { CloudSubscription } from '../cloud-commerce/renewal'

type Status =
  | 'awaitingPayment'
  | 'confirmingPayment'
  | 'preparing'
  | 'active'
  | 'blocked'
  | 'renewalDue'
  | 'ending'
  | 'ended'

export type CustomerSubscription = {
  kind: 'subscription'
  status: Status
  periodEnd?: string
  /** With `renewalDue`: the computer works until then. */
  graceUntil?: string
  /** With `renewalDue`: the computer stopped, and its files wait for the payment. */
  suspended?: true
  keepUntil?: string
}

const status = (value: Status): CustomerSubscription => ({ kind: 'subscription', status: value })

function lifecycle(subscription: CloudSubscription, now: Date): CustomerSubscription {
  const { cycle, review, status: phase } = subscription

  if (review) return status('blocked')
  const due = { ...status('renewalDue'), graceUntil: subscription.graceUntil.toISOString() }

  if (phase === 'suspended') return { ...status('renewalDue'), suspended: true }
  if (phase === 'grace') return due

  const periodEnd = cycle.periodEnd.toISOString()

  if (phase === 'retained')
    return {
      ...status('ended'),
      periodEnd,
      ...(subscription.keepUntil ? { keepUntil: subscription.keepUntil.toISOString() } : {}),
    }
  if (phase === 'ending') return { ...status('ending'), periodEnd }
  // Still active after the end: the renewal is being charged, unless nobody looked for hours.
  if (subscription.graceUntil <= now || cycle.periodEnd.getTime() + SETTLING_MS <= now.getTime())
    return due

  return { ...status('active'), periodEnd }
}

function payment(sale: CheckoutRecord | null): CustomerSubscription {
  if (!sale || sale.phase === 'released') return status('blocked')
  if (sale.paymentReview) return status('blocked')
  if (sale.review === 'payment_not_confirmed' || sale.review === 'session_unconfirmed')
    return status('confirmingPayment')
  if (sale.review) return status('blocked')
  if (sale.confirmedAt) return status('preparing')

  return status(sale.phase === 'sent' ? 'confirmingPayment' : 'awaitingPayment')
}

export async function customerSubscription(teamId: string, graceMs: number, now: Date) {
  const order = await teamOrder(teamId)
  const sales = cloudCheckouts()
  const sale = order
    ? await sales.findOne({ teamId, _id: purchaseIdOf(order) })
    : await sales.findOne(
        {
          teamId,
          $or: [
            { phase: { $nin: ['released', 'closed'] } },
            { phase: 'released', review: 'paid_after_release' },
            { phase: 'closed', paymentReview: { $exists: true } },
          ],
        },
        { sort: { createdAt: -1 } },
      )

  if (!order && !sale) return null
  if (!order) return status('blocked')
  if (!sale || sale.phase !== 'linked') return payment(sale)
  const units = await ordersInPurchase(sale._id)

  if (units.some((unit) => unit.access?.operatorSuspendedAt)) return status('blocked')

  const linked = await readLinkedSubscription(sale, graceMs)

  return linked ? lifecycle(linked.subscription, now) : status('blocked')
}

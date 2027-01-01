import { canStartCheckout } from './checkout'

import { purchaseIdOf, sameQuote } from '../cloud-stock/commerce'

import type { ReadCommerce, StockQuote } from '../cloud-stock/commerce'
import type { StockOrder } from '../cloud-stock/store'

type Cycle = {
  subscriptionId: string
  periodStart: Date
  periodEnd: Date
}

export type BillingCycle = Cycle & { invoiceId: string }

type CycleLink = BillingCycle & {
  orderId: string
  teamId: string
  generation: number
  stripeCustomerId: string
}

type BillingLink = CycleLink & {
  checkoutOpenedAt: Date
  checkoutExpiresAt: Date
}

type StripeInvoice = Cycle & {
  orderId: string
  customerId: string
  invoiceId: string
  quote: StockQuote
  amountPaidMinor: number
  paidAt: Date | null
  settlement: 'paid' | 'pending' | 'failed' | 'refunded' | 'disputed' | 'review'
  subscriptionActive: boolean
  cancelAt?: Date
}

type AutumnGrant = Cycle & {
  customerId: string
  planId: string
  version: number
  granted: boolean
}

export type CloudBillingSnapshot = {
  link: BillingLink
  stripe: StripeInvoice | null
  autumn: AutumnGrant | null
}

type LoadSnapshot = (orderId: string) => Promise<CloudBillingSnapshot | null>

function sameCycle(expected: Cycle, actual: Cycle) {
  return (
    expected.subscriptionId === actual.subscriptionId &&
    expected.periodStart.getTime() === actual.periodStart.getTime() &&
    expected.periodEnd.getTime() === actual.periodEnd.getTime()
  )
}

export function matchesOrder(order: StockOrder, link: CycleLink, invoice: StripeInvoice) {
  return (
    link.orderId === purchaseIdOf(order) &&
    link.teamId === order.teamId &&
    link.generation === order.generation &&
    link.stripeCustomerId.trim() !== '' &&
    link.subscriptionId.trim() !== '' &&
    link.invoiceId.trim() !== '' &&
    link.periodStart < link.periodEnd &&
    invoice.orderId === purchaseIdOf(order) &&
    invoice.customerId === link.stripeCustomerId &&
    invoice.invoiceId === link.invoiceId &&
    sameCycle(link, invoice) &&
    sameQuote(invoice.quote, order.quote)
  )
}

export function matchesPlan(order: StockOrder, link: CycleLink, grant: AutumnGrant) {
  return (
    grant.customerId === order.teamId &&
    grant.planId === order.quote.planId &&
    grant.version === order.quote.version &&
    sameCycle(link, grant)
  )
}

/** The money arrived, whether or not the subscription is still active. */
export function paidInvoice(stripe: StripeInvoice, now: Date) {
  return (
    stripe.settlement === 'paid' &&
    Number.isSafeInteger(stripe.amountPaidMinor) &&
    stripe.amountPaidMinor > 0 &&
    stripe.amountPaidMinor === stripe.quote.amountMinor &&
    stripe.paidAt !== null &&
    stripe.paidAt <= now
  )
}

export const settledInvoice = (stripe: StripeInvoice, now: Date) =>
  stripe.subscriptionActive && paidInvoice(stripe, now)

export function confirmedPaymentAt(
  order: StockOrder,
  link: BillingLink,
  stripe: StripeInvoice | null,
  now: Date,
) {
  if (
    !stripe ||
    !canStartCheckout(order, link.checkoutOpenedAt, true) ||
    !matchesOrder(order, link, stripe) ||
    !paidInvoice(stripe, now) ||
    stripe.paidAt === null ||
    stripe.paidAt < link.checkoutOpenedAt ||
    stripe.paidAt >= link.checkoutExpiresAt
  )
    return null

  return stripe.paidAt
}

export function createCommerceReader(load: LoadSnapshot, now: Date): ReadCommerce {
  return async (order) => {
    const snapshot = await load(order._id)

    if (!snapshot) return null

    const { link, stripe, autumn } = snapshot

    if (!stripe?.subscriptionActive || !autumn || !matchesPlan(order, link, autumn)) return null
    if (!confirmedPaymentAt(order, link, stripe, now)) return null

    return {
      paid: true,
      granted: autumn.granted,
      quote: stripe.quote,
      periodStart: stripe.periodStart,
      periodEnd: stripe.periodEnd,
    }
  }
}

import { cloudCheckouts } from '../cloud-checkout/store'

import { billingState, hasPlan, labelsFor, LIGHT } from './billing-data'

import type { RegionalOffer } from '../cloud-commerce/offer'
import type { SalePaymentGroup, SalePaymentList } from '../cloud-checkout/ports'
import type { BillingState } from './billing-data'

export const PAYMENT_GROUPS: SalePaymentGroup[] = ['paid', 'open', 'returned']

/** The provider's page with the team of each purchase; `team` is null once its data was erased. */
export async function billingPayments({ payments, nextCursor }: SalePaymentList) {
  const sales = await cloudCheckouts()
    .find({ _id: { $in: payments.map(({ purchaseId }) => purchaseId) } }, { projection: LIGHT })
    .toArray()
  const byId = new Map(sales.map((sale) => [sale._id, sale]))
  const labels = await labelsFor(sales)

  return {
    payments: payments.map((payment) => {
      const sale = byId.get(payment.purchaseId)

      return {
        id: payment.id,
        purchaseId: payment.purchaseId,
        team: sale ? { id: sale.teamId, name: labels.teams.get(sale.teamId) ?? '' } : null,
        /** Only these open with `/v1/billing/customer`. */
        hasCustomer: !!sale && hasPlan(sale),
        date: payment.date.toISOString(),
        description: payment.description,
        amountMinor: payment.amountMinor,
        currency: payment.currency,
        methodKind: payment.methodKind,
        ...(payment.lastFour && /^\d{4}$/.test(payment.lastFour)
          ? { lastFour: payment.lastFour }
          : {}),
        status: payment.status,
        ...(payment.refundedMinor ? { refundedMinor: payment.refundedMinor } : {}),
      }
    }),
    nextCursor,
  }
}

const CURRENT: BillingState[] = ['active', 'grace', 'suspended', 'ending', 'needs_support']

const pricesOf = ({ local, international }: Pick<RegionalOffer, 'local' | 'international'>) =>
  [local, international].map(({ currency, amountMinor }) => ({ currency, minor: amountMinor }))

/** The approved offers and how many customers have each one now. */
export async function billingPlans(offers: RegionalOffer[]) {
  const sales = await cloudCheckouts().find({}, { projection: LIGHT }).toArray()
  const customers = new Map<string, number>()
  const key = (audience = 'personal', people = 1) => `${audience}:${String(people)}`

  for (const sale of sales) {
    if (!hasPlan(sale) || !CURRENT.includes(billingState(sale))) continue
    const plan = key(sale.quote.audience, sale.quote.people)

    customers.set(plan, (customers.get(plan) ?? 0) + 1)
  }
  const plans = offers.map((offer) => ({
    audience: offer.audience ?? 'personal',
    people: offer.people ?? 1,
    units: offer.units ?? 1,
    month: pricesOf(offer),
    year: offer.yearly ? pricesOf(offer.yearly) : null,
    simulated: offer.simulated === true,
    customers: customers.get(key(offer.audience, offer.people)) ?? 0,
  }))
  const listed = plans.reduce((total, plan) => total + plan.customers, 0)

  return {
    plans,
    /** Customers whose plan is no longer offered. */
    otherCustomers: [...customers.values()].reduce((total, count) => total + count, 0) - listed,
  }
}

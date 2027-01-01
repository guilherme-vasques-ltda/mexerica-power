import { describe, expect, test } from 'bun:test'

import { retainedPaymentResult } from './retained-payment'

import type { ProviderCheckout } from './ports'
import type { CheckoutRecord } from './store'

const openedAt = new Date('2099-01-01T00:00:00Z')
const expiresAt = new Date('2099-01-01T01:00:00Z')
const keepUntil = new Date('2099-03-01T00:00:00Z')
const quote = {
  offerId: 'fixture-offer',
  version: 7,
  billingCountry: 'BR',
  currency: 'brl',
  amountMinor: 41,
  interval: 'month',
  planId: 'fixture-plan',
  priceId: 'fixture-price',
  units: 1,
} as const
const sale = {
  _id: 'purchase-one',
  session: {
    checkoutId: 'checkout-one',
    url: 'https://checkout.example.test/session',
    stripeCustomerId: 'customer-one',
    openedAt,
    expiresAt,
  },
  quote,
  confirmedAt: openedAt,
  renewal: {
    cycle: {
      subscriptionId: 'subscription-one',
      invoiceId: 'invoice-original',
      periodStart: openedAt,
      periodEnd: keepUntil,
    },
    keepUntil,
  },
} as unknown as Pick<
  CheckoutRecord,
  '_id' | 'session' | 'quote' | 'renewal' | 'confirmedAt' | 'paymentConfirmedAt'
>

function invoice(invoiceId: string, paidAt: Date, payment: ProviderCheckout['payment'] = 'paid') {
  return {
    ...sale.session!,
    state: 'complete',
    payment,
    cycle: {
      subscriptionId: 'subscription-one',
      invoiceId,
      periodStart: openedAt,
      periodEnd: keepUntil,
    },
    stripe: {
      orderId: sale._id,
      customerId: sale.session!.stripeCustomerId,
      invoiceId,
      quote,
      amountPaidMinor: quote.amountMinor,
      paidAt,
      settlement: payment === 'paid' ? 'paid' : 'pending',
      subscriptionActive: true,
    },
    autumn: {
      customerId: 'team-one',
      planId: quote.planId,
      version: quote.version,
      periodStart: openedAt,
      periodEnd: keepUntil,
      granted: true,
    },
  } as ProviderCheckout
}

describe('retained payment provider contract', () => {
  test('a missing payment on an already confirmed purchase is unknown, not clear', () => {
    expect(
      retainedPaymentResult(
        sale,
        invoice('invoice-original', openedAt, 'none'),
        keepUntil,
        openedAt,
      ),
    ).toBe('unknown')
  })

  test('a newer invoice that was never paid is clear', () => {
    const latest = invoice('invoice-renewed', openedAt, 'none')
    const cycle = { ...latest.cycle!, periodStart: keepUntil }

    expect(retainedPaymentResult(sale, { ...latest, cycle }, keepUntil, keepUntil)).toBe('clear')
  })

  test('a paid newest renewal invoice is unapplied when it is not the applied invoice', () => {
    const latest = invoice('invoice-renewed', new Date('2099-02-01T00:00:00Z'))

    expect(retainedPaymentResult(sale, latest, keepUntil, new Date('2099-02-02T00:00:00Z'))).toBe(
      'unapplied',
    )
  })

  test('a payment after retention is late', () => {
    const latest = invoice('invoice-late', new Date('2099-03-02T00:00:00Z'))

    expect(retainedPaymentResult(sale, latest, keepUntil, new Date('2099-03-03T00:00:00Z'))).toBe(
      'late',
    )
  })

  test('an incomplete provider reading is unknown', () => {
    expect(retainedPaymentResult(sale, 'absent', keepUntil, openedAt)).toBe('unknown')
  })

  test('an open payment page is unknown even when its latest reading looks paid', () => {
    const latest = { ...invoice('invoice-newest', openedAt), state: 'open' as const }

    expect(retainedPaymentResult(sale, latest, keepUntil, openedAt)).toBe('unknown')
  })
})

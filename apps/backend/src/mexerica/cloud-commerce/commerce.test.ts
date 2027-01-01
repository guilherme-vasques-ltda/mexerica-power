import { describe, expect, test } from 'bun:test'

import { covers, sameQuote } from '../cloud-stock/commerce'

import { prepareCloudCheckout } from './checkout'
import { resolveCloudOffer } from './offer'
import { createCommerceReader } from './reading'
import { cloudAllocation, reconcileCloudSubscription } from './renewal'

import type { StockQuote } from '../cloud-stock/commerce'
import type { StockOrder } from '../cloud-stock/store'
import type { CheckoutPreview } from './checkout'
import type { RegionalOffer } from './offer'
import type { CloudBillingSnapshot } from './reading'

const offer: RegionalOffer = {
  offerId: 'sample-box',
  planId: 'sample-plan',
  version: 2,
  local: { country: 'BR', currency: 'brl', priceId: 'local', amountMinor: 3 },
  international: { countries: ['PT', 'US'], currency: 'usd', priceId: 'other', amountMinor: 2 },
  localMinorPerInternationalUnit: 200,
}
const market = { billingCountry: 'BR', lockedCurrency: null }
const quote: StockQuote = {
  offerId: offer.offerId,
  version: offer.version,
  billingCountry: 'BR',
  currency: 'brl',
  priceId: 'local',
  amountMinor: 3,
  planId: offer.planId,
  interval: 'month',
}

const at = (minutes: number) => new Date(Date.UTC(2020, 0, 1, 0, minutes))
const order: StockOrder = {
  _id: 'sample-order',
  teamId: 'sample-team',
  userId: 'sample-owner',
  quote,
  attemptKey: 'attempt',
  machineId: 'machine',
  generation: 2,
  status: 'reserved',
  createdAt: at(0),
  expiresAt: at(2),
}

describe('server quotes', () => {
  test('audience and people distinguish new quotes without invalidating legacy rows', () => {
    const personal = { ...quote, audience: 'personal' as const, people: 1 }
    const businessOne = { ...quote, audience: 'business' as const, people: 2 }
    const businessTwo = { ...quote, audience: 'business' as const, people: 3 }

    expect(sameQuote(quote, { ...quote })).toBe(true)
    expect(sameQuote(quote, personal)).toBe(false)
    expect(sameQuote(businessOne, businessTwo)).toBe(false)
  })

  test('selects an explicit price by billing country and never converts at checkout', () => {
    const international = {
      ...quote,
      currency: 'usd',
      priceId: 'other',
      amountMinor: 2,
      billingCountry: 'PT',
    }

    expect(resolveCloudOffer(offer, market, true)).toEqual({ status: 'review', quote })
    expect(resolveCloudOffer(offer, { ...market, billingCountry: ' pt ' }, true, quote)).toEqual({
      status: 'review',
      quote: international,
    })
    expect(
      resolveCloudOffer({ ...offer, localMinorPerInternationalUnit: 300 }, market, true, quote),
    ).toEqual({
      status: 'confirmed',
      quote,
    })
    expect(
      resolveCloudOffer(offer, { ...market, billingCountry: 'US' }, true, international).status,
    ).toBe('review')
  })

  test('requires a new confirmation for stale or modified offers', () => {
    for (const field of Object.keys(quote)) {
      const result = resolveCloudOffer(offer, market, true, { ...quote, [field]: 'changed' })

      expect(result).toEqual({ status: 'review', quote })
    }
  })

  test('does not offer a fallback market, a different locked currency or an unavailable machine', () => {
    for (const billingCountry of [null, '', 'ZZ', 'UK', 'DE', 'BRA']) {
      expect(resolveCloudOffer(offer, { ...market, billingCountry }, true).status).toBe(
        'unavailable',
      )
    }
    expect(resolveCloudOffer(offer, market, false, quote).status).toBe('unavailable')
    expect(resolveCloudOffer(offer, { ...market, lockedCurrency: 'USD' }, true).status).toBe(
      'currency_mismatch',
    )
    expect(resolveCloudOffer(offer, { ...market, lockedCurrency: 'BRL' }, true, quote).status).toBe(
      'confirmed',
    )
  })

  test('rejects ambiguous markets, invalid amounts and a missing or reversed discount', () => {
    for (const amountMinor of [0, -1, 1.5, Number.NaN, 4, 5, Number.MAX_SAFE_INTEGER + 1]) {
      const invalid = { ...offer, local: { ...offer.local, amountMinor } }

      expect(resolveCloudOffer(invalid, market, true).status).toBe('unavailable')
    }
    for (const international of [
      { ...offer.international, countries: ['BR'] },
      { ...offer.international, priceId: offer.local.priceId },
      { ...offer.international, currency: offer.local.currency },
      { ...offer.international, amountMinor: Number.POSITIVE_INFINITY },
    ]) {
      expect(resolveCloudOffer({ ...offer, international }, market, true).status).toBe(
        'unavailable',
      )
    }
  })
})

describe('one hosted attach intent, without a payment call', () => {
  const preview: CheckoutPreview = {
    orderId: order._id,
    teamId: order.teamId,
    generation: order.generation,
    expiryEnforced: true,
    market,
    quote,
  }

  test('the same reservation produces the same request and only opaque customer and order references', () => {
    const intent = prepareCloudCheckout(order, offer, preview, at(1))

    expect(intent).toEqual({
      idempotencyKey: `cloud:attach:${order._id}`,
      attach: {
        customerId: order.teamId,
        planId: quote.planId,
        currency: quote.currency,
        redirectMode: 'always',
        checkoutSessionParams: {
          clientReferenceId: order._id,
          subscriptionData: { metadata: { orderId: order._id } },
        },
      },
    })
    expect(prepareCloudCheckout(order, offer, preview, at(1))).toEqual(intent)
  })

  test('no intent on a stale hold, unknown expiry, changed market or inconsistent provider preview', () => {
    for (const change of [
      { orderId: 'other' },
      { teamId: 'other' },
      { generation: 1 },
      { expiryEnforced: false },
      { quote: { ...quote, priceId: 'other' } },
      { market: { ...market, billingCountry: 'US' } },
    ]) {
      expect(prepareCloudCheckout(order, offer, { ...preview, ...change }, at(1))).toBeNull()
    }
    expect(prepareCloudCheckout({ ...order, status: 'linked' }, offer, preview, at(1))).toBeNull()
    expect(
      prepareCloudCheckout({ ...order, expiresAt: undefined }, offer, preview, at(1)),
    ).toBeNull()
    expect(prepareCloudCheckout(order, offer, preview, at(2))).toBeNull()
    expect(prepareCloudCheckout(order, { ...offer, version: 3 }, preview, at(1))).toBeNull()
  })
})

const cycle = { subscriptionId: 'subscription', periodStart: at(2), periodEnd: at(44_642) }
const link = {
  ...cycle,
  teamId: order.teamId,
  orderId: order._id,
  generation: order.generation,
  stripeCustomerId: 'customer',
  invoiceId: 'invoice',
  checkoutOpenedAt: at(1),
  checkoutExpiresAt: at(31),
}
const stripe = {
  ...cycle,
  orderId: link.orderId,
  customerId: link.stripeCustomerId,
  invoiceId: link.invoiceId,
  quote: { ...quote },
  amountPaidMinor: quote.amountMinor,
  paidAt: at(2),
  settlement: 'paid' as const,
  subscriptionActive: true,
}
const autumn = {
  ...cycle,
  customerId: order.teamId,
  planId: quote.planId,
  version: quote.version,
  granted: true,
}
const snapshot = { link, stripe, autumn }

async function eligible(state: CloudBillingSnapshot | null, now = at(3)) {
  const read = createCommerceReader(() => Promise.resolve(state), now)

  return covers(await read(order), order.quote, now)
}

describe('payment and plan on one reconciled snapshot', () => {
  test('the international quote survives reservation, checkout and a later catalog change', async () => {
    const overseas = { billingCountry: 'PT', lockedCurrency: 'usd' }
    const shown = resolveCloudOffer(offer, overseas, true)

    if (shown.status !== 'review') throw new Error('Expected a quote to review')
    const accepted = resolveCloudOffer(offer, overseas, true, shown.quote)

    if (accepted.status !== 'confirmed') throw new Error('Expected the reviewed quote')
    const reserved = { ...order, quote: accepted.quote }
    const intent = prepareCloudCheckout(
      reserved,
      offer,
      {
        teamId: reserved.teamId,
        orderId: reserved._id,
        generation: reserved.generation,
        expiryEnforced: true,
        market: overseas,
        quote: shown.quote,
      },
      at(1),
    )

    expect(intent?.attach.currency).toBe('usd')
    const next = { ...offer, version: 3, international: { ...offer.international, amountMinor: 7 } }

    expect(resolveCloudOffer(next, overseas, true, shown.quote).status).toBe('review')
    const previousInvoice = {
      ...stripe,
      quote: shown.quote,
      amountPaidMinor: shown.quote.amountMinor,
    }
    const read = createCommerceReader(
      () => Promise.resolve({ ...snapshot, stripe: previousInvoice }),
      at(3),
    )

    expect(covers(await read(reserved), reserved.quote, at(3))).toBe(true)
    expect(await read(order)).toBeNull()
  })

  test('one read per attempt, regardless of which signal arrived first or how often it repeats', async () => {
    const loaded: string[] = []
    let state: CloudBillingSnapshot = { ...snapshot, stripe: null }
    const read = createCommerceReader((id) => {
      loaded.push(id)

      return Promise.resolve(state)
    }, at(3))

    expect(await read(order)).toBeNull()
    state = { ...snapshot, autumn: null }
    expect(await read(order)).toBeNull()
    state = snapshot
    const first = await read(order)

    expect(covers(first, quote, at(3))).toBe(true)
    expect(await read(order)).toEqual(first)
    expect(loaded).toEqual(Array.from({ length: 4 }, () => order._id))
    expect(await eligible(null)).toBe(false)
  })

  test('only a current cycle and a confirmed, timely payment qualify, even on delayed delivery', async () => {
    expect(await eligible(snapshot, at(1))).toBe(false)
    expect(await eligible(snapshot, cycle.periodStart)).toBe(true)
    expect(await eligible(snapshot, at(90))).toBe(true)
    expect(await eligible(snapshot, cycle.periodEnd)).toBe(false)
    expect(await eligible({ ...snapshot, link: { ...link, checkoutOpenedAt: at(2) } })).toBe(false)
    expect(await eligible({ ...snapshot, stripe: { ...stripe, paidAt: at(4) } })).toBe(false)
    for (const paidAt of [null, at(0), link.checkoutExpiresAt, at(60)])
      expect(await eligible({ ...snapshot, stripe: { ...stripe, paidAt } }, at(90))).toBe(false)
  })

  test('pending, failed, disputed, refunded and unentitled orders remain held', async () => {
    for (const settlement of ['pending', 'failed', 'review', 'disputed', 'refunded'] as const)
      expect(await eligible({ ...snapshot, stripe: { ...stripe, settlement } })).toBe(false)

    expect(await eligible({ ...snapshot, stripe: { ...stripe, subscriptionActive: false } })).toBe(
      false,
    )
    expect(await eligible({ ...snapshot, autumn: { ...autumn, granted: false } })).toBe(false)
  })

  test('a different team, generation, subscription, invoice, price or plan can never satisfy the reservation', async () => {
    for (const change of [
      { teamId: 'other' },
      { orderId: 'other' },
      { generation: 1 },
      { stripeCustomerId: '' },
      { invoiceId: '' },
    ])
      expect(await eligible({ ...snapshot, link: { ...link, ...change } })).toBe(false)

    for (const change of [
      { customerId: 'other' },
      { invoiceId: 'other' },
      { subscriptionId: 'other' },
      { orderId: 'other' },
      { periodEnd: at(5) },
      { amountPaidMinor: 1 },
      { quote: { ...quote, currency: 'usd' } },
    ])
      expect(await eligible({ ...snapshot, stripe: { ...stripe, ...change } })).toBe(false)

    for (const change of [
      { customerId: 'other' },
      { planId: 'other' },
      { version: 3 },
      { subscriptionId: 'other' },
      { periodStart: at(1) },
    ])
      expect(await eligible({ ...snapshot, autumn: { ...autumn, ...change } })).toBe(false)
  })
})

describe('retained subscription renewal', () => {
  test('uses the payment time, not the read time, to decide whether a late renewal resumes', () => {
    const linked = { ...order, status: 'linked' as const, deviceId: 'sample-device' }
    const previousCycle = {
      subscriptionId: 'retained-subscription',
      invoiceId: 'old-invoice',
      periodStart: at(0),
      periodEnd: at(10),
    }
    const current = {
      allocation: cloudAllocation(linked)!,
      stripeCustomerId: 'sample-customer',
      cycle: previousCycle,
      graceUntil: at(40),
      status: 'retained' as const,
      review: false,
      keepUntil: at(20),
    }
    const cycle = {
      subscriptionId: previousCycle.subscriptionId,
      invoiceId: 'new-invoice',
      periodStart: at(10),
      periodEnd: at(5000),
    }
    const snapshotFor = (paidAt: Date) => ({
      cycle,
      stripe: {
        ...cycle,
        orderId: linked._id,
        customerId: current.stripeCustomerId,
        quote: linked.quote,
        amountPaidMinor: linked.quote.amountMinor,
        paidAt,
        settlement: 'paid' as const,
        subscriptionActive: true,
      },
      autumn: {
        ...cycle,
        customerId: linked.teamId,
        planId: linked.quote.planId,
        version: linked.quote.version,
        granted: true,
      },
    })

    expect(
      reconcileCloudSubscription(current, linked, snapshotFor(at(19)), at(3620), 1000)?.subscription
        .status,
    ).toBe('active')
    expect(
      reconcileCloudSubscription(current, linked, snapshotFor(at(21)), at(3620), 1000)?.subscription
        .status,
    ).toBe('retained')
  })
})

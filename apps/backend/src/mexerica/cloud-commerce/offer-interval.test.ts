import { describe, expect, test } from 'bun:test'

import { prepareCloudCheckout } from './checkout'
import { resolveCloudOffer } from './offer'

import type { StockOrder } from '../cloud-stock/store'
import type { RegionalOffer } from './offer'

const offer: RegionalOffer = {
  offerId: 'synthetic-box',
  planId: 'synthetic-plan',
  version: 1,
  units: 3,
  local: {
    country: 'BR',
    currency: 'brl',
    priceId: 'synthetic-month',
    amountMinor: 15,
  },
  international: {
    countries: ['PT'],
    currency: 'usd',
    priceId: 'synthetic-month-international',
    amountMinor: 30,
  },
  localMinorPerInternationalUnit: 200,
  yearly: {
    planId: 'synthetic-year-plan',
    local: {
      country: 'BR',
      currency: 'brl',
      priceId: 'synthetic-year',
      amountMinor: 150,
    },
    international: {
      countries: ['PT'],
      currency: 'usd',
      priceId: 'synthetic-year-international',
      amountMinor: 300,
    },
    localMinorPerInternationalUnit: 200,
  },
}
const market = { billingCountry: 'BR', lockedCurrency: null }

describe('interval-specific cloud quotes', () => {
  test('yearly selects the server offer’s annual total and keeps its configured units', () => {
    const result = resolveCloudOffer(offer, market, true, 'year')

    expect(result).toEqual({
      status: 'review',
      quote: {
        offerId: offer.offerId,
        version: offer.version,
        billingCountry: 'BR',
        currency: 'brl',
        amountMinor: 150,
        interval: 'year',
        planId: offer.yearly!.planId,
        priceId: 'synthetic-year',
        units: 3,
      },
    })
    if (result.status !== 'review') throw new Error('Expected an unreviewed yearly quote')

    expect(resolveCloudOffer(offer, market, true, 'year', result.quote)).toMatchObject({
      status: 'confirmed',
    })
  })

  test('yearly is unavailable if the server offer has no yearly price', () => {
    expect(resolveCloudOffer({ ...offer, yearly: undefined }, market, true, 'year').status).toBe(
      'unavailable',
    )
  })

  test('yearly uses its own provider plan and rejects monthly plan or price identifiers', () => {
    const year = resolveCloudOffer(offer, market, true, 'year')

    if (year.status !== 'review') throw new Error('Expected an unreviewed yearly quote')
    const order: StockOrder = {
      _id: 'synthetic-order',
      teamId: 'synthetic-team',
      userId: 'synthetic-user',
      attemptKey: 'synthetic-attempt',
      machineId: 'synthetic-machine',
      generation: 1,
      quote: year.quote,
      status: 'reserved',
      createdAt: new Date('2099-03-01T00:00:00.000Z'),
      expiresAt: new Date('2099-04-01T00:00:00.000Z'),
    }
    const intent = prepareCloudCheckout(
      order,
      offer,
      {
        orderId: order._id,
        teamId: order.teamId,
        generation: order.generation,
        expiryEnforced: true,
        market,
        quote: year.quote,
      },
      new Date('2099-03-20T00:00:00.000Z'),
    )

    expect(intent?.attach.planId).toBe(offer.yearly!.planId)
    for (const planId of ['', offer.planId]) {
      const invalid = {
        ...offer,
        yearly: { ...offer.yearly!, planId },
      }

      expect(resolveCloudOffer(invalid, market, true, 'year').status).toBe('unavailable')
      expect(resolveCloudOffer(invalid, market, true, 'month')).toEqual(
        resolveCloudOffer(offer, market, true, 'month'),
      )
    }
    const duplicatedYearlyPrice = {
      ...offer,
      yearly: { ...offer.yearly!, local: { ...offer.yearly!.local, priceId: offer.local.priceId } },
    }

    expect(resolveCloudOffer(duplicatedYearlyPrice, market, true, 'year').status).toBe(
      'unavailable',
    )
  })

  test('the amount is selected from the offer rather than multiplied by the unit count', () => {
    const result = resolveCloudOffer(offer, market, true, 'month')

    expect('quote' in result && result.quote.amountMinor).toBe(15)
    expect('quote' in result && result.quote.units).toBe(3)
  })
})

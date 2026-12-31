import { describe, expect, test } from 'bun:test'

import { resolveCloudOffer } from './offer'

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
        planId: offer.planId,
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

  test('the amount is selected from the offer rather than multiplied by the unit count', () => {
    const result = resolveCloudOffer(offer, market, true, 'month')

    expect('quote' in result && result.quote.amountMinor).toBe(15)
    expect('quote' in result && result.quote.units).toBe(3)
  })
})

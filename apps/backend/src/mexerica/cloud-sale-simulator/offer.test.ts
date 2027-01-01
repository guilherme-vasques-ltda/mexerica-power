import { describe, expect, test } from 'bun:test'

import { resolveCloudOffer } from '../cloud-commerce/offer'
import { STOCK_OFFER } from '../cloud-stock/store'

import { SIMULATOR_BILLING_COUNTRIES, TEST_SIMULATOR_OFFER } from './offer'

describe('test-only cloud sale offer', () => {
  test('uses simulator identifiers and the stock offer identity', () => {
    expect(TEST_SIMULATOR_OFFER.offerId).toBe(STOCK_OFFER.id)
    expect(TEST_SIMULATOR_OFFER.planId.startsWith('test_sim_')).toBe(true)
    expect(TEST_SIMULATOR_OFFER.yearly?.planId.startsWith('test_sim_')).toBe(true)
    for (const priceId of [
      TEST_SIMULATOR_OFFER.local.priceId,
      TEST_SIMULATOR_OFFER.international.priceId,
      TEST_SIMULATOR_OFFER.yearly!.local.priceId,
      TEST_SIMULATOR_OFFER.yearly!.international.priceId,
    ])
      expect(priceId.startsWith('test_sim_')).toBe(true)
  })

  test('resolves only the simulator page’s stored billing countries', () => {
    for (const billingCountry of SIMULATOR_BILLING_COUNTRIES) {
      expect(
        resolveCloudOffer(
          TEST_SIMULATOR_OFFER,
          { billingCountry, lockedCurrency: null },
          true,
        ).status,
      ).toBe('review')
    }
    expect(
      resolveCloudOffer(
        TEST_SIMULATOR_OFFER,
        { billingCountry: null, lockedCurrency: null },
        true,
      ).status,
    ).toBe('unavailable')
  })
})

import { STOCK_OFFER } from '../cloud-stock/store'

import type { RegionalOffer } from '../cloud-commerce/offer'

export const SIMULATOR_BILLING_COUNTRIES = ['BR', 'PT', 'US'] as const

export const TEST_SIMULATOR_OFFER: RegionalOffer = {
  offerId: STOCK_OFFER.id,
  planId: 'test_sim_cloud_month',
  version: 1,
  local: {
    country: 'BR',
    currency: 'brl',
    priceId: 'test_sim_cloud_month_br',
    amountMinor: 3,
  },
  international: {
    countries: ['PT', 'US'],
    currency: 'usd',
    priceId: 'test_sim_cloud_month_intl',
    amountMinor: 2,
  },
  localMinorPerInternationalUnit: 200,
  yearly: {
    planId: 'test_sim_cloud_year',
    local: {
      country: 'BR',
      currency: 'brl',
      priceId: 'test_sim_cloud_year_br',
      amountMinor: 3,
    },
    international: {
      countries: ['PT', 'US'],
      currency: 'usd',
      priceId: 'test_sim_cloud_year_intl',
      amountMinor: 2,
    },
    localMinorPerInternationalUnit: 200,
  },
}

export const SIMULATOR_GRACE_MS = 60_000
export const SIMULATOR_KEEP_MS = 5 * 60_000
export const SIMULATOR_SESSION_TTL_MS = 15 * 60_000

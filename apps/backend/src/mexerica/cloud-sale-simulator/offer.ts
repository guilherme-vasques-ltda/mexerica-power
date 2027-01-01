import { STOCK_OFFER } from '../cloud-stock/store'

import type { RegionalOffer } from '../cloud-commerce/offer'

export const SIMULATOR_BILLING_COUNTRIES = ['BR', 'PT', 'US'] as const

export const TEST_SIMULATOR_OFFER: RegionalOffer = {
  offerId: STOCK_OFFER.id,
  planId: 'test_sim_cloud_month',
  version: 1,
  units: 1,
  simulated: true,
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

const testTotals = [
  { brl: 3, usd: 2 },
  { brl: 5, usd: 4 },
  { brl: 7, usd: 6 },
  { brl: 9, usd: 8 },
  { brl: 11, usd: 10 },
  { brl: 13, usd: 12 },
] as const

export function simulatorOfferFor(
  audience: 'personal' | 'business',
  people: number,
): RegionalOffer {
  const totals = testTotals[people - 1] ?? testTotals[0]

  return {
    ...TEST_SIMULATOR_OFFER,
    audience,
    people,
    ...(audience === 'business' ? { maxPeople: testTotals.length } : {}),
    local: { ...TEST_SIMULATOR_OFFER.local, amountMinor: totals.brl },
    international: { ...TEST_SIMULATOR_OFFER.international, amountMinor: totals.usd },
  }
}

export const simulatorOffers = (): RegionalOffer[] => [
  simulatorOfferFor('personal', 1),
  ...testTotals.map((_, index) => simulatorOfferFor('business', index + 1)),
]

export const SIMULATOR_GRACE_MS = 60_000
export const SIMULATOR_KEEP_MS = 5 * 60_000
export const SIMULATOR_REMIND_BEFORE_MS = [60_000, 10_000]
export const SIMULATOR_SESSION_TTL_MS = 15 * 60_000

import { resolveCloudOffer } from '../cloud-commerce/offer'
import { offerAvailable } from '../cloud-stock/machines'
import { STOCK_OFFER } from '../cloud-stock/store'

import { customerSubscription } from './status'

import type { BillingMarket, RegionalOffer } from '../cloud-commerce/offer'

type OfferContext = {
  market: BillingMarket
  enabledRegion: boolean
  compatibleAI: boolean
  verifiedOffer: RegionalOffer | null
}

export type CustomerReadSettings = {
  salesEnabled: () => boolean
  offerContext: (teamId: string) => Promise<OfferContext | null>
  graceMs: number
  now?: () => Date
}

const hidden = { kind: 'hidden' } as const
const unavailable = (reason: 'permission' | 'region' | 'ai' | 'stock' | 'offer') =>
  ({ kind: 'unavailable', reason }) as const

export async function readCloudCustomer(
  viewer: { teamId: string; canPurchase: boolean },
  settings: CustomerReadSettings,
  interval: 'month' | 'year' = 'month',
) {
  const { teamId, canPurchase } = viewer
  const now = settings.now?.() ?? new Date()
  const subscription = await customerSubscription(teamId, settings.graceMs, now)

  if (subscription) return subscription
  if (!settings.salesEnabled()) return hidden
  if (!canPurchase) return unavailable('permission')

  const context = await settings.offerContext(teamId)

  if (!context?.enabledRegion) return unavailable('region')
  if (!context.compatibleAI) return unavailable('ai')
  const { verifiedOffer, market } = context

  if (verifiedOffer?.offerId !== STOCK_OFFER.id) return unavailable('offer')
  const resolved = resolveCloudOffer(verifiedOffer, market, true, interval)

  if (!('quote' in resolved)) return unavailable('offer')
  const currency = resolved.quote.billingCountry === 'BR' ? 'BRL' : 'USD'

  if (resolved.quote.currency.toUpperCase() !== currency) return unavailable('offer')
  if (!(await offerAvailable(now, resolved.quote.units ?? 1))) return unavailable('stock')

  return {
    kind: 'offer',
    offer: {
      revision: String(resolved.quote.version),
      currency,
      amountMinor: resolved.quote.amountMinor,
      ...(resolved.quote.units && resolved.quote.units > 1 ? { units: resolved.quote.units } : {}),
      ...(interval === 'year' ? { interval } : {}),
      region: STOCK_OFFER.region.toUpperCase(),
      vcpus: STOCK_OFFER.vcpus,
      memoryGiB: STOCK_OFFER.memoryGb,
    },
  } as const
}

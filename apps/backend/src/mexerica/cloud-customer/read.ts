import { AppError } from '@/lib/errors'

import { resolveCloudOffer } from '../cloud-commerce/offer'
import { offerAvailable } from '../cloud-stock/machines'
import { STOCK_OFFER } from '../cloud-stock/store'

import { customerSubscription } from './status'
import type { DeviceConnected } from './purchase-read'
import type { PlanSelection } from '../plans'

import type { BillingMarket, RegionalOffer } from '../cloud-commerce/offer'
import type { SalePorts } from '../cloud-checkout/ports'
import type { StockQuote } from '../cloud-stock/commerce'

type OfferContext = {
  market: BillingMarket
  enabledRegion: boolean
  compatibleAI: boolean
  verifiedOffer: RegionalOffer | null
}

export type CustomerReadSettings = {
  salesEnabled: () => boolean
  /** `country` is where the request came from, when the deployment can tell. */
  offerContext: (
    teamId: string,
    selection?: PlanSelection,
    country?: string,
  ) => Promise<OfferContext | null>
  salePorts?: SalePorts
  graceMs: number
  /** Whether this computer is connected to the server now. Defaults to the live connections. */
  connected?: DeviceConnected
  now?: () => Date
  attachTimeoutMs?: number
}

const hidden = { kind: 'hidden' } as const
const unavailable = (reason: 'permission' | 'region' | 'ai' | 'stock' | 'offer') =>
  ({ kind: 'unavailable', reason }) as const

export async function resolveCustomerOffer(
  viewer: { teamId: string; canPurchase: boolean; seatsUsed: number },
  settings: CustomerReadSettings,
  interval: StockQuote['interval'],
  selection: PlanSelection,
  checkStock = true,
) {
  if (!settings.salesEnabled()) return { response: hidden, quote: null }
  if (!viewer.canPurchase) return { response: unavailable('permission'), quote: null }
  if (!Number.isSafeInteger(selection.people) || selection.people < 1)
    throw new AppError(400, 'invalid_people', 'People must be a whole positive number')
  if (selection.audience === 'personal' && selection.people !== 1)
    throw new AppError(400, 'invalid_people', 'A personal offer supports one person')
  if (selection.people < viewer.seatsUsed)
    throw new AppError(409, 'seats_below_members', 'The offer must cover every active team member')

  const context = await settings.offerContext(viewer.teamId, selection)

  if (!context?.enabledRegion) return { response: unavailable('region'), quote: null }
  if (!context.compatibleAI) return { response: unavailable('ai'), quote: null }
  const { verifiedOffer, market } = context

  if (
    verifiedOffer?.offerId !== STOCK_OFFER.id ||
    verifiedOffer.audience !== selection.audience ||
    verifiedOffer.people !== selection.people
  )
    return { response: unavailable('offer'), quote: null }
  if (
    selection.audience === 'business' &&
    (!Number.isSafeInteger(verifiedOffer.maxPeople) || verifiedOffer.maxPeople! < 1)
  )
    return { response: unavailable('offer'), quote: null }
  if (selection.audience === 'business' && selection.people > verifiedOffer.maxPeople!)
    throw new AppError(400, 'invalid_people', 'People exceeds the offer maximum')

  const resolved = resolveCloudOffer(verifiedOffer, market, true, interval)

  if (!('quote' in resolved)) return { response: unavailable('offer'), quote: null }
  const { quote } = resolved
  const currency = quote.billingCountry === 'BR' ? 'BRL' : 'USD'

  if (quote.currency.toUpperCase() !== currency)
    return { response: unavailable('offer'), quote: null }
  if (checkStock && !(await offerAvailable(settings.now?.() ?? new Date(), quote.units ?? 1)))
    return { response: unavailable('stock'), quote: null }

  return {
    response: {
      kind: 'offer',
      offer: {
        revision: String(quote.version),
        currency,
        amountMinor: quote.amountMinor,
        audience: selection.audience,
        people: selection.people,
        units: quote.units ?? 1,
        ...(selection.audience === 'business' ? { maxPeople: verifiedOffer.maxPeople } : {}),
        ...(verifiedOffer.simulated === true ? { simulated: true } : {}),
        ...(interval === 'year' ? { interval } : {}),
        region: STOCK_OFFER.region.toUpperCase(),
        vcpus: STOCK_OFFER.vcpus,
        memoryGiB: STOCK_OFFER.memoryGb,
      },
    } as const,
    quote,
  }
}

export async function readCloudCustomer(
  viewer: { teamId: string; canPurchase: boolean; seatsUsed: number },
  settings: CustomerReadSettings,
  interval: StockQuote['interval'] = 'month',
  selection?: PlanSelection,
) {
  const subscription = await customerSubscription(
    viewer.teamId,
    settings.graceMs,
    settings.now?.() ?? new Date(),
  )

  if (subscription) return subscription
  if (!selection) {
    if (!settings.salesEnabled()) return hidden
    if (!viewer.canPurchase) return unavailable('permission')

    const context = await settings.offerContext(viewer.teamId)

    if (!context?.enabledRegion) return unavailable('region')
    if (!context.compatibleAI) return unavailable('ai')
    const { verifiedOffer, market } = context

    if (verifiedOffer?.offerId !== STOCK_OFFER.id) return unavailable('offer')
    const resolved = resolveCloudOffer(verifiedOffer, market, true, interval)

    if (!('quote' in resolved)) return unavailable('offer')
    const currency = resolved.quote.billingCountry === 'BR' ? 'BRL' : 'USD'

    if (resolved.quote.currency.toUpperCase() !== currency) return unavailable('offer')
    if (!(await offerAvailable(settings.now?.() ?? new Date(), resolved.quote.units ?? 1)))
      return unavailable('stock')

    return {
      kind: 'offer',
      offer: {
        revision: String(resolved.quote.version),
        currency,
        amountMinor: resolved.quote.amountMinor,
        ...(resolved.quote.units && resolved.quote.units > 1
          ? { units: resolved.quote.units }
          : {}),
        ...(interval === 'year' ? { interval } : {}),
        region: STOCK_OFFER.region.toUpperCase(),
        vcpus: STOCK_OFFER.vcpus,
        memoryGiB: STOCK_OFFER.memoryGb,
      },
    } as const
  }

  return (await resolveCustomerOffer(viewer, settings, interval, selection)).response
}

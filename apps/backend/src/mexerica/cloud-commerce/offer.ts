import { sameQuote } from '../cloud-stock/commerce'
import type { StockQuote } from '../cloud-stock/commerce'

type Price = Pick<StockQuote, 'currency' | 'priceId' | 'amountMinor'>
type Prices = {
  local: Price & { country: string }
  international: Price & { countries: readonly string[] }
  localMinorPerInternationalUnit: number
}

export type RegionalOffer = Pick<StockQuote, 'offerId' | 'planId' | 'version'> & {
  /** Configured by the server; the browser cannot change the number of units. */
  units?: number
  audience?: Exclude<StockQuote['audience'], undefined>
  people?: number
  maxPeople?: number
  simulated?: boolean
  /** The existing local/international fields below are the monthly prices. */
  yearly?: Prices & Pick<StockQuote, 'planId'>
} & Prices

export type BillingMarket = {
  billingCountry: string | null
  lockedCurrency: string | null
}

type OfferResult =
  | { status: 'unavailable' | 'currency_mismatch' }
  | { status: 'review' | 'confirmed'; quote: StockQuote }

const positiveInteger = (n: number) => Number.isSafeInteger(n) && n > 0

const validPrice = (price: Price) =>
  /^[a-z]{3}$/.test(price.currency) &&
  price.priceId.trim() !== '' &&
  positiveInteger(price.amountMinor)

function validPrices({ local, international, localMinorPerInternationalUnit }: Prices) {
  return (
    /^[A-Z]{2}$/.test(local.country) &&
    !international.countries.includes(local.country) &&
    validPrice(local) &&
    validPrice(international) &&
    local.currency !== international.currency &&
    local.priceId !== international.priceId &&
    positiveInteger(localMinorPerInternationalUnit) &&
    BigInt(local.amountMinor) * 100n <
      BigInt(international.amountMinor) * BigInt(localMinorPerInternationalUnit)
  )
}

function validOffer(offer: RegionalOffer, interval: StockQuote['interval']) {
  const prices = interval === 'month' ? offer : offer.yearly
  const planId = interval === 'month' ? offer.planId : offer.yearly?.planId
  const yearlyPlanIsDistinct =
    interval === 'month' ||
    (!!planId?.trim() &&
      planId.trim() !== offer.planId.trim() &&
      !!offer.yearly &&
      ![offer.local.priceId, offer.international.priceId].includes(offer.yearly.local.priceId) &&
      ![offer.local.priceId, offer.international.priceId].includes(
        offer.yearly.international.priceId,
      ))

  return (
    offer.offerId.trim() !== '' &&
    !!planId?.trim() &&
    yearlyPlanIsDistinct &&
    positiveInteger(offer.version) &&
    (offer.units === undefined ||
      (Number.isSafeInteger(offer.units) && offer.units >= 1 && offer.units <= 20)) &&
    ((offer.audience === undefined && offer.people === undefined) ||
      (offer.audience === 'personal' && offer.people === 1) ||
      (offer.audience === 'business' &&
        Number.isSafeInteger(offer.people) &&
        offer.people! > 0 &&
        Number.isSafeInteger(offer.maxPeople) &&
        offer.maxPeople! >= offer.people!)) &&
    !!prices &&
    validPrices(prices)
  )
}

export function resolveCloudOffer(
  offer: RegionalOffer,
  market: BillingMarket,
  available: boolean,
  reviewed?: StockQuote,
): OfferResult
export function resolveCloudOffer(
  offer: RegionalOffer,
  market: BillingMarket,
  available: boolean,
  interval: StockQuote['interval'],
  reviewed?: StockQuote,
): OfferResult
export function resolveCloudOffer(
  offer: RegionalOffer,
  market: BillingMarket,
  available: boolean,
  intervalOrReviewed?: StockQuote['interval'] | StockQuote,
  maybeReviewed?: StockQuote,
): OfferResult {
  const interval = typeof intervalOrReviewed === 'string' ? intervalOrReviewed : 'month'
  const intervalWasSelected = typeof intervalOrReviewed === 'string'
  const reviewed = typeof intervalOrReviewed === 'string' ? maybeReviewed : intervalOrReviewed
  const billingCountry = market.billingCountry?.trim().toUpperCase()

  if (
    !available ||
    !billingCountry ||
    !/^[A-Z]{2}$/.test(billingCountry) ||
    !validOffer(offer, interval)
  )
    return { status: 'unavailable' }

  const prices = interval === 'month' ? offer : offer.yearly!
  const { local, international } = prices

  const isLocal = billingCountry === local.country

  if (!isLocal && !international.countries.includes(billingCountry))
    return { status: 'unavailable' }

  const { currency, amountMinor, priceId } = isLocal ? local : international

  if (market.lockedCurrency !== null && market.lockedCurrency.toLowerCase() !== currency)
    return { status: 'currency_mismatch' }

  const quote: StockQuote = {
    offerId: offer.offerId,
    version: offer.version,
    billingCountry,
    currency,
    amountMinor,
    interval,
    planId: interval === 'month' ? offer.planId : offer.yearly!.planId,
    priceId,
    ...(offer.units === undefined && !intervalWasSelected ? {} : { units: offer.units ?? 1 }),
    ...(offer.audience === undefined ? {} : { audience: offer.audience }),
    ...(offer.people === undefined ? {} : { people: offer.people }),
  }

  return { status: reviewed && sameQuote(reviewed, quote) ? 'confirmed' : 'review', quote }
}

import { isDeepStrictEqual } from 'node:util'

import type { StockQuote } from '../cloud-stock/commerce'

type Price = Pick<StockQuote, 'currency' | 'priceId' | 'amountMinor'>

export type RegionalOffer = Pick<StockQuote, 'offerId' | 'planId' | 'version'> & {
  local: Price & { country: string }
  international: Price & { countries: readonly string[] }
  localMinorPerInternationalUnit: number
}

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

function validOffer(offer: RegionalOffer) {
  const { local, international, localMinorPerInternationalUnit } = offer

  return (
    offer.offerId.trim() !== '' &&
    offer.planId.trim() !== '' &&
    positiveInteger(offer.version) &&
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

export function resolveCloudOffer(
  offer: RegionalOffer,
  market: BillingMarket,
  available: boolean,
  reviewed?: StockQuote,
): OfferResult {
  const billingCountry = market.billingCountry?.trim().toUpperCase()

  if (!available || !billingCountry || !/^[A-Z]{2}$/.test(billingCountry) || !validOffer(offer))
    return { status: 'unavailable' }

  const isLocal = billingCountry === offer.local.country

  if (!isLocal && !offer.international.countries.includes(billingCountry))
    return { status: 'unavailable' }

  const { currency, amountMinor, priceId } = isLocal ? offer.local : offer.international

  if (market.lockedCurrency !== null && market.lockedCurrency.toLowerCase() !== currency)
    return { status: 'currency_mismatch' }

  const quote: StockQuote = {
    offerId: offer.offerId,
    version: offer.version,
    billingCountry,
    currency,
    amountMinor,
    interval: 'month',
    planId: offer.planId,
    priceId,
  }

  return { status: isDeepStrictEqual(reviewed, quote) ? 'confirmed' : 'review', quote }
}

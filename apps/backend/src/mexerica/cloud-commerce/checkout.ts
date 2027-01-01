import { purchaseIdOf, sameQuote } from '../cloud-stock/commerce'
import { resolveCloudOffer } from './offer'

import type { StockQuote } from '../cloud-stock/commerce'
import type { StockOrder } from '../cloud-stock/store'
import type { BillingMarket, RegionalOffer } from './offer'

export type CheckoutPreview = {
  orderId: string
  teamId: string
  generation: number
  expiryEnforced: boolean
  market: BillingMarket
  quote: StockQuote
}

export function canStartCheckout(order: StockOrder, at: Date, allowLinked = false) {
  return (
    (order.status === 'reserved' || (allowLinked && order.status === 'linked')) &&
    order._id.trim() !== '' &&
    order.teamId.trim() !== '' &&
    order.expiresAt !== undefined &&
    order.createdAt <= at &&
    at < order.expiresAt
  )
}

function attachIntent(
  order: StockOrder,
  offer: RegionalOffer,
  preview: CheckoutPreview,
  idempotencyKey: string,
  returnUrl?: string,
  resume?: { attemptKey: string; payBefore: Date },
) {
  if (
    order._id !== preview.orderId ||
    order.teamId !== preview.teamId ||
    order.generation !== preview.generation ||
    !preview.expiryEnforced
  )
    return null

  const result = resolveCloudOffer(offer, preview.market, true, order.quote.interval, order.quote)

  if (result.status !== 'confirmed' || !sameQuote(result.quote, preview.quote)) return null

  return {
    idempotencyKey,
    ...(returnUrl ? { returnUrl } : {}),
    /** Its page stops taking payment at `payBefore`: after it the computer may be gone. */
    ...(resume ? { resume } : {}),
    attach: {
      customerId: order.teamId,
      planId: result.quote.planId,
      currency: result.quote.currency,
      redirectMode: 'always' as const,
      checkoutSessionParams: {
        clientReferenceId: purchaseIdOf(order),
        subscriptionData: { metadata: { orderId: purchaseIdOf(order) } },
      },
    },
  }
}

export function prepareCloudCheckout(
  order: StockOrder,
  offer: RegionalOffer,
  preview: CheckoutPreview,
  now: Date,
  returnUrl?: string,
) {
  if (!canStartCheckout(order, now)) return null

  return attachIntent(order, offer, preview, `cloud:attach:${purchaseIdOf(order)}`, returnUrl)
}

export function prepareCloudResumeCheckout(
  order: StockOrder,
  offer: RegionalOffer,
  preview: CheckoutPreview,
  now: Date,
  keepUntil: Date,
  attemptKey: string,
  returnUrl: string,
) {
  if (
    order.status !== 'linked' ||
    !Number.isFinite(keepUntil.getTime()) ||
    now >= keepUntil ||
    order._id.trim() === '' ||
    order.teamId.trim() === ''
  )
    return null

  return attachIntent(
    order,
    offer,
    preview,
    `cloud:resume:${purchaseIdOf(order)}:${keepUntil.getTime()}:${attemptKey}`,
    returnUrl,
    { attemptKey, payBefore: keepUntil },
  )
}

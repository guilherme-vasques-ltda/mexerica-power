import { sameQuote } from '../cloud-stock/commerce'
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

export function prepareCloudCheckout(
  order: StockOrder,
  offer: RegionalOffer,
  preview: CheckoutPreview,
  now: Date,
) {
  if (
    !canStartCheckout(order, now) ||
    order._id !== preview.orderId ||
    order.teamId !== preview.teamId ||
    order.generation !== preview.generation ||
    !preview.expiryEnforced
  )
    return null

  const result = resolveCloudOffer(offer, preview.market, true, order.quote.interval, order.quote)

  if (result.status !== 'confirmed' || !sameQuote(result.quote, preview.quote)) return null

  return {
    idempotencyKey: `cloud:attach:${order._id}`,
    attach: {
      customerId: order.teamId,
      planId: result.quote.planId,
      currency: result.quote.currency,
      redirectMode: 'always' as const,
      checkoutSessionParams: {
        clientReferenceId: order._id,
        subscriptionData: { metadata: { orderId: order._id } },
      },
    },
  }
}

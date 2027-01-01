// A resumed purchase may accept a newer offer. Its quote replaces the old one only together with
// the payment that carries it, so every reading matches the purchase before and after.

import { sameQuote } from '../cloud-stock/commerce'

import type { CheckoutRecord } from '../cloud-checkout/store'
import type { StockQuote } from '../cloud-stock/commerce'
import type { StockOrder } from '../cloud-stock/store'
import type { CloudSubscription, RenewalSnapshot } from './renewal'

/** The quote this payment was made for, when it is the one accepted to resume and a new one. */
export function acceptedQuote(sale: CheckoutRecord, snapshot: RenewalSnapshot | null) {
  const scheduled = sale.scheduledChange?.quote

  if (
    scheduled &&
    snapshot?.stripe &&
    sameQuote(snapshot.stripe.quote, scheduled) &&
    !sameQuote(sale.quote, scheduled)
  )
    return scheduled
  const attempt = sale.resumeAttempt
  const quote = attempt?.quote

  return quote &&
    attempt.status !== 'complete' &&
    snapshot?.stripe &&
    sameQuote(snapshot.stripe.quote, quote) &&
    !sameQuote(sale.quote, quote)
    ? quote
    : null
}

export function requoted(
  { subscription, order }: { subscription: CloudSubscription; order: StockOrder },
  quote: StockQuote,
) {
  return {
    order: { ...order, quote },
    subscription: {
      ...subscription,
      allocation: { ...subscription.allocation, quote },
      ...(subscription.allocations
        ? { allocations: subscription.allocations.map((unit) => ({ ...unit, quote })) }
        : {}),
    },
  }
}

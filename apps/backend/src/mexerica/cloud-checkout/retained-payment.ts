import { notifyOnce } from './operator-notices'
import { cloudCheckouts } from './store'
import { sameQuote } from '../cloud-stock/commerce'

import type { ProviderCheckout, RetainedPaymentPort } from './ports'
import type { CheckoutRecord } from './store'

export type RetainedPaymentResult = 'clear' | 'unapplied' | 'late' | 'unknown'

export function retainedPaymentResult(
  sale: Pick<CheckoutRecord, '_id' | 'session' | 'quote' | 'renewal'>,
  found: ProviderCheckout | 'absent',
  keepUntil: Date,
  now: Date,
): RetainedPaymentResult {
  if (found === 'absent' || !Number.isFinite(keepUntil.getTime())) return 'unknown'
  const session = sale.session

  if (
    !session ||
    found.checkoutId !== session.checkoutId ||
    found.stripeCustomerId !== session.stripeCustomerId ||
    found.openedAt.getTime() !== session.openedAt.getTime() ||
    found.expiresAt.getTime() !== session.expiresAt.getTime() ||
    (found.stripe &&
      (found.stripe.orderId !== sale._id ||
        found.stripe.customerId !== session.stripeCustomerId ||
        !sameQuote(found.stripe.quote, sale.quote)))
  )
    return 'unknown'
  if (found.payment === 'none') return 'clear'
  if (found.payment === 'unknown') return 'unknown'

  const paymentAt =
    found.payment === 'paid' ? found.stripe?.paidAt : (found.cycle?.periodStart ?? found.openedAt)

  if (
    !(paymentAt instanceof Date) ||
    !Number.isFinite(paymentAt.getTime()) ||
    paymentAt > now ||
    (found.payment === 'paid' && found.stripe?.settlement !== 'paid')
  )
    return 'unknown'

  if (paymentAt >= keepUntil) return 'late'
  const applied = sale.renewal?.cycle.invoiceId
  const invoiceId = found.stripe?.invoiceId ?? found.cycle?.invoiceId

  return found.payment === 'paid' && invoiceId && invoiceId === applied ? 'clear' : 'unapplied'
}

export async function markRetainedPaymentReview(
  sale: Pick<CheckoutRecord, '_id'>,
  reason: string,
  ports: RetainedPaymentPort,
  now: Date,
) {
  const saved = await cloudCheckouts().updateOne(
    { _id: sale._id, paymentReview: { $exists: false } },
    { $set: { paymentReview: reason, 'renewal.review': true } },
  )

  if (saved.modifiedCount)
    await notifyOnce(sale._id, 'needs_person', ports, `needs_person:${reason}`, now)
}

export async function watchRetainedPayment(
  sale: Pick<CheckoutRecord, '_id' | 'session' | 'quote' | 'renewal' | 'paymentReview'>,
  ports: RetainedPaymentPort,
  now: Date,
  reason: 'payment_after_keep_until' | 'payment_after_reclaim',
) {
  if (sale.paymentReview || !sale.renewal?.keepUntil) return
  const found = await ports.find(sale._id)

  const result = retainedPaymentResult(sale, found, sale.renewal.keepUntil, now)

  if (result === 'late' || (result === 'unapplied' && reason === 'payment_after_reclaim'))
    await markRetainedPaymentReview(sale, reason, ports, now)
}

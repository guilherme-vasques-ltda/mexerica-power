import { notifyOnce } from './operator-notices'
import { paymentIdOf } from './payment-id'
import { cloudCheckouts } from './store'
import { sameQuote } from '../cloud-stock/commerce'

import type { ProviderCheckout, RetainedPaymentPort } from './ports'
import type { CheckoutRecord } from './store'

export type RetainedPaymentResult = 'clear' | 'unapplied' | 'late' | 'unknown'

/**
 * A person settled this invoice, or returned all of its money. Only while the subscription stays
 * ended: if it runs again, its payments count again.
 */
export const settledByHand = (
  sale: Pick<CheckoutRecord, 'settledInvoices' | 'operatorRefunds'>,
  stripe: NonNullable<ProviderCheckout['stripe']>,
) =>
  !stripe.subscriptionActive &&
  (!!sale.settledInvoices?.includes(stripe.invoiceId) ||
    !!sale.operatorRefunds?.includes(paymentIdOf(stripe.invoiceId)))

export function retainedPaymentResult(
  sale: Pick<
    CheckoutRecord,
    | '_id'
    | 'session'
    | 'quote'
    | 'renewal'
    | 'confirmedAt'
    | 'paymentConfirmedAt'
    | 'resumeAttempt'
    | 'settledInvoices'
    | 'operatorRefunds'
  >,
  found: ProviderCheckout | 'absent',
  keepUntil: Date | null,
  now: Date,
): RetainedPaymentResult {
  if (found === 'absent' || (keepUntil && !Number.isFinite(keepUntil.getTime()))) return 'unknown'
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
        ![sale.quote, sale.resumeAttempt?.quote].some(
          (quote) => quote && sameQuote(found.stripe!.quote, quote),
        )))
  )
    return 'unknown'
  if (found.state === 'open') return 'unknown'
  if (found.stripe && settledByHand(sale, found.stripe)) return 'clear'
  if (found.payment === 'none') {
    const applied = sale.renewal?.cycle

    if (!applied) return sale.confirmedAt || sale.paymentConfirmedAt ? 'unknown' : 'clear'

    return found.cycle &&
      found.cycle.invoiceId !== applied.invoiceId &&
      found.cycle.periodStart >= applied.periodEnd
      ? 'clear'
      : 'unknown'
  }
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

  if (keepUntil && paymentAt >= keepUntil) return 'late'
  const applied = sale.renewal?.cycle.invoiceId
  const invoiceId = found.stripe?.invoiceId ?? found.cycle?.invoiceId

  return found.payment === 'paid' && invoiceId && invoiceId === applied ? 'clear' : 'unapplied'
}

/** Money kept for something this purchase cannot apply by itself. The invoice in force is not it. */
function unmatchedPayment(
  sale: Pick<CheckoutRecord, 'renewal'>,
  found: ProviderCheckout | 'absent',
  result: RetainedPaymentResult,
) {
  if (result !== 'unknown' || found === 'absent' || found.payment !== 'paid') return false
  const invoiceId = found.stripe?.invoiceId ?? found.cycle?.invoiceId

  return (
    found.stripe?.settlement !== 'refunded' &&
    (!invoiceId || invoiceId !== sale.renewal?.cycle.invoiceId)
  )
}

export async function markRetainedPaymentReview(
  sale: Pick<CheckoutRecord, '_id'>,
  reason: string,
  ports: RetainedPaymentPort,
  now: Date,
) {
  const saved = await cloudCheckouts().updateOne(
    { _id: sale._id, paymentReview: { $exists: false } },
    [
      {
        $set: {
          paymentReview: { $literal: reason },
          reviewedBeforePayment: { $eq: ['$renewal.review', true] },
          'renewal.review': true,
        },
      },
    ],
  )
  const current = saved.modifiedCount
    ? reason
    : (await cloudCheckouts().findOne({ _id: sale._id }, { projection: { paymentReview: 1 } }))
        ?.paymentReview

  if (current === reason)
    await notifyOnce(sale._id, 'needs_person', ports, `needs_person:${reason}`, now)
}

export async function watchRetainedPayment(
  sale: Pick<
    CheckoutRecord,
    | '_id'
    | 'session'
    | 'quote'
    | 'renewal'
    | 'paymentReview'
    | 'paymentUnappliedAt'
    | 'reclaiming'
    | 'confirmedAt'
    | 'paymentConfirmedAt'
    | 'resumeAttempt'
    | 'settledInvoices'
    | 'operatorRefunds'
  >,
  ports: RetainedPaymentPort,
  now: Date,
  reason: 'payment_after_keep_until' | 'payment_after_reclaim',
) {
  const keepUntil = sale.renewal?.keepUntil
  const suspended = sale.renewal?.status === 'suspended'

  if (!keepUntil && !suspended) return
  if (sale.paymentReview) {
    if (
      sale.paymentReview === 'payment_after_keep_until' ||
      sale.paymentReview === 'payment_after_reclaim' ||
      sale.paymentReview === 'suspended_payment_unapplied' ||
      sale.paymentReview === 'resume_payment_unapplied'
    )
      await notifyOnce(sale._id, 'needs_person', ports, `needs_person:${sale.paymentReview}`, now)

    return
  }
  const found = await ports.find(sale._id)

  const result = retainedPaymentResult(sale, found, keepUntil ?? null, now)

  if (result === 'late') {
    await markRetainedPaymentReview(sale, reason, ports, now)

    return
  }
  if (result !== 'unapplied' && !unmatchedPayment(sale, found, result)) {
    if (result === 'clear' && sale.paymentUnappliedAt)
      await cloudCheckouts().updateOne(
        { _id: sale._id, paymentUnappliedAt: sale.paymentUnappliedAt },
        { $unset: { paymentUnappliedAt: '' } },
      )

    return
  }

  const early = !!keepUntil && now < keepUntil

  // Until the deadline an accepted payment applies as soon as its plan is granted; a review stops that.
  if (early && result === 'unapplied') return
  if (suspended && (found === 'absent' || found.payment !== 'paid')) return

  const saved = await cloudCheckouts().findOneAndUpdate(
    { _id: sale._id, paymentUnappliedAt: { $exists: false } },
    { $set: { paymentUnappliedAt: now } },
    { returnDocument: 'after', projection: { paymentUnappliedAt: 1 } },
  )
  const startedAt =
    sale.paymentUnappliedAt ??
    saved?.paymentUnappliedAt ??
    (await cloudCheckouts().findOne({ _id: sale._id }, { projection: { paymentUnappliedAt: 1 } }))
      ?.paymentUnappliedAt ??
    now
  const waitMs = ports.unappliedReviewWaitMs ?? 60 * 60_000

  if (
    sale.reclaiming ||
    reason === 'payment_after_reclaim' ||
    now.getTime() - startedAt.getTime() >= waitMs
  )
    await markRetainedPaymentReview(
      sale,
      sale.reclaiming
        ? 'payment_after_reclaim'
        : suspended
          ? 'suspended_payment_unapplied'
          : early
            ? 'resume_payment_unapplied'
            : reason,
      ports,
      now,
    )
}

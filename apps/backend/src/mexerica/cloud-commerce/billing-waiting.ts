// What a stopped purchase waits for, and what the management panel may do about it now.
import { cloudRefundRequests } from '../cloud-checkout/store'
import { ordersInPurchase } from '../cloud-stock/orders'

import type { FailedRefund, SalePorts } from '../cloud-checkout/ports'
import type {
  BillingActionName,
  CheckoutRecord,
  ResolutionCommand,
  ResolutionName,
} from '../cloud-checkout/store'

/** Before the files' deadline the payment can still apply, once what held it is put right. */
const RECHECKABLE = ['suspended_payment_unapplied', 'resume_payment_unapplied']

export const HELD_REVIEWS = ['refund_disputed', 'refund_incomplete']

export type WaitingAction = { action: BillingActionName; how?: string }

const totalOf = (refunds: FailedRefund[]) =>
  refunds.reduce((total, { amountMinor }) => total + amountMinor, 0)

/** Delivered fewer computers than its subscription goes on charging for. */
export const paysForMore = (sale: CheckoutRecord) =>
  sale.phase === 'linked' &&
  !sale.refundedAt &&
  !sale.subscriptionEndedAt &&
  sale.renewal?.status !== 'retained' &&
  !!sale.units &&
  (sale.quote.units ?? 1) > sale.units.length

/** What a purchase waits for and what the panel may do about it; null when it waits for nobody. */
export function waitingFor(sale: CheckoutRecord): {
  reason: string
  actions: WaitingAction[]
  /** Still to return to the customer. */
  amount?: { minor: number; currency: string }
} | null {
  if (sale.paymentReview)
    return {
      reason: sale.paymentReview,
      actions: [
        { action: 'resolve_payment', how: 'settled' },
        ...(RECHECKABLE.includes(sale.paymentReview)
          ? [{ action: 'resolve_payment' as const, how: 'recheck' }]
          : []),
        ...(sale.phase === 'linked' ? [{ action: 'cancel' as const, how: 'now' }] : []),
        { action: 'refund' },
      ],
    }
  if (sale.manualReview)
    return {
      reason: sale.manualReview,
      actions: sale.refundRequestedAt
        ? []
        : [
            { action: 'resolve_handoff', how: 'resume_delivery' },
            { action: 'resolve_handoff', how: 'close_waiting' },
          ],
    }
  if (sale.review && HELD_REVIEWS.includes(sale.review))
    return { reason: sale.review, actions: [{ action: 'retry_refund' }] }
  if (sale.review === 'refund_failed' || sale.failedRefunds?.length)
    return {
      reason: 'refund_failed',
      actions: [
        ...(['linked', 'closed'].includes(sale.phase) && !sale.refundRequestedAt
          ? [{ action: 'refund' as const }]
          : []),
        { action: 'resolve_refund' },
      ],
      ...(sale.failedRefunds?.length
        ? {
            amount: {
              minor: totalOf(sale.failedRefunds),
              currency: sale.failedRefunds[0]!.currency,
            },
          }
        : {}),
    }
  if (paysForMore(sale))
    return {
      reason: 'paying_for_undelivered',
      actions: [{ action: 'change_plan' }, { action: 'cancel' }, { action: 'refund' }],
    }

  return null
}

const accepts = (sale: CheckoutRecord, action: ResolutionName, how?: string) =>
  !!waitingFor(sale)?.actions.some((item) => item.action === action && item.how === how)

/** What the person is about to settle, shown before the passkey and covered by it. */
export type ResolutionDetails = {
  payment?: { amountMinor: number; currency: string; paidAt: string | null }
  /** Closing what waits changes no charge: the subscription goes on for `paidUnits`. */
  computers?: { paidUnits: number; keptUnits: number; subscriptionContinues: boolean }
  /** The next pass asks the provider to return the money. */
  sendsRefund?: boolean
}

/** The command this purchase accepts now, or why it accepts none. */
export async function planResolution(
  sale: CheckoutRecord,
  action: ResolutionName,
  how: string | undefined,
  ports: Pick<SalePorts, 'find'>,
): Promise<{ command: ResolutionCommand; details: ResolutionDetails } | { code: string }> {
  if (sale.billingActionId) return { code: 'busy' }
  if (!accepts(sale, action, how)) return { code: 'changed' }
  if (action === 'resolve_handoff' && how === 'close_waiting') {
    const units = await ordersInPurchase(sale._id)

    return {
      command: { action, how },
      details: {
        computers: {
          paidUnits: sale.quote.units ?? 1,
          keptUnits: units.filter((unit) => unit.status === 'linked').length,
          subscriptionContinues: !sale.subscriptionEndedAt,
        },
      },
    }
  }
  const failed = sale.failedRefunds ?? []
  const closes = sale.review === 'refund_failed'

  if (action === 'resolve_refund' && !closes)
    return {
      command: { action, refunds: failed, closes },
      details: {
        payment: {
          amountMinor: totalOf(failed),
          currency: failed[0]!.currency,
          paidAt: null,
        },
      },
    }
  const found = await ports.find(sale._id).catch(() => null)
  const stripe = found && found !== 'absent' ? found.stripe : null

  if (!stripe || stripe.orderId !== sale._id) return { code: 'provider_unavailable' }
  if (stripe.settlement === 'disputed') return { code: 'payment_disputed' }
  const running = stripe.settlement === 'paid' && stripe.subscriptionActive

  if (action === 'resolve_handoff')
    return running
      ? { command: { action, how: 'resume_delivery' }, details: {} }
      : { code: 'payment_changed' }
  if (action === 'retry_refund') {
    const request = await cloudRefundRequests().findOne({ _id: sale._id })

    return request?.hold
      ? {
          command: { action, hold: request.hold },
          details: { sendsRefund: stripe.settlement === 'paid' },
        }
      : { code: 'changed' }
  }
  const details = {
    payment: {
      amountMinor: stripe.amountPaidMinor,
      currency: stripe.quote.currency,
      paidAt: stripe.paidAt?.toISOString() ?? null,
    },
  }

  if (action === 'resolve_refund')
    return stripe.subscriptionActive
      ? { code: 'subscription_active' }
      : { command: { action, refunds: failed, closes }, details }
  const payment = { review: sale.paymentReview!, invoiceId: stripe.invoiceId }

  if (how === 'recheck')
    return running ? { command: { action, how, ...payment }, details } : { code: 'payment_changed' }
  // Settled by hand while it still runs, the subscription would go on charging.
  if (stripe.subscriptionActive) return { code: 'subscription_active' }

  return { command: { action, how: 'settled', ...payment }, details }
}

import { notifyOnce } from './operator-notices'
import { cloudCheckouts } from './store'

import type { FailedRefund, SalePayment, SalePorts } from './ports'
import type { CheckoutRecord } from './store'

/** A bank may send the money back days after the refund was taken as done. */
export async function noteFailedRefunds(orderId: string, ports: SalePorts, now: Date) {
  for (const refund of (await ports.failedRefunds?.(orderId)) ?? []) {
    const noted = await cloudCheckouts().updateOne(
      { _id: orderId, 'failedRefunds.id': { $ne: refund.id }, settledRefunds: { $ne: refund.id } },
      { $push: { failedRefunds: refund } },
    )

    if (noted.modifiedCount)
      await notifyOnce(
        orderId,
        'needs_person',
        ports,
        `needs_person:refund_failed:${refund.id}`,
        now,
      )
  }
}

/** A new refund of the payment answers for what the bank sent back of it, oldest first. */
export function answeredBy(
  refund: { paymentId: string; amountMinor: number },
  failed: FailedRefund[] = [],
) {
  let { amountMinor } = refund
  const settled: string[] = []
  const left: FailedRefund[] = []

  for (const one of failed) {
    const covered = one.paymentId === refund.paymentId ? Math.min(amountMinor, one.amountMinor) : 0

    amountMinor -= covered
    if (covered === one.amountMinor) settled.push(one.id)
    else left.push({ ...one, amountMinor: one.amountMinor - covered })
  }

  return { left, settled }
}

/** What is already back with the customer, whoever sent it. */
export const returnedMinor = (
  sale: Pick<CheckoutRecord, 'returnedByHand'>,
  payment: Pick<SalePayment, 'id' | 'refundedMinor'>,
) => (payment.refundedMinor ?? 0) + (sale.returnedByHand?.[payment.id] ?? 0)

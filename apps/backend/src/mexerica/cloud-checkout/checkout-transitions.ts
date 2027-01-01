import { withTransaction } from '@/lib/db'

import { releaseReservation } from '../cloud-stock/orders'

import { cloudCheckouts } from './store'

import type { CheckoutRecord } from './store'

export const linkedCheckout = (orderId: string, closedAt: Date) =>
  cloudCheckouts().updateOne(
    { _id: orderId },
    {
      $set: { phase: 'linked', closedAt },
      $unset: { review: '', sendingUntil: '', sessionUnconfirmedAt: '' },
    },
  )

/** Both or neither, and only from the phase the proof was about. */
export async function releaseCheckout(orderId: string, phase: CheckoutRecord['phase'], now: Date) {
  await withTransaction(async (session) => {
    const closed = await cloudCheckouts().updateOne(
      { _id: orderId, phase },
      { $set: { phase: 'released', closedAt: now }, $unset: { review: '', sendingUntil: '' } },
      { session },
    )

    if (closed.matchedCount && !(await releaseReservation(orderId, session)))
      await session.abortTransaction()
  })
}

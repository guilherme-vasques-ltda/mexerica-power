// Why a purchase waits, and when that reason is one only a person can solve.

import { withTransaction } from '@/lib/db'

import { appendCloudHistory } from '../cloud-history/store'
import { notifyOnce } from './operator-notices'
import { cloudCheckouts } from './store'
import { REFUND_AFTER_PAYMENT_MS, SESSION_UNCONFIRMED_DELAY_MS } from './timing'

import type { SalePorts } from './ports'
import type { CheckoutRecord } from './store'

const NEEDS_PERSON = new Set([
  'provider_mismatch',
  'paid_after_release',
  'partial_delivery',
  'plan_not_granted',
  'forbidden',
])

export async function flag(
  record: CheckoutRecord,
  review: string,
  ports: SalePorts,
  now: Date,
  saidPaid = false,
  paymentFailed?: { invoiceId: string; customerId?: string },
) {
  const sessionUnconfirmedAt = record.sessionUnconfirmedAt ?? now
  const paymentUnconfirmedAt = record.paymentUnconfirmedAt ?? now
  let result = { matchedCount: 0 }

  await withTransaction(async (session) => {
    result = await cloudCheckouts().updateOne(
      {
        _id: record._id,
        phase: record.phase,
        refundRequestedAt: { $exists: false },
        refundedAt: { $exists: false },
        manualReview: { $exists: false },
      },
      {
        $set: {
          review,
          ...(review === 'session_unconfirmed' ? { sessionUnconfirmedAt } : {}),
          ...(saidPaid ? { paymentUnconfirmedAt } : {}),
        },
      },
      { session },
    )
    if (paymentFailed)
      await appendCloudHistory(
        {
          purchase: record._id,
          team: record.teamId,
          ...(paymentFailed.customerId ? { customerId: paymentFailed.customerId } : {}),
          kind: 'payment_failed',
          time: now,
          actor: 'provider',
          idempotencyKey: `payment_failed:${paymentFailed.invoiceId}`,
        },
        session,
      )
  })

  if (
    result.matchedCount &&
    (NEEDS_PERSON.has(review) ||
      (review === 'session_unconfirmed' &&
        now.getTime() - sessionUnconfirmedAt.getTime() > SESSION_UNCONFIRMED_DELAY_MS) ||
      (saidPaid && now.getTime() - paymentUnconfirmedAt.getTime() >= REFUND_AFTER_PAYMENT_MS))
  )
    await notifyOnce(record._id, 'needs_person', ports, `needs_person:${review}`, now)

  return result
}

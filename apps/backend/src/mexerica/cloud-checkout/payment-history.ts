import { withTransaction } from '@/lib/db'

import { appendCloudHistory, paymentQuoteOf } from '../cloud-history/store'

import { cloudCheckouts } from './store'

import type { CheckoutRecord } from './store'
import type { ProviderCheckout } from './ports'

export async function recordPaidPayment(
  record: CheckoutRecord,
  customerId: string,
  stripe: NonNullable<ProviderCheckout['stripe']>,
  paidAt: Date,
) {
  await withTransaction(async (session) => {
    const updated = await cloudCheckouts().updateOne(
      { _id: record._id, paymentConfirmedAt: { $exists: false } },
      { $set: { paymentConfirmedAt: paidAt }, $unset: { paymentUnconfirmedAt: '' } },
      { session },
    )

    if (!updated.matchedCount) return
    await appendCloudHistory(
      {
        purchase: record._id,
        team: record.teamId,
        customerId,
        kind: 'paid',
        time: paidAt,
        actor: 'provider',
        idempotencyKey: `paid:${stripe.invoiceId}`,
        paymentQuote: paymentQuoteOf(stripe.quote),
      },
      session,
    )
  })
}

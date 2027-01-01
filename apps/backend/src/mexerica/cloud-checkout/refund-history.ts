import { appendCloudHistory } from '../cloud-history/store'

import type { CheckoutRecord, CloudRefundRequest } from './store'
import type { ClientSession } from 'mongodb'

export const recordRefundRequested = (
  sale: Pick<CheckoutRecord, '_id' | 'teamId'>,
  time: Date,
  session: ClientSession,
) =>
  appendCloudHistory(
    {
      purchase: sale._id,
      team: sale.teamId,
      kind: 'refund_requested',
      time,
      actor: 'system',
      idempotencyKey: `refund_requested:${time.toISOString()}`,
    },
    session,
  )

export const recordRefunded = (
  sale: Pick<CheckoutRecord, '_id' | 'teamId'>,
  request: CloudRefundRequest,
  time: Date,
  session: ClientSession,
) =>
  appendCloudHistory(
    {
      purchase: sale._id,
      team: sale.teamId,
      kind: 'refunded',
      time,
      actor: 'provider',
      idempotencyKey: `refunded:${request.invoiceId ?? request.paidAt.toISOString()}`,
    },
    session,
  )

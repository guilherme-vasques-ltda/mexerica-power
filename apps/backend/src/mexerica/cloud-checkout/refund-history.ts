import { appendCloudHistory } from '../cloud-history/store'

import type { CheckoutRecord, CloudRefundRequest } from './store'
import type { ClientSession } from 'mongodb'

export const recordRefundRequested = (
  sale: Pick<CheckoutRecord, '_id' | 'teamId'>,
  customerId: string | undefined,
  time: Date,
  session: ClientSession,
) =>
  appendCloudHistory(
    {
      purchase: sale._id,
      team: sale.teamId,
      ...(customerId ? { customerId } : {}),
      kind: 'refund_requested',
      time,
      actor: 'system',
      idempotencyKey: `refund_requested:${time.toISOString()}`,
    },
    session,
  )

export const recordRefunded = (
  sale: Pick<CheckoutRecord, '_id' | 'teamId'>,
  customerId: string | undefined,
  request: CloudRefundRequest,
  time: Date,
  session: ClientSession,
) =>
  appendCloudHistory(
    {
      purchase: sale._id,
      team: sale.teamId,
      ...(customerId ? { customerId } : {}),
      kind: 'refunded',
      time,
      actor: 'provider',
      idempotencyKey: `refunded:${request.invoiceId ?? request.paidAt.toISOString()}`,
    },
    session,
  )

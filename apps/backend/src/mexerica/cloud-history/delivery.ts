import { appendCloudHistory } from './store'

import type { StockOrder } from '../cloud-stock/store'
import type { ClientSession } from 'mongodb'

export const recordDeliveredComputer = (
  order: Pick<StockOrder, '_id' | 'teamId' | 'purchaseId'>,
  deviceId: string,
  time: Date,
  session: ClientSession,
) =>
  appendCloudHistory(
    {
      purchase: order.purchaseId ?? order._id,
      team: order.teamId,
      kind: 'delivered',
      time,
      actor: 'system',
      idempotencyKey: `delivered:${deviceId}`,
    },
    session,
  )

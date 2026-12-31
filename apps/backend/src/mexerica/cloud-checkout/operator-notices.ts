import { eligibleMachines } from '../cloud-stock/machines'
import { STOCK_LOW_STOCK_AT, stockMachines } from '../cloud-stock/store'

import { cloudCheckouts } from './store'

import type { OperatorNoticeKind, SalePorts } from './ports'
import type { CheckoutRecord } from './store'

export async function notifyOnce(
  orderId: string,
  kind: OperatorNoticeKind,
  ports: SalePorts,
): Promise<void> {
  const claimed = await cloudCheckouts().updateOne(
    { _id: orderId, operatorNotices: { $ne: kind } },
    { $addToSet: { operatorNotices: kind } },
  )

  if (claimed.modifiedCount) await ports.notifyOperator(kind, orderId)
}

export async function notifyStockLevel(record: CheckoutRecord, ports: SalePorts, now: Date) {
  const available = await stockMachines().countDocuments(eligibleMachines(now))

  if (available === 0) await notifyOnce(record._id, 'out_of_stock', ports)
  else if (available <= STOCK_LOW_STOCK_AT) await notifyOnce(record._id, 'low_stock', ports)
}

import { withTransaction } from '@/lib/db'

import { closeStockTunnel } from '../cloud-binding/sessions'
import { cloudBillingActions } from '../cloud-checkout/store'
import { stockOrders } from '../cloud-stock/store'

import type { CloudBillingAction } from '../cloud-checkout/store'

/**
 * Refuses new use first, then closes what is open. It throws while a computer is not confirmed
 * closed, so the action stays pending and is tried again.
 */
export async function suspendComputers(action: CloudBillingAction, now: Date) {
  const purchase = { $or: [{ purchaseId: action.purchaseId }, { _id: action.purchaseId }] }
  let suspended = false

  await withTransaction(async (session) => {
    // Written to, so a run that lost its turn never suspends again after the action ended.
    const held = await cloudBillingActions().updateOne(
      { _id: action._id, status: 'pending' },
      { $set: { suspendingAt: now } },
      { session },
    )

    suspended = held.matchedCount === 1
    if (suspended)
      await stockOrders().updateMany(
        { ...purchase, status: { $ne: 'closed' } },
        { $set: { 'access.operatorSuspendedAt': now } },
        { session },
      )
  })
  if (!suspended) return
  const linked = await stockOrders()
    .find({ ...purchase, status: 'linked', deviceId: { $exists: true } })
    .toArray()

  await Promise.all(
    linked.map(({ userId, deviceId }) => closeStockTunnel(userId, deviceId!, 'suspend')),
  )
}

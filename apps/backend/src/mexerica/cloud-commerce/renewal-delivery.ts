import { randomUUID } from 'node:crypto'

import { cloudCheckouts } from '../cloud-checkout/store'
import { healthyMachine } from '../cloud-stock/machines'
import { purchaseIdOf } from '../cloud-stock/orders'
import { stockMachines, stockOrders } from '../cloud-stock/store'

import { readLinkedSubscription, stillNeeded } from './renewal-state'

import type { CloudSubscription, RenewalAction } from './renewal'
import type { StockOrder } from '../cloud-stock/store'

export type RenewalCommand = {
  id: string
  kind: RenewalAction
  revision: number
  orderId: string
  teamId: string
  machineId: string
  generation: number
  deviceId: string
}

async function ready(
  kind: RenewalAction,
  subscription: CloudSubscription,
  order: StockOrder | null,
  now: Date,
) {
  if (!stillNeeded(kind, subscription)) return false
  if (kind === 'notify_due') return now < subscription.graceUntil
  if (kind === 'notify_ending') return now < subscription.cycle.periodEnd
  if (kind !== 'resume') return true
  if (now >= subscription.cycle.periodEnd) return false
  if (!order) return false
  const { _id, machineId, generation } = order

  return Boolean(
    await stockMachines().findOne({
      ...healthyMachine(now),
      _id: machineId,
      orderId: _id,
      generation,
    }),
  )
}

export async function deliverRenewalAction(
  orderId: string,
  apply: (command: RenewalCommand) => Promise<void>,
  now: Date,
  leaseMs: number,
) {
  const until = new Date(now.getTime() + leaseMs)

  if (!Number.isSafeInteger(leaseMs) || leaseMs <= 0 || !Number.isFinite(until.getTime()))
    throw new RangeError('Invalid lease')
  const id = randomUUID()
  const sale = await cloudCheckouts().findOneAndUpdate(
    {
      _id: orderId,
      phase: 'linked',
      'renewal.checkedAt': { $lte: now },
      'renewal.pending.0': { $exists: true },
      $or: [
        { 'renewal.delivery': { $exists: false } },
        { 'renewal.delivery.until': { $lte: now } },
      ],
    },
    { $set: { 'renewal.delivery': { id, until } } },
    { returnDocument: 'after' },
  )
  const action = sale?.renewal?.pending[0]

  if (!sale || !action) return false
  const unitOrderId = action.orderId ?? sale._id
  const order = await stockOrders().findOne({ _id: unitOrderId, status: 'linked' })
  const linked = await readLinkedSubscription(sale, 0)
  const claim = { _id: sale._id, 'renewal.delivery.id': id, 'renewal.pending.0.id': action.id }

  if (
    !order ||
    purchaseIdOf(order) !== sale._id ||
    !linked ||
    !(await ready(action.kind, linked.subscription, order, now))
  ) {
    await cloudCheckouts().updateOne(claim, { $unset: { 'renewal.delivery': '' } })

    return false
  }

  await apply({
    ...action,
    orderId: order._id,
    teamId: order.teamId,
    machineId: order.machineId,
    generation: order.generation,
    deviceId: order.deviceId!,
  })
  const result = await cloudCheckouts().updateOne(claim, {
    $pull: { 'renewal.pending': { id: action.id } },
    $unset: { 'renewal.delivery': '' },
  })

  return result.modifiedCount === 1
}

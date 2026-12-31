import { randomUUID } from 'node:crypto'

import type { Filter } from 'mongodb'

import { cloudCheckouts } from '../cloud-checkout/store'
import { healthyMachine } from '../cloud-stock/machines'
import { purchaseIdOf } from '../cloud-stock/orders'
import { stockMachines, stockOrders } from '../cloud-stock/store'

import { readLinkedSubscription, stillNeeded } from './renewal-state'

import type { CheckoutRecord, RenewalRecord } from '../cloud-checkout/store'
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
  order: StockOrder,
  now: Date,
) {
  if (!stillNeeded(kind, subscription)) return false
  if (order.relocation) return false
  if (kind === 'notify_due') return now < subscription.graceUntil
  if (kind === 'notify_ending') return now < subscription.cycle.periodEnd
  if (kind !== 'resume') return true
  if (now >= subscription.cycle.periodEnd) return false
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
  const leaseFilter: Filter<CheckoutRecord> = {
    _id: orderId,
    phase: 'linked',
    'renewal.checkedAt': { $lte: now },
    'renewal.pending.0': { $exists: true },
    $or: [{ 'renewal.delivery': { $exists: false } }, { 'renewal.delivery.until': { $lte: now } }],
  }
  const before = await cloudCheckouts().findOne(leaseFilter)

  if (!before?.renewal) return false
  const linkedBefore = await readLinkedSubscription(before, 0)

  if (!linkedBefore) return false
  const seen = new Set<string>()
  let selected: RenewalRecord['pending'][number] | undefined

  for (const action of before.renewal.pending) {
    const unitOrderId = action.orderId ?? before._id

    if (seen.has(unitOrderId)) continue
    seen.add(unitOrderId)
    const order = await stockOrders().findOne({ _id: unitOrderId, status: 'linked' })

    if (
      order &&
      purchaseIdOf(order) === before._id &&
      (await ready(action.kind, linkedBefore.subscription, order, now))
    ) {
      selected = action
      break
    }
  }

  if (!selected) return false
  const action = selected
  const id = randomUUID()
  const sale = await cloudCheckouts().findOneAndUpdate(
    {
      ...leaseFilter,
      'renewal.pending': {
        $elemMatch: {
          id: action.id,
          kind: action.kind,
          revision: action.revision,
        },
      },
    },
    { $set: { 'renewal.delivery': { id, until, actionId: action.id } } },
    { returnDocument: 'after' },
  )

  if (!sale?.renewal) return false
  const unitOrderId = action.orderId ?? sale._id
  const order = await stockOrders().findOne({ _id: unitOrderId, status: 'linked' })
  const linked = await readLinkedSubscription(sale, 0)
  const claim = {
    _id: sale._id,
    'renewal.delivery.id': id,
    'renewal.delivery.actionId': action.id,
    'renewal.pending': { $elemMatch: { id: action.id } },
  }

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

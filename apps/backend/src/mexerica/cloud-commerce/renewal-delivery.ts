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
  const { _id, machineId, generation } = order
  const identity = { _id: machineId, orderId: _id, generation }

  if (kind === 'resume') {
    if (now >= subscription.cycle.periodEnd) return false

    return Boolean(
      await stockMachines().findOne(
        { ...healthyMachine(now), ...identity },
        { projection: { _id: 1 } },
      ),
    )
  }
  if (kind === 'suspend' || kind === 'retain')
    return Boolean(await stockMachines().findOne(identity, { projection: { _id: 1 } }))

  return true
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
    phase: { $in: ['linked', 'open'] },
    reclaiming: { $exists: false },
    'renewal.checkedAt': { $lte: now },
    'renewal.pending.0': { $exists: true },
    $or: [{ 'renewal.delivery': { $exists: false } }, { 'renewal.delivery.until': { $lte: now } }],
  }
  const before = await cloudCheckouts().findOne(leaseFilter)

  if (!before?.renewal) return false
  const linkedBefore = await readLinkedSubscription(before, 0)

  if (!linkedBefore) return false
  const seen = new Set<string>()
  const firstPending: { action: RenewalRecord['pending'][number]; orderId: string }[] = []

  for (const action of before.renewal.pending) {
    const unitOrderId = action.orderId ?? before._id

    if (seen.has(unitOrderId)) continue
    seen.add(unitOrderId)
    firstPending.push({ action, orderId: unitOrderId })
  }
  const unitOrderIds = before.units?.length
    ? [...before.units].sort((left, right) => left.unit - right.unit).map(({ orderId }) => orderId)
    : [before._id]
  const cursor = before.renewal.delivery?.actionId
  const cursorOrderId = cursor
    ? unitOrderIds
        .filter((unitOrderId) => cursor.startsWith(`${unitOrderId}:`))
        .sort((left, right) => right.length - left.length)[0]
    : undefined
  let start = 0

  if (cursorOrderId) {
    const cursorIndex = firstPending.findIndex(({ orderId }) => orderId === cursorOrderId)

    if (cursorIndex >= 0) start = (cursorIndex + 1) % firstPending.length
    else {
      const cursorUnit = unitOrderIds.indexOf(cursorOrderId)
      const next = firstPending.findIndex(
        ({ orderId }) => unitOrderIds.indexOf(orderId) > cursorUnit,
      )

      if (next >= 0) start = next
    }
  }

  let selected: RenewalRecord['pending'][number] | undefined

  for (let offset = 0; offset < firstPending.length; offset++) {
    const { action, orderId: unitOrderId } = firstPending[(start + offset) % firstPending.length]!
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
    await cloudCheckouts().updateOne(claim, { $set: { 'renewal.delivery.until': now } })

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
    $set: { 'renewal.delivery.until': now },
  })

  return result.modifiedCount === 1
}

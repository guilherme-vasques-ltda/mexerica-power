import { createHash } from 'node:crypto'

import { ObjectId } from 'mongodb'

import { db } from '@/lib/db'

import { cloudCheckouts } from '../cloud-checkout/store'
import { ordersInPurchase, purchaseIdOf, unitOf } from '../cloud-stock/orders'
import { stockMachines, stockOrders } from '../cloud-stock/store'

import { cloudAllocation, startCloudSubscription } from './renewal'

import type { CheckoutRecord, RenewalRecord } from '../cloud-checkout/store'
import type { StockOrder } from '../cloud-stock/store'
import type { CloudSubscription, RenewalAction } from './renewal'
import type { ClientSession } from 'mongodb'

function bindingOf(subscription: CloudSubscription) {
  const { _id, userId, teamId, deviceId, machineId, generation } = subscription.allocation
  const allocations = subscription.allocations ?? [subscription.allocation]
  const primary = [
    _id,
    userId,
    teamId,
    deviceId,
    machineId,
    generation,
    subscription.stripeCustomerId,
    subscription.cycle.subscriptionId,
  ]

  return createHash('sha256')
    .update(
      JSON.stringify(
        allocations.length === 1
          ? primary
          : [
              primary,
              allocations.map((allocation) => [
                allocation._id,
                allocation.machineId,
                allocation.generation,
                allocation.deviceId,
              ]),
            ],
      ),
    )
    .digest('hex')
}

export async function readLinkedSubscription(
  sale: CheckoutRecord,
  graceMs: number,
  session?: ClientSession,
) {
  if (sale.phase !== 'linked' || !ObjectId.isValid(sale.teamId)) return null
  const order = await stockOrders().findOne({ _id: sale._id, status: 'linked' }, { session })

  if (!order?.userId) return null
  const units = await ordersInPurchase(sale._id, session)

  if (
    !units.length ||
    units.some((unit) => unit.status !== 'linked') ||
    (units.length === 1 && units[0]!.relocation)
  )
    return null
  const initial = startCloudSubscription(order, sale, graceMs)
  const saved = sale.renewal
  const allocations = units
    .map(cloudAllocation)
    .filter((allocation): allocation is NonNullable<typeof allocation> => allocation !== null)

  if (!initial || allocations.length !== units.length) return null
  initial.allocations = allocations
  if (saved && saved.binding !== bindingOf(initial)) return null
  const team = await db()
    .collection('teams')
    .findOne(
      { _id: new ObjectId(sale.teamId), deletedAt: { $exists: false } },
      { session, projection: { _id: 1 } },
    )

  if (!team) return null
  if (units.length === 1) {
    const allocation = allocations[0]!

    if (
      !(await stockMachines().findOne(
        {
          _id: allocation.machineId,
          orderId: allocation._id,
          generation: allocation.generation,
        },
        { session, projection: { _id: 1 } },
      ))
    )
      return null
  }
  if (saved) {
    initial.cycle = saved.cycle
    initial.status = saved.status
    initial.graceUntil = saved.graceUntil
    initial.review = saved.review
  }

  return { order, subscription: initial }
}

/**
 * Moves the sale and its saved renewal to the order's new install, inside the caller's
 * transaction. Payment state and pending actions stay; an action being delivered for the old
 * install is delivered again for the new one.
 */
export async function rebindRenewal(
  before: StockOrder,
  order: StockOrder,
  session: ClientSession,
): Promise<void> {
  const purchaseId = purchaseIdOf(order)
  const sale = await cloudCheckouts().findOne({ _id: purchaseId }, { session })

  if (!sale) return
  const units = await ordersInPurchase(purchaseId, session)
  const checkoutUnits = units.map((unit) => ({
    orderId: unit._id,
    unit: unitOf(unit),
    machineId: unit.machineId,
    generation: unit.generation,
  }))

  if (sale.phase !== 'linked') {
    const primary =
      order._id === sale._id ? { machineId: order.machineId, generation: order.generation } : {}

    await cloudCheckouts().updateOne(
      { _id: purchaseId },
      { $set: { units: checkoutUnits, ...primary } },
      { session },
    )

    return
  }
  const originalUnits = units.map((unit) => (unit._id === before._id ? before : unit))
  const originalPrimary = originalUnits.find((unit) => unit._id === sale._id) ?? before
  const original = startCloudSubscription(originalPrimary, sale, 0)

  const originalAllocations = originalUnits
    .map(cloudAllocation)
    .filter((allocation): allocation is NonNullable<typeof allocation> => allocation !== null)

  if (!original || originalAllocations.length !== originalUnits.length)
    throw new Error('The sale does not match its previous allocation')
  original.allocations = originalAllocations
  if (sale.renewal && sale.renewal.binding !== bindingOf(original))
    throw new Error('The sale does not match its previous allocation')
  const currentPrimary = units.find((unit) => unit._id === sale._id)
  const movedSale = {
    ...sale,
    ...(currentPrimary
      ? { machineId: currentPrimary.machineId, generation: currentPrimary.generation }
      : {}),
  }
  const moved = currentPrimary ? startCloudSubscription(currentPrimary, movedSale, 0) : null

  if (!moved) throw new Error('The renewal does not match its order')
  const movedAllocations = units
    .map(cloudAllocation)
    .filter((allocation): allocation is NonNullable<typeof allocation> => allocation !== null)

  if (movedAllocations.length !== units.length)
    throw new Error('The renewal does not match its order')
  moved.allocations = movedAllocations
  const { renewal } = sale
  let rebound = {}

  if (renewal) {
    rebound = {
      'renewal.binding': bindingOf(moved),
      'renewal.revision': renewal.revision + 1,
    }
  }
  await cloudCheckouts().updateOne(
    { _id: purchaseId },
    {
      $set: {
        machineId: movedSale.machineId,
        generation: movedSale.generation,
        units: checkoutUnits,
        ...rebound,
      },
      $unset: { 'renewal.delivery': '' },
    },
    { session },
  )
}

export function stillNeeded(kind: RenewalAction, state: CloudSubscription) {
  switch (kind) {
    case 'notify_due':
      return state.status === 'grace'
    case 'suspend':
      return state.status === 'suspended'
    case 'resume':
      return !state.review && (state.status === 'active' || state.status === 'ending')
    case 'notify_ending':
      return state.status === 'ending'
    case 'retain':
      return state.status === 'retained'
    case 'review':
      return state.review
  }
}

export function renewalRecord(
  previous: RenewalRecord | undefined,
  state: CloudSubscription,
  actions: RenewalAction[],
  now: Date,
): RenewalRecord {
  const revision = (previous?.revision ?? 0) + 1
  const pending = previous?.pending.filter(({ kind }) => stillNeeded(kind, state)) ?? []
  const allocations = state.allocations ?? [state.allocation]

  for (const kind of actions) {
    const targets = ['suspend', 'resume', 'retain'].includes(kind)
      ? allocations
      : [state.allocation]

    for (const allocation of targets) {
      const id = `${allocation._id}:${String(revision)}:${kind}`

      pending.push({
        id,
        kind,
        revision,
        ...(allocation._id === state.allocation._id ? {} : { orderId: allocation._id }),
      })
    }
  }

  return {
    binding: bindingOf(state),
    cycle: state.cycle,
    status: state.status,
    graceUntil: state.graceUntil,
    review: state.review,
    checkedAt: now,
    revision,
    pending,
    // The next delivery starts after the last one tried, so a new pass keeps every unit's turn.
    ...(previous?.delivery ? { delivery: previous.delivery } : {}),
  }
}

import { createHash } from 'node:crypto'
import { isDeepStrictEqual } from 'node:util'

import { ObjectId } from 'mongodb'

import { db } from '@/lib/db'

import { cloudCheckouts } from '../cloud-checkout/store'
import { ordersInPurchase, purchaseIdOf, unitOf } from '../cloud-stock/orders'
import { stockMachines, stockOrders } from '../cloud-stock/store'

import { cloudAllocation, startCloudSubscription } from './renewal'

import type { CheckoutRecord } from '../cloud-checkout/store'
import type { StockOrder } from '../cloud-stock/store'
import type { CloudSubscription, RenewalAction } from './renewal'
import type { ClientSession } from 'mongodb'

export function bindingOf(subscription: CloudSubscription) {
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
  if (!['linked', 'open'].includes(sale.phase) || sale.reclaiming || !ObjectId.isValid(sale.teamId))
    return null
  const units = await ordersInPurchase(sale._id, session)
  const activeUnits = units.filter((unit) => unit.status !== 'closed')
  const linkedUnits = activeUnits.filter((unit) => unit.status === 'linked')

  if (
    !linkedUnits.length ||
    (sale.phase === 'linked' && linkedUnits.length !== activeUnits.length) ||
    (sale.phase === 'open' && linkedUnits.length === activeUnits.length) ||
    (activeUnits.length === 1 && activeUnits[0]!.relocation)
  )
    return null
  const saved = sale.renewal
  const allocations = linkedUnits
    .map(cloudAllocation)
    .filter((allocation): allocation is NonNullable<typeof allocation> => allocation !== null)
  const primary = saved?.allocation ?? allocations[0]
  const order = primary && linkedUnits.find((unit) => unit._id === primary._id)

  if (!order?.userId || !primary || allocations.length !== linkedUnits.length) return null
  const subscriptionSale = {
    ...sale,
    _id: order._id,
    machineId: order.machineId,
    generation: order.generation,
    phase: 'linked',
  }
  const initial = startCloudSubscription(order, subscriptionSale, graceMs)

  if (!initial) return null
  initial.allocations = allocations
  if (saved) {
    if (saved.allocation && saved.allocations) {
      const historical = units
        .map((unit) =>
          unit.status === 'closed' && unit.deviceId
            ? cloudAllocation({ ...unit, status: 'linked' })
            : cloudAllocation(unit),
        )
        .filter((allocation): allocation is NonNullable<typeof allocation> => allocation !== null)
      const previous = {
        ...initial,
        allocation: saved.allocation,
        allocations: saved.allocations,
        cycle: saved.cycle,
        status: saved.status,
        graceUntil: saved.graceUntil,
        keepUntil: saved.keepUntil,
        review: saved.review,
      }

      if (
        saved.binding !== bindingOf(previous) ||
        !saved.allocations.every((allocation) =>
          historical.some((current) => isDeepStrictEqual(current, allocation)),
        )
      )
        return null
      const activeSaved = allocations.filter((allocation) =>
        saved.allocations!.some((stored) => isDeepStrictEqual(stored, allocation)),
      )

      if (!activeSaved.length) return null
      initial.allocation =
        activeSaved.find(({ _id }) => _id === saved.allocation!._id) ?? activeSaved[0]!
      initial.allocations = activeSaved
    } else if (saved.binding !== bindingOf(initial)) return null
  }
  const team = await db()
    .collection('teams')
    .findOne(
      { _id: new ObjectId(sale.teamId), deletedAt: { $exists: false } },
      { session, projection: { _id: 1 } },
    )

  if (!team) return null
  if (linkedUnits.length === 1) {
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
    initial.keepUntil = saved.keepUntil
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

  if (sale.phase !== 'linked' && !sale.renewal) {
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
  const primaryId = sale.renewal?.allocation._id ?? sale._id
  const originalPrimary = originalUnits.find((unit) => unit._id === primaryId) ?? before
  const originalSale = {
    ...sale,
    _id: originalPrimary._id,
    machineId: originalPrimary.machineId,
    generation: originalPrimary.generation,
    phase: 'linked',
  }
  const original = startCloudSubscription(originalPrimary, originalSale, 0)

  const originalAllocations = originalUnits
    .map(cloudAllocation)
    .filter((allocation): allocation is NonNullable<typeof allocation> => allocation !== null)
  const previousAllocations = sale.renewal?.allocations ?? originalAllocations

  if (
    !original ||
    originalAllocations.length !==
      originalUnits.filter((unit) => unit.status === 'linked').length ||
    !previousAllocations.every((allocation) =>
      originalAllocations.some((current) => isDeepStrictEqual(current, allocation)),
    )
  )
    throw new Error('The sale does not match its previous allocation')
  original.allocations = previousAllocations
  if (sale.renewal && sale.renewal.binding !== bindingOf(original))
    throw new Error('The sale does not match its previous allocation')
  const currentPrimary = units.find((unit) => unit._id === primaryId)
  const moved = currentPrimary
    ? startCloudSubscription(
        currentPrimary,
        {
          ...sale,
          _id: currentPrimary._id,
          machineId: currentPrimary.machineId,
          generation: currentPrimary.generation,
          phase: 'linked',
        },
        0,
      )
    : null

  if (!moved) throw new Error('The renewal does not match its order')
  const movedAllocations = units
    .map(cloudAllocation)
    .filter((allocation): allocation is NonNullable<typeof allocation> => allocation !== null)

  if (movedAllocations.length !== units.filter((unit) => unit.status === 'linked').length)
    throw new Error('The renewal does not match its order')
  moved.allocations = movedAllocations
  const { renewal } = sale
  let rebound = {}

  if (renewal) {
    rebound = {
      'renewal.binding': bindingOf(moved),
      'renewal.revision': renewal.revision + 1,
      'renewal.allocation': moved.allocation,
      'renewal.allocations': movedAllocations,
    }
  }
  const checkoutPrimary = units.find((unit) => unit._id === sale._id)

  await cloudCheckouts().updateOne(
    { _id: purchaseId },
    {
      $set: {
        ...(checkoutPrimary
          ? { machineId: checkoutPrimary.machineId, generation: checkoutPrimary.generation }
          : {}),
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

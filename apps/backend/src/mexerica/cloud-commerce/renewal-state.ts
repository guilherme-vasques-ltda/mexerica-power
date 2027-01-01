import { createHash } from 'node:crypto'

import { ObjectId } from 'mongodb'

import { db } from '@/lib/db'

import { cloudCheckouts } from '../cloud-checkout/store'
import { stockMachines, stockOrders } from '../cloud-stock/store'

import { startCloudSubscription } from './renewal'

import type { CheckoutRecord, RenewalRecord } from '../cloud-checkout/store'
import type { StockOrder } from '../cloud-stock/store'
import type { CloudSubscription, RenewalAction } from './renewal'
import type { ClientSession } from 'mongodb'

function bindingOf(subscription: CloudSubscription) {
  const { _id, userId, teamId, deviceId, machineId, generation } = subscription.allocation

  return createHash('sha256')
    .update(
      JSON.stringify([
        _id,
        userId,
        teamId,
        deviceId,
        machineId,
        generation,
        subscription.stripeCustomerId,
        subscription.cycle.subscriptionId,
      ]),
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

  if (!order?.userId || order.relocation) return null
  const initial = startCloudSubscription(order, sale, graceMs)
  const saved = sale.renewal

  if (!initial || (saved && saved.binding !== bindingOf(initial))) return null
  const team = await db()
    .collection('teams')
    .findOne(
      { _id: new ObjectId(sale.teamId), deletedAt: { $exists: false } },
      { session, projection: { _id: 1 } },
    )

  if (!team) return null
  const machine = await stockMachines().findOne(
    { _id: sale.machineId, orderId: sale._id, generation: sale.generation },
    { session, projection: { _id: 1 } },
  )

  if (!machine) return null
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
  const sale = await cloudCheckouts().findOne({ _id: order._id }, { session })

  if (!sale) return
  const original = startCloudSubscription(before, sale, 0)

  if (!original || (sale.renewal && sale.renewal.binding !== bindingOf(original)))
    throw new Error('The sale does not match its previous allocation')
  const moved = { ...sale, machineId: order.machineId, generation: order.generation }
  const { renewal } = sale
  let rebound = {}

  if (renewal) {
    const subscription = startCloudSubscription(order, moved, 0)

    if (!subscription) throw new Error('The renewal does not match its order')
    rebound = {
      'renewal.binding': bindingOf(subscription),
      'renewal.revision': renewal.revision + 1,
    }
  }
  await cloudCheckouts().updateOne(
    { _id: order._id },
    {
      $set: { machineId: order.machineId, generation: order.generation, ...rebound },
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

  for (const kind of actions) {
    const id = `${state.allocation._id}:${String(revision)}:${kind}`

    pending.push({ id, kind, revision })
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
  }
}

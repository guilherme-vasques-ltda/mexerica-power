// A retained computer stays held until its old install is ended and a new one is checked.
import { withTransaction } from '@/lib/db'
import { AppError } from '@/lib/errors'

import { endPreviousInstall } from '../cloud-binding/reinstall'
import { cloudCheckouts } from '../cloud-checkout/store'
import { appendCloudHistory, ensureCloudHistoryIndexes } from '../cloud-history/store'
import {
  markRetainedPaymentReview,
  retainedPaymentResult,
} from '../cloud-checkout/retained-payment'
import { bindingOf } from '../cloud-commerce/renewal-state'
import { orderErased, releaseErasedMachine } from './reclaim-erased'
import { fullyDelivered, reclaimableSale } from './reclaim-list'
import { renewGeneration } from './machines'
import { admit } from './operator'
import { ordersInPurchase, purchaseIdOf } from './orders'
import { ensureStockIndexes, stockMachines, stockOrders } from './store'

import type { CloudSubscription } from '../cloud-commerce/renewal'
import type { RetainedPaymentPort } from '../cloud-checkout/ports'
import type { Operator } from './operator'
import type { SessionDeps } from '../cloud-binding/sessions'

const denied = (code: string, status: 403 | 404 | 409 = 409) =>
  new AppError(status, code, 'This computer cannot be reclaimed')

export async function reclaimStockMachine(
  operator: Operator,
  machineId: string,
  reference: string,
  now: Date,
  sessions?: SessionDeps,
  paymentPort?: RetainedPaymentPort,
) {
  await admit(operator, 'stock.machine.reclaim', now)
  await ensureStockIndexes()
  const initial = await stockMachines().findOne({ _id: machineId })

  if (!initial) throw denied('unknown_machine', 404)
  if (initial.providerRef !== reference) throw denied('reference_mismatch')
  if (!initial.orderId && initial.reentryRequired)
    return { machineId, generation: initial.generation, alreadyReclaimed: true }
  if (initial.orderId && (await orderErased(initial.orderId))) {
    const generation = await releaseErasedMachine(machineId, initial.orderId, now)

    if (generation === null) throw denied('machine_changed')

    return { machineId, generation, alreadyReclaimed: false }
  }
  if (initial.orderId) {
    const previousOrder = await stockOrders().findOne({
      _id: initial.orderId,
      machineId,
      status: 'linked',
    })
    const previousSale = previousOrder
      ? await cloudCheckouts().findOne({ _id: purchaseIdOf(previousOrder) })
      : null

    if (!previousOrder || !previousSale || !reclaimableSale(previousSale, now))
      throw denied('not_reclaimable')
    if (!paymentPort) throw denied('provider_unavailable')
    let providerCheckout

    try {
      providerCheckout = await paymentPort.find(previousSale._id)
    } catch {
      throw denied('provider_unavailable')
    }
    const paymentResult = retainedPaymentResult(
      previousSale,
      providerCheckout,
      previousSale.renewal!.keepUntil!,
      now,
    )

    if (paymentResult === 'unknown') throw denied('provider_unavailable')
    if (paymentResult === 'unapplied') throw denied('payment_not_applied')
    if (paymentResult === 'late') {
      await markRetainedPaymentReview(previousSale, 'payment_after_keep_until', paymentPort, now)
      throw denied('payment_requires_review')
    }
  }
  let orderId: string | undefined
  let alreadyReclaimed = false

  await withTransaction(async (session) => {
    const machine = await stockMachines().findOne({ _id: machineId }, { session })

    if (!machine || machine.providerRef !== reference) throw denied('machine_changed')
    if (!machine.orderId) {
      if (machine.reentryRequired) {
        alreadyReclaimed = true

        return
      }
      throw denied('order_not_reclaimable')
    }
    const order = await stockOrders().findOne(
      { _id: machine.orderId, machineId, status: 'linked' },
      { session },
    )
    const sale = order
      ? await cloudCheckouts().findOne({ _id: purchaseIdOf(order) }, { session })
      : null

    if (
      !order ||
      !sale ||
      !machine.orderId ||
      order.machineId !== machineId ||
      machine.generation !== order.generation + (order.reclaimingAt ? 1 : 0)
    )
      throw denied('order_not_reclaimable')
    if (order.reclaimingAt) {
      if (sale.reclaiming?.orderId !== order._id) throw denied('reclaim_incomplete')
      orderId = order._id

      return
    }
    if (
      !reclaimableSale(sale, now) ||
      sale.reclaiming ||
      order.relocation ||
      !order.access?.suspendedAt ||
      !(await fullyDelivered(order, session))
    )
      throw denied('not_reclaimable')
    const generation = await renewGeneration(machineId, order.generation, now, session)

    if (generation === null) throw denied('machine_changed')
    const markedOrder = await stockOrders().updateOne(
      { _id: order._id, status: 'linked', generation: order.generation },
      { $set: { reclaimingAt: now } },
      { session },
    )
    const markedSale = await cloudCheckouts().updateOne(
      {
        _id: sale._id,
        phase: { $in: ['open', 'linked'] },
        confirmedAt: { $lte: now },
        reclaiming: { $exists: false },
        review: { $exists: false },
        manualReview: { $exists: false },
        refundRequestedAt: { $exists: false },
        refundedAt: { $exists: false },
        'renewal.status': 'retained',
        'renewal.keepUntil': { $lt: now },
        'renewal.review': { $ne: true },
      },
      { $set: { reclaiming: { orderId: order._id, at: now } } },
      { session },
    )

    if (!markedOrder.matchedCount || !markedSale.matchedCount) throw denied('machine_changed')
    orderId = order._id
  })

  if (alreadyReclaimed) return { machineId, generation: initial.generation, alreadyReclaimed: true }
  if (!orderId) throw denied('machine_changed')
  await endPreviousInstall(machineId, sessions)
  await ensureCloudHistoryIndexes()
  let generation = initial.generation

  await withTransaction(async (session) => {
    const machine = await stockMachines().findOne({ _id: machineId }, { session })
    const order = await stockOrders().findOne(
      { _id: orderId, machineId, status: 'linked', reclaimingAt: { $exists: true } },
      { session },
    )

    if (!machine || !order) {
      if (machine && !machine.orderId && machine.reentryRequired) {
        alreadyReclaimed = true
        generation = machine.generation

        return
      }
      throw denied('reclaim_incomplete')
    }
    if (machine.generation !== order.generation + 1 || machine.orderId !== order._id)
      throw denied('machine_changed')
    const sale = await cloudCheckouts().findOne(
      { _id: purchaseIdOf(order), 'reclaiming.orderId': order._id },
      { session },
    )

    if (!sale) throw denied('reclaim_incomplete')
    const units = await ordersInPurchase(purchaseIdOf(order), session)
    const remaining = units.filter((unit) => unit._id !== order._id && unit.status === 'linked')

    if (units.some((unit) => unit.status === 'reserved')) throw denied('purchase_changed')
    const renewal = sale.renewal
    let nextRenewal = renewal

    if (renewal) {
      const withoutDelivery = structuredClone(renewal)

      delete withoutDelivery.delivery
      const pending = renewal.pending.filter((action) => (action.orderId ?? sale._id) !== order._id)

      if (remaining.length) {
        const allocations = remaining.map((unit) => ({
          _id: unit._id,
          teamId: unit.teamId,
          userId: unit.userId,
          machineId: unit.machineId,
          generation: unit.generation,
          quote: unit.quote,
          deviceId: unit.deviceId!,
        }))
        const allocation =
          allocations.find((item) => item._id === renewal.allocation._id) ?? allocations[0]!
        const subscription: CloudSubscription = {
          allocation,
          allocations,
          stripeCustomerId: sale.session?.stripeCustomerId ?? '',
          cycle: renewal.cycle,
          graceUntil: renewal.graceUntil,
          status: renewal.status,
          review: renewal.review,
          ...(renewal.keepUntil ? { keepUntil: renewal.keepUntil } : {}),
        }

        if (!subscription.stripeCustomerId) throw denied('reclaim_incomplete')
        nextRenewal = {
          ...withoutDelivery,
          allocation,
          allocations,
          binding: bindingOf(subscription),
          revision: renewal.revision + 1,
          pending,
        }
      } else {
        nextRenewal = { ...withoutDelivery, revision: renewal.revision + 1, pending: [] }
      }
    }
    const closed = await stockOrders().updateOne(
      { _id: order._id, status: 'linked', reclaimingAt: { $exists: true } },
      { $set: { status: 'closed', closedAt: now }, $unset: { reclaimingAt: '' } },
      { session },
    )
    const released = await stockMachines().updateOne(
      { _id: machineId, orderId: order._id, generation: machine.generation },
      {
        $set: {
          verified: false,
          healthy: false,
          reentryRequired: true,
          reentryGeneration: machine.generation,
        },
        $unset: { orderId: '', size: '', lastSignalAt: '', reentryIsolation: '' },
      },
      { session },
    )

    if (!closed.matchedCount || !released.matchedCount) throw denied('machine_changed')
    const update = await cloudCheckouts().updateOne(
      { _id: sale._id, 'reclaiming.orderId': order._id },
      {
        $set: {
          renewal: nextRenewal,
          ...(remaining.length ? {} : { phase: 'closed', reclaimedAt: now }),
        },
        $unset: { reclaiming: '' },
      },
      { session },
    )

    if (!update.matchedCount) throw denied('machine_changed')
    await appendCloudHistory(
      {
        purchase: sale._id,
        team: sale.teamId,
        kind: 'reclaimed',
        time: now,
        actor: 'operator',
        idempotencyKey: `reclaimed:${order._id}`,
      },
      session,
    )
    if (!remaining.length)
      await appendCloudHistory(
        {
          purchase: sale._id,
          team: sale.teamId,
          kind: 'ended',
          time: now,
          actor: 'system',
          idempotencyKey: `ended:${sale.renewal?.keepUntil?.toISOString() ?? now.toISOString()}`,
        },
        session,
      )
    generation = machine.generation
  })

  return { machineId, generation, alreadyReclaimed }
}

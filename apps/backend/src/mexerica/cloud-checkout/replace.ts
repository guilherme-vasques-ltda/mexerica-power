import { withTransaction } from '@/lib/db'

import { eligibleMachines } from '../cloud-stock/machines'
import { ordersInPurchase, unitOf } from '../cloud-stock/orders'
import { stockMachines, stockOrders } from '../cloud-stock/store'
import { MACHINE_REPLACEMENT_DELAY_MS } from './timing'

import { cloudCheckouts } from './store'

import type { CheckoutRecord } from './store'
import type { StockOrder } from '../cloud-stock/store'
import type { Filter } from 'mongodb'

/** A new purchase, or a delivered one with an extra computer on its way. */
const replaceable: Filter<CheckoutRecord> = {
  $or: [{ phase: 'open' }, { phase: 'linked', expansionDeliveryPending: true }],
}

class AbortReplacement extends Error {}

async function replaceUnit(purchaseId: string, orderId: string, now: Date, unavailableAt: Date) {
  let moved: StockOrder | null = null
  const cutoff = new Date(now.getTime() - MACHINE_REPLACEMENT_DELAY_MS)

  try {
    await withTransaction(async (session) => {
      moved = null
      const sale = await cloudCheckouts().findOne(
        {
          _id: purchaseId,
          ...replaceable,
          refundRequestedAt: { $exists: false },
          manualReview: { $exists: false },
        },
        { session },
      )
      const current = await stockOrders().findOne(
        {
          _id: orderId,
          status: 'reserved',
          linkIssue: 'machine_unavailable',
          machineUnavailableAt: { $eq: unavailableAt, $lte: cutoff },
          refundRequested: { $ne: true },
          deliveryPaused: { $ne: true },
        },
        { session },
      )

      if (!sale || !current) return
      const replacement = await stockMachines().findOneAndUpdate(
        eligibleMachines(now),
        { $set: { orderId: current._id } },
        { session, sort: { createdAt: 1 }, returnDocument: 'after' },
      )

      if (!replacement) return
      const blocked = await stockMachines().updateOne(
        {
          _id: current.machineId,
          orderId: current._id,
        },
        { $set: { blocked: true }, $unset: { orderId: '' } },
        { session },
      )

      if (!blocked.matchedCount) throw new AbortReplacement()
      const changed = await stockOrders().updateOne(
        {
          _id: current._id,
          status: 'reserved',
          linkIssue: 'machine_unavailable',
          refundRequested: { $ne: true },
          machineId: current.machineId,
          generation: current.generation,
        },
        {
          $set: { machineId: replacement._id, generation: replacement.generation },
          $unset: { linkIssue: '', machineUnavailableAt: '' },
        },
        { session },
      )

      if (!changed.matchedCount) throw new AbortReplacement()
      const units = await ordersInPurchase(purchaseId, session)
      const update = await cloudCheckouts().updateOne(
        {
          _id: purchaseId,
          ...replaceable,
          refundRequestedAt: { $exists: false },
          manualReview: { $exists: false },
        },
        {
          $set: {
            units: units.map((unit) => ({
              orderId: unit._id,
              unit: unitOf(unit),
              machineId: unit.machineId,
              generation: unit.generation,
            })),
            ...(current._id === purchaseId
              ? { machineId: replacement._id, generation: replacement.generation }
              : {}),
          },
          $unset: { review: '' },
        },
        { session },
      )

      if (!update.matchedCount) throw new AbortReplacement()
      moved = await stockOrders().findOne({ _id: current._id }, { session })
    })
  } catch (error) {
    if (!(error instanceof AbortReplacement)) throw error
  }

  return moved
}

export async function replaceUnavailableUnits(purchaseId: string, now: Date) {
  const units = await ordersInPurchase(purchaseId)
  const moved: StockOrder[] = []
  const cutoff = now.getTime() - MACHINE_REPLACEMENT_DELAY_MS

  for (const unit of units) {
    if (
      unit.status === 'reserved' &&
      unit.linkIssue === 'machine_unavailable' &&
      unit.machineUnavailableAt &&
      unit.machineUnavailableAt.getTime() <= cutoff
    ) {
      const replacement = await replaceUnit(purchaseId, unit._id, now, unit.machineUnavailableAt)

      if (replacement) moved.push(replacement)
    }
  }

  return moved
}

import { withTransaction } from '@/lib/db'

import { eligibleMachines } from '../cloud-stock/machines'
import { ordersInPurchase, unitOf } from '../cloud-stock/orders'
import { stockMachines, stockOrders } from '../cloud-stock/store'

import { cloudCheckouts } from './store'

class AbortReplacement extends Error {}

async function replaceUnit(purchaseId: string, orderId: string, now: Date) {
  let moved = false

  try {
    await withTransaction(async (session) => {
      moved = false
      const sale = await cloudCheckouts().findOne(
        {
          _id: purchaseId,
          phase: 'open',
          refundRequestedAt: { $exists: false },
          review: { $ne: 'partial_delivery' },
        },
        { session },
      )
      const current = await stockOrders().findOne(
        {
          _id: orderId,
          status: 'reserved',
          linkIssue: 'machine_unavailable',
          refundRequested: { $ne: true },
        },
        { session },
      )

      if (!sale || !current) return
      const replacement = await stockMachines().findOneAndUpdate(
        eligibleMachines(now),
        { $set: { orderId: current._id } },
        { session, sort: { createdAt: 1 }, returnDocument: 'after' },
      )

      if (!replacement) {
        const blocked = await stockMachines().updateOne(
          { _id: current.machineId, orderId: current._id },
          { $set: { blocked: true } },
          { session },
        )

        if (!blocked.matchedCount) throw new AbortReplacement()

        return
      }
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
          $unset: { linkIssue: '' },
        },
        { session },
      )

      if (!changed.matchedCount) throw new AbortReplacement()
      const units = await ordersInPurchase(purchaseId, session)
      const update = await cloudCheckouts().updateOne(
        {
          _id: purchaseId,
          phase: 'open',
          refundRequestedAt: { $exists: false },
          review: { $ne: 'partial_delivery' },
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
      moved = true
    })
  } catch (error) {
    if (!(error instanceof AbortReplacement)) throw error
  }

  return moved
}

export async function replaceUnavailableUnits(purchaseId: string, now: Date) {
  const units = await ordersInPurchase(purchaseId)
  let moved = 0

  for (const unit of units) {
    if (unit.status === 'reserved' && unit.linkIssue === 'machine_unavailable')
      moved += Number(await replaceUnit(purchaseId, unit._id, now))
  }

  return moved
}

import { cloudCheckouts } from '../cloud-checkout/store'
import { admit } from './operator'
import { ordersInPurchase, purchaseIdOf } from './orders'
import { listErasedMachines } from './reclaim-erased'
import { stockMachines, stockOrders } from './store'

import type { CheckoutRecord } from '../cloud-checkout/store'
import type { Operator } from './operator'
import type { StockOrder } from './store'

export function reclaimableSale(sale: CheckoutRecord | null, now: Date) {
  const keepUntil = sale?.renewal?.keepUntil

  return Boolean(
    sale &&
    ['open', 'linked'].includes(sale.phase) &&
    Boolean(sale.confirmedAt) &&
    sale.renewal?.status === 'retained' &&
    keepUntil &&
    now > keepUntil &&
    !sale.renewal.review &&
    !sale.review &&
    !sale.manualReview &&
    !sale.paymentReview &&
    !sale.refundRequestedAt &&
    !sale.refundedAt,
  )
}

export async function fullyDelivered(
  order: StockOrder,
  session?: Parameters<typeof ordersInPurchase>[1],
) {
  const units = await ordersInPurchase(purchaseIdOf(order), session)

  return (
    units.length > 0 && units.every((unit) => unit.status === 'linked' || unit.status === 'closed')
  )
}

export async function listReclaimableMachines(operator: Operator, now: Date) {
  await admit(operator, 'stock.reclaimable.read', now)
  const orders = await stockOrders()
    .find({
      status: 'linked',
      relocation: { $exists: false },
      'access.suspendedAt': { $exists: true },
    })
    .sort({ linkedAt: 1 })
    .limit(501)
    .toArray()
  const machines = []

  for (const order of orders.slice(0, 500)) {
    const sale = await cloudCheckouts().findOne({ _id: purchaseIdOf(order) })

    if (
      !reclaimableSale(sale, now) ||
      (sale!.reclaiming && sale!.reclaiming.orderId !== order._id) ||
      (order.reclaimingAt && sale!.reclaiming?.orderId !== order._id) ||
      !(await fullyDelivered(order))
    )
      continue
    const machine = await stockMachines().findOne({
      _id: order.machineId,
      orderId: order._id,
      generation: order.generation + (order.reclaimingAt ? 1 : 0),
    })

    if (!machine) continue
    machines.push({
      id: order._id,
      machineId: machine._id,
      provider: machine.provider,
      providerRef: machine.providerRef,
      region: machine.region,
      generation: machine.generation,
      keepUntil: sale!.renewal!.keepUntil!.toISOString(),
    })
  }

  return {
    machines,
    /** Held by the order of a team that was deleted: no customer and no date are left. */
    erased: await listErasedMachines(),
    truncated: orders.length > 500,
  }
}

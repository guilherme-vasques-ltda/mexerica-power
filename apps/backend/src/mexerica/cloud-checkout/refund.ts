import { withTransaction } from '@/lib/db'

import { eligibleMachines } from '../cloud-stock/machines'
import { ordersInPurchase, releaseReservation } from '../cloud-stock/orders'
import { stockMachines, stockOrders } from '../cloud-stock/store'

import { notifyOnce } from './operator-notices'
import { cloudCheckouts } from './store'

import type { SalePorts } from './ports'

class AbortRefund extends Error {}

type RequestResult = 'requested' | 'partial_delivery' | 'unavailable'

async function recordRefundRequest(orderId: string, now: Date): Promise<RequestResult> {
  let result: RequestResult = 'unavailable'

  try {
    await withTransaction(async (session) => {
      result = 'unavailable'
      const sale = await cloudCheckouts().findOne(
        { _id: orderId, phase: 'open', confirmedAt: { $lte: now } },
        { session },
      )

      if (!sale) return
      if (sale.refundRequestedAt) {
        result = 'requested'

        return
      }
      const units = await ordersInPurchase(orderId, session)

      if (!units.length) return
      if (units.some((unit) => unit.status === 'linked')) {
        if (units.some((unit) => unit.status === 'reserved')) {
          await cloudCheckouts().updateOne(
            { _id: orderId, phase: 'open', refundRequestedAt: { $exists: false } },
            { $set: { review: 'partial_delivery' } },
            { session },
          )
          result = 'partial_delivery'
        }

        return
      }
      if (
        units.some(
          (unit) => unit.status !== 'reserved' || unit.linkIssue !== 'machine_unavailable',
        ) ||
        (await stockMachines().findOne(eligibleMachines(now), { session, projection: { _id: 1 } }))
      )
        return

      for (const unit of units) {
        const held = await stockOrders().updateOne(
          {
            _id: unit._id,
            status: 'reserved',
            linkIssue: 'machine_unavailable',
            refundRequested: { $ne: true },
          },
          { $set: { refundRequested: true } },
          { session },
        )

        if (!held.matchedCount) throw new AbortRefund()
      }
      const requested = await cloudCheckouts().updateOne(
        { _id: orderId, phase: 'open', refundRequestedAt: { $exists: false } },
        { $set: { refundRequestedAt: now, review: 'refund_requested' } },
        { session },
      )

      if (!requested.matchedCount) throw new AbortRefund()
      result = 'requested'
    })
  } catch (error) {
    if (!(error instanceof AbortRefund)) throw error
    const units = await ordersInPurchase(orderId)

    if (
      units.some((unit) => unit.status === 'linked') &&
      units.some((unit) => unit.status === 'reserved')
    )
      return 'partial_delivery'
  }

  return result
}

async function markRefunded(orderId: string, now: Date) {
  let result: 'refunded' | 'partial_delivery' | 'unchanged' = 'unchanged'

  await withTransaction(async (session) => {
    result = 'unchanged'
    const sale = await cloudCheckouts().findOne(
      { _id: orderId, refundRequestedAt: { $exists: true }, refundedAt: { $exists: false } },
      { session },
    )

    if (!sale) return
    if (sale.phase === 'open') {
      const units = await ordersInPurchase(orderId, session)

      if (units.some((unit) => unit.status === 'linked')) {
        await cloudCheckouts().updateOne(
          { _id: orderId, refundedAt: { $exists: false } },
          { $set: { review: 'partial_delivery', refundedAt: now } },
          { session },
        )
        result = 'partial_delivery'

        return
      }
      const closed = await cloudCheckouts().updateOne(
        { _id: orderId, phase: 'open', refundedAt: { $exists: false } },
        { $set: { phase: 'released', closedAt: now, refundedAt: now, review: 'refunded' } },
        { session },
      )

      if (!closed.matchedCount || !(await releaseReservation(orderId, session)))
        throw new AbortRefund()
      result = 'refunded'

      return
    }
    if (sale.phase === 'released') {
      const closed = await cloudCheckouts().updateOne(
        { _id: orderId, phase: 'released', refundedAt: { $exists: false } },
        { $set: { refundedAt: now, review: 'refunded' } },
        { session },
      )

      if (closed.matchedCount) result = 'refunded'
    }
  })

  return result
}

export async function requestAndProcessRefund(
  orderId: string,
  ports: SalePorts,
  now: Date,
  requestedAlready = false,
) {
  const requested = requestedAlready ? 'requested' : await recordRefundRequest(orderId, now)

  if (requested === 'unavailable') return requested
  if (requested === 'partial_delivery') {
    await notifyOnce(orderId, 'needs_person', ports)

    return requested
  }
  await notifyOnce(orderId, 'refund_requested', ports)
  const outcome = await ports.refund(orderId, `cloud:refund:${orderId}`)

  if (outcome !== 'refunded') return 'requested'
  const confirmed = await markRefunded(orderId, now)

  const resolved = confirmed as 'refunded' | 'partial_delivery' | 'unchanged'

  if (resolved === 'partial_delivery') await notifyOnce(orderId, 'needs_person', ports)
  if (resolved === 'refunded') await notifyOnce(orderId, 'refunded', ports)

  return resolved
}

export async function requestLatePaymentRefund(orderId: string, ports: SalePorts, now: Date) {
  await cloudCheckouts().updateOne(
    {
      _id: orderId,
      phase: 'released',
      refundedAt: { $exists: false },
      refundRequestedAt: { $exists: false },
    },
    { $set: { refundRequestedAt: now, review: 'paid_after_release' } },
  )

  return requestAndProcessRefund(orderId, ports, now, true)
}

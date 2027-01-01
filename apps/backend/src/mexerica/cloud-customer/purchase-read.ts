import { runtimePresenceStore } from '@/lib/agent/devices/local-runtime/presence'

import { cloudCheckouts } from '../cloud-checkout/store'
import { healthyMachine } from '../cloud-stock/machines'
import { ordersInPurchase, purchaseIdOf, teamOrder } from '../cloud-stock/orders'
import { stockMachines } from '../cloud-stock/store'

import type { CheckoutRecord } from '../cloud-checkout/store'

export type DeviceConnected = (userId: string, deviceId: string) => Promise<boolean>

const connectedNow: DeviceConnected = async (userId, deviceId) =>
  (await runtimePresenceStore().get(userId, deviceId)) !== null

type PurchaseStep = 'waiting_payment' | 'confirming' | 'preparing' | 'ready' | 'needs_support'

function hasSupportIssue(sale: CheckoutRecord) {
  return Boolean(
    sale.manualReview ||
    sale.paymentReview ||
    sale.reclaiming ||
    (sale.review && !['payment_not_confirmed', 'session_unconfirmed'].includes(sale.review)),
  )
}

async function ready(
  orders: {
    _id: string
    userId: string
    machineId: string
    generation: number
    deviceId?: string
  }[],
  now: Date,
  connected: DeviceConnected,
) {
  if (!orders.length || orders.some((order) => !order.deviceId)) return false

  const checks = await Promise.all([
    ...orders.map((order) => connected(order.userId, order.deviceId!)),
    ...orders.map((order) =>
      stockMachines().findOne(
        {
          ...healthyMachine(now),
          _id: order.machineId,
          generation: order.generation,
          orderId: order._id,
        },
        { projection: { _id: 1 } },
      ),
    ),
  ])

  return checks.every(Boolean)
}

/** Whether the page of the current resume attempt still takes payment; an older page never counts. */
export function resumePageOpen({ resumeAttempt, session }: CheckoutRecord, now: Date) {
  return (
    !!resumeAttempt &&
    resumeAttempt.status !== 'complete' &&
    session?.resumeKey === resumeAttempt.attemptKey &&
    session.expiresAt > now
  )
}

export async function customerPurchaseView(args: {
  teamId: string
  userId: string
  isAdministrator: boolean
  now: Date
  connected?: DeviceConnected
}) {
  const order = await teamOrder(args.teamId)

  if (!order) return null
  const purchaseId = purchaseIdOf(order)
  const sale = await cloudCheckouts().findOne({ _id: purchaseId, teamId: args.teamId })

  if (!sale || sale.phase === 'released' || sale.phase === 'closed') return null
  let step: PurchaseStep
  const resumeInProgress = resumePageOpen(sale, args.now)

  if (
    !resumeInProgress &&
    !hasSupportIssue(sale) &&
    sale.renewal?.status !== undefined &&
    sale.renewal.status !== 'active'
  )
    return null

  if (hasSupportIssue(sale)) step = 'needs_support'
  else if (resumeInProgress) step = 'waiting_payment'
  else if (!sale.confirmedAt)
    step =
      sale.phase === 'sent' ||
      sale.review === 'payment_not_confirmed' ||
      sale.review === 'session_unconfirmed'
        ? 'confirming'
        : 'waiting_payment'
  else {
    const units = await ordersInPurchase(purchaseId)
    const linked = units.length > 0 && units.every((unit) => unit.status === 'linked')

    step =
      linked && (await ready(units, args.now, args.connected ?? connectedNow))
        ? 'ready'
        : 'preparing'
  }

  const canReopenPayment =
    step !== 'needs_support' &&
    args.isAdministrator &&
    (resumeInProgress ? sale.resumeAttempt?.userId : order.userId) === args.userId &&
    (!sale.confirmedAt || resumeInProgress) &&
    sale.session?.url &&
    sale.session.expiresAt > args.now &&
    (['sent', 'open'].includes(sale.phase) || (resumeInProgress && sale.phase === 'linked'))

  return {
    step,
    ...(canReopenPayment ? { paymentUrl: sale.session!.url } : {}),
  }
}

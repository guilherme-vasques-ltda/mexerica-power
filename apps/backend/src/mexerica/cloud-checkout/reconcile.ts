// Bringing one order to what the providers confirm. Safe to run any number of times, in any
// order: it links a paid and granted order, frees one that can no longer be paid, and otherwise
// leaves the computer held with the reason.

import { isDeepStrictEqual } from 'node:util'

import { confirmedPaymentAt, createCommerceReader } from '../cloud-commerce/reading'
import { covers } from '../cloud-stock/commerce'
import { linkPaidPurchase, ordersInPurchase, releaseReservation } from '../cloud-stock/orders'
import { withTransaction } from '@/lib/db'
import { AppError } from '@/lib/errors'

import { notifyOnce, notifyStockLevel } from './operator-notices'
import { processRefundRequest, requestAndProcessRefund, requestLatePaymentRefund } from './refund'
import { replaceUnavailableUnits } from './replace'
import { sendCheckout } from './send'
import { cloudCheckouts, cloudRefundRequests } from './store'
import { MACHINE_REPLACEMENT_DELAY_MS, REFUND_AFTER_PAYMENT_MS } from './timing'

import type { ReadCommerce } from '../cloud-stock/commerce'
import type { ProviderCheckout, SalePorts } from './ports'
import type { CheckoutRecord } from './store'

const NEEDS_PERSON = new Set([
  'session_unconfirmed',
  'provider_mismatch',
  'paid_after_release',
  'partial_delivery',
  'plan_not_granted',
  'forbidden',
])

async function flag(orderId: string, review: string, ports: SalePorts) {
  const result = await cloudCheckouts().updateOne(
    { _id: orderId, phase: { $ne: 'linked' } },
    { $set: { review } },
  )

  if (NEEDS_PERSON.has(review)) await notifyOnce(orderId, 'needs_person', ports)

  return result
}

const linked = (orderId: string, closedAt: Date) =>
  cloudCheckouts().updateOne(
    { _id: orderId },
    { $set: { phase: 'linked', closedAt }, $unset: { review: '', sendingUntil: '' } },
  )

/** Both or neither, and only from the phase the proof was about. */
async function release(orderId: string, phase: CheckoutRecord['phase'], now: Date) {
  await withTransaction(async (session) => {
    const closed = await cloudCheckouts().updateOne(
      { _id: orderId, phase },
      { $set: { phase: 'released', closedAt: now }, $unset: { review: '', sendingUntil: '' } },
      { session },
    )

    if (closed.matchedCount && !(await releaseReservation(orderId, session)))
      await session.abortTransaction()
  })
}

/** Keeps the first session and cycle confirmed; a different one later is never adopted. */
async function pin(record: CheckoutRecord, found: ProviderCheckout) {
  const { checkoutId, url, stripeCustomerId, openedAt, expiresAt } = found
  const session = record.session ?? { checkoutId, url, stripeCustomerId, openedAt, expiresAt }
  const cycle = record.cycle ?? found.cycle ?? undefined

  if (
    session.checkoutId !== checkoutId ||
    session.stripeCustomerId !== stripeCustomerId ||
    (found.cycle && !isDeepStrictEqual(cycle, found.cycle))
  )
    return null
  await cloudCheckouts().updateOne(
    { _id: record._id, phase: { $in: ['sent', 'open'] } },
    {
      $set: { phase: 'open', session, ...(cycle ? { cycle } : {}) },
      $unset: { review: '', sendingUntil: '' },
    },
  )

  return { session, cycle }
}

async function activate(
  record: CheckoutRecord,
  { session, cycle }: NonNullable<Awaited<ReturnType<typeof pin>>>,
  found: ProviderCheckout,
  ports: SalePorts,
  now: Date,
) {
  let coveredThisPass = false
  let paymentConfirmedThisPass: Date | undefined
  const link = cycle
    ? {
        ...cycle,
        orderId: record._id,
        teamId: record.teamId,
        generation: record.generation,
        stripeCustomerId: session.stripeCustomerId,
        checkoutOpenedAt: session.openedAt,
        checkoutExpiresAt: session.expiresAt,
      }
    : null
  const load = createCommerceReader(async () => {
    if (!link) return null

    return {
      link,
      stripe: found.stripe,
      autumn: found.autumn,
    }
  }, now)
  const read: ReadCommerce = async (order) => {
    const paidAt = link && confirmedPaymentAt(order, link, found.stripe, now)

    if (paidAt) {
      paymentConfirmedThisPass = paidAt
      await cloudCheckouts().updateOne(
        { _id: record._id, paymentConfirmedAt: { $exists: false } },
        { $set: { paymentConfirmedAt: paidAt } },
      )
    }
    const reading = await load(order)

    if (covers(reading, order.quote, now)) {
      coveredThisPass = true
      await cloudCheckouts().updateOne(
        { _id: record._id, confirmedAt: { $exists: false } },
        { $set: { confirmedAt: now } },
      )
    }

    return reading
  }

  try {
    let orders = await linkPaidPurchase(record._id, read, now)

    if (orders.length && orders.every((order) => order.status === 'linked'))
      return await linked(record._id, now)
    let waiting = orders.filter(
      (order) => order.status === 'reserved' && order.linkIssue === 'machine_unavailable',
    )
    const confirmedAt = coveredThisPass ? (record.confirmedAt ?? now) : undefined
    const paymentAt = record.paymentConfirmedAt ?? paymentConfirmedThisPass

    if (
      paymentAt &&
      paymentConfirmedThisPass &&
      !coveredThisPass &&
      now.getTime() - paymentAt.getTime() >= REFUND_AFTER_PAYMENT_MS
    )
      return await flag(record._id, 'plan_not_granted', ports)

    if (confirmedAt && waiting.length) {
      const age = now.getTime() - confirmedAt.getTime()

      if (age >= MACHINE_REPLACEMENT_DELAY_MS) {
        const moved = await replaceUnavailableUnits(record._id, now)

        if (moved) {
          await notifyOnce(record._id, 'moved', ports)
          orders = await linkPaidPurchase(record._id, read, now)
          if (orders.length && orders.every((unit) => unit.status === 'linked'))
            return await linked(record._id, now)
          waiting = orders.filter(
            (unit) => unit.status === 'reserved' && unit.linkIssue === 'machine_unavailable',
          )
        }
        if (waiting.length && age >= REFUND_AFTER_PAYMENT_MS) {
          const outcome = await requestAndProcessRefund(record._id, ports, now)

          if (outcome !== 'unavailable') return
        }
      }
      if (waiting.length) return await flag(record._id, 'machine_unavailable', ports)
    }
  } catch (error) {
    if (!(error instanceof AppError)) throw error

    return flag(record._id, error.code, ports)
  }
  if (found.payment !== 'none' || found.state !== 'open')
    return flag(record._id, 'payment_not_confirmed', ports)
}

/** A released order is only watched: money on it needs a person, and takes no other computer. */
async function watchReleased(record: CheckoutRecord, ports: SalePorts, now: Date) {
  if (record.refundedAt) return
  const found = await ports.find(record._id)

  if (found === 'absent') return
  if (found.payment === 'paid' && found.stripe?.settlement === 'paid') {
    const outcome = await requestLatePaymentRefund(record._id, ports, now, found)

    if (outcome !== 'unavailable') return outcome
  }
  if (found.payment !== 'none' || found.autumn?.granted)
    return flag(record._id, 'paid_after_release', ports)
}

async function reconcile(record: CheckoutRecord, ports: SalePorts, now: Date) {
  if (record.refundedAt) return
  if (record.refundRequestedAt) return requestAndProcessRefund(record._id, ports, now, true)
  if (record.manualReview) return
  if (record.phase === 'released') return watchReleased(record, ports, now)
  const orders = await ordersInPurchase(record._id)
  const order = orders[0]

  if (!order) return
  if (orders.every((unit) => unit.status === 'linked')) return linked(record._id, now)
  if (record.phase === 'pending') {
    // Never sent, so no session can exist: the window closing is proof enough.
    if (order.expiresAt && order.expiresAt <= now) await release(record._id, 'pending', now)

    return
  }
  const found = await ports.find(record._id)

  if (found === 'absent') return flag(record._id, 'session_unconfirmed', ports)
  const pinned = await pin(record, found)

  if (!pinned) return flag(record._id, 'provider_mismatch', ports)
  if (found.state === 'expired' && found.payment === 'none' && !found.autumn?.granted)
    return release(record._id, 'open', now)

  return activate(record, pinned, found, ports, now)
}

/**
 * The one entry for a new reservation, an event and a periodic pass. A provider that fails or
 * times out throws here and changes nothing but the time it was last looked at.
 */
export async function advanceCheckout(
  orderId: string,
  ports: SalePorts,
  now = new Date(),
): Promise<CheckoutRecord | null> {
  const read = () => cloudCheckouts().findOne({ _id: orderId })
  const before = await cloudCheckouts().findOneAndUpdate(
    { _id: orderId },
    { $set: { checkedAt: now } },
  )

  if (!before) return before
  if (before.phase === 'linked') {
    await notifyStockLevel(before, ports, now)

    return before
  }
  if (before.phase === 'pending' || before.phase === 'sent') await sendCheckout(orderId, ports, now)
  const record = await read()

  if (record) {
    await reconcile(record, ports, now)
    await notifyStockLevel(record, ports, now)
  }

  return read()
}

/** For a restartable worker: the longest unchecked first, one failure not stopping the rest. */
export async function advancePendingCheckouts(ports: SalePorts, now = new Date(), limit = 100) {
  const records = await cloudCheckouts()
    .find(
      {
        $or: [
          { phase: { $in: ['pending', 'sent', 'open'] } },
          { phase: 'released', refundedAt: { $exists: false } },
        ],
      },
      { projection: { _id: 1 } },
    )
    .sort({ checkedAt: 1 })
    .limit(limit)
    .toArray()
  const pendingRefunds = await cloudRefundRequests()
    .find({}, { projection: { _id: 1 } })
    .sort({ requestedAt: 1 })
    .limit(limit)
    .toArray()
  const checkedOrders = new Set(records.map(({ _id }) => _id))
  const failed: string[] = []

  for (const { _id } of records) {
    await advanceCheckout(_id, ports, now).catch(() => failed.push(_id))
  }
  for (const { _id } of pendingRefunds) {
    if (checkedOrders.has(_id)) continue
    checkedOrders.add(_id)
    await processRefundRequest(_id, ports, now).catch(() => failed.push(_id))
  }

  return { checked: checkedOrders.size, failed }
}

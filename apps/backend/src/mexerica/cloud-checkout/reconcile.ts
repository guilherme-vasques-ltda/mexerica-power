// Bringing one order to what the providers confirm. Safe to run any number of times, in any
// order: it links a paid and granted order, frees one that can no longer be paid, and otherwise
// leaves the computer held with the reason.

import { isDeepStrictEqual } from 'node:util'

import { confirmedPaymentAt, createCommerceReader } from '../cloud-commerce/reading'
import { covers } from '../cloud-stock/commerce'
import { linkPaidPurchase, ordersInPurchase } from '../cloud-stock/orders'
import { AppError } from '@/lib/errors'

import { notifyOnce } from './operator-notices'
import { requestAndProcessRefund, requestLatePaymentRefund } from './refund'
import { replaceUnavailableUnits } from './replace'
import { linkedCheckout, releaseCheckout } from './checkout-transitions'
import { sendCheckout } from './send'
import { cloudCheckouts } from './store'
import {
  MACHINE_REPLACEMENT_DELAY_MS,
  REFUND_AFTER_PAYMENT_MS,
  SESSION_UNCONFIRMED_DELAY_MS,
} from './timing'

import type { ReadCommerce } from '../cloud-stock/commerce'
import type { ProviderCheckout, SalePorts } from './ports'
import type { CheckoutRecord } from './store'

const NEEDS_PERSON = new Set([
  'provider_mismatch',
  'paid_after_release',
  'partial_delivery',
  'plan_not_granted',
  'forbidden',
])

async function flag(
  record: CheckoutRecord,
  review: string,
  ports: SalePorts,
  now: Date,
  saidPaid = false,
) {
  const sessionUnconfirmedAt = record.sessionUnconfirmedAt ?? now
  const paymentUnconfirmedAt = record.paymentUnconfirmedAt ?? now
  const result = await cloudCheckouts().updateOne(
    {
      _id: record._id,
      phase: record.phase,
      refundRequestedAt: { $exists: false },
      refundedAt: { $exists: false },
      manualReview: { $exists: false },
    },
    {
      $set: {
        review,
        ...(review === 'session_unconfirmed' ? { sessionUnconfirmedAt } : {}),
        ...(saidPaid ? { paymentUnconfirmedAt } : {}),
      },
    },
  )

  if (
    result.matchedCount &&
    (NEEDS_PERSON.has(review) ||
      (review === 'session_unconfirmed' &&
        now.getTime() - sessionUnconfirmedAt.getTime() > SESSION_UNCONFIRMED_DELAY_MS) ||
      (saidPaid && now.getTime() - paymentUnconfirmedAt.getTime() >= REFUND_AFTER_PAYMENT_MS))
  )
    await notifyOnce(record._id, 'needs_person', ports, `needs_person:${review}`, now)

  return result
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
    {
      _id: record._id,
      phase: { $in: ['sent', 'open'] },
      refundRequestedAt: { $exists: false },
    },
    {
      $set: { phase: 'open', session, ...(cycle ? { cycle } : {}) },
      $unset: { review: '', sendingUntil: '', sessionUnconfirmedAt: '' },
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
  let currentRecord = record
  let coveredThisPass = false
  let paymentConfirmedThisPass: Date | undefined
  let link = cycle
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
        { _id: currentRecord._id, paymentConfirmedAt: { $exists: false } },
        { $set: { paymentConfirmedAt: paidAt }, $unset: { paymentUnconfirmedAt: '' } },
      )
    }
    const reading = await load(order)

    if (covers(reading, order.quote, now)) {
      coveredThisPass = true
      await cloudCheckouts().updateOne(
        { _id: currentRecord._id, confirmedAt: { $exists: false } },
        { $set: { confirmedAt: now } },
      )
    }

    return reading
  }

  try {
    let orders = await linkPaidPurchase(currentRecord._id, read, now)

    if (orders.length && orders.every((order) => order.status === 'linked'))
      return await linkedCheckout(currentRecord._id, now)
    let waiting = orders.filter(
      (order) => order.status === 'reserved' && order.linkIssue === 'machine_unavailable',
    )
    const paymentAt = currentRecord.paymentConfirmedAt ?? paymentConfirmedThisPass

    if (!paymentConfirmedThisPass && (found.payment !== 'none' || found.state !== 'open'))
      return await flag(
        currentRecord,
        'payment_not_confirmed',
        ports,
        now,
        found.payment === 'paid',
      )

    if (
      paymentAt &&
      paymentConfirmedThisPass &&
      !coveredThisPass &&
      now.getTime() - paymentAt.getTime() >= REFUND_AFTER_PAYMENT_MS
    ) {
      if (!found.stripe?.subscriptionActive) {
        const outcome = await requestAndProcessRefund(currentRecord._id, ports, now, false, true)

        if (outcome !== 'unavailable') return
      }

      return await flag(currentRecord, 'plan_not_granted', ports, now)
    }

    if (coveredThisPass && waiting.length) {
      const due = waiting.some(
        (unit) =>
          unit.machineUnavailableAt &&
          now.getTime() - unit.machineUnavailableAt.getTime() >= MACHINE_REPLACEMENT_DELAY_MS,
      )

      if (due) {
        const moved = await replaceUnavailableUnits(currentRecord._id, now)

        if (moved.length) {
          for (const unit of moved)
            await notifyOnce(
              currentRecord._id,
              'moved',
              ports,
              `moved:${unit._id}:${unit.machineId}:${String(unit.generation)}`,
              now,
            )
          currentRecord =
            (await cloudCheckouts().findOne({ _id: currentRecord._id })) ?? currentRecord
          if (link) link = { ...link, generation: currentRecord.generation }
          orders = await linkPaidPurchase(currentRecord._id, read, now)
          if (orders.length && orders.every((unit) => unit.status === 'linked'))
            return await linkedCheckout(currentRecord._id, now)
          waiting = orders.filter(
            (unit) => unit.status === 'reserved' && unit.linkIssue === 'machine_unavailable',
          )
        }
      }
      if (
        waiting.length &&
        paymentAt &&
        now.getTime() - paymentAt.getTime() >= REFUND_AFTER_PAYMENT_MS
      ) {
        const outcome = await requestAndProcessRefund(currentRecord._id, ports, now)

        if (outcome !== 'unavailable') return
      }
      if (waiting.length && orders.length === 1)
        return await flag(currentRecord, 'machine_unavailable', ports, now)
    }
  } catch (error) {
    if (!(error instanceof AppError)) throw error

    return flag(currentRecord, error.code, ports, now)
  }
  if (paymentConfirmedThisPass) return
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
    return flag(record, 'paid_after_release', ports, now)
}

async function reconcile(record: CheckoutRecord, ports: SalePorts, now: Date) {
  if (record.refundedAt) return
  if (record.refundRequestedAt) return requestAndProcessRefund(record._id, ports, now, true)
  if (record.manualReview) return
  if (record.phase === 'released') return watchReleased(record, ports, now)
  const orders = await ordersInPurchase(record._id)
  const order = orders[0]

  if (!order) return
  if (orders.every((unit) => unit.status === 'linked')) return linkedCheckout(record._id, now)
  if (record.phase === 'pending') {
    // Never sent, so no session can exist: the window closing is proof enough.
    if (order.expiresAt && order.expiresAt <= now) await releaseCheckout(record._id, 'pending', now)

    return
  }
  const found = await ports.find(record._id)

  if (found === 'absent') return flag(record, 'session_unconfirmed', ports, now)
  const pinned = await pin(record, found)

  if (!pinned) return flag(record, 'provider_mismatch', ports, now)
  if (found.state === 'expired' && found.payment === 'none' && !found.autumn?.granted)
    return releaseCheckout(record._id, 'open', now)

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
  if (before.phase === 'linked') return before
  if (before.phase === 'pending' || before.phase === 'sent') await sendCheckout(orderId, ports, now)
  const record = await read()

  if (record) await reconcile(record, ports, now)

  return read()
}

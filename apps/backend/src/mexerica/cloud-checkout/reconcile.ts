// Bringing one order to what the providers confirm. Safe to run any number of times, in any
// order: it links a paid and granted order, frees one that can no longer be paid, and otherwise
// leaves the computer held with the reason.

import { isDeepStrictEqual } from 'node:util'

import { createCommerceReader } from '../cloud-commerce/reading'
import { covers } from '../cloud-stock/commerce'
import { linkPaidPurchase, ordersInPurchase, releaseReservation } from '../cloud-stock/orders'
import { withTransaction } from '@/lib/db'
import { AppError } from '@/lib/errors'

import { sendCheckout } from './send'
import { cloudCheckouts } from './store'

import type { ReadCommerce } from '../cloud-stock/commerce'
import type { ProviderCheckout, SalePorts } from './ports'
import type { CheckoutRecord } from './store'

const flag = (orderId: string, review: string) =>
  cloudCheckouts().updateOne({ _id: orderId, phase: { $ne: 'linked' } }, { $set: { review } })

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
  now: Date,
) {
  let coveredThisPass = false
  const load = createCommerceReader(async () => {
    if (!cycle) return null

    return {
      link: {
        ...cycle,
        orderId: record._id,
        teamId: record.teamId,
        generation: record.generation,
        stripeCustomerId: session.stripeCustomerId,
        checkoutOpenedAt: session.openedAt,
        checkoutExpiresAt: session.expiresAt,
      },
      stripe: found.stripe,
      autumn: found.autumn,
    }
  }, now)
  const read: ReadCommerce = async (order) => {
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
    const orders = await linkPaidPurchase(record._id, read, now)

    if (orders.length && orders.every((order) => order.status === 'linked'))
      return await linked(record._id, now)
    const waitingForMachine = orders.some(
      (order) => order.status === 'reserved' && order.linkIssue === 'machine_unavailable',
    )

    if (coveredThisPass && waitingForMachine) {
      if ((record.quote.units ?? 1) === 1) return await flag(record._id, 'machine_unavailable')

      return
    }
  } catch (error) {
    if (!(error instanceof AppError)) throw error

    return flag(record._id, error.code)
  }
  if (found.payment !== 'none' || found.state !== 'open')
    return flag(record._id, 'payment_not_confirmed')
}

/** A released order is only watched: money on it needs a person, and takes no other computer. */
async function watchReleased(record: CheckoutRecord, ports: SalePorts) {
  const found = await ports.find(record._id)

  if (found !== 'absent' && (found.payment !== 'none' || found.autumn?.granted))
    await flag(record._id, 'paid_after_release')
}

async function reconcile(record: CheckoutRecord, ports: SalePorts, now: Date) {
  if (record.phase === 'released') return watchReleased(record, ports)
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

  if (found === 'absent') return flag(record._id, 'session_unconfirmed')
  const pinned = await pin(record, found)

  if (!pinned) return flag(record._id, 'provider_mismatch')
  if (found.state === 'expired' && found.payment === 'none' && !found.autumn?.granted)
    return release(record._id, 'open', now)

  return activate(record, pinned, found, now)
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

  if (!before || before.phase === 'linked') return before
  if (before.phase === 'pending' || before.phase === 'sent') await sendCheckout(orderId, ports, now)
  const record = await read()

  if (record) await reconcile(record, ports, now)

  return read()
}

/** For a restartable worker: the longest unchecked first, one failure not stopping the rest. */
export async function advancePendingCheckouts(ports: SalePorts, now = new Date(), limit = 100) {
  const records = await cloudCheckouts()
    .find({ phase: { $in: ['pending', 'sent', 'open'] } }, { projection: { _id: 1 } })
    .sort({ checkedAt: 1 })
    .limit(limit)
    .toArray()
  const failed: string[] = []

  for (const { _id } of records) {
    await advanceCheckout(_id, ports, now).catch(() => failed.push(_id))
  }

  return { checked: records.length, failed }
}

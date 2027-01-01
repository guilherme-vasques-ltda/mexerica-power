// A deleted team stops paying. The request is written with the deletion and outlives the purchase,
// so it is tried until the provider itself says the subscription ended.
import { withTransaction } from '@/lib/db'

import { appendCloudHistory, ensureCloudHistoryIndexes } from '../cloud-history/store'
import { stockOrders } from '../cloud-stock/store'

import { notifyOnce } from './operator-notices'
import { cloudBillingActions, cloudCheckouts, cloudSubscriptionEndings } from './store'
import { ACTION_IN_FLIGHT_MS, PAGE_CLOSE_MARGIN_MS, SUBSCRIPTION_END_NOTICE_MS } from './timing'

import type { ClientSession } from 'mongodb'
import type { SalePorts } from './ports'
import type { CheckoutRecord } from './store'

type Ending = Pick<
  CheckoutRecord,
  | '_id'
  | 'phase'
  | 'review'
  | 'resumeAttempt'
  | 'session'
  | 'paymentConfirmedAt'
  | 'confirmedAt'
  | 'paymentUnconfirmedAt'
>

/** The provider said paid and it was never matched to the purchase, so no refund will end it. */
const unmatchedPayment = (sale: Ending) =>
  !sale.paymentConfirmedAt &&
  !sale.confirmedAt &&
  (!!sale.paymentUnconfirmedAt ||
    sale.review === 'provider_mismatch' ||
    sale.review === 'paid_after_release')

/** Until when the resume page can be paid. One still opening never outlives the retention. */
function pageClosesAt({ resumeAttempt, session }: Ending) {
  if (!resumeAttempt || resumeAttempt.status === 'complete') return 0
  const closes =
    session?.resumeKey === resumeAttempt.attemptKey ? session.expiresAt : resumeAttempt.keepUntil

  return closes.getTime() + PAGE_CLOSE_MARGIN_MS
}

/**
 * Every purchase of a team that may still be charged. One paid and never delivered is refunded
 * instead, which also ends it.
 */
export async function requestSubscriptionEndings(
  teamId: string | RegExp,
  now: Date,
  session?: ClientSession,
) {
  const sales = await cloudCheckouts()
    .find(
      {
        teamId,
        phase: { $in: ['open', 'linked', 'closed', 'released'] },
        subscriptionEndedAt: { $exists: false },
        refundRequestedAt: { $exists: false },
      },
      {
        session,
        projection: {
          phase: 1,
          review: 1,
          resumeAttempt: 1,
          session: 1,
          paymentConfirmedAt: 1,
          confirmedAt: 1,
          paymentUnconfirmedAt: 1,
        },
      },
    )
    .toArray()

  for (const sale of sales) {
    const { _id, phase } = sale

    if (phase === 'released' && !unmatchedPayment(sale)) continue
    if (
      phase === 'open' &&
      !unmatchedPayment(sale) &&
      !(await stockOrders().findOne(
        { $or: [{ purchaseId: _id }, { _id }], status: { $in: ['linked', 'closed'] } },
        { session, projection: { _id: 1 } },
      ))
    )
      continue
    // A management action still waiting must not bring the subscription back.
    const waiting = await cloudBillingActions().updateMany(
      { purchaseId: _id, status: 'pending', 'command.action': { $ne: 'refund' } },
      { $set: { status: 'done', completedAt: now } },
      { session },
    )
    const watchUntil = Math.max(
      pageClosesAt(sale),
      waiting.modifiedCount ? now.getTime() + ACTION_IN_FLIGHT_MS : 0,
    )

    await cloudSubscriptionEndings().updateOne(
      { _id },
      {
        $setOnInsert: {
          requestedAt: now,
          ...(watchUntil ? { watchUntil: new Date(watchUntil) } : {}),
        },
      },
      { upsert: true, session },
    )
  }
}

async function finishEnding(purchaseId: string, now: Date) {
  await ensureCloudHistoryIndexes()
  await withTransaction(async (session) => {
    const ended = await cloudSubscriptionEndings().deleteOne({ _id: purchaseId }, { session })

    if (!ended.deletedCount) return
    const sale = await cloudCheckouts().findOneAndUpdate(
      { _id: purchaseId },
      { $set: { subscriptionEndedAt: now } },
      { session, projection: { teamId: 1 } },
    )

    if (sale)
      await appendCloudHistory(
        {
          purchase: purchaseId,
          team: sale.teamId,
          kind: 'cancelled',
          time: now,
          actor: 'system',
          idempotencyKey: 'subscription_ended:team_deleted',
        },
        session,
      )
  })
}

export async function processSubscriptionEnding(
  purchaseId: string,
  ports: SalePorts,
  now: Date,
): Promise<'ended' | 'waiting'> {
  const request = await cloudSubscriptionEndings().findOneAndUpdate(
    { _id: purchaseId },
    { $set: { checkedAt: now } },
  )

  if (!request) return 'ended'
  const ended = (found: Awaited<ReturnType<SalePorts['find']>>) =>
    found !== 'absent' && found.stripe?.subscriptionActive === false
  const noticeIfLate = async () => {
    if (now.getTime() - request.requestedAt.getTime() >= SUBSCRIPTION_END_NOTICE_MS)
      await notifyOnce(
        purchaseId,
        'needs_person',
        ports,
        'needs_person:subscription_not_ended',
        now,
      )
  }

  try {
    let found = await ports.find(purchaseId)

    if (found !== 'absent' && !ended(found)) {
      // One key for each invoice: a payment made meanwhile is a new subscription to end.
      const invoiceId = found.stripe?.invoiceId ?? found.cycle?.invoiceId ?? found.checkoutId

      await ports.cancel?.(purchaseId, 'now', `cloud:end:${purchaseId}:${invoiceId}`)
      found = await ports.find(purchaseId)
    }
    if (found !== 'absent' && found.stripe?.paidAt && found.stripe.paidAt > request.requestedAt)
      await notifyOnce(
        purchaseId,
        'needs_person',
        ports,
        `needs_person:paid_after_team_deleted:${found.stripe.invoiceId}`,
        now,
      )
    if (ended(found) && (!request.watchUntil || request.watchUntil <= now)) {
      await finishEnding(purchaseId, now)

      return 'ended'
    }
    if (ended(found)) return 'waiting'
  } catch (error) {
    await noticeIfLate()
    throw error
  }
  await noticeIfLate()

  return 'waiting'
}

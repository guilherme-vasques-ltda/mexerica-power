// A deleted team stops paying. The request is written with the deletion and outlives the purchase,
// so it is tried until the provider itself says the subscription ended.
import { withTransaction } from '@/lib/db'

import { appendCloudHistory, ensureCloudHistoryIndexes } from '../cloud-history/store'
import { stockOrders } from '../cloud-stock/store'

import { notifyOnce } from './operator-notices'
import { cloudBillingActions, cloudCheckouts, cloudSubscriptionEndings } from './store'
import { SUBSCRIPTION_END_NOTICE_MS } from './timing'

import type { ClientSession } from 'mongodb'
import type { SalePorts } from './ports'

/** Every delivered purchase of a team. One never delivered is refunded instead, which also ends it. */
export async function requestSubscriptionEndings(
  teamId: string | RegExp,
  now: Date,
  session?: ClientSession,
) {
  const sales = await cloudCheckouts()
    .find(
      {
        teamId,
        phase: { $in: ['open', 'linked', 'closed'] },
        subscriptionEndedAt: { $exists: false },
        refundRequestedAt: { $exists: false },
      },
      { session, projection: { phase: 1, resumeAttempt: 1, session: 1 } },
    )
    .toArray()

  for (const { _id, phase, resumeAttempt, session: page } of sales) {
    if (
      phase === 'open' &&
      !(await stockOrders().findOne(
        { $or: [{ purchaseId: _id }, { _id }], status: { $in: ['linked', 'closed'] } },
        { session, projection: { _id: 1 } },
      ))
    )
      continue
    // A management action still waiting must not bring the subscription back.
    await cloudBillingActions().updateMany(
      { purchaseId: _id, status: 'pending' },
      { $set: { status: 'done', completedAt: now } },
      { session },
    )
    const payableUntil =
      resumeAttempt && resumeAttempt.status !== 'complete' ? page?.expiresAt : undefined

    await cloudSubscriptionEndings().updateOne(
      { _id },
      { $setOnInsert: { requestedAt: now, ...(payableUntil ? { payableUntil } : {}) } },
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
    if (ended(found) && (!request.payableUntil || request.payableUntil <= now)) {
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

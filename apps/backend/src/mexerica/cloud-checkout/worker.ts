import { flushPendingOperatorNotices, notifyStockLevel } from './operator-notices'
import { advanceCheckout } from './reconcile'
import { processRefundRequest } from './refund'
import { cloudCheckouts, cloudRefundRequests, cloudSubscriptionEndings } from './store'
import { processSubscriptionEnding } from './subscription-end'

import type { SalePorts } from './ports'

/** Advances active sales, pending refunds and only recent releases, each with its own limit. */
export async function advancePendingCheckouts(ports: SalePorts, now = new Date(), limit = 100) {
  const active = await cloudCheckouts()
    .find(
      {
        $or: [
          { phase: { $in: ['pending', 'sent', 'open'] } },
          {
            phase: 'linked',
            expansionDeliveryPending: true,
            billingActionId: { $exists: false },
            'renewal.status': { $in: ['active', 'ending'] },
          },
        ],
        refundRequestedAt: { $exists: false },
        manualReview: { $exists: false },
      },
      { projection: { _id: 1 } },
    )
    .sort({ checkedAt: 1 })
    .limit(limit)
    .toArray()
  const pendingRefunds = await cloudRefundRequests()
    .find({}, { projection: { _id: 1 } })
    .sort({ checkedAt: 1, requestedAt: 1 })
    .limit(limit)
    .toArray()
  const endings = await cloudSubscriptionEndings()
    .find({}, { projection: { _id: 1 } })
    .sort({ checkedAt: 1, requestedAt: 1 })
    .limit(limit)
    .toArray()
  const released = await cloudCheckouts()
    .find(
      {
        phase: 'released',
        refundRequestedAt: { $exists: false },
        refundedAt: { $exists: false },
        closedAt: { $gte: new Date(now.getTime() - 7 * 24 * 60 * 60_000) },
      },
      { projection: { _id: 1 } },
    )
    .sort({ checkedAt: 1 })
    .limit(limit)
    .toArray()
  const retained = await cloudCheckouts()
    .find(
      {
        phase: 'linked',
        'renewal.status': 'retained',
        $or: [{ 'renewal.keepUntil': { $lte: now } }, { resumeAttempt: { $exists: true } }],
        paymentReview: { $exists: false },
      },
      { projection: { _id: 1 } },
    )
    .sort({ checkedAt: 1 })
    .limit(limit)
    .toArray()
  const suspended = await cloudCheckouts()
    .find(
      {
        phase: 'linked',
        'renewal.status': 'suspended',
        paymentReview: { $exists: false },
        manualReview: { $exists: false },
      },
      { projection: { _id: 1 } },
    )
    .sort({ checkedAt: 1 })
    .limit(limit)
    .toArray()
  const reclaimed = await cloudCheckouts()
    .find(
      {
        phase: 'closed',
        reclaimedAt: { $exists: true },
        paymentReview: { $exists: false },
      },
      { projection: { _id: 1 } },
    )
    .sort({ checkedAt: 1 })
    .limit(limit)
    .toArray()
  const reviewNotices = await cloudCheckouts()
    .find(
      {
        paymentReview: {
          $in: [
            'payment_after_keep_until',
            'payment_after_reclaim',
            'suspended_payment_unapplied',
            'resume_payment_unapplied',
          ],
        },
      },
      { projection: { _id: 1 } },
    )
    .sort({ checkedAt: 1 })
    .limit(limit)
    .toArray()
  const reclaiming = await cloudCheckouts()
    .find(
      { reclaiming: { $exists: true }, paymentReview: { $exists: false } },
      { projection: { _id: 1 } },
    )
    .sort({ checkedAt: 1 })
    .limit(limit)
    .toArray()
  const checkedOrders = new Set<string>()
  const failed: string[] = []

  for (const { _id } of active) {
    checkedOrders.add(_id)
    await advanceCheckout(_id, ports, now).catch(() => failed.push(_id))
  }
  for (const { _id } of pendingRefunds) {
    if (checkedOrders.has(_id)) continue
    checkedOrders.add(_id)
    await processRefundRequest(_id, ports, now).catch(() => failed.push(_id))
  }
  for (const { _id } of released) {
    if (checkedOrders.has(_id)) continue
    checkedOrders.add(_id)
    await advanceCheckout(_id, ports, now).catch(() => failed.push(_id))
  }
  for (const { _id } of [
    ...retained,
    ...suspended,
    ...reclaimed,
    ...reviewNotices,
    ...reclaiming,
  ]) {
    if (checkedOrders.has(_id)) continue
    checkedOrders.add(_id)
    await advanceCheckout(_id, ports, now).catch(() => failed.push(_id))
  }
  for (const { _id } of endings)
    await processSubscriptionEnding(_id, ports, now).catch(() => failed.push(_id))
  await notifyStockLevel(ports, now)
  await flushPendingOperatorNotices(ports, now)

  return { checked: checkedOrders.size, failed }
}

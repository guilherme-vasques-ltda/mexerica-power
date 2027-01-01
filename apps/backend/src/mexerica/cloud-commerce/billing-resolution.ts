// Purchases stopped for a person, settled from the management panel. None of these charges, refunds
// or calls the provider to change anything: each reads it, then changes our records at once.
import { withTransaction } from '@/lib/db'

import { appendCloudHistory, ensureCloudHistoryIndexes } from '../cloud-history/store'
import { forgetOrderNotice } from '../cloud-checkout/operator-notices'
import {
  cloudBillingActions,
  cloudCheckouts,
  cloudRefundRequests,
  ensureBillingActionIndexes,
} from '../cloud-checkout/store'
import { closeRefund } from '../cloud-checkout/refund-finish'
import { claimLivingTeam } from '../cloud-checkout/team-deletion'
import { ordersInPurchase, releaseReservation } from '../cloud-stock/orders'
import { stockOrders } from '../cloud-stock/store'

import { HELD_REVIEWS } from './billing-waiting'

import type {
  CheckoutRecord,
  CloudBillingAction,
  ResolutionCommand,
  ResolutionName,
} from '../cloud-checkout/store'
import type { CloudHistoryKind } from '../cloud-history/store'
import type { ClientSession } from 'mongodb'

const KINDS: Record<ResolutionName, CloudHistoryKind> = {
  resolve_payment: 'payment_resolved',
  resolve_handoff: 'handoff_resolved',
  retry_refund: 'refund_retried',
  resolve_refund: 'payment_resolved',
}

async function applyToPurchase(
  sale: CheckoutRecord,
  command: ResolutionCommand,
  now: Date,
  session: ClientSession,
): Promise<boolean> {
  const unlocked = { _id: sale._id, teamId: sale.teamId, billingActionId: { $exists: false } }

  if (command.action === 'resolve_payment') {
    const resolved = await cloudCheckouts().updateOne(
      { ...unlocked, paymentReview: command.review },
      {
        ...(sale.renewal && !sale.reviewedBeforePayment
          ? { $set: { 'renewal.review': false } }
          : {}),
        ...(command.how === 'settled' ? { $addToSet: { settledInvoices: command.invoiceId } } : {}),
        $unset: { paymentReview: '', paymentUnappliedAt: '', reviewedBeforePayment: '' },
      },
      { session },
    )

    await forgetOrderNotice(sale._id, `needs_person:${command.review}`, session)

    return resolved.matchedCount === 1
  }
  if (command.action === 'retry_refund') {
    const lifted = await cloudRefundRequests().updateOne(
      { _id: sale._id, hold: command.hold },
      { $unset: { hold: '' } },
      { session },
    )
    const resolved = await cloudCheckouts().updateOne(
      {
        ...unlocked,
        refundRequestedAt: { $exists: true },
        refundedAt: { $exists: false },
        review: { $in: HELD_REVIEWS },
      },
      { $set: { review: 'refund_requested' } },
      { session },
    )

    await forgetOrderNotice(sale._id, `needs_person:${command.hold}`, session)

    return lifted.matchedCount === 1 && resolved.matchedCount === 1
  }
  if (command.action === 'resolve_refund') {
    const { refunds, closes } = command
    const byHand: Record<string, number> = {}

    for (const { paymentId, amountMinor } of refunds)
      byHand[`returnedByHand.${paymentId}`] =
        (byHand[`returnedByHand.${paymentId}`] ?? 0) + amountMinor
    const settled = await cloudCheckouts().updateOne(
      {
        ...unlocked,
        ...(closes ? { review: 'refund_failed' } : {}),
        failedRefunds: refunds.length ? refunds : { $exists: false },
      },
      {
        $unset: { failedRefunds: '' },
        $addToSet: { settledRefunds: { $each: refunds.map(({ id }) => id) } },
        ...(refunds.length ? { $inc: byHand } : {}),
      },
      { session },
    )

    if (!settled.matchedCount) return false

    return !closes || (await closeRefund(sale._id, now, session)) === 'refunded'
  }
  const stopped = {
    ...unlocked,
    manualReview: { $exists: true },
    refundRequestedAt: { $exists: false },
  }

  await forgetOrderNotice(sale._id, 'needs_person:partial_delivery', session)
  if (command.how === 'resume_delivery') {
    if (!(await claimLivingTeam(sale.teamId, session))) return false
    await stockOrders().updateMany(
      { $or: [{ purchaseId: sale._id }, { _id: sale._id }], status: 'reserved' },
      { $unset: { deliveryPaused: '' } },
      { session },
    )
    const resolved = await cloudCheckouts().updateOne(
      stopped,
      { $unset: { manualReview: '', review: '' } },
      { session },
    )

    return resolved.matchedCount === 1
  }
  await releaseReservation(sale._id, session)
  const units = await ordersInPurchase(sale._id, session)

  if (!units.some((unit) => unit.status === 'linked')) return false
  const resolved = await cloudCheckouts().updateOne(
    stopped,
    {
      $set: {
        phase: 'linked',
        closedAt: now,
        units: units.map((unit) => ({
          orderId: unit._id,
          unit: unit.unit ?? 1,
          machineId: unit.machineId,
          generation: unit.generation,
        })),
      },
      $unset: {
        manualReview: '',
        review: '',
        sendingUntil: '',
        sessionUnconfirmedAt: '',
        expansionDeliveryPending: '',
      },
    },
    { session },
  )

  return resolved.matchedCount === 1
}

class AbortResolution extends Error {}

/** All of it or nothing; null when the purchase changed since it was shown. */
export async function applyResolution(
  sale: CheckoutRecord,
  input: Omit<CloudBillingAction, 'command' | 'status' | 'completedAt' | 'idempotencyKey'> & {
    command: ResolutionCommand
  },
): Promise<CloudBillingAction | null> {
  await Promise.all([ensureBillingActionIndexes(), ensureCloudHistoryIndexes()])
  const now = input.createdAt
  const action: CloudBillingAction = {
    ...input,
    idempotencyKey: `cloud:resolution:${input._id}`,
    status: 'done',
    completedAt: now,
  }

  try {
    await withTransaction(async (session) => {
      await cloudBillingActions().insertOne(action, { session })
      if (!(await applyToPurchase(sale, input.command, now, session))) throw new AbortResolution()
      await appendCloudHistory(
        {
          purchase: sale._id,
          team: sale.teamId,
          kind: KINDS[input.command.action],
          time: now,
          actor: 'operator',
          actorId: action.operatorId,
          idempotencyKey: `billing-action:${action.idempotencyKey}`,
          reason: action.reason,
        },
        session,
      )
    })
  } catch (error) {
    if (error instanceof AbortResolution) return null
    const repeated = await cloudBillingActions().findOne({ _id: action._id })

    if (repeated?.fingerprint === action.fingerprint && repeated.operatorId === action.operatorId)
      return repeated
    throw error
  }

  return action
}

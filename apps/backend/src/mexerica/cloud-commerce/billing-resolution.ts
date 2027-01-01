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
import { claimLivingTeam } from '../cloud-checkout/team-deletion'
import { ordersInPurchase, releaseReservation } from '../cloud-stock/orders'
import { stockOrders } from '../cloud-stock/store'

import type { SalePorts } from '../cloud-checkout/ports'
import type {
  CheckoutRecord,
  CloudBillingAction,
  ResolutionCommand,
  ResolutionName,
} from '../cloud-checkout/store'
import type { CloudHistoryKind } from '../cloud-history/store'
import type { ClientSession } from 'mongodb'

/** Before the files' deadline the payment can still apply, once what held it is put right. */
const RECHECKABLE = ['suspended_payment_unapplied', 'resume_payment_unapplied']

const HELD_REVIEWS = ['refund_disputed', 'refund_incomplete']

const KINDS: Record<ResolutionName, CloudHistoryKind> = {
  resolve_payment: 'payment_resolved',
  resolve_handoff: 'handoff_resolved',
  retry_refund: 'refund_retried',
}

export type WaitingAction = { action: ResolutionName; how?: string }

/** What a purchase waits for and what the panel may do about it; null when it waits for nobody. */
export function waitingFor(sale: CheckoutRecord): {
  reason: string
  actions: WaitingAction[]
} | null {
  if (sale.paymentReview)
    return {
      reason: sale.paymentReview,
      actions: [
        { action: 'resolve_payment', how: 'settled' },
        ...(RECHECKABLE.includes(sale.paymentReview)
          ? [{ action: 'resolve_payment' as const, how: 'recheck' }]
          : []),
      ],
    }
  if (sale.manualReview)
    return {
      reason: sale.manualReview,
      actions: sale.refundRequestedAt
        ? []
        : [
            { action: 'resolve_handoff', how: 'resume_delivery' },
            { action: 'resolve_handoff', how: 'close_waiting' },
          ],
    }
  if (sale.review && HELD_REVIEWS.includes(sale.review))
    return { reason: sale.review, actions: [{ action: 'retry_refund' }] }

  return null
}

const accepts = (sale: CheckoutRecord, action: ResolutionName, how?: string) =>
  !!waitingFor(sale)?.actions.some((item) => item.action === action && item.how === how)

/** The command this purchase accepts now, or why it accepts none. */
export async function planResolution(
  sale: CheckoutRecord,
  action: ResolutionName,
  how: string | undefined,
  ports: Pick<SalePorts, 'find'>,
): Promise<{ command: ResolutionCommand } | { code: string }> {
  if (sale.billingActionId) return { code: 'busy' }
  if (!accepts(sale, action, how)) return { code: 'changed' }
  if (action === 'resolve_handoff' && how === 'close_waiting') return { command: { action, how } }
  const found = await ports.find(sale._id).catch(() => null)
  const stripe = found && found !== 'absent' ? found.stripe : null

  if (!stripe || stripe.orderId !== sale._id) return { code: 'provider_unavailable' }
  if (stripe.settlement === 'disputed') return { code: 'payment_disputed' }
  const running = stripe.settlement === 'paid' && stripe.subscriptionActive

  if (action === 'resolve_handoff')
    return running ? { command: { action, how: 'resume_delivery' } } : { code: 'payment_changed' }
  if (action === 'retry_refund') {
    const request = await cloudRefundRequests().findOne({ _id: sale._id })

    return request?.hold ? { command: { action, hold: request.hold } } : { code: 'changed' }
  }
  const payment = { review: sale.paymentReview!, invoiceId: stripe.invoiceId }

  if (how === 'recheck')
    return running ? { command: { action, how, ...payment } } : { code: 'payment_changed' }
  // Settled by hand while it still runs, the subscription would go on charging.
  if (stripe.subscriptionActive) return { code: 'subscription_active' }

  return { command: { action, how: 'settled', ...payment } }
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

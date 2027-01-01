import { ObjectId } from 'mongodb'

import { teams } from '@/lib/identity/shared'

import { planResolution } from '../cloud-commerce/billing-waiting'
import { billingActionFingerprint } from '../cloud-commerce/billing-action-state'
import { noteFailedRefunds } from '../cloud-checkout/refund-failed'
import { cloudCheckouts } from '../cloud-checkout/store'
import { ordersInPurchase } from '../cloud-stock/orders'

import { billingIntent } from './billing-action-input'
import { teamNameToType } from './billing-action-view'

import type { SalePorts } from '../cloud-checkout/ports'
import type { ResolutionName } from '../cloud-checkout/store'
import type { BillingActionRequest } from './billing-action-input'
import type { BillingActionError, BillingActionView } from './billing-action-view'

const RESOLUTIONS: string[] = [
  'resolve_payment',
  'resolve_handoff',
  'retry_refund',
  'resolve_refund',
] satisfies ResolutionName[]

export const isResolution = (action: string): action is ResolutionName =>
  RESOLUTIONS.includes(action)

/** Before money goes back again: a refund the bank sent back may have no notice here yet. */
export async function failedRefundsKnown(
  { action, purchaseId }: BillingActionRequest,
  ports: SalePorts,
  now: Date,
) {
  if (action !== 'refund' && action !== 'resolve_refund') return true

  return noteFailedRefunds(purchaseId, ports, now).then(
    () => true,
    () => false,
  )
}

const EFFECTS = {
  settled: 'payment_recorded_as_settled_by_hand',
  recheck: 'payment_read_again',
  resume_delivery: 'delivery_resumed',
  close_waiting: 'waiting_computers_returned_to_stock',
  retry_refund: 'refund_tried_again',
  resolve_refund: 'refund_recorded_as_returned_by_hand',
}

const failure = (code: string, status: BillingActionError['status'] = 409): BillingActionError => ({
  status,
  body: { error: { code } },
})

/** The team may already be deleted: its stopped purchases still need an end. */
export async function makeResolutionView(
  request: BillingActionRequest,
  ports: SalePorts,
  now: Date,
  expiresAt: Date,
): Promise<BillingActionView | BillingActionError> {
  const sale = await cloudCheckouts().findOne({ _id: request.purchaseId, teamId: request.teamId })
  const team =
    sale && ObjectId.isValid(request.teamId)
      ? await teams().findOne(
          { _id: new ObjectId(request.teamId) },
          { projection: { name: 1, deletedAt: 1 } },
        )
      : null

  if (!sale || !team) return failure('not_found', 404)
  if (teamNameToType(team) !== request.teamName) return failure('team_name_mismatch')
  const how = request.values.how as string | undefined

  if (how === 'resume_delivery' && team.deletedAt) return failure('team_deleted')
  const planned = await planResolution(sale, request.action as ResolutionName, how, ports)

  if ('code' in planned)
    return failure(planned.code, planned.code === 'provider_unavailable' ? 503 : 409)
  const { command, details } = planned
  const intent = billingIntent(request, {
    ...request.values,
    preview: {
      command,
      details,
      review: sale.review ?? null,
      manualReview: sale.manualReview ?? null,
    },
  })

  return {
    fingerprint: billingActionFingerprint(
      sale,
      await ordersInPurchase(sale._id),
      intent,
      expiresAt,
    ),
    intent,
    effectiveAt: now,
    amountMinor: 0,
    currency: sale.quote.currency,
    effect: EFFECTS['how' in command ? command.how : command.action],
    resolution: { sale, command, details },
  }
}

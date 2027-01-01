import { ObjectId } from 'mongodb'

import { teams } from '@/lib/identity/shared'

import { billingActionFingerprint } from '../cloud-commerce/billing-action-state'
import { returnedMinor } from '../cloud-checkout/refund-failed'
import { cloudCheckouts } from '../cloud-checkout/store'
import { ordersInPurchase } from '../cloud-stock/orders'
import { seatsUsed } from '../plans'

import { billingIntent } from './billing-action-input'
import { creditsOf } from './billing-detail'
import type { BillingActionRequest } from './billing-action-input'

import type { ResolutionDetails } from '../cloud-commerce/billing-waiting'
import type { CreditBalance, PlanChangePreview, SalePorts } from '../cloud-checkout/ports'
import type { CheckoutRecord, ResolutionCommand } from '../cloud-checkout/store'
import type { StockOrder } from '../cloud-stock/store'

export type BillingActionContext = {
  sale: CheckoutRecord
  orders: StockOrder[]
  teamName: string
  seatsInUse: number
}

export type BillingActionError = {
  status: 400 | 404 | 409 | 503
  body: { error: { code: string; computers?: string[] } }
}

const failure = (code: string, status: BillingActionError['status'] = 409): BillingActionError => ({
  status,
  body: { error: { code } },
})

/** The name of a deleted team is no longer shown anywhere, so its id is typed instead. */
export const teamNameToType = (team: { _id: ObjectId; name: string; deletedAt?: Date }) =>
  team.deletedAt ? team._id.toHexString() : team.name.trim()

export async function loadBillingActionContext(
  request: BillingActionRequest,
  now: Date,
): Promise<{ context: BillingActionContext } | BillingActionError> {
  const refunding = request.action === 'refund'
  const sale = await cloudCheckouts().findOne({
    _id: request.purchaseId,
    teamId: request.teamId,
    phase: refunding ? { $in: ['linked', 'closed'] } : 'linked',
  })

  if (!sale?.renewal) return failure('not_found', 404)
  if (sale.billingActionId || (refunding && sale.refundRequestedAt)) return failure('busy')
  // A computer still on its way would be left held by a purchase that ended or changed again.
  if (
    sale.expansionDeliveryPending &&
    (request.action === 'change_plan' ||
      (request.action === 'cancel' && request.values.when === 'now'))
  )
    return failure('busy')
  if (
    !refunding &&
    request.action !== 'grant_credits' &&
    sale.resumeAttempt &&
    sale.resumeAttempt.status !== 'complete' &&
    sale.resumeAttempt.keepUntil > now
  )
    return failure('busy')
  const team = ObjectId.isValid(request.teamId)
    ? await teams().findOne(
        {
          _id: new ObjectId(request.teamId),
          ...(refunding ? {} : { deletedAt: { $exists: false } }),
        },
        { projection: { name: 1, members: 1, deletedAt: 1 } },
      )
    : null

  if (!team) return failure('not_found', 404)
  if (teamNameToType(team) !== request.teamName) return failure('team_name_mismatch')
  const orders = await ordersInPurchase(sale._id)

  if (!refunding && !orders.some((order) => order.status === 'linked'))
    return failure('not_found', 404)
  const context = {
    sale,
    orders,
    teamName: team.name,
    seatsInUse: seatsUsed(team.members),
  }
  const invalid = actionStateError(request, context, now)

  return invalid ? invalid : { context }
}

export function actionStateError(
  request: BillingActionRequest,
  { sale, orders }: BillingActionContext,
  now: Date,
): BillingActionError | null {
  const status = sale.renewal!.status

  if (request.action === 'change_plan' && status !== 'active')
    return failure('subscription_changed')
  if (
    request.action === 'change_plan' &&
    orders.some((order) => order.status !== 'closed' && order.access?.operatorSuspendedAt)
  )
    return failure('operator_suspended')
  // A late payment can leave the subscription running after its files' time began.
  const runsLate = request.values.when === 'now' && !!sale.paymentReview

  if (
    request.action === 'cancel' &&
    !['active', 'grace', 'suspended'].includes(status) &&
    !(status === 'retained' && runsLate)
  )
    return failure('subscription_changed')
  if (
    request.action === 'undo_cancel' &&
    (status !== 'ending' || sale.renewal!.cycle.periodEnd <= now)
  )
    return failure('not_cancelled')
  if (request.action === 'suspend' && status === 'retained') return failure('subscription_changed')
  if (
    request.action === 'resume' &&
    !orders.some((order) => order.status === 'linked' && order.access?.operatorSuspendedAt)
  )
    return failure('not_operator_suspended')

  return null
}

type RefundValues = { paymentId: string; amountMinor: number }

export type BillingActionView = {
  fingerprint: string
  intent: ReturnType<typeof billingIntent>
  effectiveAt: Date
  amountMinor: number
  currency: string
  effect: string
  plan?: { audience: string; people: number; interval: string; units: number; amountMinor: number }
  paymentSuspended?: boolean
  /** The payment money goes back from, and what was already returned of it. */
  refund?: { paidMinor: number; refundedMinor: number; paidAt: string }
  /** The team's balance before this grant; not part of what the passkey covers. */
  credits?: CreditBalance
  keepUntil?: Date
  commandPreview?: PlanChangePreview
  /** Set for a stopped purchase, whose command changes our records alone. */
  resolution?: { sale: CheckoutRecord; command: ResolutionCommand; details: ResolutionDetails }
}

export async function makeBillingActionView(
  request: BillingActionRequest,
  context: BillingActionContext,
  ports: SalePorts,
  now: Date,
  expiresAt: Date,
  keepMs: number,
): Promise<BillingActionView | BillingActionError> {
  const { sale, orders } = context
  let effectiveAt = now
  let amountMinor = 0
  let currency = sale.quote.currency
  let effect: string
  let commandPreview: PlanChangePreview | undefined
  let plan: BillingActionView['plan']
  let keepUntil: Date | undefined
  let refund: BillingActionView['refund']
  let credits: BillingActionView['credits']
  let canonical: Record<string, unknown> = { effectiveAt: 'immediate', amountMinor, currency }

  if (request.action === 'change_plan') {
    if (Number(request.values.people) < context.seatsInUse) return failure('seats_in_use')
    if (!ports.previewPlanChange) return failure('sale_unavailable', 503)
    try {
      commandPreview = await ports.previewPlanChange(
        orders.find((order) => order.status === 'linked')!,
        request.values as Parameters<NonNullable<SalePorts['previewPlanChange']>>[1],
        now,
      )
    } catch (error) {
      if (error instanceof Error && error.message === 'offer_unavailable')
        return failure('offer_unavailable')
      throw error
    }
    const targetUnits = commandPreview.quote.units ?? 1
    const active = orders.filter((order) => order.status !== 'closed')

    if (targetUnits < active.length) {
      const linked = active.filter((order) => order.status === 'linked')
      const extras = linked.slice(Math.min(targetUnits, linked.length))

      return {
        status: 409,
        body: {
          error: {
            code: 'computers_in_use',
            computers: (extras.length ? extras : linked).flatMap((order) =>
              order.deviceId ? [order.deviceId] : [],
            ),
          },
        },
      }
    }
    effectiveAt = commandPreview.effectiveAt
    amountMinor = commandPreview.amountMinor
    currency = commandPreview.quote.currency
    effect = commandPreview.direction === 'down' ? 'applies_at_renewal' : 'applies_immediately'
    plan = {
      audience: commandPreview.quote.audience ?? 'personal',
      people: commandPreview.quote.people ?? 1,
      interval: commandPreview.quote.interval,
      units: targetUnits,
      amountMinor: commandPreview.quote.amountMinor,
    }
    canonical = {
      quote: commandPreview.quote,
      amountMinor,
      currency,
      direction: commandPreview.direction,
      effectiveAt: commandPreview.direction === 'down' ? effectiveAt.toISOString() : 'immediate',
    }
  } else if (request.action === 'cancel') {
    if (request.values.when === 'period_end') {
      effectiveAt = sale.renewal!.cycle.periodEnd
      effect = 'ends_at_period_end_without_refund'
    } else {
      effect = 'ends_now_without_refund_and_keeps_files'
      keepUntil =
        sale.renewal!.status === 'retained'
          ? sale.renewal!.keepUntil
          : new Date(now.getTime() + keepMs)
    }
    canonical = {
      when: request.values.when,
      effectiveAt: request.values.when === 'now' ? 'immediate' : effectiveAt.toISOString(),
      amountMinor: 0,
    }
  } else if (request.action === 'refund') {
    const { paymentId, amountMinor: asked } = request.values as RefundValues

    if (!ports.payment || !ports.refundPayment) return failure('sale_unavailable', 503)
    const found = await ports.payment(sale._id, paymentId)

    if (!found) return failure('unknown_payment')
    if (found.status === 'disputed') return failure('payment_disputed')
    if (!['paid', 'refunded', 'refund_pending'].includes(found.status))
      return failure('payment_changed')
    const refundedMinor =
      found.status === 'paid' || found.refundedMinor
        ? returnedMinor(sale, found)
        : found.amountMinor

    if (asked > found.amountMinor - refundedMinor) return failure('amount_too_high')
    amountMinor = asked
    currency = found.currency
    effect = 'money_returned_subscription_unchanged'
    refund = {
      paidMinor: found.amountMinor,
      refundedMinor,
      paidAt: found.date.toISOString(),
    }
    canonical = { paymentId, amountMinor, currency, ...refund }
  } else if (request.action === 'grant_credits') {
    if (!ports.grantCredits) return failure('sale_unavailable', 503)
    effect = 'credits_added'
    credits = (await creditsOf(sale.teamId, ports)) ?? undefined
  } else if (request.action === 'undo_cancel') {
    effect = 'cancellation_removed'
  } else if (request.action === 'suspend') {
    effect = 'operator_suspension'
  } else {
    effect = 'operator_suspension_removed'
  }
  const intent = billingIntent(request, { ...request.values, preview: canonical })
  const fingerprint = billingActionFingerprint(sale, orders, intent, expiresAt)
  const paymentSuspended = orders.some((order) => order.access?.suspendedAt)

  return {
    fingerprint,
    intent,
    effectiveAt,
    amountMinor,
    currency,
    effect,
    ...(plan ? { plan } : {}),
    ...(refund ? { refund } : {}),
    ...(credits ? { credits } : {}),
    ...(request.action === 'resume' ? { paymentSuspended } : {}),
    ...(keepUntil ? { keepUntil } : {}),
    ...(commandPreview ? { commandPreview } : {}),
  }
}

// The sale of one reservation: the command written with it, what the sale side confirmed about
// its checkout, and why it waits when it does. It outlives a released order, so a payment that
// shows up later still finds what it was for. No card, address or name is kept.

import { db } from '@/lib/db'

import type { CloudBillingSnapshot } from '../cloud-commerce/reading'
import type { CloudAllocation, CloudSubscription, RenewalAction } from '../cloud-commerce/renewal'
import type { StockQuote } from '../cloud-stock/commerce'
import type { BillingActionName, CloudBillingAction, ResolutionName } from './billing-action-record'
import type { FailedRefund, OperatorNoticeKind } from './ports'

export type * from './billing-action-record'

export const CLOUD_CHECKOUTS = 'mexerica_cloud_checkouts'
export const CLOUD_SALE_EVENTS = 'mexerica_cloud_sale_events'
export const CLOUD_REFUND_REQUESTS = 'mexerica_cloud_refund_requests'
export const CLOUD_OPERATOR_NOTICES = 'mexerica_cloud_operator_notices'
export const CLOUD_SUBSCRIPTION_ENDINGS = 'mexerica_cloud_subscription_endings'
export const CLOUD_BILLING_ACTIONS = 'mexerica_cloud_billing_actions'

export type BillingCycle = {
  subscriptionId: string
  invoiceId: string
  periodStart: Date
  periodEnd: Date
}

export type CheckoutSession = {
  checkoutId: string
  url: string
  stripeCustomerId: string
  openedAt: Date
  expiresAt: Date
  /** The resume attempt this page was opened for; absent on a purchase or renewal page. */
  resumeKey?: string
}

export type SimulatedInvoice = {
  cycle: BillingCycle
  payment: 'none' | 'pending' | 'paid' | 'unknown'
  stripe: CloudBillingSnapshot['stripe']
  autumn: CloudBillingSnapshot['autumn']
  /** Set when a resumed purchase accepted a newer offer. */
  quote?: StockQuote
  refundedMinor?: number
  createdAt: Date
}

export type SimulatedCheckout = {
  session: CheckoutSession
  state: 'open' | 'complete' | 'expired'
  invoices: SimulatedInvoice[]
  attachKeys: string[]
  refundKeys: string[]
  refundStatus?: 'pending' | 'refunded'
  /** Scheduled plan changes stay separate from the active, paid quote until renewal. */
  scheduledQuote?: StockQuote
  managementActions?: {
    key: string
    kind: Exclude<BillingActionName, ResolutionName>
    credits?: number
    result: {
      status: 'applied' | 'pending' | 'refused'
      effectiveAt?: Date
      amountMinor?: number
    }
  }[]
}

export type RenewalRecord = Pick<
  CloudSubscription,
  'cycle' | 'status' | 'graceUntil' | 'review' | 'keepUntil'
> & {
  allocation: CloudAllocation
  allocations: CloudAllocation[]
  binding: string
  revision: number
  checkedAt: Date
  pending: { id: string; kind: RenewalAction; revision: number; orderId?: string }[]
  delivery?: { id: string; until: Date; actionId?: string }
}

export type CheckoutUnit = {
  orderId: string
  unit: number
  machineId: string
  generation: number
}

export type CloudResumeAttempt = {
  attemptKey: string
  keepUntil: Date
  requestedAt: Date
  status: 'pending' | 'open' | 'complete'
  /** The administrator who opened this payment; only they get its link. */
  userId?: string
  /** What that person accepted. It becomes the purchase's quote when its payment is applied. */
  quote?: StockQuote
}

export type CloudRetentionEmailAttempt = {
  status: 'sending' | 'sent' | 'failed' | 'skipped'
  sendingToken?: string
  sendingUntil?: Date
  retryAfter?: Date
  sentAt?: Date
  skippedAt?: Date
}

export type CheckoutRecord = {
  /** The first unit's order id and the purchase id. */
  _id: string
  teamId: string
  attemptKey: string
  machineId: string
  generation: number
  quote: StockQuote
  /** Fixed customer return destination; the server resolves it to a configured URL. */
  returnTo?: 'web' | 'desktop'
  returnUrl?: string
  resumeAttempt?: CloudResumeAttempt
  /** One provider command at a time; the command itself lives in the idempotent action log. */
  billingActionId?: string
  /** The last one that ended, so an older preview is never confirmed after it. */
  lastBillingActionId?: string
  /** Payments management returns in full, by `paymentIdOf`, from the moment it asks. */
  operatorRefunds?: string[]
  /** A paid expansion still has reserved machines to deliver through the checkout worker. */
  expansionDeliveryPending?: boolean
  /** When the worker last gave this purchase its turn to renew, and to deliver what renewal asked. */
  renewalTriedAt?: Date
  deliveryTriedAt?: Date
  /** A scheduled downgrade is not the purchase quote until the provider renews it. */
  scheduledChange?: { actionId: string; quote: StockQuote }
  /** Preserves payment suspension while an operator's period-end cancellation is scheduled. */
  operatorCancellation?: {
    actionId: string
    priorStatus: RenewalRecord['status']
    when: 'period_end' | 'now'
  }
  retentionEmails?: Record<string, CloudRetentionEmailAttempt>
  /** Exists only while MEXERICA_CLOUD_SALE=simulated. */
  simulated?: SimulatedCheckout
  /** Per-unit reservation identities, retained after release for the management stock view. */
  units?: CheckoutUnit[]
  /** `pending`: never sent. `sent`: asked, result not confirmed yet. */
  phase: 'pending' | 'sent' | 'open' | 'linked' | 'released' | 'closed'
  /** While set and ahead, another run is sending this command. */
  sendingUntil?: Date
  session?: CheckoutSession
  cycle?: BillingCycle
  renewal?: RenewalRecord
  reclaiming?: { orderId: string; at: Date }
  reclaimedAt?: Date
  /** Why it needs reconciliation. The computer stays as it is meanwhile. */
  review?: string
  /** A person took responsibility; automatic delivery stays paused until explicitly resolved. */
  manualReview?: string
  /** First time a sent checkout had no provider session; the operator gets ten minutes of grace. */
  sessionUnconfirmedAt?: Date
  /** First time the provider said paid and its details did not match this purchase. */
  paymentUnconfirmedAt?: Date
  /** Set once before asking the provider; every retry uses the same refund key. */
  refundRequestedAt?: Date
  /** Set only after the provider confirms the refund. */
  refundedAt?: Date
  /** Returns the customer's bank sent back, until a person settles them. */
  failedRefunds?: FailedRefund[]
  /** The ones a person settled: the same event never brings them back. */
  settledRefunds?: string[]
  /** By payment: money a person returned another way, which the provider does not know of. */
  returnedByHand?: Record<string, number>
  /** First provider-confirmed payment time, whether or not the plan was granted. */
  paymentConfirmedAt?: Date
  /** A payment after the retention deadline needs an operator before this machine can move. */
  paymentReview?: string
  /** The renewal already waited for a person when `paymentReview` was set. */
  reviewedBeforePayment?: boolean
  /** Invoices a person settled by hand: they never apply here nor stop the purchase again. */
  settledInvoices?: string[]
  /** First pass that confirmed a retained payment is still unapplied. */
  paymentUnappliedAt?: Date
  /** When payment and plan were first confirmed for this order. */
  confirmedAt?: Date
  /** Set once the provider confirmed the end asked for when its team was deleted. */
  subscriptionEndedAt?: Date
  /** When it was linked or released. */
  closedAt?: Date
  checkedAt: Date
  createdAt: Date
}

export type CloudRefundRequest = {
  /** The purchase/order ID; no team, person, or quote is retained here. */
  _id: string
  checkoutId?: string
  stripeCustomerId?: string
  subscriptionId?: string
  invoiceId?: string
  planId?: string
  planVersion?: number
  paidAt: Date
  requestedAt: Date
  /** The longest unread goes first, so held requests never keep a new one waiting. */
  checkedAt?: Date
  hold?: 'disputed' | 'refund_incomplete' | 'refund_failed'
  /** Exists only while MEXERICA_CLOUD_SALE=simulated, once the purchase itself is erased. */
  simulated?: SimulatedCheckout
}

export type CloudSubscriptionEnding = {
  /** The purchase ID; no team, person, or quote is retained here. */
  _id: string
  requestedAt: Date
  /** A page or a management action under way at the deletion can still bring a payment until then. */
  watchUntil?: Date
  checkedAt?: Date
  /** Exists only while MEXERICA_CLOUD_SALE=simulated, once the purchase itself is erased. */
  simulated?: SimulatedCheckout
}

export type CloudOperatorNotice = {
  _id: string
  kind: OperatorNoticeKind
  orderId: string | null
  createdAt: Date
  sentAt?: Date
  sendingUntil?: Date
  retryAfter?: Date
}

export type CloudStockNoticeState = {
  _id: 'stock-level'
  level: 'normal' | 'low_stock' | 'out_of_stock'
  revision: number
  updatedAt: Date
}

export type SaleSource = 'stripe' | 'autumn'

export type SaleEventRecord = {
  _id: string
  source: SaleSource
  eventId: string
  orderIds: string[]
  renewedOrderIds?: string[]
  receivedAt: Date
}

export const cloudCheckouts = () => db().collection<CheckoutRecord>(CLOUD_CHECKOUTS)
export const cloudSaleEvents = () => db().collection<SaleEventRecord>(CLOUD_SALE_EVENTS)
export const cloudRefundRequests = () => db().collection<CloudRefundRequest>(CLOUD_REFUND_REQUESTS)
export const cloudSubscriptionEndings = () =>
  db().collection<CloudSubscriptionEnding>(CLOUD_SUBSCRIPTION_ENDINGS)
export const cloudBillingActions = () => db().collection<CloudBillingAction>(CLOUD_BILLING_ACTIONS)
export const cloudOperatorNotices = () =>
  db().collection<CloudOperatorNotice>(CLOUD_OPERATOR_NOTICES)
export const cloudStockNoticeState = () =>
  db().collection<CloudStockNoticeState>(CLOUD_OPERATOR_NOTICES)

let indexes: Promise<unknown> | undefined

export function ensureCheckoutIndexes(): Promise<unknown> {
  indexes ??= Promise.all([
    cloudCheckouts().createIndex({ teamId: 1, attemptKey: 1 }, { unique: true }),
    cloudSaleEvents().createIndex({ source: 1, eventId: 1 }, { unique: true }),
  ]).catch((error: unknown) => {
    indexes = undefined
    throw error
  })

  return indexes
}

let billingActionIndexes: Promise<unknown> | undefined

export function ensureBillingActionIndexes(): Promise<unknown> {
  billingActionIndexes ??= cloudBillingActions()
    .createIndex({ status: 1, createdAt: 1 })
    .catch((error: unknown) => {
      billingActionIndexes = undefined
      throw error
    })

  return billingActionIndexes
}

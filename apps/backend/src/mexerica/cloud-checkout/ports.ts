// What the persistent sale needs from outside. No service is behind any of these yet: whoever
// wires one answers with what the provider itself confirms, never with what a browser said.

import type { CheckoutPreview, prepareCloudCheckout } from '../cloud-commerce/checkout'
import type { RegionalOffer } from '../cloud-commerce/offer'
import type { CloudBillingSnapshot } from '../cloud-commerce/reading'
import type { StockOrder } from '../cloud-stock/store'
import type { StockQuote } from '../cloud-stock/commerce'
import type { PlanSelection } from '../plans'
import type { BillingCycle, CheckoutSession, SaleSource } from './store'

export type AttachIntent = NonNullable<ReturnType<typeof prepareCloudCheckout>>

export type ProviderCheckout = CheckoutSession & {
  /** `expired` is terminal: the provider will take no payment through this session. */
  state: 'open' | 'complete' | 'expired'
  /**
   * `none` means the newest invoice has no payment and none under way, such as a renewal that
   * failed for good. For a confirmed purchase it counts only with that newer invoice in `cycle`.
   */
  payment: 'none' | 'pending' | 'paid' | 'unknown'
  cycle: BillingCycle | null
  /** `false` means the provider confirms the subscription ended permanently; pause or missing data is not false. */
  stripe: CloudBillingSnapshot['stripe']
  autumn: CloudBillingSnapshot['autumn']
}

/** An authenticated event. It only says where to look; its content decides nothing. */
export type SaleEvent = {
  id: string
  environment: 'test' | 'live'
  orderId?: string
  invoiceId?: string
  subscriptionId?: string
  stripeCustomerId?: string
  teamId?: string
}

/** Null when the signature does not match the body. */
export type VerifySaleEvent = (rawBody: string, signature: string) => SaleEvent | null

export type OperatorNoticeKind =
  'moved' | 'refund_requested' | 'refunded' | 'needs_person' | 'low_stock' | 'out_of_stock'

export type SalePayment = {
  /** `paymentIdOf` its invoice: the provider's own number never leaves the server. */
  id: string
  /** Returned so far, refunds under way included. */
  refundedMinor?: number
  date: Date
  description: string
  amountMinor: number
  currency: string
  methodKind: string
  lastFour?: string
  status: 'paid' | 'failed' | 'pending' | 'refund_pending' | 'refunded' | 'disputed'
}

export type SalePaymentPage = { payments: SalePayment[]; nextCursor: string | null }

export type FailedRefund = {
  /** Ours, as with payments: the provider's own number never leaves the server. */
  id: string
  paymentId: string
  amountMinor: number
  currency: string
}

/** `returned` also has payments returned in part, which still read as paid. */
export type SalePaymentGroup = 'paid' | 'open' | 'returned'

export type SalePaymentList = {
  payments: (SalePayment & { purchaseId: string })[]
  nextCursor: string | null
}

export type CreditBalance = {
  /** What the plan gives each period; null when it gives none. */
  monthly: { granted: number; remaining: number } | null
  /** Bought or given: they do not end with the period. */
  purchased: number
}

export type PlanChangePreview = {
  quote: StockQuote
  amountMinor: number
  effectiveAt: Date
  direction: 'up' | 'down' | 'same'
}

export type ProviderActionResult = {
  /** `refused` is final: nothing was done and repeating the same request cannot change that. */
  status: 'applied' | 'pending' | 'refused'
  effectiveAt?: Date
  amountMinor?: number
}

export type SalePorts = {
  environment: SaleEvent['environment']
  verify: Record<SaleSource, VerifySaleEvent>
  offer: (order: StockOrder) => Promise<RegionalOffer>
  preview: (order: StockOrder) => Promise<CheckoutPreview>
  /**
   * One attach through Autumn. Repeating its idempotency key must not open a second one. It ends
   * well before a minute: after that another attempt may take the turn. When `signal` aborts, or
   * `intent.resume` is no longer the purchase's attempt, the page is closed for payment and its
   * session is not saved. A resume's session carries its `resumeKey`.
   */
  attach: (intent: AttachIntent, options?: { signal: AbortSignal }) => Promise<void>
  /** Newest invoice of this purchase, never its first invoice; `absent` may still be on its way. */
  find: (orderId: string) => Promise<ProviderCheckout | 'absent'>
  /** Payment data is read from this provider and is never copied into application records. */
  payments?: (purchaseId: string, cursor: string | undefined) => Promise<SalePaymentPage>
  /** Every purchase's payments, newest first. Throws `Invalid billing cursor` for a cursor it did not make. */
  allPayments?: (query: {
    group: SalePaymentGroup | undefined
    cursor: string | undefined
  }) => Promise<SalePaymentList>
  /** The approved offers, one for each audience and number of people. */
  offers?: () => Promise<RegionalOffer[]>
  creditBalance?: (teamId: string) => Promise<CreditBalance>
  unappliedReviewWaitMs?: number
  /**
   * Returns the money of `invoiceId` and of no other invoice. Finds an existing refund for it
   * before creating one (keys may expire), and returns `refunded` only when money is back and the
   * subscription and plan are ended. `refused` is final: the customer's bank sent the money back.
   */
  refund: (
    orderId: string,
    idempotencyKey: string,
    invoiceId?: string,
  ) => Promise<'pending' | 'refunded' | 'refused'>
  /** Every refund of this purchase that the customer's bank sent back. */
  failedRefunds?: (orderId: string) => Promise<FailedRefund[]>
  /** Preview from the approved offer and the provider's proration calculation. */
  previewPlanChange?: (
    order: StockOrder,
    selection: PlanSelection & { interval: StockQuote['interval'] },
    now: Date,
  ) => Promise<PlanChangePreview>
  changePlan?: (
    orderId: string,
    quote: StockQuote,
    effectiveAt: Date,
    amountMinor: number,
    idempotencyKey: string,
  ) => Promise<ProviderActionResult>
  cancel?: (
    orderId: string,
    when: 'period_end' | 'now',
    idempotencyKey: string,
  ) => Promise<ProviderActionResult>
  undoCancel?: (orderId: string, idempotencyKey: string) => Promise<ProviderActionResult>
  suspend?: (orderId: string, idempotencyKey: string) => Promise<ProviderActionResult>
  resume?: (orderId: string, idempotencyKey: string) => Promise<ProviderActionResult>
  /** One payment of this purchase, as the provider has it now. */
  payment?: (orderId: string, paymentId: string) => Promise<SalePayment | null>
  /**
   * Returns part or all of one payment and touches neither the subscription nor the plan. An
   * amount above what is left is `refused`, whatever was checked before. A payment returned in part
   * still reads as `paid`.
   */
  refundPayment?: (
    orderId: string,
    paymentId: string,
    amountMinor: number,
    idempotencyKey: string,
  ) => Promise<ProviderActionResult>
  /** Adds credits to the team's balance, once for each key. */
  grantCredits?: (
    teamId: string,
    orderId: string,
    credits: number,
    idempotencyKey: string,
  ) => Promise<ProviderActionResult>
  /** Only the event kind and, when relevant, purchase id leave this process. */
  notifyOperator: (kind: OperatorNoticeKind, orderId: string | null) => Promise<void>
}

export type RetainedPaymentPort = Pick<
  SalePorts,
  'find' | 'notifyOperator' | 'unappliedReviewWaitMs'
>

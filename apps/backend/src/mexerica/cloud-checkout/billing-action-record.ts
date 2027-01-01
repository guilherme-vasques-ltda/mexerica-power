import type { StockQuote } from '../cloud-stock/commerce'
import type { FailedRefund } from './ports'
import type { CloudRefundRequest, RenewalRecord } from './store'

/** Settled in our records alone; the provider is only read. */
export type ResolutionCommand =
  | {
      action: 'resolve_payment'
      how: 'settled' | 'recheck'
      review: string
      invoiceId: string
    }
  | { action: 'resolve_handoff'; how: 'resume_delivery' | 'close_waiting' }
  | { action: 'retry_refund'; hold: NonNullable<CloudRefundRequest['hold']> }
  /** The money went back outside the provider. `closes` the purchase that waited for it. */
  | { action: 'resolve_refund'; refunds: FailedRefund[]; closes: boolean }

export type ResolutionName = ResolutionCommand['action']

export type BillingActionName =
  | 'change_plan'
  | 'cancel'
  | 'undo_cancel'
  | 'suspend'
  | 'resume'
  | 'refund'
  | 'grant_credits'
  | ResolutionName

export type BillingActionCommand =
  | {
      action: 'change_plan'
      quote: StockQuote
      effectiveAt: Date
      amountMinor: number
      direction: 'up' | 'down' | 'same'
    }
  | { action: 'cancel'; when: 'period_end' | 'now' }
  | { action: 'undo_cancel' | 'suspend' | 'resume' }
  | {
      action: 'refund'
      paymentId: string
      amountMinor: number
      currency: string
      /** Nothing of the payment is left after it. */
      full: boolean
    }
  | { action: 'grant_credits'; credits: number }
  | ResolutionCommand

export type CloudBillingAction = {
  _id: string
  purchaseId: string
  teamId: string
  operatorId: string
  attemptKey: string
  idempotencyKey: string
  fingerprint: string
  reason: string
  command: BillingActionCommand
  /** The subscription's state when the action began, which undoing a cancellation returns to. */
  priorStatus?: RenewalRecord['status']
  status: 'pending' | 'done'
  createdAt: Date
  /** When a suspension last refused new use; the action ends once nothing is left open. */
  suspendingAt?: Date
  completedAt?: Date
  providerResult?: {
    status: 'applied' | 'pending' | 'refused'
    effectiveAt?: Date
    amountMinor?: number
  }
}

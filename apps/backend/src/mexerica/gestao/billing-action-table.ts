import type { BillingActionName } from '../cloud-checkout/store'

/** Add later management-only actions beside this table, without changing these operations. */
export const BILLING_ACTION_TABLE = {
  change_plan: { confirmation: 'billing.change_plan' },
  cancel: { confirmation: 'billing.cancel' },
  undo_cancel: { confirmation: 'billing.undo_cancel' },
  suspend: { confirmation: 'billing.suspend' },
  resume: { confirmation: 'billing.resume' },
  refund: { confirmation: 'billing.refund' },
  grant_credits: { confirmation: 'billing.grant_credits' },
  resolve_payment: { confirmation: 'billing.resolve_payment' },
  resolve_handoff: { confirmation: 'billing.resolve_handoff' },
  resolve_refund: { confirmation: 'billing.resolve_refund' },
  retry_refund: { confirmation: 'billing.retry_refund' },
} satisfies Record<BillingActionName, { confirmation: string }>

export const billingActionName = (value: unknown): BillingActionName | null =>
  typeof value === 'string' && Object.hasOwn(BILLING_ACTION_TABLE, value)
    ? (value as BillingActionName)
    : null

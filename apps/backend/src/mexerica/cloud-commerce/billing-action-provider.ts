import type { BillingActionCommand, CloudBillingAction } from '../cloud-checkout/store'
import type { SalePorts } from '../cloud-checkout/ports'

/** These only move money or credits: the purchase stays as it is, whatever its state. */
export const leavesPurchase = ({ action }: BillingActionCommand) =>
  action === 'refund' || action === 'grant_credits'

/** A refusal ends these. Any other keeps being asked until the provider agrees or a person steps in. */
export const endsWhenRefused = (command: BillingActionCommand) =>
  leavesPurchase(command) || command.action === 'change_plan'

export async function providerAction(action: CloudBillingAction, ports: SalePorts) {
  const command = action.command

  if (command.action === 'change_plan')
    return ports.changePlan?.(
      action.purchaseId,
      command.quote,
      command.effectiveAt,
      command.amountMinor,
      action.idempotencyKey,
    )
  if (command.action === 'cancel')
    return ports.cancel?.(action.purchaseId, command.when, action.idempotencyKey)
  if (command.action === 'undo_cancel')
    return ports.undoCancel?.(action.purchaseId, action.idempotencyKey)
  if (command.action === 'suspend') return ports.suspend?.(action.purchaseId, action.idempotencyKey)
  if (command.action === 'resume') return ports.resume?.(action.purchaseId, action.idempotencyKey)

  if (command.action === 'refund')
    return ports.refundPayment?.(
      action.purchaseId,
      command.paymentId,
      command.amountMinor,
      action.idempotencyKey,
    )
  if (command.action === 'grant_credits')
    return ports.grantCredits?.(
      action.teamId,
      action.purchaseId,
      command.credits,
      action.idempotencyKey,
    )

  throw new Error('This action never goes to the provider')
}

export function historyKind(command: BillingActionCommand) {
  if (command.action === 'change_plan') return 'plan_changed' as const
  if (command.action === 'cancel') return 'cancelled' as const
  if (command.action === 'undo_cancel') return 'cancel_undone' as const
  if (command.action === 'suspend') return 'suspended' as const
  if (command.action === 'refund') return 'refunded' as const
  if (command.action === 'grant_credits') return 'credits_granted' as const

  return 'resumed' as const
}

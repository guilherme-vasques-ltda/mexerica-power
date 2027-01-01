import { createHash } from 'node:crypto'

import type { CheckoutRecord } from '../cloud-checkout/store'
import type { StockOrder } from '../cloud-stock/store'

export type BillingActionIntent = {
  action: string
  values: Record<string, unknown>
  reason: string
  teamName: string
  attemptKey: string
}

export function billingActionFingerprint(
  sale: CheckoutRecord,
  orders: StockOrder[],
  intent: BillingActionIntent,
  expiresAt: Date,
) {
  const state = {
    purchase: {
      id: sale._id,
      teamId: sale.teamId,
      phase: sale.phase,
      quote: sale.quote,
      cycle: sale.renewal?.cycle ?? sale.cycle ?? null,
      renewal: sale.renewal
        ? {
            status: sale.renewal.status,
            revision: sale.renewal.revision,
            keepUntil: sale.renewal.keepUntil ?? null,
          }
        : null,
      billingActionId: sale.billingActionId ?? null,
      lastBillingActionId: sale.lastBillingActionId ?? null,
      expansionDeliveryPending: sale.expansionDeliveryPending ?? false,
      scheduledChange: sale.scheduledChange ?? null,
      operatorCancellation: sale.operatorCancellation ?? null,
      resumeAttempt: sale.resumeAttempt ?? null,
      failedRefunds: sale.failedRefunds ?? null,
      returnedByHand: sale.returnedByHand ?? null,
    },
    computers: orders.map((order) => ({
      id: order._id,
      unit: order.unit ?? 1,
      machineId: order.machineId,
      generation: order.generation,
      status: order.status,
      deviceId: order.deviceId ?? null,
      access: order.access ?? null,
    })),
    intent,
    expiresAt: expiresAt.toISOString(),
  }

  return createHash('sha256').update(JSON.stringify(state)).digest('base64url')
}

export const billingConfirmationContent = (input: {
  teamId: string
  purchaseId: string
  intent: BillingActionIntent
  fingerprint: string
  expiresAt: Date
}) =>
  JSON.stringify([
    input.teamId,
    input.purchaseId,
    input.intent.action,
    input.intent.values,
    input.intent.reason,
    input.intent.teamName,
    input.intent.attemptKey,
    input.fingerprint,
    input.expiresAt.toISOString(),
  ])

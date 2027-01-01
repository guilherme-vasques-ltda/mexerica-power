import { cloudCheckouts } from '@/mexerica/cloud-checkout/store'
import { billingActionFingerprint } from '@/mexerica/cloud-commerce/billing-action-state'
import { startBillingAction } from '@/mexerica/cloud-commerce/billing-action-commands'
import { advancePendingBillingActions } from '@/mexerica/cloud-commerce/billing-action-processing'
import { ordersInPurchase } from '@/mexerica/cloud-stock/orders'

import type { CloudSaleSimulator } from '@/mexerica/cloud-sale-simulator/types'

export async function answerBillingProviderThenCrash(simulator: CloudSaleSimulator, at: Date) {
  const sale = (await cloudCheckouts().findOne({
    teamId: '64b000000000000000000001',
    phase: 'linked',
  }))!
  const orders = await ordersInPurchase(sale._id)
  const quote = {
    ...sale.quote,
    version: sale.quote.version + 1,
    planId: `${sale.quote.planId}-crash-test`,
    priceId: `${sale.quote.priceId}-crash-test`,
    amountMinor: sale.quote.amountMinor + 3,
  }
  const expiresAt = new Date(at.getTime() + 120_000)
  const intent = {
    action: 'change_plan',
    values: {
      audience: quote.audience ?? 'personal',
      people: quote.people ?? 1,
      interval: quote.interval,
      preview: {
        quote,
        amountMinor: 3,
        currency: quote.currency,
        direction: 'up',
        effectiveAt: 'immediate',
      },
    },
    reason: 'crash recovery fixture',
    teamName: 'Fictitious team',
    attemptKey: 'crash-billing-action-1',
  }
  const fingerprint = billingActionFingerprint(sale, orders, intent, expiresAt)
  const started = await startBillingAction({
    purchaseId: sale._id,
    teamId: '64b000000000000000000001',
    operatorId: '64b000000000000000000002',
    attemptKey: intent.attemptKey,
    fingerprint,
    intent,
    expiresAt,
    command: { action: 'change_plan', quote, effectiveAt: at, amountMinor: 3, direction: 'up' },
    now: at,
  })

  if (started.status !== 'started') throw new Error(`Could not save action: ${started.status}`)
  const result = await simulator.ports.changePlan?.(
    sale._id,
    quote,
    at,
    3,
    started.action.idempotencyKey,
  )

  if (result?.status !== 'applied') throw new Error('Provider did not apply the action')
  process.kill(process.pid, 'SIGKILL')
}

export async function recoverBillingActions(
  simulator: CloudSaleSimulator,
  at: Date,
  keepMs: number,
) {
  await advancePendingBillingActions(simulator.ports, at, keepMs)
}

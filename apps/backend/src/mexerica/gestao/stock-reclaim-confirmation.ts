// Taking a machine back is confirmed by the operator's passkey for that machine alone.
import { config } from '@/config'

import { cloudSaleWiring } from '../cloud-sale-simulator/wiring'

import { askChange, takeChange } from './confirmations'

import type { RetainedPaymentPort } from '../cloud-checkout/ports'
import type { ConfirmReclaim, ReclaimDeps } from './stock-reclaim'

const ACTION = 'stock.reclaim'

const confirmReclaim: ConfirmReclaim = async ({ machineId, proof, asker, origin, now }) => {
  if (!proof || typeof proof !== 'object' || Array.isArray(proof)) return false
  const { ticket, response } = proof as Record<string, unknown>
  const taken = await takeChange(asker, { ticket, response, origin }, { actions: [ACTION] }, now)

  return taken?.targetId === machineId
}

/** With the sale off no provider answers, so only a machine with nothing left to read is given back. */
const noProvider: RetainedPaymentPort = {
  find: () => Promise.resolve('absent'),
  notifyOperator: () => Promise.resolve(),
}

const provider = (): RetainedPaymentPort =>
  config.mexericaCloudSale.mode === 'simulated' ? cloudSaleWiring().simulator.ports : noProvider

const paymentPort: RetainedPaymentPort = {
  find: (orderId) => provider().find(orderId),
  notifyOperator: (kind, orderId) => provider().notifyOperator(kind, orderId),
  get unappliedReviewWaitMs() {
    return provider().unappliedReviewWaitMs
  },
}

/** What the running server uses to take a machine back. */
export const reclaimServerDeps = (): ReclaimDeps => ({
  askReclaim: (asker, machineId, now) =>
    askChange(asker, { action: ACTION, targetId: machineId }, now),
  confirmReclaim,
  paymentPort,
})

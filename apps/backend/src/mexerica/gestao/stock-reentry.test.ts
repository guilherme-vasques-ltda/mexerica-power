import { describe, expect, test } from 'bun:test'

import { stockView } from './stock-view'

import type { StockMachine, StockOrder } from '../cloud-stock/store'

const NOW = new Date('2099-01-01T00:00:00Z')
const MACHINE_ID = '11111111-2222-4333-8444-555555555555'
const QUOTE = {
  offerId: 'box-4x8-v1',
  version: 1,
  billingCountry: 'ZZ',
  currency: 'xxx',
  amountMinor: 1,
  interval: 'month' as const,
  planId: 'plan-test',
  priceId: 'price-test',
}

const closedOrder: StockOrder = {
  _id: 'closed-order',
  teamId: 'first-team',
  userId: 'first-user',
  quote: QUOTE,
  attemptKey: 'first-attempt',
  machineId: MACHINE_ID,
  generation: 2,
  status: 'closed',
  createdAt: NOW,
  closedAt: NOW,
}

const closedSale = {
  orderId: closedOrder._id,
  machineId: MACHINE_ID,
  state: 'closed' as const,
  payment: 'confirmed' as const,
  blockedBy: null,
  createdAt: NOW,
  checkoutOpenedAt: NOW,
  confirmedAt: NOW,
  closedAt: NOW,
}

const machine = (change: Partial<StockMachine> = {}): StockMachine => ({
  _id: MACHINE_ID,
  provider: 'provider-a',
  providerRef: 'contract-001',
  region: 'eu',
  generation: 2,
  verified: false,
  blocked: false,
  healthy: false,
  lastSignalAt: NOW,
  createdAt: NOW,
  ...change,
})

describe('stock view after reclaim', () => {
  test('keeps closed history without letting it set the machine state', () => {
    const reentry = stockView(
      {
        machines: [machine({ reentryRequired: true, reentryGeneration: 2 })],
        orders: [closedOrder],
      },
      [closedSale],
      new Set(),
      NOW,
    )

    expect(reentry.machines[0]?.state).toBe('reentry')
    expect(reentry.orders).toMatchObject([{ status: 'closed', checkout: 'closed' }])

    const free = stockView(
      { machines: [machine({ verified: true, healthy: true })], orders: [closedOrder] },
      [closedSale],
      new Set([MACHINE_ID]),
      NOW,
    )

    expect(free.machines[0]?.state).toBe('available')
    expect(free.orders).toMatchObject([{ status: 'closed', checkout: 'closed' }])
  })

  test('a new active order owns the machine while the old order remains history', () => {
    const activeOrder: StockOrder = {
      ...closedOrder,
      _id: 'second-order',
      teamId: 'second-team',
      userId: 'second-user',
      attemptKey: 'second-attempt',
      generation: 3,
      status: 'linked',
      closedAt: undefined,
    }
    const view = stockView(
      {
        machines: [
          machine({ generation: 3, verified: true, healthy: true, orderId: activeOrder._id }),
        ],
        orders: [closedOrder, activeOrder],
      },
      [closedSale],
      new Set(),
      NOW,
    )

    expect(view.machines[0]?.state).toBe('linked')
    expect(view.orders).toMatchObject([{ status: 'closed' }, { status: 'linked' }])
  })
})

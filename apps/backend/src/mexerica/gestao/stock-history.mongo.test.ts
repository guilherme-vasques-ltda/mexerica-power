import { randomUUID } from 'node:crypto'

import { afterAll, beforeAll, beforeEach, describe, expect, test } from 'bun:test'

import { closeDb, connectDb } from '@/lib/db'

import { cloudCheckouts, ensureCheckoutIndexes } from '../cloud-checkout/store'
import { saleSummaries } from '../cloud-checkout/summary'
import { stockMachines, stockOrders, ensureStockIndexes } from '../cloud-stock/store'

import { gestaoAudit } from './audit'
import { stockView } from './stock-view'
import { listStock } from '../cloud-stock/operator'

import type { CheckoutRecord } from '../cloud-checkout/store'
import type { StockMachine, StockOrder } from '../cloud-stock/store'

const enabled = Boolean(process.env.TEST_MONGODB_URI)
const NOW = new Date('2099-01-01T00:00:00Z')
const OPERATOR_ID = `operator-${randomUUID()}`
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
const orderIds: string[] = []
const machineIds: string[] = []
const teamIds: string[] = []

async function clean() {
  await Promise.all([
    cloudCheckouts().deleteMany({ _id: { $in: orderIds } }),
    stockOrders().deleteMany({ _id: { $in: orderIds } }),
    stockMachines().deleteMany({ _id: { $in: machineIds } }),
    gestaoAudit().deleteMany({ operatorId: OPERATOR_ID }),
  ])
  orderIds.length = 0
  machineIds.length = 0
  teamIds.length = 0
}

describe.skipIf(!enabled)('stock history limit', () => {
  beforeAll(async () => {
    await connectDb()
    await Promise.all([ensureCheckoutIndexes(), ensureStockIndexes()])
  })

  beforeEach(clean)

  afterAll(async () => {
    await clean()
    await closeDb()
  })

  test('closed history does not crowd active orders out of the stock page', async () => {
    const machineId = randomUUID()
    const activeId = randomUUID()
    const activeTeam = randomUUID()
    const active: StockOrder = {
      _id: activeId,
      teamId: activeTeam,
      userId: randomUUID(),
      quote: QUOTE,
      attemptKey: 'active-attempt',
      machineId,
      generation: 2,
      status: 'linked',
      createdAt: new Date(NOW.getTime() - 100_000),
      linkedAt: NOW,
      deviceId: randomUUID(),
    }
    const machine: StockMachine = {
      _id: machineId,
      provider: 'provider-a',
      providerRef: 'contract-active',
      region: 'eu',
      generation: 2,
      orderId: activeId,
      verified: true,
      blocked: false,
      healthy: true,
      lastSignalAt: NOW,
      createdAt: NOW,
    }
    const activeSale: CheckoutRecord = {
      _id: activeId,
      teamId: activeTeam,
      attemptKey: active.attemptKey,
      machineId,
      generation: active.generation,
      quote: QUOTE,
      phase: 'linked',
      checkedAt: NOW,
      createdAt: active.createdAt,
    }
    const historicalOrders: StockOrder[] = Array.from({ length: 501 }, (_, index) => {
      const id = randomUUID()
      const historyMachine = index === 0 ? machineId : randomUUID()

      return {
        _id: id,
        teamId: randomUUID(),
        userId: randomUUID(),
        quote: QUOTE,
        attemptKey: `closed-${String(index)}`,
        machineId: historyMachine,
        generation: 1,
        status: 'closed',
        createdAt: new Date(NOW.getTime() + index + 1),
        closedAt: NOW,
      }
    })
    const historicalSales: CheckoutRecord[] = historicalOrders.map((order) => ({
      _id: order._id,
      teamId: order.teamId,
      attemptKey: order.attemptKey,
      machineId: order.machineId,
      generation: order.generation,
      quote: QUOTE,
      phase: 'closed',
      reclaimedAt: NOW,
      checkedAt: NOW,
      createdAt: order.createdAt,
    }))
    const allOrders = [active, ...historicalOrders]

    orderIds.push(...allOrders.map(({ _id }) => _id))
    machineIds.push(machineId)
    teamIds.push(activeTeam, ...historicalOrders.map(({ teamId }) => teamId))
    await stockMachines().insertOne(machine)
    await stockOrders().insertMany(allOrders)
    await cloudCheckouts().insertMany([activeSale, ...historicalSales])
    await expect(
      stockOrders().insertOne({
        ...active,
        _id: randomUUID(),
        teamId: randomUUID(),
        attemptKey: 'duplicate-active-machine',
        generation: 3,
      }),
    ).rejects.toMatchObject({ code: 11000 })

    const stock = await listStock({ id: OPERATOR_ID, role: 'owner' }, NOW)
    const sales = await saleSummaries(1)
    const view = stockView(stock, sales, new Set(), NOW)

    expect(stock.orders.map(({ _id }) => _id)).toEqual([activeId])
    expect(sales.map(({ orderId }) => orderId)).toContain(activeId)
    expect(sales.some(({ state }) => state === 'closed')).toBe(true)
    expect(view.machines[0]?.state).toBe('linked')
    expect(view.orders.map(({ status }) => status)).toContain('closed')
    expect(view.orders.map(({ status }) => status)).toContain('linked')
  })
})

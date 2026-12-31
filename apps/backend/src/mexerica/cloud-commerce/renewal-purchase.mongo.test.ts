import { randomUUID } from 'node:crypto'

import { afterAll, beforeAll, beforeEach, describe, expect, test } from 'bun:test'
import { ObjectId } from 'mongodb'

import { closeDb, connectDb, db } from '@/lib/db'

import { applyRenewalAccess } from '../cloud-binding/renewal-access'
import { ensureCheckoutIndexes, cloudCheckouts } from '../cloud-checkout/store'
import { ensureStockIndexes, stockMachines, stockOrders } from '../cloud-stock/store'

import { deliverRenewalAction } from './renewal-delivery'
import { advanceCloudRenewal } from './renewal-events'
import { readLinkedSubscription } from './renewal-state'

import type { CheckoutRecord } from '../cloud-checkout/store'
import type { StockQuote } from '../cloud-stock/commerce'
import type { StockOrder } from '../cloud-stock/store'
import type { RenewalPorts } from './renewal-events'
import type { SessionDeps } from '../cloud-binding/sessions'

const enabled = Boolean(process.env.TEST_MONGODB_URI)
const BASE = new Date('2099-03-20T12:00:00.000Z')
const at = (minutes: number) => new Date(BASE.getTime() + minutes * 60_000)
const teamIds: ObjectId[] = []
const quote: StockQuote = {
  offerId: 'synthetic-offer',
  version: 1,
  billingCountry: 'BR',
  currency: 'brl',
  amountMinor: 15,
  interval: 'year',
  planId: 'synthetic-plan',
  priceId: 'synthetic-year',
  units: 3,
}
const initialCycle = {
  subscriptionId: 'synthetic-subscription',
  invoiceId: 'synthetic-invoice-initial',
  periodStart: at(-20),
  periodEnd: at(0),
}
const session = {
  checkoutId: 'synthetic-checkout',
  url: 'https://checkout.invalid/synthetic',
  stripeCustomerId: 'synthetic-customer',
  openedAt: at(-19),
  expiresAt: at(-1),
}
const applySessions = {
  bus: { publish: async () => undefined },
  presence: { get: async () => null },
} as unknown as SessionDeps

async function makePurchase(units: number, legacy = false) {
  const team = new ObjectId()
  const userId = new ObjectId().toHexString()
  const purchaseId = randomUUID()
  const machineDocs = Array.from({ length: units }, () => ({
    _id: randomUUID(),
    provider: 'synthetic-provider',
    providerRef: randomUUID(),
    region: 'eu',
    generation: 1,
    verified: true,
    blocked: false,
    healthy: true,
    lastSignalAt: at(0),
    size: { vcpus: 4, memoryGb: 8, diskGb: 80 },
    createdAt: at(-20),
  }))
  const oldQuote = { ...quote }

  delete oldQuote.units
  const orders: StockOrder[] = machineDocs.map((machine, index) => ({
    _id: index === 0 ? purchaseId : randomUUID(),
    ...(legacy ? {} : { purchaseId, unit: index + 1 }),
    teamId: team.toHexString(),
    userId,
    attemptKey: 'synthetic-attempt',
    machineId: machine._id,
    generation: 1,
    quote: legacy ? oldQuote : quote,
    status: 'linked',
    deviceId: randomUUID(),
    createdAt: at(-20),
    linkedAt: at(-19),
  }))

  teamIds.push(team)
  await db().collection('teams').insertOne({ _id: team })
  await stockMachines().insertMany(
    machineDocs.map((machine, index) => ({ ...machine, orderId: orders[index]!._id })),
  )
  await stockOrders().insertMany(orders)

  const sale: CheckoutRecord = {
    _id: purchaseId,
    teamId: team.toHexString(),
    attemptKey: 'synthetic-attempt',
    machineId: orders[0]!.machineId,
    generation: 1,
    quote: legacy ? oldQuote : quote,
    ...(legacy
      ? {}
      : {
          units: orders.map((order, index) => ({
            orderId: order._id,
            unit: index + 1,
            machineId: order.machineId,
            generation: order.generation,
          })),
        }),
    phase: 'linked',
    session,
    cycle: initialCycle,
    confirmedAt: at(-18),
    checkedAt: at(-1),
    createdAt: at(-20),
  }

  await cloudCheckouts().insertOne(sale)

  return { team, orders, purchaseId, sale }
}

function renewalPorts(orders: StockOrder[], teamId: string): RenewalPorts {
  const order = orders[0]!
  const cycle = {
    subscriptionId: initialCycle.subscriptionId,
    invoiceId: 'synthetic-invoice-renewed',
    periodStart: initialCycle.periodEnd,
    periodEnd: at(1_440),
  }

  return {
    graceMs: 0,
    read: async () => ({
      cycle,
      stripe: {
        ...cycle,
        orderId: order._id,
        customerId: session.stripeCustomerId,
        quote: order.quote,
        amountPaidMinor: order.quote.amountMinor,
        paidAt: at(0),
        settlement: 'paid',
        subscriptionActive: true,
      },
      autumn: {
        ...cycle,
        customerId: teamId,
        planId: order.quote.planId,
        version: order.quote.version,
        granted: true,
      },
    }),
  }
}

async function deliverAll(purchaseId: string, count: number, now: Date) {
  const delivered: string[] = []

  for (let index = 0; index < count; index++) {
    const applied = await deliverRenewalAction(
      purchaseId,
      async (command) => {
        await applyRenewalAccess(command, now, applySessions)
        delivered.push(command.orderId)
      },
      now,
      60_000,
    )

    expect(applied).toBe(true)
  }

  expect(await deliverRenewalAction(purchaseId, async () => undefined, now, 60_000)).toBe(false)

  return delivered
}

describe.skipIf(!enabled)('purchase-wide renewals and legacy orders', () => {
  beforeAll(async () => {
    await connectDb()
    await ensureStockIndexes()
    await ensureCheckoutIndexes()
  })

  beforeEach(async () => {
    await Promise.all([
      stockMachines().deleteMany({}),
      stockOrders().deleteMany({}),
      cloudCheckouts().deleteMany({}),
    ])
  })

  afterAll(async () => {
    await Promise.all([
      stockMachines().deleteMany({}),
      stockOrders().deleteMany({}),
      cloudCheckouts().deleteMany({}),
      db()
        .collection('teams')
        .deleteMany({ _id: { $in: teamIds } }),
    ])
    await closeDb()
  })

  test('suspension and resume apply once to each unit in a purchase', async () => {
    const purchase = await makePurchase(3)

    expect(
      await advanceCloudRenewal(purchase.purchaseId, { graceMs: 0, read: async () => null }, at(0)),
    ).toBe(true)
    const suspended = await deliverAll(purchase.purchaseId, 3, at(1))

    expect(new Set(suspended)).toEqual(new Set(purchase.orders.map((order) => order._id)))
    const suspendedOrders = await stockOrders()
      .find({ $or: [{ purchaseId: purchase.purchaseId }, { _id: purchase.purchaseId }] })
      .toArray()

    expect(
      suspendedOrders.every((order) => order.access?.suspendedAt?.getTime() === at(1).getTime()),
    ).toBe(true)
    await Promise.all(
      purchase.orders.map((order) =>
        stockMachines().updateOne({ _id: order.machineId }, { $set: { lastSignalAt: at(2) } }),
      ),
    )

    expect(
      await advanceCloudRenewal(
        purchase.purchaseId,
        renewalPorts(purchase.orders, purchase.team.toHexString()),
        at(2),
      ),
    ).toBe(true)
    const resumed = await deliverAll(purchase.purchaseId, 3, at(2))
    const resumedOrders = await stockOrders().find({ purchaseId: purchase.purchaseId }).toArray()

    expect(new Set(resumed)).toEqual(new Set(purchase.orders.map((order) => order._id)))
    expect(
      resumedOrders.every((order) => order.access?.revision === 2 && !order.access.suspendedAt),
    ).toBe(true)
    expect(
      await advanceCloudRenewal(
        purchase.purchaseId,
        renewalPorts(purchase.orders, purchase.team.toHexString()),
        at(3),
      ),
    ).toBe(true)
    expect(
      (await cloudCheckouts().findOne({ _id: purchase.purchaseId }))?.renewal?.pending,
    ).toEqual([])
  })

  test('an old one-unit order without purchaseId or unit still reads, renews, and suspends', async () => {
    const purchase = await makePurchase(1, true)
    const sale = purchase.sale
    const resumedCycle = renewalPorts(purchase.orders, purchase.team.toHexString())
    const initial = await readLinkedSubscription(sale, 0)

    expect(initial?.subscription.status).toBe('active')
    expect(await advanceCloudRenewal(purchase.purchaseId, resumedCycle, at(0))).toBe(true)
    const renewed = await cloudCheckouts().findOne({ _id: purchase.purchaseId })

    expect(renewed?.renewal?.cycle).toEqual(
      expect.objectContaining({ invoiceId: 'synthetic-invoice-renewed' }),
    )
    expect(renewed?.renewal?.pending).toEqual([])
    expect(
      await advanceCloudRenewal(
        purchase.purchaseId,
        { graceMs: 0, read: async () => null },
        at(1_440),
      ),
    ).toBe(true)
    const suspended = await deliverAll(purchase.purchaseId, 1, at(1_441))
    const order = await stockOrders().findOne({ _id: purchase.orders[0]!._id })

    expect(suspended).toEqual([purchase.orders[0]!._id])
    expect(order).toMatchObject({ status: 'linked', access: { revision: 2 } })
    expect(order?.access?.suspendedAt).toEqual(at(1_441))
  })
})

import { afterAll, beforeAll, beforeEach, describe, expect, test } from 'bun:test'
import { ObjectId } from 'mongodb'

import { agentDevices } from '@/lib/agent/devices/store'
import { closeDb, connectDb, db } from '@/lib/db'

import { offerAvailable, receiveSignal, registerMachine } from '../cloud-stock/machines'
import { reserveMachine } from '../cloud-stock/orders'
import { migrateStockOrders, STOCK_OFFER, stockMachines, stockOrders } from '../cloud-stock/store'
import { customerSubscription } from '../cloud-customer/status'
import { stockView } from '../gestao/stock-view'
import { CLOUD_STOCK_TEAM_DATA } from '../team-data/cloud-stock-data'

import { receiveSaleEvent } from './events'
import { advanceCheckout } from './reconcile'
import { requestAndProcessRefund } from './refund'
import { recordRefundRequest } from './refund-state'
import { reserveForCheckout } from './reserve'
import {
  CLOUD_REFUND_REQUESTS,
  cloudCheckouts,
  cloudOperatorNotices,
  cloudRefundRequests,
  cloudStockNoticeState,
  cloudSaleEvents,
} from './store'
import { saleSummaries } from './summary'
import { advancePendingCheckouts } from './worker'

import type { StockQuote } from '../cloud-stock/commerce'
import type { StockOrder } from '../cloud-stock/store'
import type { AttachIntent, ProviderCheckout, SaleEvent, SalePorts } from './ports'

const enabled = Boolean(process.env.TEST_MONGODB_URI)
const NOW = new Date('2099-03-20T12:00:00.000Z')
const at = (minutes: number) => new Date(NOW.getTime() + minutes * 60_000)
const teams: ObjectId[] = []
let migratedLegacy: StockOrder | null = null
let hasOnlyCompoundTeamIndex = false
const quote: StockQuote = {
  offerId: STOCK_OFFER.id,
  version: 1,
  billingCountry: 'BR',
  currency: 'brl',
  amountMinor: 15,
  interval: 'month',
  planId: 'plan-synthetic',
  priceId: 'price-month-synthetic',
  units: 3,
}

async function fictitiousTeam() {
  const id = new ObjectId()
  const userId = new ObjectId()

  teams.push(id)
  await db()
    .collection('teams')
    .insertOne({
      _id: id,
      name: 'Synthetic team',
      ownerID: userId,
      members: [{ userId, role: 'ADMINISTRATOR', joinedAt: NOW }],
      createdAt: NOW,
      updatedAt: NOW,
    })

  return { teamId: id.toHexString(), userId: userId.toHexString() }
}

async function readyMachine() {
  const id = await registerMachine(
    { provider: 'synthetic-provider', providerRef: crypto.randomUUID(), region: 'eu' },
    NOW,
  )

  await stockMachines().updateOne({ _id: id }, { $set: { verified: true } })
  await receiveSignal(
    { machineId: id, generation: 1, healthy: true, size: { vcpus: 4, memoryGb: 8, diskGb: 80 } },
    NOW,
  )

  return id
}

const report = (machineId: string, now: Date, healthy = true) =>
  receiveSignal(
    { machineId, generation: 1, healthy, size: { vcpus: 4, memoryGb: 8, diskGb: 80 } },
    now,
  )

function saleSide(teamId: string, purchaseQuote = quote) {
  const attached: AttachIntent[] = []
  const notices: { kind: Parameters<SalePorts['notifyOperator']>[0]; orderId: string | null }[] = []
  const findCalls: string[] = []
  const refundCalls: { orderId: string; idempotencyKey: string }[] = []
  const refundState = { result: 'pending' as 'pending' | 'refunded', failures: 0 }
  const noticeState = {
    failures: 0,
    failKind: null as Parameters<SalePorts['notifyOperator']>[0] | null,
  }
  const sessions = new Map<string, ProviderCheckout>()
  const cycle = {
    subscriptionId: 'subscription-synthetic',
    invoiceId: 'invoice-synthetic',
    periodStart: at(2),
    periodEnd: at(43_202),
  }
  const offer = {
    offerId: quote.offerId,
    planId: quote.planId,
    version: quote.version,
    units: purchaseQuote.units ?? 1,
    local: {
      country: 'BR',
      currency: 'brl',
      priceId: quote.priceId,
      amountMinor: purchaseQuote.amountMinor,
    },
    international: {
      countries: ['PT'],
      currency: 'usd',
      priceId: 'price-international-synthetic',
      amountMinor: 30,
    },
    localMinorPerInternationalUnit: 200,
    yearly: {
      local: {
        country: 'BR',
        currency: 'brl',
        priceId: 'price-year-synthetic',
        amountMinor: 150,
      },
      international: {
        countries: ['PT'],
        currency: 'usd',
        priceId: 'price-international-year-synthetic',
        amountMinor: 300,
      },
      planId: 'plan-year-synthetic',
      localMinorPerInternationalUnit: 200,
    },
  }
  const verify = (rawBody: string, signature: string) =>
    signature === 'good' ? (JSON.parse(rawBody) as SaleEvent) : null
  const ports: SalePorts = {
    environment: 'test',
    verify: { stripe: verify, autumn: verify },
    offer: async () => offer,
    preview: async (order) => ({
      orderId: order._id,
      teamId: order.teamId,
      generation: order.generation,
      expiryEnforced: true,
      market: { billingCountry: 'BR', lockedCurrency: null },
      quote: order.quote,
    }),
    attach: async (intent) => {
      const orderId = intent.attach.checkoutSessionParams.clientReferenceId

      attached.push(intent)
      sessions.set(orderId, {
        checkoutId: `session-${orderId}`,
        url: 'https://checkout.invalid/synthetic',
        stripeCustomerId: `customer-${teamId}`,
        openedAt: at(1),
        expiresAt: at(31),
        state: 'open',
        payment: 'none',
        cycle: null,
        stripe: null,
        autumn: null,
      })
    },
    find: async (orderId) => {
      findCalls.push(orderId)

      return sessions.get(orderId) ?? 'absent'
    },
    refund: async (orderId, idempotencyKey) => {
      refundCalls.push({ orderId, idempotencyKey })
      if (refundState.failures) {
        refundState.failures--
        throw new Error('Synthetic refund failure')
      }

      if (refundState.result === 'refunded') {
        const session = sessions.get(orderId)

        if (session?.stripe)
          sessions.set(orderId, {
            ...session,
            stripe: { ...session.stripe, settlement: 'refunded', subscriptionActive: false },
            autumn: session.autumn ? { ...session.autumn, granted: false } : null,
          })
      }

      return refundState.result
    },
    notifyOperator: async (kind, orderId) => {
      if (noticeState.failures && (!noticeState.failKind || noticeState.failKind === kind)) {
        noticeState.failures--
        throw new Error('Synthetic notice failure')
      }
      notices.push({ kind, orderId })
    },
  }
  const change = (orderId: string, next: Partial<ProviderCheckout>) =>
    sessions.set(orderId, { ...sessions.get(orderId)!, ...next })
  const pay = (purchaseId: string) => {
    const session = sessions.get(purchaseId)

    if (!session) throw new Error('Missing synthetic checkout')
    sessions.set(purchaseId, {
      ...session,
      state: 'complete',
      payment: 'paid',
      cycle,
      stripe: {
        ...cycle,
        orderId: purchaseId,
        customerId: session.stripeCustomerId,
        quote: purchaseQuote,
        amountPaidMinor: purchaseQuote.amountMinor,
        paidAt: at(3),
        settlement: 'paid',
        subscriptionActive: true,
      },
      autumn: {
        ...cycle,
        customerId: teamId,
        planId: quote.planId,
        version: quote.version,
        granted: true,
      },
    })
  }

  const refund = (purchaseId: string) => {
    const session = sessions.get(purchaseId)

    if (!session?.stripe) throw new Error('Missing synthetic payment')
    sessions.set(purchaseId, {
      ...session,
      stripe: { ...session.stripe, settlement: 'refunded', subscriptionActive: false },
      autumn: session.autumn ? { ...session.autumn, granted: false } : null,
    })
  }

  return {
    ports,
    attached,
    change,
    pay,
    refund,
    notices,
    findCalls,
    noticeState,
    refundCalls,
    refundState,
    cycle,
    sessions,
  }
}

async function payPurchase(purchaseId: string, ports: SalePorts, now = at(4)) {
  const event = JSON.stringify({
    id: `payment-${purchaseId}`,
    environment: 'test',
    orderId: purchaseId,
  })

  return receiveSaleEvent('stripe', event, 'good', ports, now)
}

async function paidWaitingPurchase(attemptKey: string) {
  const machineId = await readyMachine()
  const purchaseQuote = { ...quote, units: 1 }
  const team = await fictitiousTeam()
  const sale = saleSide(team.teamId, purchaseQuote)
  const purchase = await reserveForCheckout(
    { ...team, attemptKey, quote: purchaseQuote, expiresAt: at(60) },
    NOW,
  )

  await stockMachines().updateOne({ _id: machineId }, { $set: { healthy: false } })
  await advanceCheckout(purchase._id, sale.ports, at(1))
  sale.pay(purchase._id)
  await payPurchase(purchase._id, sale.ports)
  await advanceCheckout(purchase._id, sale.ports, at(14))

  return { purchase, sale, machineId }
}

async function releasedPurchase(attemptKey: string) {
  await readyMachine()
  const purchaseQuote = { ...quote, units: 1 }
  const team = await fictitiousTeam()
  const sale = saleSide(team.teamId, purchaseQuote)
  const purchase = await reserveForCheckout(
    { ...team, attemptKey, quote: purchaseQuote, expiresAt: at(2) },
    NOW,
  )

  await advanceCheckout(purchase._id, sale.ports, at(1))
  sale.change(purchase._id, { state: 'expired' })
  await advanceCheckout(purchase._id, sale.ports, at(3))

  return { purchase, sale, team }
}

describe.skipIf(!enabled)('multi-unit cloud purchases', () => {
  beforeAll(async () => {
    await connectDb()
    await stockOrders().deleteMany({})
    await stockOrders().createIndex({ teamId: 1 }, { unique: true })
    const legacy: StockOrder = {
      _id: crypto.randomUUID(),
      teamId: new ObjectId().toHexString(),
      userId: new ObjectId().toHexString(),
      attemptKey: 'legacy-synthetic',
      machineId: crypto.randomUUID(),
      generation: 1,
      quote: {
        offerId: STOCK_OFFER.id,
        version: 1,
        billingCountry: 'BR',
        currency: 'brl',
        amountMinor: 15,
        interval: 'month',
        planId: 'legacy-plan-synthetic',
        priceId: 'legacy-price-synthetic',
      },
      status: 'reserved',
      createdAt: NOW,
    }

    await stockOrders().insertOne(legacy)
    await migrateStockOrders()
    migratedLegacy = await stockOrders().findOne({ _id: legacy._id })
    const indexes = await stockOrders().listIndexes().toArray()

    hasOnlyCompoundTeamIndex =
      indexes.some((index) => index.unique && index.key.teamId === 1 && index.key.unit === 1) &&
      !indexes.some(
        (index) => index.unique && Object.keys(index.key).length === 1 && index.key.teamId === 1,
      )
  })

  beforeEach(async () => {
    await Promise.all([
      stockMachines().deleteMany({}),
      stockOrders().deleteMany({}),
      cloudCheckouts().deleteMany({}),
      cloudOperatorNotices().deleteMany({}),
      cloudRefundRequests().deleteMany({}),
      cloudSaleEvents().deleteMany({}),
      agentDevices().deleteMany({ 'box.provider': 'stock' }),
    ])
  })

  afterAll(async () => {
    await Promise.all([
      stockMachines().deleteMany({}),
      stockOrders().deleteMany({}),
      cloudCheckouts().deleteMany({}),
      cloudOperatorNotices().deleteMany({}),
      cloudRefundRequests().deleteMany({}),
      cloudSaleEvents().deleteMany({}),
      agentDevices().deleteMany({ 'box.provider': 'stock' }),
      db()
        .collection('teams')
        .deleteMany({ _id: { $in: teams } }),
    ])
    await closeDb()
  })

  test('the old unique team index and one-unit row migrate without collisions', () => {
    expect(hasOnlyCompoundTeamIndex).toBe(true)
    expect(migratedLegacy).toMatchObject({
      purchaseId: migratedLegacy?._id,
      unit: 1,
      quote: { units: 1 },
    })
  })

  test('three requested units reserve nothing when only two are eligible', async () => {
    const team = await fictitiousTeam()

    await Promise.all([readyMachine(), readyMachine()])

    expect(await offerAvailable(NOW, 3)).toBe(false)
    expect(await offerAvailable(NOW, 2)).toBe(true)
    await expect(
      reserveMachine({ ...team, attemptKey: 'three-synthetic', quote }, NOW),
    ).rejects.toMatchObject({ code: 'out_of_stock' })
    expect(await stockOrders().countDocuments()).toBe(0)
    expect(await stockMachines().countDocuments({ orderId: { $exists: true } })).toBe(0)
  })

  test('two teams racing for the last three machines leave one whole purchase', async () => {
    await Promise.all([readyMachine(), readyMachine(), readyMachine()])
    const buyers = await Promise.all([fictitiousTeam(), fictitiousTeam()])
    const results = await Promise.allSettled(
      buyers.map((team, index) =>
        reserveMachine({ ...team, attemptKey: `race-${String(index)}`, quote }, NOW),
      ),
    )

    expect(results.filter((result) => result.status === 'fulfilled')).toHaveLength(1)
    expect(results.filter((result) => result.status === 'rejected')).toHaveLength(1)
    expect(await stockOrders().countDocuments()).toBe(3)
    const orders = await stockOrders().find().toArray()

    expect([...new Set(orders.map((order) => order.machineId))]).toHaveLength(3)
    expect([...new Set(orders.map((order) => order.purchaseId))]).toHaveLength(1)
    expect(orders.map((order) => order.unit).sort((left, right) => left! - right!)).toEqual([
      1, 2, 3,
    ])
  })

  test('one confirmed event links all three units and the same event is safe twice', async () => {
    await Promise.all([readyMachine(), readyMachine(), readyMachine()])
    const team = await fictitiousTeam()
    const sale = saleSide(team.teamId)
    const first = await reserveForCheckout(
      { ...team, attemptKey: 'purchase-synthetic', quote, expiresAt: at(60) },
      NOW,
    )
    const units = await stockOrders().find({ purchaseId: first._id }).sort({ unit: 1 }).toArray()

    expect(units.map(({ unit }) => unit)).toEqual([1, 2, 3])
    expect(await cloudCheckouts().countDocuments()).toBe(1)
    expect((await cloudCheckouts().findOne({ _id: first._id }))?.units).toHaveLength(3)
    await advanceCheckout(first._id, sale.ports, at(1))
    sale.pay(first._id)
    await Promise.all(units.map((unit) => report(unit.machineId, at(4))))
    expect(await payPurchase(first._id, sale.ports)).toEqual([first._id])
    expect(await payPurchase(first._id, sale.ports)).toEqual([first._id])

    expect(await stockOrders().countDocuments({ status: 'linked' })).toBe(3)
    expect(await agentDevices().countDocuments({ 'box.provider': 'stock' })).toBe(3)
    expect(await cloudSaleEvents().countDocuments()).toBe(1)
    expect((await cloudCheckouts().findOne({ _id: first._id }))?.phase).toBe('linked')
  })

  test('one unhealthy unit waits while the others link, then links on the repeated event', async () => {
    const machineIds = await Promise.all([readyMachine(), readyMachine(), readyMachine()])
    const team = await fictitiousTeam()
    const sale = saleSide(team.teamId)
    const first = await reserveForCheckout(
      { ...team, attemptKey: 'partial-synthetic', quote, expiresAt: at(60) },
      NOW,
    )
    const unhealthy = await stockOrders().findOne({ purchaseId: first._id, unit: 2 })

    await stockMachines().updateOne({ _id: unhealthy!.machineId }, { $set: { healthy: false } })
    await advanceCheckout(first._id, sale.ports, at(1))
    sale.pay(first._id)
    await Promise.all(
      machineIds.filter((id) => id !== unhealthy!.machineId).map((id) => report(id, at(4))),
    )
    await payPurchase(first._id, sale.ports)

    const waiting = await stockOrders().findOne({ _id: unhealthy!._id })

    expect(await stockOrders().countDocuments({ status: 'linked' })).toBe(2)
    expect(waiting).toMatchObject({ status: 'reserved', linkIssue: 'machine_unavailable' })
    expect((await cloudCheckouts().findOne({ _id: first._id }))?.phase).toBe('open')

    await report(unhealthy!.machineId, at(5))
    await payPurchase(first._id, sale.ports, at(5))

    expect(await stockOrders().countDocuments({ status: 'linked' })).toBe(3)
    expect((await stockOrders().findOne({ _id: unhealthy!._id }))?.linkIssue).toBeUndefined()
  })

  test('only a waiting unit carries machine-unavailable for a multi-unit purchase', async () => {
    const machines = await Promise.all(Array.from({ length: 3 }, readyMachine))
    const team = await fictitiousTeam()
    const sale = saleSide(team.teamId)
    const purchase = await reserveForCheckout(
      { ...team, attemptKey: 'multi-waiting-reason-synthetic', quote, expiresAt: at(60) },
      NOW,
    )
    const waiting = await stockOrders().findOne({ _id: purchase._id, unit: 1 })

    await advanceCheckout(purchase._id, sale.ports, at(1))
    await stockMachines().updateOne({ _id: waiting!.machineId }, { $set: { healthy: false } })
    sale.pay(purchase._id)
    await Promise.all(
      machines.filter((id) => id !== waiting!.machineId).map((id) => report(id, at(4))),
    )
    await payPurchase(purchase._id, sale.ports)

    const checkout = await cloudCheckouts().findOne({ _id: purchase._id })
    const summaries = await saleSummaries()

    expect(checkout?.review).toBeUndefined()
    expect(await customerSubscription(team.teamId, 0, at(4))).toMatchObject({
      kind: 'subscription',
      status: 'preparing',
    })
    expect(summaries.find(({ orderId }) => orderId === waiting!._id)?.blockedBy).toBe(
      'machine_unavailable',
    )
    for (const unit of await stockOrders()
      .find({ purchaseId: purchase._id, status: 'linked' })
      .toArray())
      expect(summaries.find(({ orderId }) => orderId === unit._id)?.blockedBy).toBeNull()
  })

  test('a paid unit moves to a second machine after ten minutes and notices only once', async () => {
    const machines = await Promise.all([readyMachine(), readyMachine()])
    const purchaseQuote = { ...quote, units: 1 }
    const team = await fictitiousTeam()
    const sale = saleSide(team.teamId, purchaseQuote)
    const first = await reserveForCheckout(
      { ...team, attemptKey: 'move-synthetic', quote: purchaseQuote, expiresAt: at(60) },
      NOW,
    )
    const failed = await stockOrders().findOne({ _id: first._id })
    const spare = machines.find((machineId) => machineId !== failed!.machineId)!

    await stockMachines().updateOne({ _id: failed!.machineId }, { $set: { healthy: false } })
    await advanceCheckout(first._id, sale.ports, at(1))
    expect((await stockOrders().findOne({ _id: first._id }))?.machineId).toBe(failed!.machineId)
    expect(sale.refundCalls).toHaveLength(0)
    sale.pay(first._id)
    await report(spare, at(4))
    await payPurchase(first._id, sale.ports)
    await advanceCheckout(first._id, sale.ports, at(13))

    expect((await stockOrders().findOne({ _id: first._id }))?.machineId).toBe(failed!.machineId)
    expect(sale.refundCalls).toHaveLength(0)
    await report(spare, at(14))
    await advanceCheckout(first._id, sale.ports, at(14))
    await advanceCheckout(first._id, sale.ports, at(15))
    await advancePendingCheckouts(sale.ports, at(16))

    const moved = await stockOrders().findOne({ _id: first._id })
    const abandoned = await stockMachines().findOne({ _id: failed!.machineId })

    expect(moved).toMatchObject({ status: 'linked', machineId: spare })
    expect(abandoned).toMatchObject({ blocked: true })
    expect(abandoned?.orderId).toBeUndefined()
    expect(sale.notices.filter(({ kind }) => kind === 'moved')).toEqual([
      { kind: 'moved', orderId: first._id },
    ])
    expect(sale.notices.filter(({ kind }) => kind === 'low_stock')).toHaveLength(0)
    expect(sale.notices.filter(({ kind }) => kind === 'out_of_stock')).toEqual([
      { kind: 'out_of_stock', orderId: null },
    ])
  })

  test('each move has its own retryable notice while two worker replicas race', async () => {
    const machines = await Promise.all(Array.from({ length: 4 }, readyMachine))
    const purchaseQuote = { ...quote, units: 2 }
    const team = await fictitiousTeam()
    const sale = saleSide(team.teamId, purchaseQuote)
    const purchase = await reserveForCheckout(
      { ...team, attemptKey: 'two-moves-synthetic', quote: purchaseQuote, expiresAt: at(60) },
      NOW,
    )
    const orders = await stockOrders().find({ purchaseId: purchase._id }).toArray()
    const reservedMachineIds = new Set(orders.map(({ machineId }) => machineId))
    const spares = machines.filter((machineId) => !reservedMachineIds.has(machineId))

    await advanceCheckout(purchase._id, sale.ports, at(1))
    await stockMachines().updateMany(
      { _id: { $in: Array.from(reservedMachineIds) } },
      { $set: { healthy: false } },
    )
    sale.pay(purchase._id)
    await Promise.all(spares.map((machineId) => report(machineId, at(4))))
    await payPurchase(purchase._id, sale.ports)
    await Promise.all(spares.map((machineId) => report(machineId, at(14))))
    sale.noticeState.failures = 1
    sale.noticeState.failKind = 'moved'

    await Promise.all([
      advancePendingCheckouts(sale.ports, at(14)),
      advancePendingCheckouts(sale.ports, at(14)),
    ])

    expect(await stockOrders().countDocuments({ purchaseId: purchase._id, status: 'linked' })).toBe(
      2,
    )
    expect(sale.notices.filter(({ kind }) => kind === 'moved')).toHaveLength(1)
    sale.noticeState.failures = 0
    await Promise.all([
      advancePendingCheckouts(sale.ports, at(15)),
      advancePendingCheckouts(sale.ports, at(15)),
    ])

    expect(sale.notices.filter(({ kind }) => kind === 'moved')).toHaveLength(2)
  })

  test('stock notices are global, worsening-only, and reset after recovery', async () => {
    const machines = await Promise.all(Array.from({ length: 3 }, readyMachine))
    const sale = saleSide('stock-notice-team-synthetic')
    const runReplicas = (minute: number) =>
      Promise.all([
        advancePendingCheckouts(sale.ports, at(minute)),
        advancePendingCheckouts(sale.ports, at(minute)),
      ])

    await runReplicas(0)
    await stockMachines().updateOne({ _id: machines[0] }, { $set: { blocked: true } })
    await Promise.all(machines.slice(1).map((id) => report(id, at(1))))
    await runReplicas(1)
    await stockMachines().updateMany(
      { _id: { $in: machines.slice(1) } },
      { $set: { blocked: true } },
    )
    await runReplicas(2)
    await stockMachines().updateMany({ _id: { $in: machines } }, { $set: { blocked: false } })
    await Promise.all(machines.map((id) => report(id, at(3))))
    await runReplicas(3)
    await stockMachines().updateOne({ _id: machines[0] }, { $set: { blocked: true } })
    await Promise.all(machines.slice(1).map((id) => report(id, at(4))))
    await runReplicas(4)

    expect(sale.notices).toEqual([
      { kind: 'low_stock', orderId: null },
      { kind: 'out_of_stock', orderId: null },
      { kind: 'low_stock', orderId: null },
    ])
    expect(await cloudStockNoticeState().findOne({ _id: 'stock-level' })).toMatchObject({
      level: 'low_stock',
      revision: 4,
    })
    expect(await cloudStockNoticeState().countDocuments({ _id: 'stock-level' })).toBe(1)
  })

  test('a reinstalled reserved machine is blocked while its paid unit moves', async () => {
    const machines = await Promise.all([readyMachine(), readyMachine()])
    const purchaseQuote = { ...quote, units: 1 }
    const team = await fictitiousTeam()
    const sale = saleSide(team.teamId, purchaseQuote)
    const first = await reserveForCheckout(
      { ...team, attemptKey: 'reinstall-synthetic', quote: purchaseQuote, expiresAt: at(60) },
      NOW,
    )
    const original = await stockOrders().findOne({ _id: first._id })
    const spare = machines.find((machineId) => machineId !== original!.machineId)!

    await advanceCheckout(first._id, sale.ports, at(1))
    sale.pay(first._id)
    await payPurchase(first._id, sale.ports)
    await stockMachines().updateOne(
      { _id: original!.machineId },
      { $set: { generation: original!.generation + 1, healthy: true, lastSignalAt: at(4) } },
    )
    await advanceCheckout(first._id, sale.ports, at(4))
    await report(spare, at(14))
    await advanceCheckout(first._id, sale.ports, at(14))

    expect(await stockOrders().findOne({ _id: first._id })).toMatchObject({
      status: 'linked',
      machineId: spare,
    })
    expect(await stockMachines().findOne({ _id: original!.machineId })).toMatchObject({
      generation: original!.generation + 1,
      blocked: true,
    })
    expect((await stockMachines().findOne({ _id: original!.machineId }))?.orderId).toBeUndefined()
  })

  test('a machine restored before ten minutes links without moving or blocking it', async () => {
    const machineId = await readyMachine()
    const purchaseQuote = { ...quote, units: 1 }
    const team = await fictitiousTeam()
    const sale = saleSide(team.teamId, purchaseQuote)
    const first = await reserveForCheckout(
      { ...team, attemptKey: 'restore-synthetic', quote: purchaseQuote, expiresAt: at(60) },
      NOW,
    )

    await stockMachines().updateOne({ _id: machineId }, { $set: { healthy: false } })
    await advanceCheckout(first._id, sale.ports, at(1))
    sale.pay(first._id)
    await payPurchase(first._id, sale.ports)
    await report(machineId, at(13))
    await advanceCheckout(first._id, sale.ports, at(13))

    expect(await stockOrders().findOne({ _id: first._id })).toMatchObject({
      status: 'linked',
      machineId,
    })
    expect(await stockMachines().findOne({ _id: machineId })).toMatchObject({
      blocked: false,
      orderId: first._id,
    })
    expect(sale.refundCalls).toHaveLength(0)
    expect(sale.notices.some(({ kind }) => kind === 'moved')).toBe(false)
  })

  test('a machine restored after ten minutes links when no replacement was available', async () => {
    const machineId = await readyMachine()
    const purchaseQuote = { ...quote, units: 1 }
    const team = await fictitiousTeam()
    const sale = saleSide(team.teamId, purchaseQuote)
    const order = await reserveForCheckout(
      {
        ...team,
        attemptKey: 'restore-no-spare-synthetic',
        quote: purchaseQuote,
        expiresAt: at(60),
      },
      NOW,
    )

    await stockMachines().updateOne({ _id: machineId }, { $set: { healthy: false } })
    await advanceCheckout(order._id, sale.ports, at(1))
    sale.pay(order._id)
    await payPurchase(order._id, sale.ports)
    await advanceCheckout(order._id, sale.ports, at(14))

    expect(await stockMachines().findOne({ _id: machineId })).toMatchObject({
      blocked: false,
      orderId: order._id,
    })
    await report(machineId, at(20))
    await advanceCheckout(order._id, sale.ports, at(20))

    expect(await stockOrders().findOne({ _id: order._id })).toMatchObject({
      status: 'linked',
      machineId,
    })
    expect(await stockMachines().findOne({ _id: machineId })).toMatchObject({
      blocked: false,
      orderId: order._id,
    })
    expect(sale.refundCalls).toHaveLength(0)
  })

  test('replacement waits ten minutes from the first unavailable check after a late failure', async () => {
    const machines = await Promise.all([readyMachine(), readyMachine()])
    const purchaseQuote = { ...quote, units: 1 }
    const team = await fictitiousTeam()
    const sale = saleSide(team.teamId, purchaseQuote)
    const purchase = await reserveForCheckout(
      { ...team, attemptKey: 'late-failure-synthetic', quote: purchaseQuote, expiresAt: at(60) },
      NOW,
    )
    const original = await stockOrders().findOne({ _id: purchase._id })
    const spare = machines.find((machineId) => machineId !== original!.machineId)!

    await advanceCheckout(purchase._id, sale.ports, at(1))
    sale.pay(purchase._id)
    await stockMachines().updateOne({ _id: spare }, { $set: { generation: 2 } })
    await stockMachines().updateOne({ _id: original!.machineId }, { $set: { healthy: false } })
    await report(spare, at(33))
    await advanceCheckout(purchase._id, sale.ports, at(33))

    expect(await stockOrders().findOne({ _id: purchase._id })).toMatchObject({
      status: 'reserved',
      linkIssue: 'machine_unavailable',
      machineUnavailableAt: at(33),
    })
    await report(spare, at(42))
    await advanceCheckout(purchase._id, sale.ports, at(42))
    expect((await stockOrders().findOne({ _id: purchase._id }))?.machineId).toBe(
      original!.machineId,
    )

    await receiveSignal(
      {
        machineId: spare,
        generation: 2,
        healthy: true,
        size: { vcpus: 4, memoryGb: 8, diskGb: 80 },
      },
      at(43),
    )
    await advanceCheckout(purchase._id, sale.ports, at(43))

    expect(await stockOrders().findOne({ _id: purchase._id })).toMatchObject({
      status: 'linked',
      machineId: spare,
      generation: 2,
    })
    expect(await cloudCheckouts().findOne({ _id: purchase._id })).toMatchObject({
      phase: 'linked',
      generation: 2,
    })
    expect(
      (await stockOrders().findOne({ _id: purchase._id }))?.machineUnavailableAt,
    ).toBeUndefined()
  })

  test('a stale signal after restart gets time to report before replacement', async () => {
    const machines = await Promise.all([readyMachine(), readyMachine()])
    const purchaseQuote = { ...quote, units: 1 }
    const team = await fictitiousTeam()
    const sale = saleSide(team.teamId, purchaseQuote)
    const purchase = await reserveForCheckout(
      { ...team, attemptKey: 'restart-signal-synthetic', quote: purchaseQuote, expiresAt: at(60) },
      NOW,
    )
    const order = await stockOrders().findOne({ _id: purchase._id })

    if (!order) throw new Error('Missing synthetic order')
    await advanceCheckout(purchase._id, sale.ports, at(1))
    sale.pay(purchase._id)
    await advanceCheckout(purchase._id, sale.ports, at(15))

    expect(await stockOrders().findOne({ _id: purchase._id })).toMatchObject({
      status: 'reserved',
      machineId: order.machineId,
      machineUnavailableAt: at(15),
    })
    expect(await stockOrders().findOne({ _id: purchase._id })).toHaveProperty(
      'generation',
      order.generation,
    )
    await report(order.machineId, at(16))
    await advanceCheckout(purchase._id, sale.ports, at(16))

    expect(await stockOrders().findOne({ _id: purchase._id })).toMatchObject({
      status: 'linked',
      machineId: order.machineId,
    })
    const linkedOrder = await stockOrders().findOne({ _id: purchase._id })

    if (!linkedOrder) throw new Error('Missing synthetic order')
    expect(linkedOrder.machineUnavailableAt).toBeUndefined()
    expect(machines).toContain(linkedOrder.machineId)
  })

  test('active orders have a separate worker limit from old released purchases', async () => {
    const { purchase, sale } = await paidWaitingPurchase('worker-priority-synthetic')
    const oldOrders = Array.from({ length: 150 }, (_, index) => ({
      _id: `old-release-${String(index)}`,
      teamId: `old-team-${String(index)}`,
      attemptKey: `old-attempt-${String(index)}`,
      machineId: `old-machine-${String(index)}`,
      generation: 1,
      quote,
      phase: 'released' as const,
      closedAt: new Date(at(15).getTime() - 8 * 24 * 60 * 60_000),
      checkedAt: at(0),
      createdAt: at(0),
    }))

    await cloudCheckouts().insertMany(oldOrders)
    const callsBefore = sale.findCalls.length
    const pass = await advancePendingCheckouts(sale.ports, at(15))

    expect(pass).toMatchObject({ checked: 1, failed: [] })
    expect(sale.findCalls.slice(callsBefore)).toEqual([purchase._id])
    expect(sale.findCalls).not.toContain('old-release-0')

    const event = JSON.stringify({
      id: 'old-release-event',
      environment: 'test',
      orderId: 'old-release-0',
    })

    expect(await receiveSaleEvent('stripe', event, 'good', sale.ports, at(16))).toEqual([
      'old-release-0',
    ])
    expect(sale.findCalls).toContain('old-release-0')
  })

  test('refund retries keep one request and key after two provider failures', async () => {
    const machineId = await readyMachine()
    const purchaseQuote = { ...quote, units: 1 }
    const team = await fictitiousTeam()
    const sale = saleSide(team.teamId, purchaseQuote)
    const first = await reserveForCheckout(
      { ...team, attemptKey: 'refund-retry-synthetic', quote: purchaseQuote, expiresAt: at(60) },
      NOW,
    )

    await stockMachines().updateOne({ _id: machineId }, { $set: { healthy: false } })
    await advanceCheckout(first._id, sale.ports, at(1))
    sale.pay(first._id)
    await payPurchase(first._id, sale.ports)
    await advancePendingCheckouts(sale.ports, at(14))
    sale.refundState.failures = 2
    sale.refundState.result = 'refunded'
    sale.noticeState.failures = 1
    sale.noticeState.failKind = 'refund_requested'
    expect(sale.refundCalls).toHaveLength(0)

    expect(await advancePendingCheckouts(sale.ports, at(64))).toMatchObject({ failed: [first._id] })
    expect(sale.refundCalls).toHaveLength(1)
    expect(sale.notices.filter(({ kind }) => kind === 'refund_requested')).toHaveLength(0)
    expect(await cloudCheckouts().findOne({ _id: first._id })).toMatchObject({
      phase: 'open',
      review: 'refund_requested',
      refundRequestedAt: at(64),
    })
    expect(await stockOrders().findOne({ _id: first._id })).toMatchObject({
      status: 'reserved',
      refundRequested: true,
    })
    expect(await stockMachines().findOne({ _id: machineId })).toMatchObject({
      blocked: false,
      orderId: first._id,
    })
    expect(await advancePendingCheckouts(sale.ports, at(65))).toMatchObject({ failed: [first._id] })
    expect((await cloudCheckouts().findOne({ _id: first._id }))?.refundedAt).toBeUndefined()
    expect(sale.notices.filter(({ kind }) => kind === 'refund_requested')).toHaveLength(1)
    expect(await advancePendingCheckouts(sale.ports, at(66))).toMatchObject({ failed: [] })
    await advancePendingCheckouts(sale.ports, at(67))

    expect(sale.refundCalls).toEqual(
      Array.from({ length: 3 }, () => ({
        orderId: first._id,
        idempotencyKey: `cloud:refund:${first._id}`,
      })),
    )
    expect(await cloudCheckouts().findOne({ _id: first._id })).toMatchObject({
      phase: 'released',
      review: 'refunded',
      refundRequestedAt: at(64),
      refundedAt: at(66),
    })
    const visibleRefund = stockView(
      { machines: await stockMachines().find().toArray(), orders: [] },
      await saleSummaries(),
      new Set(),
      at(66),
    ).orders.find(({ id }) => id === first._id)

    expect(visibleRefund).toMatchObject({
      status: 'refunded',
      checkout: 'refunded',
      blockedBy: 'refunded',
    })
    expect(await stockOrders().countDocuments({ _id: first._id })).toBe(0)
    expect(await stockMachines().findOne({ _id: machineId })).toMatchObject({ blocked: false })
    expect(sale.notices.filter(({ kind }) => kind === 'refund_requested')).toHaveLength(1)
    expect(sale.notices.filter(({ kind }) => kind === 'refunded')).toHaveLength(1)
  })

  test('a stale provider response cannot overwrite a concurrent refund request', async () => {
    const { purchase, sale } = await paidWaitingPurchase('flag-refund-race-synthetic')
    const findStarted = Promise.withResolvers<void>()
    const continueFind = Promise.withResolvers<void>()

    sale.ports.find = async () => {
      findStarted.resolve()
      await continueFind.promise

      return 'absent'
    }
    const staleAdvance = advanceCheckout(purchase._id, sale.ports, at(64))

    await findStarted.promise
    expect(await recordRefundRequest(purchase._id, at(64))).toBe('requested')
    continueFind.resolve()
    await staleAdvance

    expect(await cloudCheckouts().findOne({ _id: purchase._id })).toMatchObject({
      phase: 'open',
      review: 'refund_requested',
      refundRequestedAt: at(64),
    })
  })

  test('a confirmed payment after release requests one provider refund', async () => {
    await readyMachine()
    const purchaseQuote = { ...quote, units: 1 }
    const team = await fictitiousTeam()
    const sale = saleSide(team.teamId, purchaseQuote)
    const first = await reserveForCheckout(
      { ...team, attemptKey: 'late-payment-synthetic', quote: purchaseQuote, expiresAt: at(2) },
      NOW,
    )

    await advanceCheckout(first._id, sale.ports, at(1))
    sale.sessions.set(first._id, { ...sale.sessions.get(first._id)!, state: 'expired' })
    await advanceCheckout(first._id, sale.ports, at(3))
    sale.pay(first._id)
    sale.refundState.result = 'refunded'
    await payPurchase(first._id, sale.ports, at(4))
    await payPurchase(first._id, sale.ports, at(5))

    expect(await cloudCheckouts().findOne({ _id: first._id })).toMatchObject({
      phase: 'released',
      review: 'refunded',
    })
    expect(sale.refundCalls).toEqual([
      { orderId: first._id, idempotencyKey: `cloud:refund:${first._id}` },
    ])
    expect(sale.notices.filter(({ kind }) => kind === 'refund_requested')).toHaveLength(1)
    expect(sale.notices.filter(({ kind }) => kind === 'refunded')).toHaveLength(1)
  })

  test('released purchases do not request a refund without an unpaid or refundable payment', async () => {
    const grantOnly = await releasedPurchase('late-grant-only-synthetic')

    grantOnly.sale.change(grantOnly.purchase._id, {
      autumn: {
        ...grantOnly.sale.cycle,
        customerId: grantOnly.team.teamId,
        planId: quote.planId,
        version: quote.version,
        granted: true,
      },
    })
    await advanceCheckout(grantOnly.purchase._id, grantOnly.sale.ports, at(4))

    expect(await cloudCheckouts().findOne({ _id: grantOnly.purchase._id })).toMatchObject({
      review: 'paid_after_release',
    })
    expect(grantOnly.sale.refundCalls).toHaveLength(0)

    const alreadyRefunded = await releasedPurchase('already-refunded-synthetic')

    alreadyRefunded.sale.pay(alreadyRefunded.purchase._id)
    alreadyRefunded.sale.refund(alreadyRefunded.purchase._id)
    await advanceCheckout(alreadyRefunded.purchase._id, alreadyRefunded.sale.ports, at(4))

    expect(await cloudCheckouts().findOne({ _id: alreadyRefunded.purchase._id })).toMatchObject({
      review: 'paid_after_release',
    })
    expect(alreadyRefunded.sale.refundCalls).toHaveLength(0)
    expect(alreadyRefunded.sale.notices.filter(({ kind }) => kind === 'needs_person')).toHaveLength(
      1,
    )
  })

  test('a dispute stops refund retries and notifies a person only once', async () => {
    const { purchase, sale } = await paidWaitingPurchase('disputed-refund-synthetic')

    await advanceCheckout(purchase._id, sale.ports, at(64))
    const payment = sale.sessions.get(purchase._id)!

    sale.change(purchase._id, { stripe: { ...payment.stripe!, settlement: 'disputed' } })
    await Promise.all([
      advancePendingCheckouts(sale.ports, at(65)),
      advancePendingCheckouts(sale.ports, at(65)),
    ])
    await advancePendingCheckouts(sale.ports, at(66))
    await advancePendingCheckouts(sale.ports, at(67))

    expect(sale.refundCalls).toHaveLength(1)
    expect(sale.notices.filter(({ kind }) => kind === 'needs_person')).toHaveLength(1)
    expect(await cloudCheckouts().findOne({ _id: purchase._id })).toMatchObject({
      review: 'refund_disputed',
    })
    expect(await cloudRefundRequests().findOne({ _id: purchase._id })).toMatchObject({
      hold: 'disputed',
    })
  })

  test('a refund stays pending until money, subscription and plan are all closed', async () => {
    const { purchase, sale } = await paidWaitingPurchase('refund-closure-synthetic')

    await advanceCheckout(purchase._id, sale.ports, at(64))
    const payment = sale.sessions.get(purchase._id)!

    sale.change(purchase._id, {
      stripe: { ...payment.stripe!, settlement: 'refunded' },
    })
    await advancePendingCheckouts(sale.ports, at(65))

    expect(await cloudCheckouts().findOne({ _id: purchase._id })).toMatchObject({
      phase: 'open',
      review: 'refund_incomplete',
    })
    expect((await cloudCheckouts().findOne({ _id: purchase._id }))?.refundedAt).toBeUndefined()
    expect(await cloudRefundRequests().countDocuments({ _id: purchase._id })).toBe(1)
    expect(sale.refundCalls).toHaveLength(1)

    sale.change(purchase._id, {
      stripe: { ...payment.stripe!, settlement: 'refunded', subscriptionActive: false },
      autumn: { ...payment.autumn!, granted: false },
    })
    await advancePendingCheckouts(sale.ports, at(66))

    expect(await cloudCheckouts().findOne({ _id: purchase._id })).toMatchObject({
      phase: 'released',
      review: 'refunded',
      refundedAt: at(66),
    })
    expect(await cloudRefundRequests().countDocuments({ _id: purchase._id })).toBe(0)
  })

  test('pending late refunds continue after the provider stops reporting payment as paid', async () => {
    const { purchase, sale } = await releasedPurchase('late-refund-retry-synthetic')

    sale.pay(purchase._id)
    await payPurchase(purchase._id, sale.ports, at(4))
    expect(await cloudRefundRequests().countDocuments({ _id: purchase._id })).toBe(1)
    expect(sale.refundCalls).toHaveLength(1)
    sale.refundState.result = 'refunded'
    sale.change(purchase._id, { payment: 'none' })
    await advancePendingCheckouts(sale.ports, at(5))

    expect(await cloudCheckouts().findOne({ _id: purchase._id })).toMatchObject({
      phase: 'released',
      review: 'refunded',
      refundedAt: at(5),
    })
    expect(sale.refundCalls).toHaveLength(2)
    expect(await cloudRefundRequests().countDocuments({ _id: purchase._id })).toBe(0)
  })

  test('a minimal refund request survives team-data erasure and finishes on the next pass', async () => {
    const { purchase, sale } = await paidWaitingPurchase('refund-team-erasure-synthetic')

    sale.refundState.failures = 1
    expect(await advancePendingCheckouts(sale.ports, at(64))).toMatchObject({
      failed: [purchase._id],
    })
    const request = await cloudRefundRequests().findOne({ _id: purchase._id })

    expect(request).toMatchObject({
      _id: purchase._id,
      checkoutId: `session-${purchase._id}`,
      stripeCustomerId: `customer-${purchase.teamId}`,
      requestedAt: at(64),
    })
    expect(request).not.toHaveProperty('teamId')
    expect(request).not.toHaveProperty('userId')
    expect(request).not.toHaveProperty('name')
    expect(request).not.toHaveProperty('address')
    const teamData = CLOUD_STOCK_TEAM_DATA.find(
      (entry) => entry.collection === CLOUD_REFUND_REQUESTS,
    )

    expect(teamData?.keptBecause).toContain('Only the order ID')
    for (const entry of CLOUD_STOCK_TEAM_DATA) await entry.eraseTeam?.(purchase.teamId)
    await db()
      .collection('teams')
      .deleteOne({ _id: new ObjectId(purchase.teamId) })
    expect(await cloudCheckouts().findOne({ _id: purchase._id })).toBeNull()
    expect(await stockOrders().countDocuments({ teamId: purchase.teamId })).toBe(0)
    expect(await cloudRefundRequests().findOne({ _id: purchase._id })).not.toBeNull()

    sale.refundState.result = 'refunded'
    await advancePendingCheckouts(sale.ports, at(65))

    expect(await cloudRefundRequests().findOne({ _id: purchase._id })).toBeNull()
    expect(sale.refundCalls).toHaveLength(2)
  })

  test('a partial delivery waits for a person instead of requesting a refund', async () => {
    const machines = await Promise.all([readyMachine(), readyMachine()])
    const purchaseQuote = { ...quote, units: 2 }
    const team = await fictitiousTeam()
    const sale = saleSide(team.teamId, purchaseQuote)
    const first = await reserveForCheckout(
      { ...team, attemptKey: 'partial-refund-synthetic', quote: purchaseQuote, expiresAt: at(60) },
      NOW,
    )
    const waiting = await stockOrders().findOne({ purchaseId: first._id, unit: 1 })

    await stockMachines().updateOne({ _id: waiting!.machineId }, { $set: { healthy: false } })
    await advanceCheckout(first._id, sale.ports, at(1))
    sale.pay(first._id)
    await Promise.all(
      machines.filter((id) => id !== waiting!.machineId).map((id) => report(id, at(4))),
    )
    await payPurchase(first._id, sale.ports)
    await advanceCheckout(first._id, sale.ports, at(14))
    await advanceCheckout(first._id, sale.ports, at(64))
    await advanceCheckout(first._id, sale.ports, at(65))

    expect(await cloudCheckouts().findOne({ _id: first._id })).toMatchObject({
      phase: 'open',
      review: 'partial_delivery',
    })
    expect(await stockOrders().countDocuments({ purchaseId: first._id, status: 'linked' })).toBe(1)
    expect(await stockOrders().countDocuments({ purchaseId: first._id, status: 'reserved' })).toBe(
      1,
    )
    expect(sale.refundCalls).toHaveLength(0)
    expect(sale.notices.filter(({ kind }) => kind === 'needs_person')).toHaveLength(1)
    expect((await saleSummaries()).find(({ orderId }) => orderId === first._id)?.blockedBy).toBe(
      'partial_delivery',
    )
  })

  test('a partial-delivery handoff stays stopped when another machine appears', async () => {
    await Promise.all(Array.from({ length: 3 }, readyMachine))
    const purchaseQuote = { ...quote, units: 3 }
    const team = await fictitiousTeam()
    const sale = saleSide(team.teamId, purchaseQuote)
    const purchase = await reserveForCheckout(
      { ...team, attemptKey: 'partial-handoff-synthetic', quote: purchaseQuote, expiresAt: at(60) },
      NOW,
    )
    const waiting = await stockOrders().findOne({ _id: purchase._id, unit: 1 })

    await advanceCheckout(purchase._id, sale.ports, at(1))
    await stockMachines().updateOne({ _id: waiting!.machineId }, { $set: { healthy: false } })
    sale.pay(purchase._id)
    await Promise.all(
      (
        await stockOrders()
          .find({ purchaseId: purchase._id, _id: { $ne: waiting!._id } })
          .toArray()
      ).map((unit) => report(unit.machineId, at(4))),
    )
    await payPurchase(purchase._id, sale.ports)
    await advanceCheckout(purchase._id, sale.ports, at(64))

    expect(await cloudCheckouts().findOne({ _id: purchase._id })).toMatchObject({
      manualReview: 'partial_delivery',
      review: 'partial_delivery',
    })
    expect(await stockOrders().findOne({ _id: waiting!._id })).toMatchObject({
      status: 'reserved',
      deliveryPaused: true,
    })
    const spare = await readyMachine()

    await report(spare, at(70))
    await advanceCheckout(purchase._id, sale.ports, at(70))

    expect(await stockOrders().findOne({ _id: waiting!._id })).toMatchObject({
      status: 'reserved',
      machineId: waiting!.machineId,
      deliveryPaused: true,
    })
    expect(await stockOrders().countDocuments({ purchaseId: purchase._id, status: 'linked' })).toBe(
      2,
    )
    expect(await stockMachines().findOne({ _id: spare })).toMatchObject({ blocked: false })
    expect((await saleSummaries()).find(({ orderId }) => orderId === waiting!._id)?.blockedBy).toBe(
      'partial_delivery',
    )
    expect(sale.refundCalls).toHaveLength(0)
  })

  test('a confirmed payment without a plan asks a person after an hour and can later link', async () => {
    const machineId = await readyMachine()
    const purchaseQuote = { ...quote, units: 1 }
    const team = await fictitiousTeam()
    const sale = saleSide(team.teamId, purchaseQuote)
    const purchase = await reserveForCheckout(
      { ...team, attemptKey: 'missing-plan-synthetic', quote: purchaseQuote, expiresAt: at(60) },
      NOW,
    )

    await advanceCheckout(purchase._id, sale.ports, at(1))
    sale.pay(purchase._id)
    const paid = sale.sessions.get(purchase._id)!

    sale.change(purchase._id, { autumn: { ...paid.autumn!, granted: false } })
    await payPurchase(purchase._id, sale.ports)
    await advanceCheckout(purchase._id, sale.ports, at(64))
    await advanceCheckout(purchase._id, sale.ports, at(65))

    expect(await cloudCheckouts().findOne({ _id: purchase._id })).toMatchObject({
      phase: 'open',
      review: 'plan_not_granted',
      paymentConfirmedAt: at(3),
    })
    expect(sale.notices.filter(({ kind }) => kind === 'needs_person')).toHaveLength(1)
    expect(sale.refundCalls).toHaveLength(0)
    sale.change(purchase._id, { autumn: { ...paid.autumn!, granted: true } })
    await report(machineId, at(66))
    await advanceCheckout(purchase._id, sale.ports, at(66))

    expect(await stockOrders().findOne({ _id: purchase._id })).toMatchObject({
      status: 'linked',
      machineId,
    })
  })

  const waitingPurchase = async (attemptKey: string) => {
    const machineId = await readyMachine()
    const purchaseQuote = { ...quote, units: 1 }
    const team = await fictitiousTeam()
    const sale = saleSide(team.teamId, purchaseQuote)
    const { _id: id } = await reserveForCheckout(
      { ...team, attemptKey, quote: purchaseQuote, expiresAt: at(60) },
      NOW,
    )

    await stockMachines().updateOne({ _id: machineId }, { $set: { healthy: false } })
    await advanceCheckout(id, sale.ports, at(1))
    sale.pay(id)
    const paid = sale.sessions.get(id)!
    const people = () => sale.notices.filter(({ kind }) => kind === 'needs_person')

    return { id, machineId, sale, paid: { ...paid, stripe: paid.stripe! }, people }
  }

  test('a subscription ended while its computer waits is refunded, never delivered', async () => {
    const { id, machineId, sale, paid } = await waitingPurchase('ended-synthetic')
    const ended = { ...paid, stripe: { ...paid.stripe, subscriptionActive: false } }

    await payPurchase(id, sale.ports)
    sale.sessions.set(id, ended)
    await report(machineId, at(30))
    await advancePendingCheckouts(sale.ports, at(30))
    expect((await stockOrders().findOne({ _id: id }))?.status).toBe('reserved')
    expect(sale.refundCalls).toHaveLength(0)

    await readyMachine()
    await report(machineId, at(64))
    for (const minute of [64, 65, 66]) await advancePendingCheckouts(sale.ports, at(minute))
    expect(sale.refundCalls).toHaveLength(3)
    expect((await stockOrders().findOne({ _id: id }))?.status).toBe('reserved')

    sale.sessions.set(id, {
      ...ended,
      stripe: { ...ended.stripe, settlement: 'refunded' },
      autumn: { ...paid.autumn!, granted: false },
    })
    await advancePendingCheckouts(sale.ports, at(67))
    expect(await cloudCheckouts().findOne({ _id: id })).toMatchObject({
      phase: 'released',
      review: 'refunded',
    })
  })

  test('an ungranted plan is not refunded when its subscription has ended', async () => {
    const { id, machineId, sale, paid, people } = await waitingPurchase('ungranted-ended-synthetic')
    const ungranted = {
      ...paid,
      stripe: { ...paid.stripe, subscriptionActive: false },
      autumn: { ...paid.autumn!, granted: false },
    }

    sale.sessions.set(id, ungranted)
    await payPurchase(id, sale.ports)
    await advanceCheckout(id, sale.ports, at(64))
    await advanceCheckout(id, sale.ports, at(65))

    expect(await cloudCheckouts().findOne({ _id: id })).toMatchObject({
      phase: 'open',
      review: 'plan_not_granted',
      paymentConfirmedAt: at(3),
    })
    expect(people()).toHaveLength(1)
    expect(sale.refundCalls).toHaveLength(0)

    sale.sessions.set(id, {
      ...ungranted,
      stripe: { ...ungranted.stripe, subscriptionActive: true },
      autumn: { ...ungranted.autumn!, granted: true },
    })
    await report(machineId, at(66))
    await advanceCheckout(id, sale.ports, at(66))

    expect(await stockOrders().findOne({ _id: id })).toMatchObject({
      status: 'linked',
      machineId,
    })
    expect(sale.refundCalls).toHaveLength(0)
  })

  test('a refund that ended the subscription first is asked until the money is back', async () => {
    const { id, sale, paid } = await waitingPurchase('ended-first-synthetic')

    await payPurchase(id, sale.ports)
    await advancePendingCheckouts(sale.ports, at(64))
    expect(sale.refundCalls).toHaveLength(1)
    sale.sessions.set(id, { ...paid, stripe: { ...paid.stripe, subscriptionActive: false } })
    await advancePendingCheckouts(sale.ports, at(65))
    await advancePendingCheckouts(sale.ports, at(66))
    expect(sale.refundCalls).toHaveLength(3)
  })

  test('a payment that never matches calls a person after an hour, once', async () => {
    for (const [name, change] of [
      ['amount', { amountPaidMinor: 1 }],
      ['late', { paidAt: at(3_000) }],
      ['review', { settlement: 'pending' as const }],
    ] as const) {
      const { id, sale, paid, people } = await waitingPurchase(`mismatch-${name}`)

      sale.sessions.set(id, { ...paid, stripe: { ...paid.stripe, ...change } })
      await payPurchase(id, sale.ports)
      await advanceCheckout(id, sale.ports, at(63))
      expect(people()).toHaveLength(0)
      await advanceCheckout(id, sale.ports, at(64))
      await advanceCheckout(id, sale.ports, at(65))
      expect(people()).toHaveLength(1)
      expect(sale.refundCalls).toHaveLength(0)
    }
  })

  test('each reason that needs a person sends its own notice, once', async () => {
    const machineId = await readyMachine()
    const purchaseQuote = { ...quote, units: 1 }
    const team = await fictitiousTeam()
    const sale = saleSide(team.teamId, purchaseQuote)
    const first = await reserveForCheckout(
      { ...team, attemptKey: 'reasons-synthetic', quote: purchaseQuote, expiresAt: at(60) },
      NOW,
    )
    const people = () => sale.notices.filter(({ kind }) => kind === 'needs_person')

    await stockMachines().updateOne({ _id: machineId }, { $set: { healthy: false } })
    await advanceCheckout(first._id, sale.ports, at(1))
    sale.pay(first._id)
    const paid = sale.sessions.get(first._id)!

    sale.sessions.set(first._id, { ...paid, autumn: { ...paid.autumn!, granted: false } })
    await advancePendingCheckouts(sale.ports, at(64))
    await advancePendingCheckouts(sale.ports, at(65))
    expect(people()).toHaveLength(1)

    sale.sessions.set(first._id, paid)
    await advancePendingCheckouts(sale.ports, at(66))
    expect(sale.refundCalls).toHaveLength(1)
    sale.sessions.set(first._id, { ...paid, stripe: { ...paid.stripe!, settlement: 'disputed' } })
    await advancePendingCheckouts(sale.ports, at(67))
    await advancePendingCheckouts(sale.ports, at(68))
    expect(people()).toHaveLength(2)
    expect(sale.refundCalls).toHaveLength(1)
  })

  test('delivery and refund cannot both win the same unit', async () => {
    const machineId = await readyMachine()
    const purchaseQuote = { ...quote, units: 1 }
    const team = await fictitiousTeam()
    const sale = saleSide(team.teamId, purchaseQuote)
    const first = await reserveForCheckout(
      { ...team, attemptKey: 'refund-race-synthetic', quote: purchaseQuote, expiresAt: at(60) },
      NOW,
    )

    await stockMachines().updateOne({ _id: machineId }, { $set: { healthy: false } })
    await advanceCheckout(first._id, sale.ports, at(1))
    sale.pay(first._id)
    await payPurchase(first._id, sale.ports)
    await report(machineId, at(64))
    sale.refundState.result = 'refunded'

    await Promise.all([
      advanceCheckout(first._id, sale.ports, at(64)),
      requestAndProcessRefund(first._id, sale.ports, at(64)),
    ])

    const linkedCount = await stockOrders().countDocuments({ _id: first._id, status: 'linked' })
    const checkout = await cloudCheckouts().findOne({ _id: first._id })

    if (checkout?.phase === 'linked') {
      expect(linkedCount).toBe(1)
      expect(sale.refundCalls).toHaveLength(0)
    } else {
      expect(checkout?.phase).toBe('released')
      expect(linkedCount).toBe(0)
      expect(await stockOrders().countDocuments({ _id: first._id })).toBe(0)
      expect(
        sale.refundCalls.every(
          ({ idempotencyKey }) => idempotencyKey === `cloud:refund:${first._id}`,
        ),
      ).toBe(true)
    }
  })

  test('a refund on a later pass is reviewed for one or several units', async () => {
    for (const units of [3, 1]) {
      const purchaseQuote = { ...quote, units }
      const machines = await Promise.all(Array.from({ length: units }, readyMachine))
      const team = await fictitiousTeam()
      const sale = saleSide(team.teamId, purchaseQuote)
      const first = await reserveForCheckout(
        {
          ...team,
          attemptKey: `refund-${String(units)}-synthetic`,
          quote: purchaseQuote,
          expiresAt: at(60),
        },
        NOW,
      )
      const waiting = await stockOrders().findOne({ _id: first._id, unit: 1 })

      await stockMachines().updateOne({ _id: waiting!.machineId }, { $set: { healthy: false } })
      await advanceCheckout(first._id, sale.ports, at(1))
      sale.pay(first._id)
      await Promise.all(
        machines
          .filter((machineId) => machineId !== waiting!.machineId)
          .map((machineId) => report(machineId, at(4))),
      )
      await payPurchase(first._id, sale.ports)
      const linkedBeforeRefund = await stockOrders().countDocuments({ status: 'linked' })
      const salesBeforeRefund = await saleSummaries()
      const stockBeforeRefund = stockView(
        {
          machines: await stockMachines().find().toArray(),
          orders: await stockOrders().find().toArray(),
        },
        salesBeforeRefund,
        new Set(),
        at(4),
      )

      expect(salesBeforeRefund.find((unit) => unit.orderId === waiting!._id)?.blockedBy).toBe(
        'machine_unavailable',
      )
      expect(stockBeforeRefund.orders.find((unit) => unit.id === waiting!._id)?.blockedBy).toBe(
        'machine_unavailable',
      )

      sale.refund(first._id)
      await payPurchase(first._id, sale.ports, at(5))

      expect((await cloudCheckouts().findOne({ _id: first._id }))?.review).toBe(
        'payment_not_confirmed',
      )
      expect(await stockOrders().countDocuments({ status: 'linked' })).toBe(linkedBeforeRefund)
      expect((await stockOrders().findOne({ _id: waiting!._id }))?.status).toBe('reserved')
      const salesAfterRefund = await saleSummaries()
      const stockAfterRefund = stockView(
        {
          machines: await stockMachines().find().toArray(),
          orders: await stockOrders().find().toArray(),
        },
        salesAfterRefund,
        new Set(),
        at(5),
      )

      expect(salesAfterRefund.find((unit) => unit.orderId === waiting!._id)?.blockedBy).toBe(
        'payment_not_confirmed',
      )
      expect(stockAfterRefund.orders.find((unit) => unit.id === waiting!._id)?.blockedBy).toBe(
        'payment_not_confirmed',
      )
    }
  })

  test('one unhealthy unit keeps the legacy blocked status until it links', async () => {
    const machineId = await readyMachine()
    const team = await fictitiousTeam()
    const purchaseQuote = { ...quote, units: 1 }
    const sale = saleSide(team.teamId, purchaseQuote)
    const first = await reserveForCheckout(
      { ...team, attemptKey: 'single-wait-synthetic', quote: purchaseQuote, expiresAt: at(60) },
      NOW,
    )

    await stockMachines().updateOne({ _id: machineId }, { $set: { healthy: false } })
    await advanceCheckout(first._id, sale.ports, at(1))
    sale.pay(first._id)
    await payPurchase(first._id, sale.ports)

    expect((await cloudCheckouts().findOne({ _id: first._id }))?.review).toBe('machine_unavailable')
    expect(await customerSubscription(team.teamId, 0, at(4))).toMatchObject({
      kind: 'subscription',
      status: 'blocked',
    })

    await report(machineId, at(5))
    await payPurchase(first._id, sale.ports, at(5))

    expect((await cloudCheckouts().findOne({ _id: first._id }))?.review).toBeUndefined()
    expect(await customerSubscription(team.teamId, 0, at(5))).toMatchObject({
      kind: 'subscription',
      status: 'active',
    })
  })

  test('payment confirmed after a reserved machine enters its final seven days still links it', async () => {
    const machines = await Promise.all([readyMachine(), readyMachine(), readyMachine()])
    const atRisk = machines[1]!

    await stockMachines().updateOne(
      { _id: atRisk },
      { $set: { 'terms.paidUntil': new Date('2099-03-28T00:00:00Z') } },
    )
    const team = await fictitiousTeam()
    const sale = saleSide(team.teamId)
    const first = await reserveForCheckout(
      { ...team, attemptKey: 'cutoff-synthetic', quote, expiresAt: at(60) },
      NOW,
    )

    expect((await stockOrders().findOne({ machineId: atRisk }))?.status).toBe('reserved')
    await stockMachines().updateOne(
      { _id: atRisk },
      { $set: { 'terms.paidUntil': new Date('2099-03-21T00:00:00Z') } },
    )
    await advanceCheckout(first._id, sale.ports, at(1))
    sale.pay(first._id)
    await Promise.all(machines.map((id) => report(id, at(4))))
    await payPurchase(first._id, sale.ports)

    expect(await stockOrders().countDocuments({ status: 'linked' })).toBe(3)
  })

  test('release frees all never-linked units and the stock view keeps one synthetic row per unit', async () => {
    const machines = await Promise.all([readyMachine(), readyMachine(), readyMachine()])
    const team = await fictitiousTeam()
    const first = await reserveForCheckout(
      { ...team, attemptKey: 'release-synthetic', quote, expiresAt: at(1) },
      NOW,
    )

    await advanceCheckout(first._id, saleSide(team.teamId).ports, at(2))

    expect(await stockOrders().countDocuments()).toBe(0)
    expect(await stockMachines().countDocuments({ orderId: { $exists: true } })).toBe(0)
    const sales = await saleSummaries()
    const view = stockView({ machines: [], orders: [] }, sales, new Set(), NOW)

    expect(view.orders.map(({ purchaseId, unit }) => [purchaseId, unit])).toEqual([
      [first._id, 1],
      [first._id, 2],
      [first._id, 3],
    ])
    expect(view.orders.every((row) => !('teamId' in row) && !('userId' in row))).toBe(true)
    expect(machines).toHaveLength(3)
  })
})

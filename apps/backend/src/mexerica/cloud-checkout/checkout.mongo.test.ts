import { afterAll, beforeAll, beforeEach, describe, expect, test } from 'bun:test'
import { ObjectId } from 'mongodb'

import { agentDevices, listTeamBoxes } from '@/lib/agent/devices/store'
import { closeDb, connectDb, db } from '@/lib/db'

import { receiveSignal, registerMachine } from '../cloud-stock/machines'
import { teamOrder } from '../cloud-stock/orders'
import { stockMachines, stockOrders } from '../cloud-stock/store'

import { receiveSaleEvent } from './events'
import { advanceCheckout } from './reconcile'
import { reserveForCheckout } from './reserve'
import { cloudCheckouts, cloudOperatorNotices, cloudRefundRequests, cloudSaleEvents } from './store'
import { saleSummaries } from './summary'
import { advancePendingCheckouts } from './worker'

import type { StockQuote } from '../cloud-stock/commerce'
import type { AttachIntent, ProviderCheckout, SaleEvent, SalePorts } from './ports'

const mongoEnabled = Boolean(process.env.TEST_MONGODB_URI)
const NOW = new Date('2099-03-20T12:00:00Z')
const at = (minutes: number) => new Date(NOW.getTime() + minutes * 60_000)
const teams: ObjectId[] = []

/** Synthetic values only. */
const QUOTE: StockQuote = {
  offerId: 'box-4x8-v1',
  version: 1,
  billingCountry: 'BR',
  currency: 'brl',
  amountMinor: 3,
  interval: 'month',
  planId: 'plan-test',
  priceId: 'price-local',
}

const CYCLE = {
  subscriptionId: 'subscription-test',
  invoiceId: 'invoice-test',
  periodStart: at(2),
  periodEnd: at(44_642),
}

async function fictitiousTeam() {
  const _id = new ObjectId()
  const userId = new ObjectId()

  teams.push(_id)
  await db()
    .collection('teams')
    .insertOne({
      _id,
      name: 'Fictitious',
      ownerID: userId,
      members: [{ userId, role: 'ADMINISTRATOR', joinedAt: NOW }],
      createdAt: NOW,
      updatedAt: NOW,
    })

  return { teamId: _id.toHexString(), userId: userId.toHexString() }
}

const signal = (machineId: string, now: Date) =>
  receiveSignal(
    { machineId, generation: 1, healthy: true, size: { vcpus: 4, memoryGb: 8, diskGb: 80 } },
    now,
  )

async function readyMachine() {
  const id = await registerMachine(
    { provider: 'provider-a', providerRef: crypto.randomUUID(), region: 'eu' },
    NOW,
  )

  await stockMachines().updateOne({ _id: id }, { $set: { verified: true } })
  await signal(id, NOW)

  return id
}

/** The fictitious sale side: what was asked of it, and what it says about each order. */
function saleSide() {
  const attached: AttachIntent[] = []
  const sessions = new Map<string, ProviderCheckout>()
  const notices: { kind: Parameters<SalePorts['notifyOperator']>[0]; orderId: string | null }[] = []
  const failure = { attach: null as 'before' | 'after' | null, find: false }
  const open = (orderId: string, teamId: string): ProviderCheckout => ({
    checkoutId: `session-${orderId}`,
    url: 'https://checkout.invalid/session',
    stripeCustomerId: `customer-${teamId}`,
    openedAt: at(1),
    expiresAt: at(31),
    state: 'open',
    payment: 'none',
    cycle: null,
    stripe: null,
    autumn: null,
  })
  const verify = (rawBody: string, signature: string) =>
    signature === 'good' ? (JSON.parse(rawBody) as SaleEvent) : null
  const ports: SalePorts = {
    environment: 'test',
    verify: { stripe: verify, autumn: verify },
    offer: async () => ({
      offerId: QUOTE.offerId,
      planId: QUOTE.planId,
      version: QUOTE.version,
      local: { country: 'BR', currency: 'brl', priceId: 'price-local', amountMinor: 3 },
      international: { countries: ['PT'], currency: 'usd', priceId: 'price-other', amountMinor: 2 },
      localMinorPerInternationalUnit: 200,
    }),
    preview: async (order) => ({
      orderId: order._id,
      teamId: order.teamId,
      generation: order.generation,
      expiryEnforced: true,
      market: { billingCountry: 'BR', lockedCurrency: null },
      quote: order.quote,
    }),
    attach: async (intent) => {
      if (failure.attach === 'before') throw new Error('timeout')
      const orderId = intent.attach.checkoutSessionParams.clientReferenceId

      attached.push(intent)
      sessions.set(orderId, open(orderId, intent.attach.customerId))
      if (failure.attach === 'after') throw new Error('timeout')
    },
    find: async (orderId) => {
      if (failure.find) throw new Error('timeout')

      return sessions.get(orderId) ?? 'absent'
    },
    refund: async () => 'pending',
    notifyOperator: async (kind, orderId) => {
      notices.push({ kind, orderId })
    },
  }
  const change = (orderId: string, next: Partial<ProviderCheckout>) =>
    sessions.set(orderId, { ...sessions.get(orderId)!, ...next })
  const pay = (orderId: string, teamId: string, paidAt = at(2)) =>
    change(orderId, {
      state: 'complete',
      payment: 'paid',
      cycle: CYCLE,
      stripe: {
        ...CYCLE,
        orderId,
        customerId: `customer-${teamId}`,
        quote: QUOTE,
        amountPaidMinor: QUOTE.amountMinor,
        paidAt,
        settlement: 'paid',
        subscriptionActive: true,
      },
      autumn: {
        ...CYCLE,
        customerId: teamId,
        planId: QUOTE.planId,
        version: QUOTE.version,
        granted: true,
      },
    })

  return { ports, attached, sessions, failure, notices, change, pay }
}

const reserve = (team: { teamId: string; userId: string }, attemptKey = 'attempt-1') =>
  reserveForCheckout({ ...team, attemptKey, quote: QUOTE, expiresAt: at(10) }, NOW)

const record = (orderId: string) => cloudCheckouts().findOne({ _id: orderId })
const held = async (machineId: string) =>
  (await stockMachines().findOne({ _id: machineId }))?.orderId

async function sent() {
  const machineId = await readyMachine()
  const team = await fictitiousTeam()
  const order = await reserve(team)
  const sale = saleSide()

  await advanceCheckout(order._id, sale.ports, at(1))

  return { machineId, team, order, sale }
}

const clean = () =>
  Promise.all([
    stockMachines().deleteMany({}),
    stockOrders().deleteMany({}),
    cloudCheckouts().deleteMany({}),
    cloudOperatorNotices().deleteMany({}),
    cloudRefundRequests().deleteMany({}),
    cloudSaleEvents().deleteMany({}),
    agentDevices().deleteMany({ 'box.provider': 'stock' }),
  ])

describe.skipIf(!mongoEnabled)('persistent cloud computer sale', () => {
  beforeAll(async () => {
    await connectDb()
  })

  beforeEach(async () => {
    await clean()
  })

  afterAll(async () => {
    await clean()
    await db()
      .collection('teams')
      .deleteMany({ _id: { $in: teams } })
    await closeDb()
  })

  test('the last computer makes one reservation with its command, and one attach', async () => {
    await readyMachine()
    const buyers = await Promise.all(Array.from({ length: 20 }, fictitiousTeam))
    const results = await Promise.allSettled(buyers.map((team) => reserve(team)))
    const won = results.flatMap((result) => (result.status === 'fulfilled' ? [result.value] : []))

    expect(won).toHaveLength(1)
    expect(await stockOrders().countDocuments()).toBe(1)
    expect(await cloudCheckouts().find().toArray()).toMatchObject([
      { _id: won[0]!._id, phase: 'pending', quote: QUOTE },
    ])
    const sale = saleSide()

    await Promise.all(
      Array.from({ length: 5 }, () => advanceCheckout(won[0]!._id, sale.ports, at(1))),
    )
    await advanceCheckout(won[0]!._id, sale.ports, at(3))
    expect(sale.attached).toHaveLength(1)
    expect(await record(won[0]!._id)).toMatchObject({
      phase: 'open',
      session: { url: 'https://checkout.invalid/session', expiresAt: at(31) },
    })
  })

  test('a timeout after the provider accepted is recovered without sending again', async () => {
    await readyMachine()
    const order = await reserve(await fictitiousTeam())
    const sale = saleSide()

    sale.failure.attach = 'after'
    await expect(advanceCheckout(order._id, sale.ports, at(1))).rejects.toThrow('timeout')
    expect((await record(order._id))?.phase).toBe('sent')
    await advanceCheckout(order._id, sale.ports, at(3))
    expect((await record(order._id))?.phase).toBe('open')
    expect(sale.attached).toHaveLength(1)
  })

  test('an uncertain send is repeated with the same key only inside the window', async () => {
    const machineId = await readyMachine()
    const order = await reserve(await fictitiousTeam())
    const sale = saleSide()

    sale.failure.attach = 'before'
    await expect(advanceCheckout(order._id, sale.ports, at(1))).rejects.toThrow('timeout')
    sale.failure.attach = null
    await advanceCheckout(order._id, sale.ports, at(11))
    expect(sale.attached).toHaveLength(0)
    expect(await record(order._id)).toMatchObject({
      phase: 'sent',
      review: 'session_unconfirmed',
      sessionUnconfirmedAt: at(11),
    })
    expect(await held(machineId)).toBe(order._id)
    expect(sale.notices.filter(({ kind }) => kind === 'needs_person')).toHaveLength(0)
    await Promise.all([
      advancePendingCheckouts(sale.ports, at(21)),
      advancePendingCheckouts(sale.ports, at(21)),
    ])
    expect(sale.notices.filter(({ kind }) => kind === 'needs_person')).toHaveLength(0)
    await Promise.all([
      advancePendingCheckouts(sale.ports, at(22)),
      advancePendingCheckouts(sale.ports, at(22)),
    ])
    await advanceCheckout(order._id, sale.ports, at(23))
    expect(sale.notices.filter(({ kind }) => kind === 'needs_person')).toHaveLength(1)
    await advanceCheckout(order._id, sale.ports, at(3))
    expect(sale.attached.map((intent) => intent.idempotencyKey)).toEqual([
      `cloud:attach:${order._id}`,
    ])
  })

  test('a reservation never sent is freed once its window closes, and not before', async () => {
    const machineId = await readyMachine()
    const team = await fictitiousTeam()
    const order = await reserve(team)
    const sale = saleSide()

    sale.ports.preview = async () => {
      throw new Error('timeout')
    }
    await advancePendingCheckouts(sale.ports, at(9))
    expect(await held(machineId)).toBe(order._id)
    await advancePendingCheckouts(sale.ports, at(10))
    expect(await held(machineId)).toBeUndefined()
    expect(await teamOrder(team.teamId)).toBeNull()
    expect((await record(order._id))?.phase).toBe('released')
    await expect(reserve(team)).rejects.toMatchObject({ code: 'order_released' })
    expect(sale.attached).toHaveLength(0)
  })

  test('the clock and an uncertain answer never free a computer', async () => {
    const { machineId, team, order, sale } = await sent()

    await advanceCheckout(order._id, sale.ports, at(500))
    expect(await held(machineId)).toBe(order._id)
    sale.failure.find = true
    await expect(advanceCheckout(order._id, sale.ports, at(501))).rejects.toThrow('timeout')
    sale.failure.find = false
    for (const payment of ['pending', 'unknown'] as const) {
      sale.change(order._id, { state: 'expired', payment })
      await advanceCheckout(order._id, sale.ports, at(502))
      expect(await held(machineId)).toBe(order._id)
      expect((await record(order._id))?.review).toBe('payment_not_confirmed')
    }
    sale.change(order._id, { state: 'expired', payment: 'none' })
    await advanceCheckout(order._id, sale.ports, at(503))
    expect(await held(machineId)).toBeUndefined()
    expect(await teamOrder(team.teamId)).toBeNull()
  })

  test('paid and granted links once, however the events repeat or arrive', async () => {
    const { machineId, team, order, sale } = await sent()
    const send = (source: 'stripe' | 'autumn', id: string, hint: Partial<SaleEvent>, now = at(3)) =>
      receiveSaleEvent(
        source,
        JSON.stringify({ id, environment: 'test', ...hint }),
        'good',
        sale.ports,
        now,
      )

    await send('autumn', 'grant', { teamId: team.teamId })
    expect((await teamOrder(team.teamId))?.status).toBe('reserved')
    sale.pay(order._id, team.teamId)
    await signal(machineId, at(60))
    await Promise.all([
      send('stripe', 'invoice-a', { stripeCustomerId: `customer-${team.teamId}` }, at(60)),
      send('stripe', 'invoice-b', { orderId: order._id }, at(60)),
      send('autumn', 'grant', { teamId: team.teamId }, at(60)),
    ])
    await send('stripe', 'invoice-a', { invoiceId: CYCLE.invoiceId }, at(61))
    expect(await saleSummaries()).toEqual([
      {
        orderId: order._id,
        machineId,
        state: 'linked',
        payment: 'confirmed',
        blockedBy: null,
        createdAt: NOW,
        checkoutOpenedAt: at(1),
        confirmedAt: at(60),
        closedAt: at(60),
      },
    ])
    expect((await teamOrder(team.teamId))?.status).toBe('linked')
    expect(await record(order._id)).toMatchObject({ phase: 'linked', cycle: CYCLE })
    expect(await listTeamBoxes(team.teamId)).toHaveLength(1)
    expect(await cloudSaleEvents().countDocuments()).toBe(3)
    expect(sale.attached).toHaveLength(1)
  })

  test('each origin verifies its own events, for this environment', async () => {
    const sale = saleSide()
    const body = JSON.stringify({ id: 'event', environment: 'live' })

    sale.ports.verify.autumn = () => null
    for (const [source, signature] of [
      ['stripe', 'bad'],
      ['stripe', 'good'],
      ['autumn', 'good'],
    ] as const)
      await expect(
        receiveSaleEvent(source, body, signature, sale.ports, NOW),
      ).rejects.toMatchObject({ code: 'invalid_event' })
    expect(await cloudSaleEvents().countDocuments()).toBe(0)
  })

  test('a late or divergent payment stays held for reconciliation', async () => {
    const { machineId, team, order, sale } = await sent()

    sale.pay(order._id, team.teamId, at(40))
    await advanceCheckout(order._id, sale.ports, at(41))
    expect(await record(order._id)).toMatchObject({ review: 'payment_not_confirmed' })
    expect(await held(machineId)).toBe(order._id)
    expect(await listTeamBoxes(team.teamId)).toEqual([])
    sale.change(order._id, { cycle: { ...CYCLE, invoiceId: 'another-invoice' } })
    await advanceCheckout(order._id, sale.ports, at(42))
    expect((await record(order._id))?.review).toBe('provider_mismatch')
    expect(sale.attached).toHaveLength(1)
  })

  test('money on a released order takes no computer from anyone', async () => {
    const { machineId, team, order, sale } = await sent()

    sale.change(order._id, { state: 'expired' })
    await advanceCheckout(order._id, sale.ports, at(32))
    const next = await reserve(await fictitiousTeam())

    sale.pay(order._id, team.teamId)
    await receiveSaleEvent(
      'stripe',
      JSON.stringify({
        id: 'late',
        environment: 'test',
        stripeCustomerId: `customer-${team.teamId}`,
      }),
      'good',
      sale.ports,
      at(33),
    )
    expect(await record(order._id)).toMatchObject({
      phase: 'released',
      review: 'paid_after_release',
    })
    expect(await held(machineId)).toBe(next._id)
    expect(await listTeamBoxes(team.teamId)).toEqual([])
  })

  test('a paid order waits for a healthy computer and then links', async () => {
    const { machineId, team, order, sale } = await sent()

    sale.pay(order._id, team.teamId)
    await advanceCheckout(order._id, sale.ports, at(5))
    expect(await saleSummaries()).toMatchObject([
      { state: 'open', payment: 'confirmed', blockedBy: 'machine_unavailable' },
    ])
    await signal(machineId, at(6))
    await advanceCheckout(order._id, sale.ports, at(6))
    expect(await record(order._id)).toMatchObject({ phase: 'linked' })
    expect((await record(order._id))?.review).toBeUndefined()
  })
})

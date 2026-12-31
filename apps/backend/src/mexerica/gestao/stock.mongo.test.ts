// The stock's private entry against a real database, with fictitious machines and teams.
import { afterAll, beforeAll, beforeEach, describe, expect, test } from 'bun:test'
import { ObjectId } from 'mongodb'

import { encryptLinodeToken } from '@/lib/byos/secrets'
import { closeDb, connectDb, db } from '@/lib/db'

import { advanceCheckout } from '../cloud-checkout/reconcile'
import { reserveForCheckout } from '../cloud-checkout/reserve'
import { cloudCheckouts } from '../cloud-checkout/store'
import { receiveSignal } from '../cloud-stock/machines'
import { reserveMachine } from '../cloud-stock/orders'
import { stockMachines, stockOrders } from '../cloud-stock/store'
import { agentMachines } from '../cloud-agent/store'

import { gestaoAudit } from './audit'
import { STALLED_RESERVATION_MS, stockOperations } from './stock'

import type { stockView } from './stock'
import type { ProviderCheckout, SalePorts } from '../cloud-checkout/ports'
import type { Operation } from './operations'

const mongoEnabled = Boolean(process.env.TEST_MONGODB_URI)
const NOW = new Date('2099-03-20T12:00:00Z')
const later = (ms: number) => new Date(NOW.getTime() + ms)
const operator = { id: new ObjectId().toHexString(), userId: 'u', role: 'owner' as const }
const operations = stockOperations()
const teamId = new ObjectId()
const addressMachineIds: string[] = []
const originalLinodeKey = process.env.LINODE_BYOK_ENCRYPTION_KEY

const run = (key: string, body: Record<string, unknown>, now = NOW) =>
  operations[key]!.run({
    body,
    now,
    token: '',
    decision: { operator } as never,
    origin: 'https://panel.example.test',
    record: () => Promise.resolve(true),
  })

const read = async (now = NOW) =>
  (await run('GET /v1/stock', {}, now)).body as ReturnType<typeof stockView>

async function readyMachine() {
  const added = await run('POST /v1/stock/add', {
    provider: 'provider-a',
    providerRef: 'contract-001',
    region: 'eu',
  })
  const { id } = added.body as { id: string }

  await run('POST /v1/stock/change', { id, verified: true })
  await receiveSignal(
    { machineId: id, generation: 1, healthy: true, size: { vcpus: 4, memoryGb: 8, diskGb: 80 } },
    NOW,
  )

  return id
}

const QUOTE = {
  offerId: 'box-4x8-v1',
  version: 1,
  billingCountry: 'BR',
  currency: 'brl',
  amountMinor: 3,
  interval: 'month' as const,
  planId: 'plan-test',
  priceId: 'price-local',
}

/** A fictitious sale side that has been paid and granted as soon as it is asked. */
function paidSaleSide(): SalePorts {
  const sessions = new Map<string, ProviderCheckout>()
  const cycle = {
    subscriptionId: 'subscription-test',
    invoiceId: 'invoice-test',
    periodStart: later(120_000),
    periodEnd: later(31 * 86_400_000),
  }

  return {
    environment: 'test',
    verify: { stripe: () => null, autumn: () => null },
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
      const orderId = intent.attach.checkoutSessionParams.clientReferenceId
      const customerId = intent.attach.customerId

      sessions.set(orderId, {
        checkoutId: 'session-test',
        url: 'https://checkout.invalid/session',
        stripeCustomerId: customerId,
        openedAt: later(60_000),
        expiresAt: later(31 * 60_000),
        state: 'complete',
        payment: 'paid',
        cycle,
        stripe: {
          ...cycle,
          orderId,
          customerId,
          quote: QUOTE,
          amountPaidMinor: QUOTE.amountMinor,
          paidAt: later(120_000),
          settlement: 'paid',
          subscriptionActive: true,
        },
        autumn: {
          ...cycle,
          customerId: teamId.toHexString(),
          planId: QUOTE.planId,
          version: QUOTE.version,
          granted: true,
        },
      })
    },
    find: async (orderId) => sessions.get(orderId) ?? 'absent',
    refund: async () => 'pending',
    notifyOperator: async () => undefined,
  }
}

describe.skipIf(!mongoEnabled)('machine stock entry with its database', () => {
  beforeAll(async () => {
    process.env.LINODE_BYOK_ENCRYPTION_KEY ??= '77'.repeat(32)
    await connectDb()
  })

  beforeEach(async () => {
    await Promise.all([
      stockMachines().deleteMany({}),
      stockOrders().deleteMany({}),
      agentMachines().deleteMany({ _id: { $in: addressMachineIds } }),
      cloudCheckouts().deleteMany({}),
      db().collection('teams').deleteOne({ _id: teamId }),
    ])
  })

  afterAll(async () => {
    await db().collection('teams').deleteOne({ _id: teamId })
    await gestaoAudit().deleteMany({ operatorId: operator.id })
    await closeDb()
    if (originalLinodeKey === undefined) delete process.env.LINODE_BYOK_ENCRYPTION_KEY
    else process.env.LINODE_BYOK_ENCRYPTION_KEY = originalLinodeKey
  })

  test('empty, last vacancy, silent machine and blocked machine', async () => {
    expect(await read()).toMatchObject({
      terms: true,
      offer: { vacancies: 0, lowStockAt: 2 },
      machines: [],
      orders: [],
    })
    const id = await readyMachine()

    expect(await read()).toMatchObject({ offer: { vacancies: 1 } })
    expect((await read()).machines[0]).toMatchObject({ id, state: 'available', signal: 'recent' })
    expect(await read(later(91_000))).toMatchObject({ offer: { vacancies: 0 } })
    expect((await read(later(91_000))).machines[0]).toMatchObject({ state: 'offline' })
    await run('POST /v1/stock/change', { id, blocked: true })
    expect(await read()).toMatchObject({ offer: { vacancies: 0 } })
    expect((await read()).machines[0]).toMatchObject({ state: 'blocked' })
  })

  test('terms and place persist on add and change; a bad set leaves the saved terms unchanged', async () => {
    const added = await run('POST /v1/stock/add', {
      provider: 'provider-a',
      providerRef: 'contract-terms',
      region: 'eu',
      place: { city: 'Fixture City', country: 'ZZ' },
      costMinor: 5,
      currency: 'brl',
      paidUntil: '2099-03-28',
    })
    const id = (added.body as { id: string }).id

    expect(await stockMachines().findOne({ _id: id })).toMatchObject({
      place: { city: 'Fixture City', country: 'ZZ' },
      terms: {
        costMinor: 5,
        currency: 'brl',
        paidUntil: new Date('2099-03-28T00:00:00.000Z'),
      },
    })
    await run('POST /v1/stock/change', {
      id,
      place: { city: 'Other City', country: 'YY' },
      costMinor: 8,
      currency: 'eur',
      paidUntil: '2099-04-01',
    })
    const changed = await stockMachines().findOne({ _id: id })

    expect(changed).toMatchObject({
      place: { city: 'Other City', country: 'YY' },
      terms: {
        costMinor: 8,
        currency: 'eur',
        paidUntil: new Date('2099-04-01T00:00:00.000Z'),
      },
    })
    const refused = await run('POST /v1/stock/change', { id, costMinor: 9, currency: 'usd' })

    expect(refused).toMatchObject({
      status: 400,
      body: { error: { code: 'invalid_terms' } },
    })
    expect(await stockMachines().findOne({ _id: id })).toMatchObject({ terms: changed!.terms })
  })

  test('the stock view reports only whether a machine has an encrypted address', async () => {
    const id = await readyMachine()
    const address = '203.0.113.44'

    addressMachineIds.push(id)
    await agentMachines().insertOne({
      _id: id,
      generation: 1,
      encryptedAddress: encryptLinodeToken(address),
    })
    const view = await read()

    expect(view.machines[0]).toMatchObject({ hasAddress: true, terms: null, place: null })
    expect(JSON.stringify(view)).not.toContain(address)
  })

  test('a reservation takes the vacancy, then shows why it is stuck', async () => {
    await readyMachine()
    const userId = new ObjectId()

    await db()
      .collection('teams')
      .insertOne({ _id: teamId, members: [{ userId, role: 'ADMINISTRATOR' }] })
    await reserveMachine(
      {
        teamId: teamId.toHexString(),
        userId: userId.toHexString(),
        attemptKey: 'attempt-1',
        quote: {
          offerId: 'box-4x8-v1',
          version: 1,
          billingCountry: 'ZZ',
          currency: 'USD',
          amountMinor: 1,
          interval: 'month',
          planId: 'plan-test',
          priceId: 'price-test',
        },
      },
      NOW,
    )
    const fresh = await read()

    expect(fresh.offer.vacancies).toBe(0)
    expect(fresh.machines[0]).toMatchObject({ state: 'reserved' })
    expect(fresh.orders[0]).toMatchObject({ status: 'reserved', attention: null })
    expect(JSON.stringify(fresh)).not.toContain(teamId.toHexString())
    expect(JSON.stringify(fresh)).not.toContain(userId.toHexString())
    expect((await read(later(91_000))).orders[0]).toMatchObject({ attention: 'machine' })
    await receiveSignal(
      {
        machineId: fresh.machines[0]!.id,
        generation: 1,
        healthy: true,
        size: { vcpus: 4, memoryGb: 8, diskGb: 80 },
      },
      later(STALLED_RESERVATION_MS + 1000),
    )
    expect((await read(later(STALLED_RESERVATION_MS + 1000))).orders[0]).toMatchObject({
      attention: 'stalled',
    })
  })

  test('paid and not delivered comes from the sale the server reconciled', async () => {
    await readyMachine()
    const userId = new ObjectId()

    await db()
      .collection('teams')
      .insertOne({ _id: teamId, members: [{ userId, role: 'ADMINISTRATOR' }] })
    const order = await reserveForCheckout(
      {
        teamId: teamId.toHexString(),
        userId: userId.toHexString(),
        attemptKey: 'attempt-1',
        quote: QUOTE,
        expiresAt: later(10 * 60_000),
      },
      NOW,
    )
    const ports = paidSaleSide()

    await advanceCheckout(order._id, ports, later(60_000))
    // The machine has been silent since its only report, so the paid order cannot be linked.
    await advanceCheckout(order._id, ports, later(5 * 60_000))
    const view = await read(later(5 * 60_000))

    expect(view.orders).toMatchObject([
      { id: order._id, status: 'reserved', payment: 'confirmed', blockedBy: 'machine_unavailable' },
    ])
    for (const hidden of [
      teamId.toHexString(),
      userId.toHexString(),
      'session-test',
      'price-local',
    ])
      expect(JSON.stringify(view)).not.toContain(hidden)
  })

  test('a machine that does not exist is refused', async () => {
    const result = await run('POST /v1/stock/change', {
      id: crypto.randomUUID(),
      blocked: true,
    })

    expect(result).toMatchObject({ status: 400, body: { error: { code: 'unknown_machine' } } })
  })
})

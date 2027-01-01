import { afterAll, beforeAll, beforeEach, describe, expect, test } from 'bun:test'
import { ObjectId } from 'mongodb'

import { config } from '@/config'
import { closeDb, connectDb, db } from '@/lib/db'
import { teams, users } from '@/lib/identity/shared'

import { cloudHistory, CLOUD_HISTORY } from '../cloud-history/store'
import { cloudCheckouts } from '../cloud-checkout/store'
import { stockOrders } from '../cloud-stock/store'

import { OWNER_TOKEN, NOW, setup, signedRequest } from './app-test-support'

import type { SalePorts } from '../cloud-checkout/ports'
import type { CheckoutRecord } from '../cloud-checkout/store'
import type { StockOrder } from '../cloud-stock/store'

const now = new Date('2099-06-01T12:00:00Z')
const quote = {
  offerId: 'fixture-offer',
  version: 4,
  billingCountry: 'ZZ',
  currency: 'xxx',
  amountMinor: 11,
  interval: 'month' as const,
  planId: 'fixture-plan',
  priceId: 'fixture-price',
  audience: 'business' as const,
  people: 4,
  units: 1,
}

describe.skipIf(!process.env.TEST_MONGODB_URI)('management billing operations', () => {
  const previousMode = config.mexericaCloudSale.mode
  const teamId = new ObjectId().toHexString()
  const personId = new ObjectId().toHexString()
  const purchaseIds = [`purchase-${crypto.randomUUID()}`, `purchase-${crypto.randomUUID()}`]
  const stateAt = new Date(now.getTime() - 60_000)
  const provider = {
    payments: async () => ({
      payments: [
        {
          date: now,
          description: 'Fixture subscription payment',
          amountMinor: quote.amountMinor,
          currency: quote.currency,
          methodKind: 'simulated',
          status: 'paid',
        },
      ],
      nextCursor: null,
    }),
  } as unknown as SalePorts

  beforeAll(async () => {
    await connectDb()
    config.mexericaCloudSale.mode = 'simulated'
  })

  beforeEach(async () => {
    await Promise.all([
      cloudCheckouts().deleteMany({ teamId }),
      stockOrders().deleteMany({ teamId }),
      cloudHistory().deleteMany({ team: teamId }),
      users().deleteOne({ _id: new ObjectId(personId) }),
      teams().deleteOne({ _id: new ObjectId(teamId) }),
    ])
    await users().insertOne({
      _id: new ObjectId(personId),
      name: 'Fixture Person',
      username: 'fixture-person',
      avatarURL: '',
      language: 'en',
      email: 'person@example.test',
      createdAt: now,
      updatedAt: now,
    })
    await teams().insertOne({
      _id: new ObjectId(teamId),
      name: 'Fixture Billing Team',
      avatarUrl: '',
      contactEmails: [],
      ownerID: new ObjectId(personId),
      members: [
        { userId: new ObjectId(personId), role: 'ADMINISTRATOR', joinedAt: now },
        { userId: new ObjectId(), role: 'VIEWER', joinedAt: now },
      ],
      createdAt: now,
      updatedAt: now,
    })
    const checkout = (purchaseId: string, second = false): CheckoutRecord => ({
      _id: purchaseId,
      teamId,
      attemptKey: purchaseId,
      machineId: `machine-${purchaseId}`,
      generation: 1,
      quote,
      phase: 'linked',
      ...(second ? { refundRequestedAt: now } : {}),
      confirmedAt: stateAt,
      checkedAt: now,
      createdAt: new Date(now.getTime() - (second ? 1_000 : 2_000)),
    })
    const purchaseOrders: StockOrder[] = purchaseIds.map((purchaseId, index) => ({
      _id: purchaseId,
      purchaseId,
      unit: 1,
      teamId,
      userId: personId,
      quote,
      attemptKey: purchaseId,
      machineId: `machine-${purchaseId}`,
      generation: 1,
      status: index === 1 ? 'closed' : 'linked',
      deviceId: `machine-reference-${String(index + 1)}`,
      linkedAt: stateAt,
      createdAt: stateAt,
    }))

    await cloudCheckouts().insertMany([checkout(purchaseIds[0]!), checkout(purchaseIds[1]!, true)])
    await stockOrders().insertMany(purchaseOrders)
    await cloudHistory().insertOne({
      purchase: purchaseIds[0]!,
      team: teamId,
      customerId: personId,
      kind: 'paid',
      time: stateAt,
      actor: 'provider',
      idempotencyKey: 'invoice-fixture',
      paymentQuote: {
        version: quote.version,
        currency: quote.currency,
        amountMinor: quote.amountMinor,
      },
    })
  })

  afterAll(async () => {
    await Promise.all([
      cloudCheckouts().deleteMany({ teamId }),
      stockOrders().deleteMany({ teamId }),
      cloudHistory().deleteMany({ team: teamId }),
      users().deleteOne({ _id: new ObjectId(personId) }),
      teams().deleteOne({ _id: new ObjectId(teamId) }),
    ])
    config.mexericaCloudSale.mode = previousMode
    await closeDb()
  })

  const appWith = (ports: SalePorts) => setup({ data: { billing: { ports: () => ports } } }).app
  const post = (app: ReturnType<typeof appWith>, path: string, body: Record<string, unknown>) =>
    app.fetch(
      signedRequest(path, { method: 'POST', session: OWNER_TOKEN, body: JSON.stringify(body) }),
    )

  test('searches by team, person, e-mail, and machine reference, with state and cursor filters', async () => {
    const app = appWith(provider)
    const byTeam = await post(app, '/v1/billing/customers', { search: 'Fixture Billing Team' })
    const byPerson = await post(app, '/v1/billing/customers', { search: 'Fixture Person' })
    const byEmail = await post(app, '/v1/billing/customers', { search: 'person@example.test' })
    const byMachine = await post(app, '/v1/billing/customers', {
      search: 'machine-reference-2',
    })
    const active = await post(app, '/v1/billing/customers', { state: 'active' })
    const activeBody = (await active.json()) as { customers: unknown[]; total: number }
    const firstPage = await post(app, '/v1/billing/customers', { limit: 1 })
    const firstPageBody = (await firstPage.json()) as {
      customers: { purchaseId: string }[]
      nextCursor: string | null
      total: number
    }
    const next = await post(app, '/v1/billing/customers', {
      limit: 1,
      cursor: firstPageBody.nextCursor,
    })
    const refundRequested = await post(app, '/v1/billing/customers', {
      state: 'refund_requested',
    })
    const summary = await post(app, '/v1/billing/summary', {})

    expect(((await byTeam.json()) as { customers: unknown[] }).customers).toHaveLength(2)
    expect(((await byPerson.json()) as { customers: unknown[] }).customers).toHaveLength(2)
    expect(((await byEmail.json()) as { customers: unknown[] }).customers).toHaveLength(2)
    expect(
      ((await byMachine.json()) as { customers: { purchaseId: string }[] }).customers[0],
    ).toMatchObject({ purchaseId: purchaseIds[1] })
    expect(activeBody.customers).toHaveLength(1)
    expect(activeBody.total).toBe(1)
    expect(firstPageBody.customers).toHaveLength(1)
    expect(firstPageBody.total).toBe(2)
    expect(firstPageBody.nextCursor).not.toBeNull()
    expect(((await next.json()) as { customers: unknown[] }).customers).toHaveLength(1)
    expect(((await refundRequested.json()) as { customers: unknown[] }).customers).toHaveLength(1)
    expect(await summary.json()).toMatchObject({
      total: 2,
      states: { active: 1, refund_requested: 1 },
    })
  })

  test('returns plan, payments, computers, and history together; provider failure only nulls payments', async () => {
    const app = appWith(provider)
    const detail = await post(app, '/v1/billing/customer', {
      teamId,
      purchaseId: purchaseIds[0],
    })
    const body = (await detail.json()) as Record<string, unknown>

    expect(body).toMatchObject({
      purchaseId: purchaseIds[0],
      plan: { people: quote.people, interval: quote.interval },
      amount: { minor: quote.amountMinor, currency: quote.currency },
      seats: { paid: 4, used: 2 },
      payments: [{ methodKind: 'simulated', status: 'paid' }],
      history: [{ kind: 'paid' }],
    })
    expect(body.computers as unknown[]).toHaveLength(1)
    expect(JSON.stringify(body)).not.toContain('203.0.113.7')
    expect(JSON.stringify(body)).not.toContain('lastFour')

    const unavailable = {
      payments: async () => {
        throw new Error('provider down')
      },
    } as unknown as SalePorts
    const degraded = await post(appWith(unavailable), '/v1/billing/customer', {
      teamId,
      purchaseId: purchaseIds[0],
    })
    const degradedBody = (await degraded.json()) as Record<string, unknown>

    expect(degradedBody.payments).toBeNull()
    expect(degradedBody.plan).toEqual(body.plan)
    expect(degradedBody.history).toEqual(body.history)

    const unsafeProvider = {
      payments: async () => ({
        payments: [
          Object.assign(
            {
              date: now,
              description: 'Fixture card payment',
              amountMinor: quote.amountMinor,
              currency: quote.currency,
              methodKind: 'card',
              lastFour: '1234',
              status: 'paid' as const,
            },
            {
              fullCardNumber: '4111111111111111',
              providerSecret: 'fixture-secret',
              ip: '203.0.113.9',
            },
          ),
          Object.assign(
            {
              date: now,
              description: 'Malformed card payment',
              amountMinor: quote.amountMinor,
              currency: quote.currency,
              methodKind: 'card',
              lastFour: '4111111111111111',
              status: 'paid' as const,
            },
            { ip: '203.0.113.10' },
          ),
        ],
        nextCursor: null,
      }),
    } as unknown as SalePorts
    const safe = await post(appWith(unsafeProvider), '/v1/billing/customer', {
      teamId,
      purchaseId: purchaseIds[0],
    })
    const safeBody = (await safe.json()) as Record<string, unknown>

    expect(safeBody.payments).toEqual([
      {
        date: now.toISOString(),
        description: 'Fixture card payment',
        amountMinor: quote.amountMinor,
        currency: quote.currency,
        methodKind: 'card',
        lastFour: '1234',
        status: 'paid',
      },
      {
        date: now.toISOString(),
        description: 'Malformed card payment',
        amountMinor: quote.amountMinor,
        currency: quote.currency,
        methodKind: 'card',
        status: 'paid',
      },
    ])
    expect(JSON.stringify(safeBody)).not.toContain('4111111111111111')
    expect(JSON.stringify(safeBody)).not.toContain('fixture-secret')
    expect(JSON.stringify(safeBody)).not.toContain('203.0.113.9')
    expect(JSON.stringify(safeBody)).not.toContain('203.0.113.10')
  })

  test('switch-off returns 404 without creating the history collection or index', async () => {
    await db()
      .collection(CLOUD_HISTORY)
      .drop()
      .catch(() => undefined)
    config.mexericaCloudSale.mode = 'off'
    const response = await post(setup().app, '/v1/billing/summary', {})
    const collections = await db().listCollections({ name: CLOUD_HISTORY }).toArray()

    expect(response.status).toBe(404)
    expect(collections).toHaveLength(0)
  })
})

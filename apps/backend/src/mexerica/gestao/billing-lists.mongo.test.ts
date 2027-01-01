import { afterAll, afterEach, beforeAll, describe, expect, test } from 'bun:test'
import { ObjectId } from 'mongodb'

import { config } from '@/config'
import { closeDb, connectDb } from '@/lib/db'
import { teams } from '@/lib/identity/shared'

import { paymentIdOf } from '../cloud-checkout/payment-id'
import { cloudCheckouts } from '../cloud-checkout/store'
import { simulatorOfferFor } from '../cloud-sale-simulator/offer'
import { simulatorAllPayments } from '../cloud-sale-simulator/payments'

import { NOW, OWNER_TOKEN, setup, signedRequest } from './app-test-support'

import type { SalePorts } from '../cloud-checkout/ports'
import type { CheckoutRecord, SimulatedInvoice } from '../cloud-checkout/store'

const TEAM = 'Fixture listed team'
const quote = {
  offerId: 'fixture-offer',
  version: 1,
  billingCountry: 'ZZ',
  currency: 'xxx',
  amountMinor: 10,
  interval: 'month' as const,
  planId: 'fixture-plan',
  priceId: 'fixture-price',
  audience: 'business' as const,
  people: 2,
}

type Row = {
  id: string
  purchaseId: string
  team: { id: string; name: string } | null
  hasCustomer: boolean
  status: string
  lastFour?: string
}

describe.skipIf(!process.env.TEST_MONGODB_URI)('payments and plans for management', () => {
  const made: string[] = []

  const previousMode = config.mexericaCloudSale.mode

  beforeAll(async () => {
    config.mexericaCloudSale.mode = 'simulated'
    await connectDb()
  })
  afterEach(async () => {
    await Promise.all([
      teams().deleteMany({ _id: { $in: made.map((id) => new ObjectId(id)) } }),
      cloudCheckouts().deleteMany({ teamId: { $in: made } }),
    ])
    made.length = 0
  })
  afterAll(async () => {
    config.mexericaCloudSale.mode = previousMode
    await closeDb()
  })

  async function sold(
    settlements: ('paid' | 'failed' | 'refunded' | 'disputed')[] = ['paid'],
    more: Partial<CheckoutRecord> = {},
  ) {
    const team = new ObjectId()
    const teamId = team.toHexString()
    const _id = `listed-${teamId}`
    const session = {
      checkoutId: `checkout-${teamId}`,
      url: 'https://payments.example.test/session',
      stripeCustomerId: `customer-${teamId}`,
      openedAt: NOW,
      expiresAt: NOW,
    }
    const invoices = settlements.map((settlement, index): SimulatedInvoice => {
      const cycle = {
        subscriptionId: `subscription-${teamId}`,
        invoiceId: `invoice-${teamId}-${String(index)}`,
        periodStart: NOW,
        periodEnd: NOW,
      }

      return {
        cycle,
        payment: 'paid',
        createdAt: NOW,
        autumn: null,
        stripe: {
          ...cycle,
          orderId: _id,
          customerId: session.stripeCustomerId,
          quote,
          amountPaidMinor: 10,
          paidAt: NOW,
          settlement,
          subscriptionActive: true,
        },
      }
    })

    made.push(teamId)
    await teams().insertOne({
      _id: team,
      ownerID: new ObjectId(),
      name: TEAM,
      avatarUrl: '',
      contactEmails: [],
      members: [],
      createdAt: NOW,
      updatedAt: NOW,
    })
    await cloudCheckouts().insertOne({
      _id,
      teamId,
      attemptKey: _id,
      machineId: `machine-${_id}`,
      generation: 1,
      quote,
      phase: 'linked',
      confirmedAt: NOW,
      checkedAt: NOW,
      createdAt: NOW,
      simulated: { session, state: 'complete', attachKeys: [], refundKeys: [], invoices },
      ...more,
    })

    return {
      _id,
      teamId,
      payment: (index: number) => paymentIdOf(invoices[index]!.cycle.invoiceId),
    }
  }

  const panel = (ports: Partial<SalePorts>) => {
    const { app } = setup({
      data: { billing: { enabled: () => true, ports: () => ports as SalePorts } },
    })

    return async <Body>(path: string, body: object = {}) => {
      const response = await app.fetch(
        signedRequest(path, { method: 'POST', session: OWNER_TOKEN, body: JSON.stringify(body) }),
      )

      return { status: response.status, body: (await response.json()) as Body }
    }
  }
  const simulated = panel({ allPayments: simulatorAllPayments })

  async function listed(group?: string) {
    const rows: Row[] = []
    let cursor: string | null = null

    do {
      const page: { status: number; body: { payments: Row[]; nextCursor: string | null } } =
        await simulated('/v1/billing/payments', {
          ...(group ? { group } : {}),
          ...(cursor ? { cursor } : {}),
        })

      expect(page.status).toBe(200)
      expect(page.body.payments.length).toBeLessThanOrEqual(20)
      rows.push(...page.body.payments)
      cursor = page.body.nextCursor
    } while (cursor)

    return rows.filter(({ purchaseId }) => made.some((id) => purchaseId.endsWith(id)))
  }

  test('every payment comes once across pages, in its groups, with its team masked', async () => {
    const many = await sold(Array.from({ length: 23 }, () => 'paid' as const))
    const mixed = await sold(['paid', 'failed', 'refunded', 'disputed'])

    await cloudCheckouts().updateOne(
      { _id: mixed._id },
      { $set: { 'simulated.invoices.0.refundedMinor': 4 } },
    )
    const all = await listed()

    expect(all).toHaveLength(27)
    expect(new Set(all.map(({ id }) => id)).size).toBe(27)
    expect(all.every(({ team, hasCustomer }) => team?.name && hasCustomer)).toBe(true)
    expect(JSON.stringify(all)).not.toContain(TEAM)
    expect(JSON.stringify(all)).not.toContain('invoice-')
    const of = async (group: string) =>
      new Set(
        (await listed(group))
          .filter(({ purchaseId }) => purchaseId === mixed._id)
          .map(({ id }) => id),
      )

    expect(await of('paid')).toEqual(new Set([mixed.payment(0)]))
    expect(await of('open')).toEqual(new Set([mixed.payment(1), mixed.payment(3)]))
    expect(await of('returned')).toEqual(new Set([mixed.payment(0), mixed.payment(2)]))
    expect((await listed('paid')).filter(({ purchaseId }) => purchaseId === many._id)).toHaveLength(
      23,
    )
  })

  test('a payment without its purchase has no team, and a deleted team has no name', async () => {
    const gone = await sold()
    const unpaid = await sold(['failed'], { confirmedAt: undefined, phase: 'open' })

    await teams().updateOne({ _id: new ObjectId(gone.teamId) }, { $set: { deletedAt: NOW } })
    const payment = {
      id: 'a'.repeat(64),
      date: NOW,
      description: 'Fixture payment',
      amountMinor: 10,
      currency: 'xxx',
      methodKind: 'card',
      lastFour: '4111111111111111',
      status: 'paid' as const,
      providerSecret: 'fixture-secret',
    }
    const post = panel({
      allPayments: async () => ({
        payments: ['erased-purchase', gone._id, unpaid._id].map((purchaseId) => ({
          ...payment,
          purchaseId,
        })),
        nextCursor: null,
      }),
    })
    const { body } = await post<{ payments: Row[] }>('/v1/billing/payments')

    expect(body.payments).toMatchObject([
      { purchaseId: 'erased-purchase', team: null, hasCustomer: false },
      { team: { id: gone.teamId, name: '' }, hasCustomer: true },
      { team: { id: unpaid.teamId }, hasCustomer: false },
    ])
    expect(JSON.stringify(body)).not.toContain('4111')
    expect(JSON.stringify(body)).not.toContain('fixture-secret')
  })

  test('plans come from the offer source, with who has each one now', async () => {
    const offers = async () => [
      simulatorOfferFor('personal', 1),
      { ...simulatorOfferFor('business', 2), yearly: undefined },
    ]
    const post = panel({ offers })
    const read = async () =>
      (await post<{ plans: { customers: number }[]; otherCustomers: number }>('/v1/billing/plans'))
        .body
    const before = await read()

    await sold()
    await sold(['paid'], { refundedAt: NOW })
    await sold(['paid'], { quote: { ...quote, people: 3 } })
    const after = await read()

    expect(after.plans).toMatchObject([
      {
        audience: 'personal',
        people: 1,
        units: 1,
        simulated: true,
        month: [{ currency: 'brl' }, { currency: 'usd' }],
        year: [{ currency: 'brl' }, { currency: 'usd' }],
      },
      { audience: 'business', people: 2, year: null },
    ])
    expect(after.plans[1]!.customers - before.plans[1]!.customers).toBe(1)
    expect(after.plans[0]!.customers).toBe(before.plans[0]!.customers)
    expect(after.otherCustomers - before.otherCustomers).toBe(1)
  })

  test('wrong filters are refused, and a provider that does not answer is said so', async () => {
    const down = panel({
      allPayments: () => Promise.reject(new Error('down')),
      offers: () => Promise.reject(new Error('down')),
    })

    expect((await simulated('/v1/billing/payments', { group: 'other' })).status).toBe(400)
    for (const cursor of [7, 'not-a-cursor'])
      expect(await simulated<unknown>('/v1/billing/payments', { cursor })).toEqual({
        status: 400,
        body: { error: { code: 'invalid_cursor' } },
      })
    for (const post of [down, panel({})])
      for (const path of ['/v1/billing/payments', '/v1/billing/plans'])
        expect(await post<unknown>(path)).toEqual({
          status: 503,
          body: { error: { code: 'provider_unavailable' } },
        })
  })
})

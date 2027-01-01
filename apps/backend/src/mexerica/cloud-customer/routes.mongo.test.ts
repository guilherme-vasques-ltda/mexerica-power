import { afterAll, beforeAll, beforeEach, describe, expect, test } from 'bun:test'
import { Hono } from 'hono'
import { ObjectId } from 'mongodb'

import { agentDevices } from '@/lib/agent/devices/store'
import { closeDb, connectDb, withTransaction } from '@/lib/db'
import { errorHandler } from '@/lib/errors'
import { mintCliToken } from '@/lib/identity/cli-tokens'
import { createUserSession, userSessions } from '@/lib/identity/sessions'
import { teams, users } from '@/lib/identity/shared'
import { requireAuth, requireTeamMember } from '@/middleware/auth/core'
import { createAgentDeviceRoutes } from '@/routes/agent/routes-devices'

import { reserveForCheckout } from '../cloud-checkout/reserve'
import { cloudCheckouts } from '../cloud-checkout/store'
import { resolveCloudOffer } from '../cloud-commerce/offer'
import { renewalRecord } from '../cloud-commerce/renewal-record'
import { readLinkedSubscription } from '../cloud-commerce/renewal-state'
import { receiveSignal, registerMachine } from '../cloud-stock/machines'
import { linkPaidOrder, releaseReservation } from '../cloud-stock/orders'
import { STOCK_OFFER, stockMachines, stockOrders } from '../cloud-stock/store'

import { createCloudCustomerRoutes } from './routes'

import type { CustomerReadSettings } from './read'
import type { TeamAuthVariables } from '@/lib/identity/request-variables'

const now = new Date('2099-05-01T12:00:00Z')
const periodEnd = new Date('2099-06-01T12:00:00Z')
const graceMs = 60_000
const region = STOCK_OFFER.region.toUpperCase()
const verifiedOffer = {
  offerId: STOCK_OFFER.id,
  planId: 'fixture-provider-plan',
  version: 9,
  local: { country: 'BR', currency: 'brl', priceId: 'fixture-local-price', amountMinor: 21 },
  international: {
    countries: ['US'],
    currency: 'usd',
    priceId: 'fixture-other-price',
    amountMinor: 32,
  },
  localMinorPerInternationalUnit: 500,
}
const market = { billingCountry: 'BR', lockedCurrency: null } as const
const quote = resolveCloudOffer(verifiedOffer, market, true)

describe.skipIf(!process.env.TEST_MONGODB_URI)('read-only customer Cloud contract', () => {
  const admin = new ObjectId()
  const viewer = new ObjectId()
  const otherAdmin = new ObjectId()
  const team = new ObjectId()
  const otherTeam = new ObjectId()
  const teamId = team.toHexString()
  const otherTeamId = otherTeam.toHexString()
  const userIds = [admin, viewer, otherAdmin]
  const teamIds = [teamId, otherTeamId]
  let adminToken: string
  let viewerToken: string
  let otherToken: string
  let salesEnabled: boolean
  let context: Awaited<ReturnType<CustomerReadSettings['offerContext']>>
  let queried: string[]
  let clock: Date
  const scope = '/teams/:teamId'
  const customerPath = (id = teamId) => `/teams/${id}/mexerica-cloud`
  const guards = { requireAuth, requireTeamMember: requireTeamMember() }
  const app = new Hono<{ Variables: TeamAuthVariables }>().onError(errorHandler).route(
    `${scope}/mexerica-cloud`,
    createCloudCustomerRoutes(
      {
        salesEnabled: () => salesEnabled,
        offerContext: async (id) => {
          queried.push(id)

          return context
        },
        graceMs,
        now: () => clock,
      },
      guards,
    ),
  )

  async function clearFixtures() {
    await Promise.all([
      cloudCheckouts().deleteMany({ teamId: { $in: teamIds } }),
      stockOrders().deleteMany({ teamId: { $in: teamIds } }),
      stockMachines().deleteMany({ provider: `customer-test-${teamId}` }),
      agentDevices().deleteMany({ 'box.teamId': { $in: teamIds } }),
    ])
  }

  beforeAll(async () => {
    await connectDb()
    await users().insertMany(
      userIds.map((_id) => ({
        _id,
        email: `${_id}@example.test`,
        name: 'Test account',
        username: _id.toHexString(),
        avatarURL: '',
        language: 'en-US',
        createdAt: now,
        updatedAt: now,
      })),
    )
    await teams().insertMany(
      [
        { _id: team, ownerID: admin, viewer },
        { _id: otherTeam, ownerID: otherAdmin, viewer: null },
      ].map(({ _id, ownerID, viewer }) => ({
        _id,
        ownerID,
        name: 'Fixture team',
        avatarUrl: '',
        contactEmails: [],
        members: [
          { userId: ownerID, role: 'ADMINISTRATOR' as const, joinedAt: now },
          ...(viewer ? [{ userId: viewer, role: 'VIEWER' as const, joinedAt: now }] : []),
        ],
        createdAt: now,
        updatedAt: now,
      })),
    )
    const tokens = await Promise.all([
      createUserSession(admin.toHexString()),
      createUserSession(viewer.toHexString()),
      createUserSession(otherAdmin.toHexString()),
    ])

    ;[adminToken, viewerToken, otherToken] = tokens
  })

  beforeEach(async () => {
    await clearFixtures()
    queried = []
    clock = now
    salesEnabled = true
    context = { market, enabledRegion: true, compatibleAI: true, verifiedOffer }
  })

  afterAll(async () => {
    await clearFixtures()
    await Promise.all([
      userSessions().deleteMany({ userId: { $in: userIds.map((id) => id.toHexString()) } }),
      users().deleteMany({ _id: { $in: userIds } }),
      teams().deleteMany({ _id: { $in: [team, otherTeam] } }),
    ])
    await closeDb()
  })

  const get = (token = adminToken, path = customerPath()) =>
    app.request(path, { headers: { Authorization: `Bearer ${token}` } })
  const read = async (token?: string, path?: string) => (await get(token, path)).json()
  const state = (status: string) => ({ kind: 'subscription', status })

  async function available() {
    const id = await registerMachine(
      {
        provider: `customer-test-${teamId}`,
        providerRef: 'internal-ref',
        region: STOCK_OFFER.region,
      },
      now,
    )

    await stockMachines().updateOne({ _id: id }, { $set: { verified: true } })
    await receiveSignal(
      {
        machineId: id,
        generation: 1,
        healthy: true,
        size: {
          vcpus: STOCK_OFFER.vcpus,
          memoryGb: STOCK_OFFER.memoryGb,
          diskGb: STOCK_OFFER.diskGb,
        },
      },
      now,
    )
  }
  async function reserve(attemptKey = 'fixture-attempt') {
    await available()
    if (!('quote' in quote)) throw new Error('Fixture offer was rejected')

    return reserveForCheckout(
      {
        teamId,
        userId: admin.toHexString(),
        attemptKey,
        quote: quote.quote,
        expiresAt: new Date(now.getTime() + 30 * 60_000),
      },
      now,
    )
  }

  test('a separate team and a request without a person cannot read any commercial data', async () => {
    await reserve()
    expect((await app.request(customerPath())).status).toBe(401)
    expect((await get(otherToken)).status).toBe(403)
    expect((await get(adminToken, customerPath(otherTeamId))).status).toBe(403)
    const cli = await mintCliToken({
      userId: admin.toHexString(),
      name: 'fixture',
      kind: 'personal',
      teamId,
    })

    expect((await get(cli.token)).status).toBe(404)
    expect(queried).toEqual([])
    expect(await read(otherToken, customerPath(otherTeamId))).toEqual({
      kind: 'unavailable',
      reason: 'stock',
    })
    expect(queried).toEqual([otherTeamId])
  })

  test('the session role, resolved market and current stock decide what may be offered', async () => {
    expect(
      await read(viewerToken, `${customerPath()}?role=ADMINISTRATOR&teamId=${otherTeamId}`),
    ).toEqual({
      kind: 'unavailable',
      reason: 'permission',
    })
    expect(queried).toEqual([])
    expect(await read()).toEqual({ kind: 'unavailable', reason: 'stock' })
    await available()
    const reply = await get()

    expect(reply.headers.get('cache-control')).toBe('private, no-store')
    const terms = {
      revision: '9',
      currency: 'BRL',
      amountMinor: 21,
      region,
      vcpus: STOCK_OFFER.vcpus,
      memoryGiB: STOCK_OFFER.memoryGb,
    }

    expect(await reply.json()).toEqual({ kind: 'offer', offer: terms })
    if (!context) throw new Error('Expected fixture offer')
    context = { ...context, market: { billingCountry: 'US', lockedCurrency: 'usd' } }
    expect(await read()).toEqual({
      kind: 'offer',
      offer: { ...terms, currency: 'USD', amountMinor: 32 },
    })
    context = { ...context, market: { billingCountry: 'US', lockedCurrency: 'brl' } }
    expect(await read()).toEqual({ kind: 'unavailable', reason: 'offer' })
    context = { ...context, market, compatibleAI: false }
    expect(await read()).toEqual({ kind: 'unavailable', reason: 'ai' })
    context = { ...context, compatibleAI: true, enabledRegion: false }
    expect(await read()).toEqual({ kind: 'unavailable', reason: 'region' })
    context = { ...context, enabledRegion: true }
    clock = new Date(now.getTime() + 91_000)
    expect(await read()).toEqual({ kind: 'unavailable', reason: 'stock' })
  })

  test('a missing offer source is unavailable and never creates a checkout', async () => {
    context = null

    expect(await read()).toEqual({ kind: 'unavailable', reason: 'region' })
    expect(queried).toEqual([teamId])
    expect(await cloudCheckouts().countDocuments({ teamId })).toBe(0)
  })

  test('pausing sales hides the offer but not the same team’s order', async () => {
    salesEnabled = false
    expect(await read()).toEqual({ kind: 'hidden' })
    const order = await reserve()

    expect(await read(viewerToken, customerPath(teamId.toUpperCase()))).toEqual(
      state('awaitingPayment'),
    )
    await cloudCheckouts().updateOne({ _id: order._id }, { $set: { phase: 'sent' } })
    expect(await read()).toEqual(state('confirmingPayment'))
    await cloudCheckouts().updateOne(
      { _id: order._id },
      { $set: { phase: 'open', confirmedAt: now } },
    )
    expect(await read()).toEqual(state('preparing'))
    await cloudCheckouts().updateOne(
      { _id: order._id },
      { $set: { review: 'machine_unavailable' } },
    )
    expect(await read()).toEqual(state('blocked'))
    expect(queried).toEqual([])
  })

  test('a clean release permits another offer, but a late payment needs follow-up', async () => {
    const order = await reserve()

    await withTransaction(async (session) => {
      expect(await releaseReservation(order._id, session)).toBe(true)
      await cloudCheckouts().updateOne(
        { _id: order._id },
        { $set: { phase: 'released' } },
        { session },
      )
    })
    expect(await read()).toMatchObject({ kind: 'offer' })
    await cloudCheckouts().updateOne({ _id: order._id }, { $set: { review: 'paid_after_release' } })
    salesEnabled = false
    expect(await read()).toEqual(state('blocked'))
  })

  test('a reclaimed closed purchase is history and the team can reserve and receive again', async () => {
    const previous = await reserve('closed-history')

    await withTransaction(async (session) => {
      expect(await releaseReservation(previous._id, session)).toBe(true)
      await stockOrders().updateOne(
        { _id: previous._id },
        { $set: { status: 'closed', closedAt: now } },
        { session },
      )
      await cloudCheckouts().updateOne(
        { _id: previous._id },
        { $set: { phase: 'closed', reclaimedAt: now } },
        { session },
      )
    })
    expect(await read()).toMatchObject({ kind: 'offer' })
    salesEnabled = false
    expect(await read()).toEqual({ kind: 'hidden' })
    salesEnabled = true

    const next = await reserve('new-after-reclaim')

    expect(await read()).toEqual(state('awaitingPayment'))
    await linkPaidOrder(
      next._id,
      async () => ({
        paid: true,
        granted: true,
        quote: next.quote,
        periodStart: now,
        periodEnd,
      }),
      now,
    )
    const cycle = {
      subscriptionId: 'new-subscription',
      invoiceId: 'new-invoice',
      periodStart: now,
      periodEnd,
    }
    const session = {
      checkoutId: 'new-checkout',
      stripeCustomerId: 'new-customer',
      url: 'https://example.test/new-checkout',
      openedAt: now,
      expiresAt: new Date(now.getTime() + 30 * 60_000),
    }

    await cloudCheckouts().updateOne(
      { _id: next._id },
      { $set: { phase: 'linked', cycle, session, confirmedAt: now } },
    )
    expect(await read()).toEqual({ ...state('active'), periodEnd: periodEnd.toISOString() })
  })

  test('a closed purchase with an open payment review still blocks the team', async () => {
    const previous = await reserve('closed-payment-review')

    await withTransaction(async (session) => {
      expect(await releaseReservation(previous._id, session)).toBe(true)
      await stockOrders().updateOne(
        { _id: previous._id },
        { $set: { status: 'closed', closedAt: now } },
        { session },
      )
      await cloudCheckouts().updateOne(
        { _id: previous._id },
        {
          $set: {
            phase: 'closed',
            reclaimedAt: now,
            paymentReview: 'payment_after_reclaim',
          },
        },
        { session },
      )
    })
    expect(await read()).toEqual(state('blocked'))
  })

  test('commercial lifecycle follows renewal and never reports host state or provider fields', async () => {
    const order = await reserve()

    await linkPaidOrder(
      order._id,
      async () => ({
        paid: true,
        granted: true,
        quote: order.quote,
        periodStart: now,
        periodEnd,
      }),
      now,
    )
    const cycle = {
      subscriptionId: 'fixture-subscription',
      invoiceId: 'fixture-invoice',
      periodStart: now,
      periodEnd,
    }
    const session = {
      checkoutId: 'fixture-checkout',
      stripeCustomerId: 'fixture-customer',
      url: 'https://example.test/fixture',
      openedAt: now,
      expiresAt: new Date(now.getTime() + 30 * 60_000),
    }

    await cloudCheckouts().updateOne(
      { _id: order._id },
      { $set: { phase: 'linked', cycle, session, confirmedAt: now } },
    )
    await stockOrders().updateOne(
      { _id: order._id },
      { $set: { access: { revision: 1, suspendedAt: now } } },
    )
    salesEnabled = false
    expect(await read()).toEqual({ ...state('active'), periodEnd: periodEnd.toISOString() })
    const sale = await cloudCheckouts().findOne({ _id: order._id })
    const linked = sale && (await readLinkedSubscription(sale, graceMs))

    if (!linked) throw new Error('Expected verified subscription')
    for (const [phase, expected] of [
      ['grace', state('renewalDue')],
      ['suspended', state('renewalDue')],
      ['ending', { ...state('ending'), periodEnd: periodEnd.toISOString() }],
      ['retained', { ...state('ended'), periodEnd: periodEnd.toISOString() }],
    ] as const) {
      const renewal = renewalRecord(
        undefined,
        { ...linked.subscription, status: phase },
        [],
        now,
        60_000,
      )

      await cloudCheckouts().updateOne({ _id: order._id }, { $set: { renewal } })
      expect(await read()).toEqual(expected)
    }
    expect(queried).toEqual([])
  })

  test('the old server is allowed to omit this route without changing its authenticated catalog', async () => {
    const old = new Hono()
      .onError(errorHandler)
      .use('/agent/*', requireAuth)
      .route('/agent', createAgentDeviceRoutes())
    const headers = { Authorization: `Bearer ${adminToken}` }

    expect((await old.request(customerPath(), { headers })).status).toBe(404)
    const catalog = await old.request(`/agent/devices?teamId=${teamId}`, { headers })

    expect(catalog.status).toBe(200)
    expect(await catalog.json()).toMatchObject({ devices: [], canCreateBox: true })
    expect((await app.request(customerPath(), { method: 'POST', headers })).status).toBe(404)
  })
})

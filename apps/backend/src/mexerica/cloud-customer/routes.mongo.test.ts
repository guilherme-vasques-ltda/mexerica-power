import { afterAll, beforeAll, beforeEach, describe, expect, test } from 'bun:test'
import { Hono } from 'hono'
import { ObjectId } from 'mongodb'

import { agentDevices } from '@/lib/agent/devices/store'
import { closeDb, connectDb, withTransaction } from '@/lib/db'
import { errorHandler } from '@/lib/errors'
import { mintCliToken } from '@/lib/identity/cli-tokens'
import { signNuphosToken } from '@/lib/identity/auth'
import { createUserSession, userSessions } from '@/lib/identity/sessions'
import { teams, users } from '@/lib/identity/shared'
import { requireAuth, requireTeamMember, requireTeamRole } from '@/middleware/auth/core'
import { createAgentDeviceRoutes } from '@/routes/agent/routes-devices'

import { advancePendingCheckouts } from '../cloud-checkout/worker'
import { reserveForCheckout } from '../cloud-checkout/reserve'
import { cloudCheckouts } from '../cloud-checkout/store'
import { resolveCloudOffer } from '../cloud-commerce/offer'
import { renewalRecord } from '../cloud-commerce/renewal-record'
import { readLinkedSubscription } from '../cloud-commerce/renewal-state'
import { receiveSignal, registerMachine } from '../cloud-stock/machines'
import { linkPaidOrder, releaseReservation } from '../cloud-stock/orders'
import { STOCK_OFFER, stockMachines, stockOrders } from '../cloud-stock/store'
import { createCloudSaleSimulator } from '../cloud-sale-simulator/ports'
import { createCloudSaleSimulatorRoutes } from '../cloud-sale-simulator/routes'

import { createCloudCustomerRoutes } from './routes'

import type { CustomerReadSettings } from './read'
import type { TeamAuthVariables } from '@/lib/identity/request-variables'

const now = new Date('2099-05-01T12:00:00Z')
const periodEnd = new Date('2099-06-01T12:00:00Z')
const graceMs = 60_000
const keepMs = 300_000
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
  simulated: true,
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
  let selections: { audience: 'personal' | 'business'; people: number }[]
  let businessMax: number | undefined
  let clock: Date
  let online = true
  const scope = '/teams/:teamId'
  const customerPath = (id = teamId) => `/teams/${id}/mexerica-cloud`
  const offerContext = async (
    id: string,
    selection?: { audience: 'personal' | 'business'; people: number },
  ) => {
    queried.push(id)
    if (!selection || !context?.verifiedOffer) return context
    selections.push(selection)
    const totals = [0, 21, 42, 51]
    const internationalTotals = [0, 32, 64, 80]

    return {
      ...context,
      verifiedOffer: {
        ...context.verifiedOffer,
        audience: selection.audience,
        people: selection.people,
        ...(selection.audience === 'business' && businessMax !== undefined
          ? { maxPeople: businessMax }
          : {}),
        local: {
          ...context.verifiedOffer.local,
          amountMinor: totals[selection.people] ?? 60,
        },
        international: {
          ...context.verifiedOffer.international,
          amountMinor: internationalTotals[selection.people] ?? 96,
        },
      },
    }
  }
  const simulator = createCloudSaleSimulator({
    offerContext: async (id, selection) => {
      const offered = await offerContext(id, selection)

      if (!offered?.verifiedOffer) return null

      return {
        market: offered.market,
        offer: offered.verifiedOffer,
        enabledRegion: offered.enabledRegion,
        compatibleAI: offered.compatibleAI,
      }
    },
    graceMs,
    keepMs,
    remindBeforeMs: [120_000, 30_000],
    sessionTtlMs: 900_000,
    now: () => clock,
  })
  const guards = {
    requireAuth,
    requireTeamMember: requireTeamMember(),
    requireAdministrator: requireTeamRole('ADMINISTRATOR'),
  }
  const app = new Hono<{ Variables: TeamAuthVariables }>()
    .onError(errorHandler)
    .route('/cloud-sale-simulator', createCloudSaleSimulatorRoutes(simulator))
    .route(
      `${scope}/mexerica-cloud`,
      createCloudCustomerRoutes(
        {
          salesEnabled: () => salesEnabled,
          offerContext,
          salePorts: simulator.ports,
          graceMs,
          connected: async () => online,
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
    await simulator.ensureIndexes()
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
    selections = []
    businessMax = 3
    clock = now
    online = true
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
  const review = async (
    audience: 'personal' | 'business' = 'business',
    people = 2,
    attemptKey = 'http-reserve-attempt',
  ) => {
    const response = await get(
      adminToken,
      `${customerPath()}?audience=${audience}&people=${String(people)}`,
    )
    const result = (await response.json()) as {
      offer: { revision: string; currency: string; amountMinor: number; units: number }
    }

    return {
      audience,
      people,
      interval: 'month',
      attemptKey,
      returnTo: 'web',
      revision: result.offer.revision,
      currency: result.offer.currency,
      amountMinor: result.offer.amountMinor,
      units: result.offer.units,
    }
  }
  const reserveHttp = (body: unknown, token = adminToken) =>
    app.request(`${customerPath()}/reserve`, {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${token}`,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify(body),
    })
  const resumeHttp = (body: object, token = adminToken) =>
    app.request(`${customerPath()}/resume`, {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${token}`,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({
        revision: '9',
        currency: 'BRL',
        amountMinor: 42,
        units: 1,
        ...body,
      }),
    })

  async function completeHttpPurchase(attemptKey: string) {
    await available()
    const response = await reserveHttp(await review('business', 2, attemptKey))
    const result = (await response.json()) as { purchase: { paymentUrl: string } }
    const checkoutPath = new URL(result.purchase.paymentUrl).pathname
    const payment = await app.request(`${checkoutPath}/action`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
      body: new URLSearchParams({ action: 'approve', delivery: 'once' }),
    })

    expect(response.status).toBe(201)
    expect(payment.status).toBe(303)
    const sale = await cloudCheckouts().findOne({ teamId })

    if (!sale) throw new Error('Expected the completed purchase')

    return sale
  }

  async function retainPurchase(saleId: string) {
    const sale = await cloudCheckouts().findOne({ _id: saleId })
    const linked = sale && (await readLinkedSubscription(sale, graceMs))

    if (!sale || !linked) throw new Error('Expected an active linked purchase')
    const keepUntil = new Date(clock.getTime() + keepMs)
    const renewal = renewalRecord(
      sale.renewal,
      { ...linked.subscription, status: 'retained', keepUntil },
      ['retain'],
      clock,
      keepMs,
    )

    await cloudCheckouts().updateOne({ _id: saleId }, { $set: { renewal } })

    return keepUntil
  }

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

  test('the selected offer carries the source audience, people, total, units, and test marker', async () => {
    await available()

    expect(await read(adminToken, `${customerPath()}?audience=business&people=2`)).toEqual({
      kind: 'offer',
      offer: {
        revision: '9',
        currency: 'BRL',
        amountMinor: 42,
        audience: 'business',
        people: 2,
        units: 1,
        maxPeople: 3,
        simulated: true,
        region,
        vcpus: STOCK_OFFER.vcpus,
        memoryGiB: STOCK_OFFER.memoryGb,
      },
    })
    expect(await read(adminToken, `${customerPath()}?audience=business&people=3`)).toMatchObject({
      kind: 'offer',
      offer: { audience: 'business', people: 3, amountMinor: 51, units: 1, maxPeople: 3 },
    })
    expect(selections).toEqual([
      { audience: 'business', people: 2 },
      { audience: 'business', people: 3 },
    ])
  })

  test('audience and people validation uses the active member count and the offer maximum', async () => {
    await available()

    expect((await get(adminToken, `${customerPath()}?audience=unknown&people=2`)).status).toBe(400)
    expect((await get(adminToken, `${customerPath()}?audience=personal&people=2`)).status).toBe(400)
    expect((await get(adminToken, `${customerPath()}?audience=business&people=1`)).status).toBe(409)
    expect((await get(adminToken, `${customerPath()}?audience=business&people=1.5`)).status).toBe(
      400,
    )
    expect((await get(adminToken, `${customerPath()}?audience=business&people=4`)).status).toBe(400)
    businessMax = undefined
    expect(await read(adminToken, `${customerPath()}?audience=business&people=2`)).toEqual({
      kind: 'unavailable',
      reason: 'offer',
    })
  })

  test('reserve rejects changed and browser-tampered quotes, absent offers, and unknown return targets', async () => {
    await available()
    const reviewed = await review()

    expect((await reserveHttp({ ...reviewed, people: 3 })).status).toBe(409)
    expect((await reserveHttp({ ...reviewed, revision: '10' })).status).toBe(409)
    expect((await reserveHttp({ ...reviewed, currency: 'USD' })).status).toBe(409)
    expect((await reserveHttp({ ...reviewed, amountMinor: reviewed.amountMinor + 1 })).status).toBe(
      409,
    )
    expect((await reserveHttp({ ...reviewed, units: 2 })).status).toBe(409)
    expect((await reserveHttp({ ...reviewed, planId: 'browser-plan' })).status).toBe(400)
    expect((await reserveHttp({ ...reviewed, returnTo: 'https://example.test' })).status).toBe(400)

    context = { market, enabledRegion: true, compatibleAI: true, verifiedOffer: null }
    expect((await reserveHttp(reviewed)).status).toBe(409)
    expect(await stockOrders().countDocuments({ teamId })).toBe(0)
  })

  test("the delivered computer is named in the buyer's language", async () => {
    await available()
    const { paymentUrl } = (
      (await (
        await app.request(`${customerPath()}/reserve`, {
          method: 'POST',
          headers: {
            Authorization: `Bearer ${adminToken}`,
            'Content-Type': 'application/json',
            'X-Atlas-Locale': 'pt-BR',
          },
          body: JSON.stringify(await review('business', 2, 'named-purchase')),
        })
      ).json()) as { purchase: { paymentUrl: string } }
    ).purchase

    await app.request(`${new URL(paymentUrl).pathname}/action`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
      body: new URLSearchParams({ action: 'approve', delivery: 'once' }),
    })
    const order = await stockOrders().findOne({ teamId, status: 'linked' })
    const device = await agentDevices().findOne({ deviceId: order!.deviceId! })

    expect(device?.label).toBe('Computador na nuvem')
  })

  test('a machine taken after the offer is shown cannot be reserved twice', async () => {
    await available()
    const reviewed = await review()
    const offered = await offerContext(teamId, { audience: 'business', people: 2 })
    const competingQuote = offered?.verifiedOffer
      ? resolveCloudOffer(offered.verifiedOffer, market, true, 'month')
      : null

    if (!competingQuote || !('quote' in competingQuote)) throw new Error('Expected fixture offer')
    await reserveForCheckout(
      {
        teamId: otherTeamId,
        userId: otherAdmin.toHexString(),
        attemptKey: 'competing-attempt',
        quote: competingQuote.quote,
        expiresAt: new Date(now.getTime() + 30 * 60_000),
      },
      now,
    )

    expect((await reserveHttp(reviewed)).status).toBe(409)
    expect(await stockOrders().countDocuments({ teamId })).toBe(0)
  })

  test('only administrators with a sign-in session can reserve', async () => {
    await available()
    const reviewed = await review()
    const cli = await mintCliToken({
      userId: admin.toHexString(),
      name: 'fixture',
      kind: 'personal',
      teamId,
    })
    const agent = signNuphosToken(admin.toHexString(), 60)

    expect((await app.request(`${customerPath()}/reserve`, { method: 'POST' })).status).toBe(401)
    expect((await reserveHttp(reviewed, viewerToken)).status).toBe(403)
    expect((await reserveHttp(reviewed, otherToken)).status).toBe(403)
    expect((await reserveHttp(reviewed, agent)).status).toBe(404)
    expect((await reserveHttp(reviewed, cli.token)).status).toBe(404)
  })

  test('availability requests require the administrator session and remove only that person', async () => {
    const cli = await mintCliToken({
      userId: admin.toHexString(),
      name: 'fixture',
      kind: 'personal',
      teamId,
    })
    const agent = signNuphosToken(admin.toHexString(), 60)
    const post = (token?: string) =>
      app.request(`${customerPath()}/notify-me`, {
        method: 'POST',
        headers: token ? { Authorization: `Bearer ${token}` } : {},
      })

    expect((await post()).status).toBe(401)
    expect((await post(viewerToken)).status).toBe(403)
    expect((await post(otherToken)).status).toBe(403)
    expect((await post(agent)).status).toBe(404)
    expect((await post(cli.token)).status).toBe(404)
    expect(await (await post(adminToken)).json()).toEqual({ subscribed: true, created: true })
    const byMember = await app.request(`${customerPath()}/notify-me`, {
      method: 'DELETE',
      headers: { Authorization: `Bearer ${viewerToken}` },
    })

    expect(await byMember.json()).toEqual({ subscribed: false, removed: false })
    const removed = await app.request(`${customerPath()}/notify-me`, {
      method: 'DELETE',
      headers: { Authorization: `Bearer ${adminToken}` },
    })

    expect(await removed.json()).toEqual({ subscribed: false, removed: true })
  })

  test('HTTP reserve, repeated attempt, simulated payment, and GET reach ready on one order', async () => {
    await available()
    const reviewed = await review('business', 2, 'http-flow-attempt')
    const firstResponse = await reserveHttp(reviewed)

    expect(firstResponse.status).toBe(201)
    const first = (await firstResponse.json()) as { purchase: { step: string; paymentUrl: string } }

    expect(first.purchase.step).toBe('waiting_payment')
    const secondResponse = await reserveHttp(reviewed)
    const second = (await secondResponse.json()) as { purchase: { paymentUrl: string } }

    expect(second.purchase.paymentUrl).toBe(first.purchase.paymentUrl)
    expect(await stockOrders().countDocuments({ teamId })).toBe(1)
    expect(await read(viewerToken)).toEqual({
      plan: { audience: 'business', people: 2, interval: 'month', units: 1 },
      ...state('awaitingPayment'),
      purchase: { step: 'waiting_payment' },
    })

    const checkoutPath = new URL(first.purchase.paymentUrl).pathname
    const payment = await app.request(`${checkoutPath}/action`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
      body: new URLSearchParams({ action: 'approve', delivery: 'once' }),
    })

    expect(payment.status).toBe(303)
    expect(await read()).toMatchObject({ purchase: { step: 'ready' } })
  })

  test('resume reuses the linked computer, returns the same payment page, and completes once paid', async () => {
    const sale = await completeHttpPurchase('resume-base-attempt')
    const order = await stockOrders().findOne({ teamId })
    const keepUntil = await retainPurchase(sale._id)
    const request = { attemptKey: 'resume-http-attempt', returnTo: 'web' }
    const firstResponse = await resumeHttp(request)

    expect(firstResponse.status).toBe(200)
    const first = (await firstResponse.json()) as { purchase: { step: string; paymentUrl: string } }

    expect(first.purchase.step).toBe('waiting_payment')
    expect((await resumeHttp(request, viewerToken)).status).toBe(403)
    const repeated = (await resumeHttp(request)).json() as Promise<{
      purchase: { paymentUrl: string }
    }>

    expect((await repeated).purchase.paymentUrl).toBe(first.purchase.paymentUrl)
    expect((await cloudCheckouts().findOne({ _id: sale._id }))?.resumeAttempt).toMatchObject({
      attemptKey: request.attemptKey,
      status: 'open',
      keepUntil,
    })

    const checkoutPath = new URL(first.purchase.paymentUrl).pathname
    const payment = await app.request(`${checkoutPath}/action`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
      body: new URLSearchParams({ action: 'approve', delivery: 'once' }),
    })

    expect(payment.status).toBe(303)
    await simulator.renewalPass(clock)
    await simulator.deliveryPass(clock)
    expect(await read()).toMatchObject({ purchase: { step: 'ready' } })
    expect(await cloudCheckouts().findOne({ _id: sale._id })).toMatchObject({
      machineId: sale.machineId,
      resumeAttempt: { attemptKey: request.attemptKey, status: 'complete' },
    })
    expect(await stockOrders().findOne({ _id: order?._id })).toMatchObject({
      status: 'linked',
      machineId: order?.machineId,
    })
  })

  test('ready waits for the computer to be connected, not only linked and healthy', async () => {
    online = false
    await completeHttpPurchase('offline-attempt')
    expect(await read()).toMatchObject({ purchase: { step: 'preparing' } })
    online = true
    expect(await read()).toMatchObject({ purchase: { step: 'ready' } })
  })

  test('two tabs resuming at once open a single payment page, which closes at keepUntil', async () => {
    const sale = await completeHttpPurchase('resume-tabs-base')
    const keepUntil = await retainPurchase(sale._id)
    const answers = await Promise.all(
      ['tab-one', 'tab-two'].map((attemptKey) => resumeHttp({ attemptKey, returnTo: 'web' })),
    )

    expect(answers.map(({ status: code }) => code).sort((a, b) => a - b)).toEqual([200, 409])
    const saved = await cloudCheckouts().findOne({ _id: sale._id })

    expect(saved?.simulated?.invoices).toHaveLength(2)
    expect(saved?.session?.expiresAt).toEqual(keepUntil)
  })

  test('a paid resume that was not read yet never opens a second payment', async () => {
    const sale = await completeHttpPurchase('resume-paid-base')
    const keepUntil = await retainPurchase(sale._id)

    expect((await resumeHttp({ attemptKey: 'paid-once', returnTo: 'web' })).status).toBe(200)
    const token = (await cloudCheckouts().findOne({ _id: sale._id }))!.session!.checkoutId

    await simulator.act(token, 'approve')
    await cloudCheckouts().updateOne(
      { _id: sale._id },
      { $set: { 'session.expiresAt': clock, 'resumeAttempt.status': 'pending' } },
    )
    clock = new Date(keepUntil.getTime() - 60_000)
    const again = await resumeHttp({ attemptKey: 'paid-twice', returnTo: 'web' })

    expect(again.status).toBe(409)
    expect(await again.json()).toMatchObject({ error: { code: 'payment_confirming' } })
    await simulator.renewalPass(clock)
    expect(await cloudCheckouts().findOne({ _id: sale._id })).toMatchObject({
      renewal: { status: 'active' },
      resumeAttempt: { status: 'complete' },
    })
  })

  test('someone who pays late twice gets the computer back both times', async () => {
    const sale = await completeHttpPurchase('late-twice')
    const saved = async () => (await cloudCheckouts().findOne({ _id: sale._id }))!
    const pass = async (at: Date) => {
      clock = at
      const machine = (await stockMachines().findOne({ provider: `customer-test-${teamId}` }))!

      await receiveSignal(
        {
          machineId: machine._id,
          generation: machine.generation,
          healthy: true,
          size: {
            vcpus: STOCK_OFFER.vcpus,
            memoryGb: STOCK_OFFER.memoryGb,
            diskGb: STOCK_OFFER.diskGb,
          },
        },
        clock,
      )
      await advancePendingCheckouts(simulator.ports, clock)
      await simulator.renewalPass(clock)
      await simulator.deliveryPass(clock)
    }

    await pass(clock)
    for (const month of [1, 2]) {
      const end = (await saved()).renewal!.cycle.periodEnd.getTime()

      clock = new Date(end + 1_000)
      await simulator.act((await saved()).session!.checkoutId, 'renew')
      await pass(new Date(end + graceMs + 120_000))
      expect((await saved()).renewal?.status, String(month)).toBe('suspended')
      clock = new Date(end + graceMs + 600_000)
      await simulator.act((await saved()).session!.checkoutId, 'approve')
      await pass(new Date(end + graceMs + 661_000))
      expect((await saved()).paymentReview, String(month)).toBeUndefined()
      expect((await saved()).renewal?.status, String(month)).toBe('active')
      expect((await stockOrders().findOne({ teamId }))?.access?.suspendedAt).toBeUndefined()
    }
  })

  test('resume closes after keepUntil', async () => {
    const sale = await completeHttpPurchase('resume-expired-base')
    const keepUntil = await retainPurchase(sale._id)

    clock = new Date(keepUntil.getTime() + 1)

    expect((await resumeHttp({ attemptKey: 'expired-resume', returnTo: 'web' })).status).toBe(409)
  })

  test('resume closes while reclaiming', async () => {
    const sale = await completeHttpPurchase('resume-reclaim-base')

    await retainPurchase(sale._id)
    await cloudCheckouts().updateOne(
      { _id: sale._id },
      { $set: { reclaiming: { orderId: sale._id, at: clock } } },
    )

    expect((await resumeHttp({ attemptKey: 'reclaiming-resume', returnTo: 'web' })).status).toBe(
      409,
    )
  })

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

    expect(await read(viewerToken, customerPath(teamId.toUpperCase()))).toEqual({
      ...state('awaitingPayment'),
      purchase: { step: 'waiting_payment' },
    })
    await cloudCheckouts().updateOne({ _id: order._id }, { $set: { phase: 'sent' } })
    expect(await read()).toEqual({
      ...state('confirmingPayment'),
      purchase: { step: 'confirming' },
    })
    await cloudCheckouts().updateOne(
      { _id: order._id },
      { $set: { phase: 'open', confirmedAt: now } },
    )
    expect(await read()).toEqual({ ...state('preparing'), purchase: { step: 'preparing' } })
    await cloudCheckouts().updateOne(
      { _id: order._id },
      { $set: { review: 'machine_unavailable' } },
    )
    expect(await read()).toEqual({ ...state('blocked'), purchase: { step: 'needs_support' } })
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

    expect(await read()).toEqual({
      ...state('awaitingPayment'),
      purchase: { step: 'waiting_payment' },
    })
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
    expect(await read()).toEqual({
      ...state('active'),
      periodEnd: periodEnd.toISOString(),
      computers: [{ deviceId: expect.any(String) }],
      purchase: { step: 'ready' },
    })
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
    expect(await read()).toEqual({
      ...state('active'),
      periodEnd: periodEnd.toISOString(),
      computers: [{ deviceId: expect.any(String) }],
      purchase: { step: 'ready' },
    })
    const sale = await cloudCheckouts().findOne({ _id: order._id })
    const linked = sale && (await readLinkedSubscription(sale, graceMs))

    if (!linked) throw new Error('Expected verified subscription')
    for (const [phase, expected] of [
      [
        'grace',
        { ...state('renewalDue'), graceUntil: linked.subscription.graceUntil.toISOString() },
      ],
      ['suspended', { ...state('renewalDue'), suspended: true }],
      ['ending', { ...state('ending'), periodEnd: periodEnd.toISOString() }],
      [
        'retained',
        {
          ...state('ended'),
          periodEnd: periodEnd.toISOString(),
          keepUntil: new Date(now.getTime() + 60_000).toISOString(),
        },
      ],
    ] as const) {
      const renewal = renewalRecord(
        undefined,
        { ...linked.subscription, status: phase },
        [],
        now,
        60_000,
      )

      await cloudCheckouts().updateOne({ _id: order._id }, { $set: { renewal } })
      expect(await read()).toEqual({
        ...expected,
        computers: [{ deviceId: expect.any(String) }],
      })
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

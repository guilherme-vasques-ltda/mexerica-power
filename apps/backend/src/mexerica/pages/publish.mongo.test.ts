import '@/routes/agent'

import { afterAll, beforeAll, beforeEach, describe, expect, test } from 'bun:test'
import { Hono } from 'hono'
import { ObjectId } from 'mongodb'

import { closeDb, connectDb, db } from '@/lib/db'
import { errorHandler } from '@/lib/errors'
import { useAgentDb } from '@/lib/test/doubles/agent-db'
import { useIdentity } from '@/lib/test/doubles/identity'
import { requireAuth } from '@/middleware/auth'

import { cloudCheckouts } from '../cloud-checkout/store'
import { renewalRecord } from '../cloud-commerce/renewal-record'
import { readLinkedSubscription } from '../cloud-commerce/renewal-state'
import { STOCK_OFFER, stockMachines, stockOrders } from '../cloud-stock/store'
import { prototypes } from '../prototypes/store'

import { pageCloudUntil } from './cloud-expiry'
import { renewsAt } from './publish'
import { createPagesRoutes } from './routes'

import type { AgentConversation } from '@/lib/agent/db'

const OWNER = `64b5f1c2e4b0a1d2c3e4${crypto.randomUUID().slice(0, 4)}`
const TEAM = `team${crypto.randomUUID().slice(0, 8)}`
const CLOUD = new ObjectId()
const FREE = new ObjectId()
const BUYER = new ObjectId()
const PAID_BOT = `bot-${crypto.randomUUID()}`
const FREE_BOT = `bot-${crypto.randomUUID()}`
const PAID_PAGE = crypto.randomUUID()
const FREE_PAGE = crypto.randomUUID()
const BOT = `bot-${crypto.randomUUID()}`
const LINE = crypto.randomUUID()
const PAGE = crypto.randomUUID()
let caller = OWNER
let signedIn: string | undefined
let published: Record<string, unknown>[] = []
let sent: Record<string, unknown>[] = []
let changes: Record<string, unknown>[] = []
let askedBy: unknown[] = []

useIdentity({ authenticateToken: async () => ({ user: { id: caller }, sessionId: signedIn }) })
useAgentDb({
  getReadableConversation: async (sessionId: string, userId: string, teamId?: string) => {
    if (sessionId === BOT)
      return { sessionId, userId: OWNER, teamId: TEAM, avatar: 'a' } as AgentConversation
    const team = sessionId === PAID_BOT ? CLOUD : sessionId === FREE_BOT ? FREE : null

    return team && userId === OWNER && teamId === team.toHexString()
      ? ({ sessionId, userId, teamId, avatar: 'a' } as AgentConversation)
      : null
  },
})

const gateway = Bun.serve({
  port: 0,
  hostname: '127.0.0.1',
  async fetch(request) {
    const body = (await request.json()) as {
      owner: string
      offset: number
      input: Record<string, unknown>
    }

    askedBy.push(body.owner)
    if (request.url.endsWith('/list'))
      return Response.json({
        result: {
          stats: { used: 3, limit: 10, purges: true },
          pages: published.slice(body.offset, body.offset + 50),
        },
      })
    if (request.url.endsWith('/change')) {
      changes.push(body)

      return Response.json({ result: { id: PAGE } })
    }
    sent.push(body.input)

    return Response.json({
      result: {
        pageId:
          body.input.title === PAID_BOT
            ? PAID_PAGE
            : body.input.title === FREE_BOT
              ? FREE_PAGE
              : PAGE,
        version: Number(body.input.baseVersion ?? 0) + 1,
      },
    })
  },
})
const settings = () => ({ url: `http://127.0.0.1:${String(gateway.port)}`, key: 'k' })
const app = new Hono()
  .route('/agent', new Hono().use('*', requireAuth).route('/', createPagesRoutes(settings)))
  .onError(errorHandler)
const call = (body?: unknown, artifact = 'painel') =>
  app.request(`/agent/mexerica-pages/bots/${BOT}/prototypes/${artifact}`, {
    method: body === undefined ? 'GET' : 'POST',
    headers: { Authorization: 'Bearer test-token', 'content-type': 'application/json' },
    ...(body === undefined ? {} : { body: JSON.stringify(body) }),
  })
const live = (version: number, source: string = LINE) => ({
  id: PAGE,
  slug: 'painel-1',
  title: 'Painel',
  source,
  visibility: 'private',
  version,
  updated: 1_798_200_000,
})

async function seedCloud(periodEnd: Date) {
  const now = new Date()
  const teamId = CLOUD.toHexString()
  const orderId = crypto.randomUUID()
  const machineId = crypto.randomUUID()
  const attemptKey = crypto.randomUUID()
  const quote = {
    offerId: STOCK_OFFER.id,
    version: 1,
    priceId: 'fixture',
    planId: 'fixture',
    interval: 'month' as const,
    currency: 'xxx',
    amountMinor: 1,
    billingCountry: 'ZZ',
  }

  await stockOrders().insertOne({
    _id: orderId,
    teamId,
    userId: BUYER.toHexString(),
    machineId,
    deviceId: crypto.randomUUID(),
    generation: 1,
    createdAt: now,
    linkedAt: now,
    attemptKey,
    quote,
    status: 'linked',
  })
  await stockMachines().insertOne({
    _id: machineId,
    orderId,
    generation: 1,
    region: STOCK_OFFER.region,
    size: { vcpus: STOCK_OFFER.vcpus, memoryGb: STOCK_OFFER.memoryGb, diskGb: STOCK_OFFER.diskGb },
    healthy: true,
    verified: true,
    blocked: false,
    provider: 'fixture',
    providerRef: machineId,
    createdAt: now,
    lastSignalAt: now,
  })
  await cloudCheckouts().insertOne({
    _id: orderId,
    teamId,
    machineId,
    generation: 1,
    attemptKey,
    quote,
    phase: 'linked',
    confirmedAt: now,
    createdAt: now,
    checkedAt: now,
    session: {
      checkoutId: crypto.randomUUID(),
      url: 'https://checkout.invalid/test',
      stripeCustomerId: 'fixture',
      openedAt: now,
      expiresAt: periodEnd,
    },
    cycle: {
      invoiceId: 'fixture',
      subscriptionId: 'fixture',
      periodStart: now,
      periodEnd,
    },
  })

  return orderId
}

test('the month starts over at midnight in São Paulo', () => {
  const next = (now: string) => renewsAt(new Date(now)).toISOString()

  expect(next('2026-12-25T12:00:00Z')).toBe('2027-01-01T03:00:00.000Z')
  expect(next('2027-01-01T02:59:00Z')).toBe('2027-01-01T03:00:00.000Z')
  expect(next('2027-01-01T03:00:00Z')).toBe('2027-02-01T03:00:00.000Z')
})

describe.skipIf(!process.env.TEST_MONGODB_URI)('publishing a page of a Bot', () => {
  beforeAll(async () => {
    await connectDb()
    const at = new Date()
    const kept = (version: number) => ({
      version,
      title: 'Decisões & Prioridades',
      fileId: `f${String(version)}`,
      sha256: '',
      createdAt: at,
    })

    await prototypes().insertOne({
      _id: LINE,
      teamId: TEAM,
      userId: OWNER,
      botId: BOT,
      artifactId: 'painel',
      title: 'Painel',
      folder: 'artifacts/Painel',
      last: 2,
      versions: [kept(1), kept(2)],
      createdAt: at,
      updatedAt: at,
    })
  })
  beforeEach(() => {
    caller = OWNER
    signedIn = 'signed-in-app'
    published = []
    sent = []
    changes = []
    askedBy = []
  })
  afterAll(async () => {
    await prototypes().deleteMany({ teamId: TEAM })
    await closeDb()
    await gateway.stop(true)
  })

  test('a new page gets one readable address, the same when the request is repeated', async () => {
    const body = { version: 1, html: '<h1>Oi</h1>', requestId: crypto.randomUUID() }

    expect(await (await call()).json()).toEqual({ used: 3, limit: 10, page: null })
    expect((await call(body)).status).toBe(201)
    expect((await call(body)).status).toBe(201)
    expect(sent[0]).toMatchObject({ title: 'Decisões & Prioridades', source: LINE })
    expect(sent[0]?.slug).toMatch(/^decisoes-prioridades-[a-f0-9]{10}$/u)
    expect(sent[1]).toEqual(sent[0]!)
  })

  test('an update keeps the page, and the card learns which version is online', async () => {
    const update = {
      version: 2,
      html: '<h1>Dois</h1>',
      requestId: crypto.randomUUID(),
      replaces: { id: PAGE, version: 1 },
    }

    expect((await call(update)).status).toBe(201)
    expect(sent[0]).toMatchObject({ pageId: PAGE, baseVersion: 1 })
    expect(sent[0]).not.toHaveProperty('slug')
    published = [...Array.from({ length: 50 }, () => live(1, 'other')), live(2)]
    expect(await (await call()).json()).toMatchObject({
      page: { id: PAGE, url: 'https://painel-1.mexerica.page/', shows: 2 },
    })
    published = [live(3)]
    expect(await (await call()).json()).toMatchObject({ page: { shows: null } })
  })

  test('the list has every page of who signed in, with where each came from', async () => {
    const list = async () =>
      (
        await app.request('/agent/mexerica-pages?owner=other', {
          headers: { Authorization: 'Bearer test-token' },
        })
      ).json() as Promise<{ pages: { id: string }[] }>
    const others = Array.from({ length: 50 }, () => ({
      ...live(1, crypto.randomUUID()),
      id: crypto.randomUUID(),
    }))

    await prototypes().updateOne(
      { _id: LINE },
      { $set: { online: { pageId: PAGE, pageVersion: 4, version: 1 } } },
    )
    published = [...others, live(4)]
    const answer = await list()

    expect(new Set(askedBy)).toEqual(new Set([OWNER]))
    expect(answer).toMatchObject({ used: 3, limit: 10 })
    expect(answer.pages).toHaveLength(51)
    expect(answer.pages[0]).toMatchObject({ shows: null, origin: null })
    expect(answer.pages[50]).toMatchObject({
      url: 'https://painel-1.mexerica.page/',
      shows: 1,
      updatedAt: new Date(1_798_200_000_000).toISOString(),
      origin: {
        teamId: TEAM,
        botId: BOT,
        artifactId: 'painel',
        latest: 2,
        latestFileId: 'f2',
        fileId: 'f1',
      },
    })
    caller = '64b5f1c2e4b0a1d2c3e4f5ff'
    expect((await list()).pages[50]).toMatchObject({ shows: null, origin: null })
  })

  test('only the Bot’s owner, signed in to the app, publishes a version that exists', async () => {
    const body = { version: 9, html: '<h1>Oi</h1>', requestId: crypto.randomUUID() }

    expect((await call(body)).status).toBe(404)
    expect((await call({ ...body, version: 1 }, 'other')).status).toBe(404)
    expect((await call({ ...body, version: 1, html: 'a'.repeat(2_000_001) })).status).toBe(400)
    signedIn = undefined
    expect((await call({ ...body, version: 1 })).status).toBe(403)
    signedIn = 'signed-in-app'
    caller = '64b5f1c2e4b0a1d2c3e4f5ff'
    expect((await call({ ...body, version: 1 })).status).toBe(404)
    expect(sent).toEqual([])
  })

  test('only a proven page origin and current membership can give the Cloud deadline', async () => {
    const now = new Date()
    const future = new Date(Math.floor(now.getTime() / 1000) * 1000 + 600_000)
    const cloudUntil = future.getTime() / 1000
    const orderId = await seedCloud(future)
    const teams = db().collection('teams')
    const member = { userId: new ObjectId(OWNER), role: 'EDITOR', joinedAt: now }
    const origin = [
      [CLOUD, PAID_BOT],
      [FREE, FREE_BOT],
    ] as const

    try {
      for (const [team, bot] of origin) {
        await teams.insertOne({
          _id: team,
          name: 'Fixture',
          ownerID: BUYER,
          members: [member],
          createdAt: now,
          updatedAt: now,
        })
        await prototypes().insertOne({
          _id: crypto.randomUUID(),
          teamId: team.toHexString(),
          userId: OWNER,
          botId: bot,
          artifactId: 'painel',
          folder: 'artifacts/Painel',
          title: bot,
          last: 1,
          versions: [{ version: 1, title: bot, fileId: 'f1', sha256: '', createdAt: now }],
          createdAt: now,
          updatedAt: now,
        })
      }
      const request = { version: 1, html: '<h1>Oi</h1>', requestId: crypto.randomUUID() }
      const api = (path: string, method: string, body: unknown, team: ObjectId) =>
        app.request(`/agent/mexerica-pages${path}?teamId=${team.toHexString()}`, {
          method,
          headers: { Authorization: 'Bearer test-token', 'content-type': 'application/json' },
          body: JSON.stringify(body),
        })
      const create = (bot: string, team: ObjectId, extra = {}) =>
        api(`/bots/${bot}/prototypes/painel`, 'POST', { ...request, ...extra }, team)
      const expiresAt = 1_830_000_000
      const renew = (id: string, selected: ObjectId) =>
        api(`/${id}`, 'PATCH', { version: 2, renew: expiresAt }, selected)

      expect((await create(PAID_BOT, FREE)).status).toBe(404)
      expect(
        (await create(FREE_BOT, FREE, { cloudUntil, teamId: CLOUD.toHexString() })).status,
      ).toBe(400)
      expect(sent).toHaveLength(0)
      expect((await create(PAID_BOT, CLOUD)).status).toBe(201)
      expect((await create(FREE_BOT, FREE)).status).toBe(201)
      expect(sent[0]).toHaveProperty('cloudUntil', cloudUntil)
      expect(sent[1]).not.toHaveProperty('cloudUntil')
      expect(
        (await create(PAID_BOT, CLOUD, { replaces: { id: PAID_PAGE, version: 1 } })).status,
      ).toBe(201)
      expect(sent[2]).not.toHaveProperty('cloudUntil')

      expect((await renew(PAID_PAGE, FREE)).status).toBe(200)
      expect((await renew(FREE_PAGE, CLOUD)).status).toBe(200)
      expect((await renew(crypto.randomUUID(), CLOUD)).status).toBe(200)
      expect(changes[0]).toEqual({
        id: PAID_PAGE,
        version: 2,
        action: 'renew',
        value: String(expiresAt),
        owner: OWNER,
        cloudUntil,
      })
      expect(changes.slice(1).map((input) => input.cloudUntil)).toEqual([undefined, undefined])

      caller = BUYER.toHexString()
      await renew(PAID_PAGE, CLOUD)
      expect(changes.at(-1)).toMatchObject({ owner: caller, id: PAID_PAGE })
      expect(changes.at(-1)).not.toHaveProperty('cloudUntil')
      caller = OWNER

      await teams.updateOne({ _id: CLOUD }, { $set: { members: [{ ...member, deletedAt: now }] } })
      await renew(PAID_PAGE, FREE)
      expect(changes.at(-1)).not.toHaveProperty('cloudUntil')
      await teams.updateOne({ _id: CLOUD }, { $set: { members: [member] } })

      const sale = await cloudCheckouts().findOne({ _id: orderId })
      const linked = await readLinkedSubscription(sale!, 0)
      const ending = { ...linked!.subscription, status: 'ending' as const }

      for (const [subscription, expected] of [
        [ending, cloudUntil],
        [{ ...ending, cycle: { ...ending.cycle, periodEnd: new Date(0) } }, undefined],
        [{ ...ending, review: true }, undefined],
        [{ ...ending, status: 'grace' as const }, undefined],
      ] as const) {
        await cloudCheckouts().updateOne(
          { _id: orderId },
          { $set: { renewal: renewalRecord(undefined, subscription, [], now, 60_000) } },
        )
        expect(await pageCloudUntil(OWNER, CLOUD.toHexString())).toBe(expected)
      }
    } finally {
      await prototypes().deleteMany({ teamId: { $in: origin.map(([team]) => team.toHexString()) } })
      await stockMachines().deleteOne({ orderId })
      await stockOrders().deleteOne({ _id: orderId })
      await cloudCheckouts().deleteOne({ _id: orderId })
      await teams.deleteMany({ _id: { $in: origin.map(([team]) => team) } })
    }
  })

  test('only the owner can explicitly confirm permanent deletion', async () => {
    const line = async () => prototypes().findOne({ _id: LINE })
    const url = `/agent/mexerica-pages/${PAGE}?version=2&purge=1`
    const headers = { Authorization: 'Bearer test-token' }

    await prototypes().updateOne(
      { _id: LINE },
      { $set: { online: { pageId: PAGE, pageVersion: 2, version: 1 } } },
    )
    caller = '64b5f1c2e4b0a1d2c3e4f5ff'
    await app.request(url, { method: 'DELETE', headers })
    expect((await line())?.online).toBeDefined()
    caller = OWNER
    published = [live(2)]
    expect((await app.request(url, { method: 'DELETE', headers })).status).toBe(200)
    const prior = await line()

    expect(prior).toBeNull()
  })
})

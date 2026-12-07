import { randomBytes } from 'node:crypto'

import { afterAll, beforeAll, describe, expect, test } from 'bun:test'
import { Hono } from 'hono'
import { ObjectId } from 'mongodb'

import { agentConversations } from '@/lib/agent/db'
import { agentTokenUsage } from '@/lib/agent/token-usage-db'
import { closeDb, connectDb } from '@/lib/db'
import { errorHandler } from '@/lib/errors'
import { teams } from '@/lib/identity/shared'
import { aiGatewayUsage } from '@/mexerica/ai-gateway-store'
import { transcriptionUsage } from '@/mexerica/transcription/store'

import { adminAudit } from './audit'
import { activePeople, botFigures } from './metrics'
import { registerMexericaAdminRoutes } from './routes'
import { monthUsage } from './usage'

import type { AdminVars } from '@/routes/admin/auth'

const mongoEnabled = Boolean(process.env.TEST_MONGODB_URI)
const tag = randomBytes(5).toString('hex')
const id = (name: string) => `${name}_${tag}`
// Far ahead, so the time windows hold only this suite's rows.
const NOW = new Date('2099-03-20T12:00:00Z')
const MONTH = '2099-03'
const hoursAgo = (hours: number) => new Date(NOW.getTime() - hours * 3_600_000)
/** Usage records get their id when written, which the figures' time windows rely on. */
const writtenAt = (at: Date) =>
  new ObjectId(
    Math.floor(at.getTime() / 1000)
      .toString(16)
      .padStart(8, '0') + randomBytes(8).toString('hex'),
  )
const teamId = new ObjectId()
const admin = id('admin')

function app() {
  const routes = new Hono<{ Variables: AdminVars }>()

  routes.use('*', async (c, next) => {
    c.set('adminUserId', admin)
    await next()
  })
  registerMexericaAdminRoutes(routes)
  routes.onError(errorHandler)

  return routes
}

describe.skipIf(!mongoEnabled)('the management panel figures', () => {
  beforeAll(async () => {
    await connectDb()
  })

  afterAll(async () => {
    await agentTokenUsage().deleteMany({ sessionId: id('session') })
    await agentConversations().deleteMany({ userId: id('owner') })
    await aiGatewayUsage().deleteMany({ route: id('route') })
    await transcriptionUsage().deleteMany({ month: MONTH, userId: { $regex: tag } })
    await teams().deleteMany({ _id: teamId })
    await adminAudit().deleteMany({ adminUserId: admin })
    await closeDb()
  })

  test('counts each person once per window, by who sent the turn', async () => {
    const turn = (n: number, userId: string, hours: number, actorUserId?: string) => ({
      _id: writtenAt(hoursAgo(hours)),
      recordId: id(`turn${n}`),
      sessionId: id('session'),
      userId,
      ...(actorUserId ? { actorUserId } : {}),
      operation: 'turn',
      source: 'agent-runtime' as const,
      kind: 'turn_total' as const,
      accounting: 'upstream_reported' as const,
      provider: 'p',
      modelId: 'm',
      tokens: {},
      createdAt: hoursAgo(hours),
    })

    await agentTokenUsage().insertMany([
      turn(1, id('a'), 2),
      turn(2, id('a'), 3),
      turn(3, id('owner'), 5, id('b')),
      turn(4, id('c'), 24 * 5),
      turn(5, id('d'), 24 * 20),
      turn(6, id('e'), 24 * 40),
    ])

    expect(await activePeople(NOW)).toEqual({ day: 2, week: 3, month: 4 })
  })

  test('counts Bots, not chats or channels', async () => {
    const before = await botFigures(NOW)
    const bot = (n: number, extra: Record<string, unknown>) => ({
      sessionId: id(`bot${n}`),
      userId: id('owner'),
      title: 'Bot',
      firstMessage: '',
      messageCount: 0,
      avatar: '05-rembrandt',
      createdAt: hoursAgo(24 * 60),
      lastActiveAt: hoursAgo(24 * 60),
      ...extra,
    })

    await agentConversations().insertMany([
      bot(1, { public: true, lastActiveAt: hoursAgo(1), createdAt: hoursAgo(2) }),
      bot(2, { lastActiveAt: hoursAgo(24 * 10) }),
      bot(3, { archivedAt: hoursAgo(1), lastActiveAt: hoursAgo(1), createdAt: hoursAgo(2) }),
      bot(4, { avatar: undefined }),
      bot(5, { kind: 'channel', lastActiveAt: hoursAgo(1) }),
    ])
    const after = await botFigures(NOW)

    expect(after.total - before.total).toBe(2)
    expect(after.public - before.public).toBe(1)
    expect(after).toMatchObject({ active7d: 1, active30d: 2, created30d: 1 })
  })

  test('sums the month of the included AI models and transcription, with the top people', async () => {
    await teams().insertOne({ _id: teamId, name: 'Acme', members: [] } as never)
    const call = (userId: string, cost: number, status = 200, plan = 'none') => {
      const requestId = id(randomBytes(4).toString('hex'))

      return {
        _id: requestId,
        requestId,
        usageKnown: true,
        userId,
        teamId: teamId.toHexString(),
        plan,
        route: id('route'),
        status,
        promptTokens: 10,
        completionTokens: 5,
        totalTokens: 15,
        costUsd: cost,
        createdAt: new Date('2099-03-02T10:00:00Z'),
      }
    }

    await aiGatewayUsage().insertMany([
      call(id('a'), 0.5),
      call(id('a'), 0.25),
      call(id('b'), 0.1, 502),
      { ...call(id('b'), 9), createdAt: new Date('2099-02-28T23:59:59Z') },
    ] as never)
    await transcriptionUsage().insertMany([
      {
        _id: id('t1'),
        userId: id('c'),
        month: MONTH,
        minutes: 30,
        reserved: 0,
        chars: 1000,
        updatedAt: NOW,
      },
      { _id: id('t2'), userId: id('a'), month: MONTH, minutes: 4, reserved: 0, updatedAt: NOW },
    ])

    const usage = await monthUsage(MONTH, NOW)

    expect(usage.month).toBe(MONTH)
    expect(usage.months.slice(0, 3)).toEqual(['2099-03', '2099-02', '2099-01'])
    expect(usage.ai).toMatchObject({
      requests: 3,
      failed: 1,
      promptTokens: 30,
      completionTokens: 15,
      people: 2,
      byPlan: [{ plan: 'none', requests: 3 }],
    })
    expect(usage.ai.costUsd).toBeCloseTo(0.85)
    expect(usage.transcription).toEqual({ minutes: 34, chars: 1000, people: 2 })
    expect(usage.topPeople.map((row) => row.userId)).toEqual([id('a'), id('b'), id('c')])
    expect(usage.topPeople[0]).toMatchObject({
      teamName: 'Acme',
      aiRequests: 2,
      aiTokens: 30,
      transcriptionMinutes: 4,
    })
    expect(usage.topPeople[2]).toMatchObject({ teamName: null, translationChars: 1000 })
    expect(JSON.stringify(usage)).not.toContain('@')
  })

  test('lists what admins opened, newest first, a page at a time', async () => {
    const routes = app()

    for (const path of ['/mexerica/summary', `/mexerica/usage?month=${MONTH}`]) {
      expect((await routes.request(path)).status).toBe(200)
    }
    const first = (await (await routes.request('/mexerica/audit?limit=2')).json()) as {
      entries: { id: string; adminUserId: string; path: string; status: number }[]
    }

    expect(first.entries.map((entry) => entry.path)).toEqual([
      '/mexerica/usage',
      '/mexerica/summary',
    ])
    expect(first.entries[0]).toMatchObject({ adminUserId: admin, status: 200 })
    const next = (await (
      await routes.request(`/mexerica/audit?limit=200&before=${first.entries[1]!.id}`)
    ).json()) as { entries: { id: string }[] }

    expect(next.entries.some((entry) => first.entries.some((seen) => seen.id === entry.id))).toBe(
      false,
    )
    const indexes = await adminAudit().indexes()

    expect(indexes.find((index) => index.key.at === 1)?.expireAfterSeconds).toBe(395 * 86_400)
  })
})

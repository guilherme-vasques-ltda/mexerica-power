import { afterAll, beforeAll, describe, expect, test } from 'bun:test'
import { Hono } from 'hono'
import { ObjectId } from 'mongodb'

import { closeDb, connectDb, db } from '@/lib/db'
import { AppError } from '@/lib/errors'

import { createWorkUsageRoutes } from './routes'

import type { TeamAuthVariables } from '@/lib/identity/request-variables'

const id = () => new ObjectId().toHexString()
const teamId = id()
const userId = id()
const other = id()
const bot = id()
const privateBot = id()
const createdAt = new Date('2026-11-29T00:00:00Z')
const at = new Date('2026-12-05T00:00:00Z')
const month = '/work-usage?month=2026-12&zone=America%2FSao_Paulo'

function app(principal: 'session' | 'agent' | 'cli' = 'session', member = true) {
  const api = new Hono<{ Variables: TeamAuthVariables }>()

  api.use('*', async (c, next) => {
    c.set('teamId', teamId)
    c.set('userId', userId)
    if (principal !== 'cli') c.set('sessionId', 'signed-in')
    if (principal === 'agent') c.set('agentRun', true)
    await next()
  })
  api.onError((error, c) => {
    if (error instanceof AppError) return c.json({ code: error.code }, error.status)
    throw error
  })
  api.route(
    '/work-usage',
    createWorkUsageRoutes({
      now: () => new Date('2027-01-01T02:59:00Z'),
      stillMember: (user, team) => Promise.resolve(member && user === userId && team === teamId),
    }),
  )

  return api
}

describe.skipIf(!process.env.TEST_MONGODB_URI)('personal work usage from MongoDB', () => {
  beforeAll(async () => {
    await connectDb()
    const base = { teamId, userId, createdAt, generalAccess: 'none' as const }
    const done = { status: 'done', at, summary: 'Sensitive report text' }

    await db()
      .collection('agent_conversations')
      .insertMany([
        { ...base, sessionId: id(), title: 'New chat', createdAt: at },
        {
          ...base,
          sessionId: id(),
          title: 'Started',
          createdAt: at,
          projectBotId: bot,
          taskReport: { ...done, status: 'ready' },
        },
        { ...base, sessionId: bot, title: 'My Agent', avatar: 'my-avatar', createdAt: at },
        { ...base, userId: other, sessionId: privateBot, title: 'Hidden Agent', avatar: 'avatar' },
        { ...base, sessionId: id(), title: 'Private title', projectBotId: bot, taskReport: done },
        {
          ...base,
          userId: other,
          sessionId: id(),
          title: 'Other private title',
          projectBotId: bot,
          taskReport: done,
        },
        {
          ...base,
          teamId: other,
          sessionId: id(),
          title: 'Other team',
          projectBotId: bot,
          taskReport: done,
        },
        {
          ...base,
          sessionId: id(),
          title: 'Multi-Agent chat',
          kind: 'channel',
          projectBotId: bot,
          taskReport: done,
        },
      ])
    const cost = { teamId, payerUserId: userId, botId: bot, at }

    await db()
      .collection('mexerica_usage_events')
      .insertMany([
        { ...cost, costUsd: 3 },
        { ...cost, costUsd: null },
        { ...cost, costUsd: 0 },
        { ...cost, costUsd: 300, payerUserId: other },
        { ...cost, costUsd: 301, botId: null },
        { ...cost, costUsd: 302, botId: privateBot },
        { ...cost, costUsd: 303, teamId: other },
        { ...cost, costUsd: 304, at: new Date('2027-01-01T03:00:00Z') },
      ])
  })

  afterAll(async () => {
    await db()
      .collection('agent_conversations')
      .deleteMany({ $or: [{ teamId }, { teamId: other }] })
    await db()
      .collection('mexerica_usage_events')
      .deleteMany({ $or: [{ teamId }, { teamId: other }] })
    await closeDb()
  })

  test('returns only personal counts, authorized Agent names and tagged personal costs', async () => {
    const response = await app().request(month)

    expect(response.status).toBe(200)
    expect(response.headers.get('Cache-Control')).toBe('private, no-store')
    const report = await response.json()

    expect(report).toMatchObject({
      bots: [{ id: bot, label: 'My Agent' }],
      counts: {
        reportedDoneInMonth: 1,
        fromBeforeMonth: 1,
        unknownAuthor: 0,
        createdInMonth: 1,
        createdInMonthDoneNow: 0,
      },
      cost: { knownUsd: 3, priced: 2, unpriced: 1 },
    })
    expect(JSON.stringify(report)).not.toMatch(/Private title|Hidden Agent|Sensitive report text/i)
    const selected = await app().request(`${month}&author=${bot}`)

    expect(await selected.json()).toEqual(report)
    const hidden = await app().request(`${month}&author=${privateBot}`)

    expect(await hidden.json()).toMatchObject({ counts: null, cost: null })
  })

  test('requires a personal session and rechecks membership before returning data', async () => {
    expect((await app('agent').request(month)).status).toBe(404)
    expect((await app('cli').request(month)).status).toBe(404)
    expect((await app('session', false).request(month)).status).toBe(403)
  })
})

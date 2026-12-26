import { randomUUID } from 'node:crypto'

import { afterAll, afterEach, beforeAll, describe, expect, test } from 'bun:test'
import { Hono } from 'hono'
import { ObjectId } from 'mongodb'

import { agentConversations } from '@/lib/agent/db/shared'
import { closeDb, connectDb } from '@/lib/db'
import { errorHandler } from '@/lib/errors'

import { BERGA_TEAM_DATA } from '../team-data/berga-data'

import { DEFAULT_PREFERENCES } from './brief-policy'
import { completeWake, resetDirector, updateDirectorSettings } from './director'
import {
  claimDueDirector,
  claimDirectorNow,
  finishDirectorWake,
  directorLog,
  directors,
  ensureDirector,
  readDirector,
  setupDirector,
} from './director-store'
import { liveDiagnose } from './director-diagnose'
import { createBergaRoutes } from './routes'

import type { WakeDeps } from './director-wake'
import type { TeamAuthVariables } from '@/middleware/auth'

const team = new ObjectId().toHexString()
const scope = { teamId: team, userId: new ObjectId().toHexString() }
const other = { teamId: team, userId: new ObjectId().toHexString() }

function appFor(who = scope) {
  const app = new Hono<{ Variables: TeamAuthVariables }>()

  app.onError(errorHandler)
  app.use('*', async (c, next) => {
    c.set('sessionId', 'human')
    c.set('userId', who.userId)
    c.set('teamId', who.teamId)
    await next()
  })
  app.route('/berga', createBergaRoutes())

  return app
}
const json = (method: string, body: unknown) => ({
  method,
  headers: { 'Content-Type': 'application/json' },
  body: JSON.stringify(body),
})

const wakeDeps = (now: Date, calls: string[]): WakeDeps => ({
  now: () => now,
  // No quiet hours, so a wake never depends on the time the suite runs.
  briefPrefs: () => Promise.resolve({ ...DEFAULT_PREFERENCES, quietStart: 0, quietEnd: 0 }),
  // A failed task now reaches diagnosis. With no transcript it must never reach a model.
  diagnose: (s, item, doc) => liveDiagnose(s, item, doc, () => calls.push(item.sessionId)),
  usageShare: () => Promise.resolve(null),
  plan: () => Promise.resolve('free'),
})

describe.skipIf(!process.env.TEST_MONGODB_URI)('Director mode on MongoDB', () => {
  beforeAll(async () => {
    await connectDb()
    await setupDirector()
  })
  afterAll(closeDb)
  afterEach(async () => {
    await Promise.all(BERGA_TEAM_DATA.map((entry) => entry.eraseTeam?.(team)))
    await agentConversations().deleteMany({ teamId: team })
  })

  test('announces itself, comes on by default and enrolls on the first brief', async () => {
    const app = appFor()
    const caps = (await (await app.request('/berga/capabilities')).json()) as Record<string, number>

    expect(caps.director).toBe(1)
    expect(caps.directorLessons).toBe(1)
    expect(await readDirector(scope)).toBeNull()
    await app.request('/berga/brief')
    const doc = await readDirector(scope)

    expect(doc?.settings.mode).toBe('learning')
    expect(doc?.settings.intervalMinutes).toBe(60)
    expect(doc?.nextWakeAt).toBeInstanceOf(Date)
    const view = (await (await app.request('/berga/director')).json()) as Record<string, unknown>

    expect(view).toMatchObject({ mode: 'learning', autonomousReady: false, roleIsDefault: true })
  })

  test('changes need the current revision, except turning it off; each change is logged', async () => {
    const app = appFor()

    await app.request('/berga/director')
    const ok = await app.request(
      '/berga/director/settings',
      json('PUT', { revision: 0, intervalMinutes: 10 }),
    )

    expect(ok.status).toBe(200)
    const stale = await app.request(
      '/berga/director/settings',
      json('PUT', { revision: 0, intervalMinutes: 30 }),
    )

    expect(stale.status).toBe(409)
    const off = await app.request(
      '/berga/director/settings',
      json('PUT', { revision: 0, mode: 'off' }),
    )

    expect(((await off.json()) as { mode: string }).mode).toBe('off')
    const max = await app.request(
      '/berga/director/settings',
      json('PUT', { revision: 2, models: [{ engine: 'codex', effort: 'max' }] }),
    )

    expect(max.status).toBe(400)
    const log = (await (await app.request('/berga/director/log')).json()) as {
      entries: { note?: string }[]
    }

    expect(log.entries.map((e) => e.note)).toEqual([
      'mode: learning → off',
      'intervalMinutes: 60 → 10',
    ])
    expect(await claimDueDirector(new Date(Date.now() + 86_400_000))).toBeNull()
    expect(
      await (
        await app.request('/berga/director/wake', json('POST', { kind: 'now' }))
      ).status,
    ).toBe(409)
  })

  test('a scheduled wake looks once, decides once, remembers and leaves one card', async () => {
    const now = new Date()
    const calls: string[] = []
    const sessionId = randomUUID()

    await agentConversations().insertOne({
      ...scope,
      sessionId,
      title: 'Fix login',
      createdAt: now,
      lastActiveAt: new Date(now.getTime() - 30 * 60_000),
      messageCount: 2,
      metadata: { source: 'app' },
      generalAccess: 'none',
      taskReport: {
        id: 'r',
        status: 'failed',
        summary: 'tests failed',
        at: new Date(now.getTime() - 20 * 60_000),
      },
    } as never)
    await ensureDirector(scope, new Date(now.getTime() - 2 * 3_600_000))
    const claim = await claimDueDirector(now)

    expect(claim?.doc.userId).toBe(scope.userId)
    await completeWake(scope, claim!, false, 'schedule', wakeDeps(now, calls))
    const doc = await readDirector(scope)

    expect(calls).toEqual([])
    expect(doc?.summary?.lines).toEqual([
      { sessionId, title: 'Fix login', verdict: 'needs_you', reason: 'failed' },
    ])
    expect(doc?.summary?.notice).toBe(true)
    expect(doc?.seen?.map((e) => e.sessionId)).toEqual([sessionId])
    expect(doc?.wakeLeaseId).toBeUndefined()
    const second = await claimDueDirector(new Date(now.getTime() + 3_600_000 + 60_000))

    await completeWake(
      scope,
      second!,
      false,
      'schedule',
      wakeDeps(new Date(now.getTime() + 3_660_000), calls),
    )
    expect((await readDirector(scope))?.lastOutcome).toBe('nothing_new')
    const brief = (await (await appFor().request('/berga/brief')).json()) as {
      items: { kind?: string; director?: { lines: unknown[] } }[]
    }

    expect(brief.items.find((item) => item.kind === 'director')?.director?.lines).toHaveLength(1)
    const otherBrief = (await (await appFor(other).request('/berga/brief')).json()) as {
      items: { kind?: string }[]
    }

    expect(otherBrief.items.some((item) => item.kind === 'director')).toBe(false)
  })

  test('the card and the log drop a task the person can no longer open', async () => {
    const now = new Date()
    const sessionId = randomUUID()
    const owner = { teamId: team, userId: new ObjectId().toHexString() }

    await agentConversations().insertOne({
      ...owner,
      sessionId,
      title: 'Plano secreto',
      createdAt: now,
      lastActiveAt: new Date(now.getTime() - 30 * 60_000),
      messageCount: 2,
      metadata: { source: 'app' },
      participantIds: [scope.userId],
      taskReport: {
        id: 'r',
        status: 'failed',
        summary: 'x',
        at: new Date(now.getTime() - 20 * 60_000),
      },
    } as never)
    await ensureDirector(scope, new Date(now.getTime() - 2 * 3_600_000))
    await completeWake(scope, (await claimDueDirector(now))!, false, 'schedule', wakeDeps(now, []))
    const card = async () =>
      (
        (await (await appFor().request('/berga/brief')).json()) as { items: { kind?: string }[] }
      ).items.some((item) => item.kind === 'director')

    expect(await card()).toBe(true)
    await agentConversations().updateOne({ sessionId }, { $set: { participantIds: [] } })
    expect(await card()).toBe(false)
    const log = (await (await appFor().request('/berga/director/log')).json()) as {
      entries: { items: { title?: string; verdict: string; reason: string }[] }[]
    }

    expect(log.entries[0]?.items).toEqual([{ verdict: 'needs_you', reason: 'failed' }])
    expect(JSON.stringify(log)).not.toContain('Plano secreto')
  })

  test('lessons: taught, edited with the previous text, removed, isolated per person', async () => {
    const app = appFor()
    const made = (await (
      await app.request(
        '/berga/director/lessons',
        json('POST', {
          scope: 'general',
          words: 'release é meu',
          meaning: 'Deixe releases para o dono.',
        }),
      )
    ).json()) as { lesson: { id: string } }
    const edited = (await (
      await app.request(
        `/berga/director/lessons/${made.lesson.id}`,
        json('PUT', { meaning: 'Deixe releases e merges para o dono.' }),
      )
    ).json()) as { before: { meaning: string }; lesson: { meaning: string } }

    expect(edited.before.meaning).toBe('Deixe releases para o dono.')
    expect(edited.lesson.meaning).toBe('Deixe releases e merges para o dono.')
    expect(
      (
        await appFor(other).request(`/berga/director/lessons/${made.lesson.id}`, {
          method: 'DELETE',
        })
      ).status,
    ).toBe(404)
    await directorLog().insertOne({
      ...scope,
      _id: randomUUID(),
      at: new Date(),
      expiresAt: new Date(Date.now() + 86400000),
      kind: 'lesson',
      via: 'window',
      looked: 0,
      items: [],
      note: '+ [general] "release é meu" → Deixe releases para o dono.',
    })
    const removed = await app.request(`/berga/director/lessons/${made.lesson.id}`, {
      method: 'DELETE',
    })

    expect(removed.status).toBe(200)
    expect((await readDirector(scope))?.lessons).toEqual([])
    expect((await readDirector(scope))?.revision).toBe(3)
    expect(JSON.stringify(await directorLog().find(scope).toArray())).not.toContain('release')
  })

  test('reset wins against an outstanding wake and its summary', async () => {
    const now = new Date()

    await ensureDirector(scope, now)
    const claim = await claimDirectorNow(scope, now)

    await resetDirector(scope)
    const committed = await finishDirectorWake(scope, claim!.leaseId, {
      now,
      day: '2026-12-25',
      nextWakeAt: now,
      counted: true,
      usedModel: false,
      noticed: true,
      seen: [{ sessionId: 'old', at: now }],
      summary: { id: 'old', at: now, lines: [], notice: true },
    })

    expect(committed).toBe(false)
    expect((await readDirector(scope))?.summary).toBeUndefined()
    expect((await readDirector(scope))?.seen).toBeUndefined()
  })
  test('recurring scans preserve the notice budget for changed decisions', async () => {
    const start = Date.now()

    await ensureDirector(scope, new Date(start))
    const events = []

    for (let n = 0; n < 12; n++) {
      const now = new Date(start + n * 15 * 60000)
      const askedAt = new Date(now.getTime() - 600000)

      if (n === 0 || n === 11)
        await agentConversations().insertOne({
          ...scope,
          sessionId: randomUUID(),
          title: 'Question',
          metadata: { source: 'app' },
          generalAccess: 'none',
          messageCount: 2,
          createdAt: askedAt,
          lastActiveAt: askedAt,
          inputRequests: [
            { id: 'q', status: 'open', category: 'approval', question: 'Which?', askedAt },
          ],
        } as never)
      const claim = await claimDirectorNow(scope, now)

      await completeWake(scope, claim!, false, 'schedule', wakeDeps(now, []))
      const doc = await readDirector(scope)

      if (doc?.summary?.notice && doc.summary.at.getTime() === now.getTime()) events.push(n + 1)
    }
    expect(events).toEqual([1, 12])
  })
  test('account deletion erases the settings, memory and log', async () => {
    await updateDirectorSettings(scope, { revision: 0, intervalMinutes: 15 })
    await Promise.all(BERGA_TEAM_DATA.map((entry) => entry.eraseAccount?.(scope.userId)))
    expect(await directors().countDocuments({ userId: scope.userId })).toBe(0)
    expect(await directorLog().countDocuments({ userId: scope.userId })).toBe(0)
  })
})

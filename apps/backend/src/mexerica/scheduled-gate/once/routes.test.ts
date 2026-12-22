import { describe, expect, test } from 'bun:test'
import { Hono } from 'hono'
import { ObjectId } from 'mongodb'

import { errorHandler } from '@/lib/errors'

import { createScheduledCheckRoutes } from './routes'
import { oneTimeCheckToolModule, PROPOSE_CHECK_TOOL } from './tools'

import type { ScheduledCheck } from './store'

const row = {
  _id: new ObjectId(),
  sessionId: 's1',
  createdBy: 'owner',
  label: 'Loja',
  gate: { kind: 'http', url: 'https://loja.example/' },
  dueAt: new Date('2026-12-22T12:00:00Z'),
  status: 'scheduled',
  createdAt: new Date('2026-12-22T11:00:00Z'),
} as ScheduledCheck

function harness(variables: Record<string, unknown> = {}) {
  const seen: unknown[] = []
  const app = new Hono<{ Variables: { userId: string; teamId: string } }>()
  const act = async (...args: unknown[]) => {
    seen.push(args)

    return row
  }

  app.onError(errorHandler)
  app.use('*', async (c, next) => {
    c.set('userId', 'u1')
    c.set('teamId', 't1')
    for (const [key, value] of Object.entries(variables)) c.set(key as never, value as never)
    await next()
  })
  app.route(
    '/',
    createScheduledCheckRoutes({ list: async () => [row], create: act, approve: act, cancel: act }),
  )

  return { app, seen }
}

const post = (body: unknown) => ({ method: 'POST', body: JSON.stringify(body) })
const request = { sessionId: 's1', label: 'Loja', dueAt: 'x', check: { kind: 'http' } }

describe('one-time check routes', () => {
  test('a person lists, schedules, accepts and cancels as themselves', async () => {
    const { app, seen } = harness()

    expect(await (await app.request('/')).json()).toMatchObject({
      checks: [{ http: { method: 'GET' } }],
    })
    expect((await app.request('/', post({ ...request, ownerConsent: true }))).status).toBe(201)
    expect((await app.request('/c1/approve', { method: 'POST' })).status).toBe(200)
    expect((await app.request('/c1', { method: 'DELETE' })).status).toBe(200)
    expect(seen[0]).toMatchObject([{ userId: 'u1', teamId: 't1', agentCaller: false }])
    expect(seen.slice(1)).toEqual([
      [{ userId: 'u1', teamId: 't1' }, 'c1'],
      [{ userId: 'u1', teamId: 't1' }, 'c1'],
    ])
  })

  test('without explicit consent nothing is scheduled', async () => {
    const { app, seen } = harness()

    for (const ownerConsent of [undefined, false, 'true', 1])
      expect((await app.request('/', post({ ...request, ownerConsent }))).status).toBe(403)
    expect(seen).toEqual([])
  })

  test('a Bot, agent or run token is refused everywhere', async () => {
    for (const variables of [
      { agentRun: true },
      { conversationAgent: { sessionId: 's1' } },
      { cliToken: { kind: 'agent' } },
      { cliToken: { kind: 'run' } },
      { cliToken: { botSessionId: 's1' } },
    ]) {
      const { app, seen } = harness(variables)

      expect((await app.request('/')).status).toBe(403)
      expect((await app.request('/', post({ ...request, ownerConsent: true }))).status).toBe(403)
      expect((await app.request('/c1/approve', { method: 'POST' })).status).toBe(403)
      expect((await app.request('/c1', { method: 'DELETE' })).status).toBe(403)
      expect(seen).toEqual([])
    }
  })

  test('the Bot tool exists only while the feature is on', () => {
    expect(oneTimeCheckToolModule(true).definitions).toHaveLength(1)
    expect(Object.keys(oneTimeCheckToolModule(true).handlers({} as never))).toEqual([
      PROPOSE_CHECK_TOOL,
    ])
    expect(oneTimeCheckToolModule(false).definitions).toHaveLength(0)
  })
})

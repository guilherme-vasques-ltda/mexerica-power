import { describe, expect, test } from 'bun:test'
import { Hono } from 'hono'
import { ObjectId } from 'mongodb'

import { errorHandler } from '@/lib/errors'

import { createLoopRoutes, presentLoop, weekTokens } from './routes'

import type { OwnerVariables } from './routes'

import type { Loop } from './store'

const NOW = new Date('2026-12-17T21:00:00Z')
const DAY = 86_400_000

function loop(over: Partial<Loop> = {}): Loop {
  return {
    _id: new ObjectId(),
    userId: 'user-a',
    teamId: 'team-1',
    sessionId: 'bot-1',
    requestedBy: 'user-a',
    reason: 'merge',
    check: 'merged?',
    status: 'active',
    maxChecks: 8,
    checks: 1,
    deadlineAt: new Date(NOW.getTime() + DAY),
    nextCheckAt: new Date(NOW.getTime() + 3_600_000),
    wakes: [
      { reminderId: 'r1', at: new Date(NOW.getTime() - 8 * DAY), tokens: 900, counted: true },
      { reminderId: 'r2', at: new Date(NOW.getTime() - DAY), tokens: 300, counted: true },
      { reminderId: 'r3', at: new Date(NOW.getTime() - 60_000) },
    ],
    tokens: 1200,
    createdAt: new Date(NOW.getTime() - 9 * DAY),
    updatedAt: NOW,
    ...over,
  }
}

function harness(rows: Loop[]) {
  const seen: { op: string; owner: unknown; id?: string }[] = []
  const app = new Hono<{ Variables: OwnerVariables }>()

  app.onError(errorHandler)
  app.use('*', async (c, next) => {
    c.set('teamId', 'team-1')
    c.set('userId', 'user-a')
    await next()
  })
  const act = (op: string) => async (owner: unknown, id: string) => {
    seen.push({ op, owner, id })

    return { ...rows[0]!, status: op === 'pause' ? ('paused' as const) : rows[0]!.status }
  }

  app.route(
    '/',
    createLoopRoutes({
      now: () => NOW,
      list: async (owner) => {
        seen.push({ op: 'list', owner })

        return rows
      },
      pause: act('pause'),
      resume: act('resume'),
      remove: act('remove'),
    }),
  )

  return { app, seen }
}

describe('Loops routes', () => {
  test('the week counts only checks of the last seven days', () => {
    expect(weekTokens(loop(), NOW)).toBe(300)
  })

  test('lists the signed-in person’s loops with cost, next check and the forgotten mark', async () => {
    const { app, seen } = harness([loop({ checks: 4 }), loop({ status: 'resolved', checks: 5 })])
    const res = await app.request('/')
    const body = (await res.json()) as {
      loops: ReturnType<typeof presentLoop>[]
      tokensWeek: number
    }

    expect(res.status).toBe(200)
    expect(seen[0]).toEqual({ op: 'list', owner: { userId: 'user-a', teamId: 'team-1' } })
    expect(body.tokensWeek).toBe(600)
    expect(body.loops[0]).toMatchObject({
      sessionId: 'bot-1',
      tokensWeek: 300,
      tokensTotal: 1200,
      forgotten: true,
      nextCheckAt: '2026-12-17T22:00:00.000Z',
    })
    expect(body.loops[1]).toMatchObject({ forgotten: false, nextCheckAt: null })
    expect(JSON.stringify(body)).not.toContain('requestedBy')
  })

  test('pause, resume and remove act as the signed-in person on the loop named', async () => {
    const row = loop()
    const { app, seen } = harness([row])
    const id = row._id.toHexString()

    expect((await app.request(`/${id}/pause`, { method: 'POST' })).status).toBe(200)
    expect((await app.request(`/${id}/resume`, { method: 'POST' })).status).toBe(200)
    expect((await app.request(`/${id}`, { method: 'DELETE' })).status).toBe(200)
    expect(seen.map((entry) => [entry.op, entry.id])).toEqual([
      ['pause', id],
      ['resume', id],
      ['remove', id],
    ])
    expect(seen.every((entry) => JSON.stringify(entry.owner).includes('user-a'))).toBe(true)
  })
})

test('native checks show provider reads without counting gate skips on regular loops', () => {
  const merge = { id: 'pr', number: 12, locale: 'en' }

  expect(presentLoop(loop({ checks: 0, gateSkips: 1, merge }), NOW).checks).toBe(1)
  expect(
    presentLoop(loop({ checks: 0, gateSkips: 1, merge, status: 'resolved' }), NOW).checks,
  ).toBe(2)
  expect(presentLoop(loop({ checks: 0, gateSkips: 1 }), NOW).checks).toBe(0)
})

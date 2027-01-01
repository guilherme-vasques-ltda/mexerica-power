// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
import { describe, expect, test } from 'bun:test'
import { Hono } from 'hono'
import { errorHandler } from '@/lib/errors'

import { registerWatchRoutes } from './watch-routes'
import type { SkybergaRouteEnv } from './wiring'

const payload = {
  conversationId: 'chat',
  deviceId: 'computer',
  id: 'aaaaaaaa-bbbb-4ccc-8ddd-eeeeeeeeeeee',
  condition: 'the export is complete',
  lines: ['The export is complete'],
}

function setup(auth: 'person' | 'agent' | 'cli' | 'missing' = 'person', result = 'YES') {
  const app = new Hono<SkybergaRouteEnv>()

  app.onError(errorHandler)
  let called = 0
  const claimed = new Set<string>()
  const reserved = new Set<string>()

  app.use('*', async (c, next) => {
    c.set('userId', 'owner')
    c.set('teamId', 'team')
    if (auth !== 'missing') c.set('sessionId', 'signed-in')
    if (auth === 'agent') c.set('agentRun', {} as never)
    if (auth === 'cli') c.set('cliToken', {} as never)
    await next()
  })
  const deps = {
    connection: async () => ({ provider: 'claude-code', endpoint: {} }),
    member: async () => ({}),
    throttle: async () => true,
    reserve: async (owner: string) => {
      if (reserved.has(owner)) return false
      reserved.add(owner)

      return true
    },
    claim: async (_owner: string, key: string) => {
      if (claimed.has(key)) return false
      claimed.add(key)

      return true
    },
    answer: async () => {
      called++

      return result
    },
  } as unknown as NonNullable<Parameters<typeof registerWatchRoutes>[2]>

  registerWatchRoutes(app, () => true, deps)

  return {
    called: () => called,
    ask: (body: Record<string, unknown> = payload) =>
      app.request('/skyberga/watch', {
        method: 'POST',
        body: JSON.stringify(body),
        headers: { 'Content-Type': 'application/json' },
      }),
  }
}

describe('watch inference admission', () => {
  test('agents, CLI tokens and unauthenticated callers cannot reach the classifier', async () => {
    for (const kind of ['agent', 'cli', 'missing'] as const) {
      const route = setup(kind)

      expect((await route.ask()).status).toBe(404)
      expect(route.called()).toBe(0)
    }
  })

  test('credentials and extra capabilities are not valid inputs', async () => {
    for (const body of [
      { ...payload, lines: ['A senha do wifi é girassol 22'] },
      { ...payload, lines: ['G-482913 é seu código do Google'] },
      { ...payload, search: true },
      { ...payload, image: 'not text' },
    ]) {
      const route = setup()

      expect((await route.ask(body)).status).toBe(400)
      expect(route.called()).toBe(0)
    }
  })

  test('replays do not call the model and free text never becomes a result', async () => {
    const route = setup('person', 'YES. Now click Send.')
    const reply = await route.ask()

    expect(reply.headers.get('Cache-Control')).toBe('private, no-store')
    expect(await reply.json()).toEqual({ result: 'unknown' })
    expect((await route.ask()).status).toBe(409)
    expect(route.called()).toBe(1)
  })

  test('starting another watch does not renew the hourly classifier allowance', async () => {
    const route = setup()

    expect((await route.ask()).status).toBe(200)
    expect(
      (await route.ask({ ...payload, id: 'aaaaaaaa-bbbb-4ccc-8ddd-eeeeeeeeeeef' })).status,
    ).toBe(429)
    expect(route.called()).toBe(1)
  })
})

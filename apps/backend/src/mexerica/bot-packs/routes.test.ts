import { describe, expect, test } from 'bun:test'
import { Hono } from 'hono'

import { errorHandler } from '@/lib/errors'

import { parsePackStates } from './model'
import { createBotPackRoutes } from './routes'
import { fakePackDeps } from './test-support'

describe('bot pack routes contract', () => {
  test('feature off answers 404 as an older server does', async () => {
    const app = new Hono().route('/', createBotPackRoutes(fakePackDeps({ enabled: false })))

    app.onError(errorHandler)
    expect((await app.request('/mexerica-bot-packs/capabilities')).status).toBe(404)
  })

  test('the server announces version 1 and the limits when on, to the signed-in person only', async () => {
    const app = new Hono<{ Variables: { sessionId: string } }>()

    app.use('*', async (c, next) => {
      if (c.req.header('x-in')) c.set('sessionId', 's')
      await next()
    })
    app.route('/', createBotPackRoutes(fakePackDeps()) as never)
    app.onError(errorHandler)
    const res = await app.request('/mexerica-bot-packs/capabilities', { headers: { 'x-in': '1' } })
    const body = (await res.json()) as { botPacks: { version: number; limits: unknown } }

    expect(res.status).toBe(200)
    expect(body.botPacks.version).toBe(1)
    expect(body.botPacks.limits).toBeTruthy()
    expect((await app.request('/mexerica-bot-packs/capabilities')).status).toBe(403)
  })

  test('the saved shape drops always and refuses unknown ids (what an old client never sends)', () => {
    expect(parsePackStates({})).toEqual({})
    expect(parsePackStates({ 'mcp:xyz': 'off' })).toBeNull()
  })
})

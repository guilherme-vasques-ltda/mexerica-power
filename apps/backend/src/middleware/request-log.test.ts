// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
import { expect, setSystemTime, test } from 'bun:test'
import { Hono } from 'hono'

import { requestLog } from './request-log'

import { AppError, errorHandler, notFoundHandler } from '@/lib/errors'
import { startEventLoopStallLog } from '@/lib/event-loop-stall'

import type { MiddlewareHandler } from 'hono'

// Stands in for the auth middleware, which sets userId inside next().
const signIn: MiddlewareHandler = async (c, next) => {
  c.set('userId', 'user-1')
  await next()
}

// Stands in for the MCP mount, which names the tool it was asked to call.
const callTool: MiddlewareHandler = async (c, next) => {
  c.set('toolName', 'meeting_join')
  await next()
}

function buildApp(lines: Record<string, unknown>[]) {
  const app = new Hono()

  app.use(
    '*',
    requestLog((_level, _event, properties) => {
      lines.push(properties ?? {})
    }),
  )
  app.post('/agent/chat', () => {
    throw new AppError(409, 'runtime_not_accepting_message', 'Reading session settings', {
      secret: 'must-not-be-logged',
    })
  })
  app.get('/ok', (c) => c.json({ ok: true }))
  app.post('/signed-in', signIn, (c) => c.json({ ok: true }))
  app.notFound(notFoundHandler)
  app.onError(errorHandler)

  return app
}

test('a 4xx access log line carries the AppError code and nothing from the body', async () => {
  const lines: Record<string, unknown>[] = []
  const res = await buildApp(lines).request('/agent/chat', { method: 'POST' })

  expect(res.status).toBe(409)
  expect(lines).toHaveLength(1)
  expect(lines[0]).toMatchObject({
    path: '/agent/chat',
    status: 409,
    error_code: 'runtime_not_accepting_message',
  })
  expect(JSON.stringify(lines[0])).not.toContain('must-not-be-logged')
  expect(JSON.stringify(lines[0])).not.toContain('Reading session settings')
})

test('unknown routes log route_not_found; successes log no error code', async () => {
  const lines: Record<string, unknown>[] = []
  const app = buildApp(lines)

  await app.request('/missing')
  await app.request('/ok')
  expect(lines[0]).toMatchObject({ status: 404, error_code: 'route_not_found' })
  expect(lines[1]?.status).toBe(200)
  expect(lines[1]?.error_code).toBeUndefined()
})

test('a request made by a signed-in user logs who made it', async () => {
  const lines: Record<string, unknown>[] = []
  const app = buildApp(lines)

  await app.request('/signed-in', { method: 'POST' })
  await app.request('/ok')
  expect(lines[0]).toMatchObject({ path: '/signed-in', status: 200, user_id: 'user-1' })
  expect(lines[1]?.user_id).toBeUndefined()
})

test('Skyberga voice authorization and signaling never enter the request log', async () => {
  const lines: Record<string, unknown>[] = []
  const app = buildApp(lines)
  const path = '/teams/team/skyberga/live/voice-vault'

  app.post(`${path}/session`, signIn, (c) => c.json({ ok: true }))
  app.get(`${path}/session/:callId`, signIn, () => {
    throw new Error('private failure details')
  })

  expect((await app.request(`${path}/session`, { method: 'POST' })).status).toBe(200)
  const failure = await app.request(`${path}/session/private-call`)

  expect(failure.status).toBe(503)
  expect(await failure.text()).not.toContain('private failure details')
  expect(lines).toEqual([])
})

test('an MCP tool call logs which tool it was', async () => {
  const lines: Record<string, unknown>[] = []
  const app = buildApp(lines)

  app.post('/mcp-tools', callTool, (c) => c.json({ ok: true }))
  await app.request('/mcp-tools', { method: 'POST' })
  await app.request('/ok')
  expect(lines[0]).toMatchObject({ path: '/mcp-tools', tool_name: 'meeting_join' })
  expect(lines[1]?.tool_name).toBeUndefined()
})

test('a healthy, fast probe logs nothing', async () => {
  const lines: Record<string, unknown>[] = []
  const app = buildApp(lines)

  app.get('/health', (c) => c.json({ status: 'ok' }))
  app.get('/health/ready', (c) => c.json({ status: 'ok' }))
  expect((await app.request('/health')).status).toBe(200)
  expect((await app.request('/health/ready')).status).toBe(200)
  expect(lines).toEqual([])
})

test('a failed or slow probe, and any other path, still logs one line', async () => {
  const lines: Record<string, unknown>[] = []
  const app = buildApp(lines)

  app.get('/health/ready', (c) => c.json({ status: 'db_unavailable' }, 503))
  app.get('/health/db', (c) => {
    setSystemTime(Date.now() + 1_000)

    return c.json({ status: 'ok' })
  })
  app.get('/healthy-x', (c) => c.json({ ok: true }))

  try {
    await app.request('/health/ready')
    setSystemTime(new Date())
    await app.request('/health/db')
  } finally {
    setSystemTime()
  }
  await app.request('/health/missing')
  await app.request('/healthy-x')
  await app.request('/ok')

  expect(lines.map((line) => [line.path, line.status])).toEqual([
    ['/health/ready', 503],
    ['/health/db', 200],
    ['/health/missing', 404],
    ['/healthy-x', 200],
    ['/ok', 200],
  ])
  expect(lines[1]?.duration_ms).toBeGreaterThanOrEqual(1_000)
})

test('a probe is in flight while served and released when done, logged or not', async () => {
  const app = buildApp([])
  const stalls: Record<string, unknown>[] = []
  const tick = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms))
  const stallOnce = async () => {
    const stop = startEventLoopStallLog((_level, _event, properties) => {
      stalls.push(properties ?? {})
    })

    await tick(150)
    Bun.sleepSync(700)
    await tick(150)
    stop()
  }

  app.get('/health', async (c) => {
    await stallOnce()

    return c.json({ status: 'ok' })
  })
  app.get('/health/ready', (c) => c.json({ status: 'ok' }))
  await app.request('/health')
  await app.request('/health/ready')
  await stallOnce()

  expect(String(stalls[0]?.in_flight)).toContain('GET /health')
  expect(stalls[1]?.in_flight_count).toBe(0)
})

test('the logged path follows the same rule as a trace', async () => {
  const lines: Record<string, unknown>[] = []

  await buildApp(lines).request('/push/devices/fakeValue0123456789', { method: 'DELETE' })

  expect(lines[0]).toMatchObject({ path: '/push/devices/***' })
})

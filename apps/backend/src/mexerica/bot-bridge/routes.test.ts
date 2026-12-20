import { expect, mock, test } from 'bun:test'
import { Hono } from 'hono'

import { isBridgeRequest } from './privacy'
import { createBotBridge, GROK_BRIDGE_PATH } from './routes'

const teamId = 'a'.repeat(24)
const allowed = [{ teamId, userId: 'b'.repeat(24) }]
const mcp = `${GROK_BRIDGE_PATH}/mcp`
const owner = `${GROK_BRIDGE_PATH}/owner/${teamId}`

test('disabled bridge is a private 404, without downstream middleware or quota calls', async () => {
  const takeSlot = mock(async () => 'allowed' as const)
  const later = mock(() => {})
  const app = new Hono().route(GROK_BRIDGE_PATH, createBotBridge({ allowed: [], takeSlot }))

  app.use('*', async (_c, next) => {
    later()
    await next()
  })
  for (const path of [mcp, owner]) {
    const response = await app.request(path, { method: 'POST' })

    expect(response.status).toBe(404)
    expect(response.headers.get('Cache-Control')).toBe('no-store')
  }
  expect(takeSlot).not.toHaveBeenCalled()
  expect(later).not.toHaveBeenCalled()
})

test('only the exact POST reaches the global quota; Origin and oversized bodies are refused', async () => {
  const takeSlot = mock(async () => {
    expect(isBridgeRequest()).toBe(true)

    return 'allowed' as const
  })
  const app = new Hono().route(GROK_BRIDGE_PATH, createBotBridge({ allowed, takeSlot }))

  for (const [path, method] of [
    [mcp, 'GET'],
    [mcp, 'OPTIONS'],
    [mcp, 'PUT'],
    [`${mcp}/`, 'POST'],
    [`${mcp}?x=1`, 'POST'],
    [`${GROK_BRIDGE_PATH}/%6Dcp`, 'POST'],
    [`${GROK_BRIDGE_PATH}/health`, 'POST'],
  ] as const)
    expect((await app.request(path, { method })).status).toBe(404)

  expect((await app.request(mcp, { method: 'POST', headers: { Origin: '' } })).status).toBe(403)
  expect(
    (await app.request(mcp, { method: 'POST', headers: { 'Content-Length': '48001' } })).status,
  ).toBe(413)
  expect(takeSlot).not.toHaveBeenCalled()
  const unauthenticated = await app.request(mcp, { method: 'POST' })

  expect(unauthenticated.status).toBe(401)
  expect(unauthenticated.headers.get('WWW-Authenticate')).toBe('Bearer')
  expect(takeSlot).toHaveBeenCalledTimes(1)
  expect(isBridgeRequest()).toBe(false)
})

test('the quota lane is the presented connector credential, never another value', async () => {
  const credential = 'k'.repeat(43)
  const seen: (string | undefined)[] = []
  const takeSlot = mock(async (lane?: string) => {
    seen.push(lane)

    return 'limited' as const
  })
  const app = new Hono().route(GROK_BRIDGE_PATH, createBotBridge({ allowed, takeSlot }))

  for (const authorization of [`Bearer ${credential}`, 'Bearer short', undefined])
    await app.request(mcp, {
      method: 'POST',
      headers: authorization ? { Authorization: authorization } : {},
    })
  expect(seen).toEqual([credential, undefined, undefined])
})

test('shared rate limit denies requests; quota errors do not disclose input or exceptions', async () => {
  for (const [takeSlot, status] of [
    [async () => 'limited' as const, 429],
    [async () => 'unavailable' as const, 503],
    [
      async () => {
        throw new Error('fixture sensitive diagnostic')
      },
      503,
    ],
  ] as const) {
    const app = new Hono().route(GROK_BRIDGE_PATH, createBotBridge({ allowed, takeSlot }))
    const response = await app.request(mcp, {
      method: 'POST',
      headers: { Authorization: 'Bearer fixture-secret' },
      body: 'fixture sensitive request',
    })

    expect(response.status).toBe(status)
    expect(response.headers.get('Cache-Control')).toBe('no-store')
    if (status === 429) expect(response.headers.get('Retry-After')).toBe('1')
    expect(await response.text()).not.toMatch(/fixture/u)
  }
})

test('management is POST-only and rejects browser Origin, basic auth and an unlisted team', async () => {
  const app = new Hono().route(GROK_BRIDGE_PATH, createBotBridge({ allowed }))

  expect((await app.request(owner, { method: 'GET' })).status).toBe(404)
  expect((await app.request(owner, { method: 'POST' })).status).toBe(401)
  expect(
    (await app.request(owner, { method: 'POST', headers: { Authorization: 'Basic example' } }))
      .status,
  ).toBe(403)
  expect(
    (
      await app.request(owner, {
        method: 'POST',
        headers: { Origin: '', Authorization: 'Bearer example' },
      })
    ).status,
  ).toBe(403)
  expect(
    (await app.request(`${GROK_BRIDGE_PATH}/owner/${'c'.repeat(24)}`, { method: 'POST' })).status,
  ).toBe(404)
})

test('the private address takes only a well-formed secret, and its lane is that secret', async () => {
  const secret = 'p'.repeat(43)
  const seen: (string | undefined)[] = []
  const takeSlot = mock(async (lane?: string) => {
    seen.push(lane)

    return 'limited' as const
  })
  const app = new Hono().route(GROK_BRIDGE_PATH, createBotBridge({ allowed, takeSlot }))
  const address = `${GROK_BRIDGE_PATH}/k/${secret}/mcp`

  for (const path of [
    `${GROK_BRIDGE_PATH}/k/short/mcp`,
    `${GROK_BRIDGE_PATH}/k/${'p'.repeat(44)}/mcp`,
    `${address}/`,
    `${address}?x=1`,
    `${GROK_BRIDGE_PATH}/k/${secret}`,
  ])
    expect((await app.request(path, { method: 'POST' })).status).toBe(404)
  expect((await app.request(address, { method: 'GET' })).status).toBe(404)
  expect((await app.request(address, { method: 'POST', headers: { Origin: '' } })).status).toBe(403)
  expect(takeSlot).not.toHaveBeenCalled()
  const limited = await app.request(address, {
    method: 'POST',
    headers: { Authorization: `Bearer ${'h'.repeat(43)}` },
  })

  expect(limited.status).toBe(429)
  expect(await limited.text()).not.toContain(secret)
  expect(seen).toEqual([secret])
})

test('a disabled bridge hides the private address too', async () => {
  const takeSlot = mock(async () => 'allowed' as const)
  const app = new Hono().route(GROK_BRIDGE_PATH, createBotBridge({ allowed: [], takeSlot }))

  expect(
    (await app.request(`${GROK_BRIDGE_PATH}/k/${'p'.repeat(43)}/mcp`, { method: 'POST' })).status,
  ).toBe(404)
  expect(takeSlot).not.toHaveBeenCalled()
})

test('switched off, the private address is a 404 before any quota call', async () => {
  const takeSlot = mock(async () => 'allowed' as const)
  const app = new Hono().route(
    GROK_BRIDGE_PATH,
    createBotBridge({ allowed, takeSlot, privateAddress: false }),
  )

  expect(
    (await app.request(`${GROK_BRIDGE_PATH}/k/${'p'.repeat(43)}/mcp`, { method: 'POST' })).status,
  ).toBe(404)
  expect(takeSlot).not.toHaveBeenCalled()
})

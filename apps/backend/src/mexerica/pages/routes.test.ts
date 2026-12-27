import { afterAll, beforeEach, expect, test } from 'bun:test'
import { Hono } from 'hono'

import { errorHandler } from '@/lib/errors'
import { useIdentity } from '@/lib/test/doubles/identity'
import { requireAuth } from '@/middleware/auth'

import { createPagesRoutes } from './routes'

const OWNER = '64b5f1c2e4b0a1d2c3e4f5a6'
const PAGE = '4afd6da5-5b9c-42ec-80af-779082e39658'
let signedIn: string | undefined
let answer: { status: number; body: unknown }
let seen: { path: string; key: string | null; body: unknown }[] = []
let on = true

useIdentity({
  authenticateToken: async () => ({ user: { id: OWNER }, sessionId: signedIn }),
})

const gateway = Bun.serve({
  port: 0,
  hostname: '127.0.0.1',
  async fetch(request) {
    seen.push({
      path: new URL(request.url).pathname,
      key: request.headers.get('authorization'),
      body: await request.json(),
    })

    return Response.json(answer.body, { status: answer.status })
  },
})
const settings = () =>
  on ? { url: `http://127.0.0.1:${String(gateway.port)}`, key: 'secret-key' } : null
const app = new Hono()
  .route('/agent', new Hono().use('*', requireAuth).route('/', createPagesRoutes(settings)))
  .onError(errorHandler)
const call = (method: string, rest = '', body?: unknown) =>
  app.request(`/agent/mexerica-pages${rest}`, {
    method,
    headers: { Authorization: 'Bearer test-token', 'content-type': 'application/json' },
    ...(body === undefined ? {} : { body: JSON.stringify(body) }),
  })

beforeEach(() => {
  signedIn = 'signed-in-app'
  on = true
  seen = []
  answer = { status: 200, body: { result: { id: PAGE, pages: [] } } }
})
afterAll(() => gateway.stop(true))

test('the owner is who signed in, whatever the app sends', async () => {
  expect((await call('PATCH', `/${PAGE}`, { version: 2, visibility: 'link' })).status).toBe(200)
  expect((await call('DELETE', `/${PAGE}?version=2`)).status).toBe(409)
  expect(seen).toEqual([
    {
      path: '/v1/change',
      key: 'Bearer secret-key',
      body: { id: PAGE, version: 2, action: 'visibility', value: 'link', owner: OWNER },
    },
  ])
  const spoofed = { version: 2, title: 'x', owner: 'other' }

  expect((await call('PATCH', `/${PAGE}`, spoofed)).status).toBe(400)
})

test('a private page opens by a link whose code no server sees', async () => {
  answer = { status: 200, body: { result: 'once' } }
  const { url } = (await (await call('POST', `/${PAGE}/open`, { slug: 'painel-1' })).json()) as {
    url: string
  }

  expect(new URL(url).pathname).toEndWith('/mexerica-pages/open')
  expect(new URL(url).search).toBe('')
  expect(new URL(url).hash).toBe('#painel-1.once')
  expect((await call('POST', `/${PAGE}/open`, { slug: 'a.b/' })).status).toBe(400)
})

test('renewal passes the displayed deadline and version as the signed-in owner', async () => {
  const expiresAt = 1_830_000_000
  const renewed = await call('PATCH', `/${PAGE}`, { version: 2, renew: expiresAt })

  expect(renewed.status).toBe(200)
  expect(seen[0]?.body).toEqual({
    id: PAGE,
    version: 2,
    action: 'renew',
    value: String(expiresAt),
    owner: OWNER,
  })
  expect((await call('PATCH', `/${PAGE}`, { version: 2, renew: 0 })).status).toBe(400)
  expect(
    (await call('PATCH', `/${PAGE}`, { version: 2, renew: expiresAt, owner: 'other' })).status,
  ).toBe(400)
  expect(seen).toHaveLength(1)
})

test('an agent’s token, a wrong id and a server without the gateway never reach it', async () => {
  signedIn = undefined
  expect((await call('GET')).status).toBe(403)
  expect((await call('DELETE', `/${PAGE}?version=2&purge=1`)).status).toBe(403)
  signedIn = 'signed-in-app'
  expect((await call('POST', '/other/open', { slug: 'a' })).status).toBe(400)
  expect((await call('DELETE', `/${PAGE}`)).status).toBe(400)
  on = false
  expect((await call('GET')).status).toBe(404)
  expect(seen).toEqual([])
})

test('a refusal is said in plain words, and any other failure without its detail', async () => {
  answer = { status: 409, body: { error: 'conflict' } }
  const refused = await call('PATCH', `/${PAGE}`, { version: 1, title: 'Novo' })

  expect(refused.status).toBe(409)
  expect(await refused.json()).toMatchObject({ error: { code: 'pages_conflict' } })
  for (const broken of [
    { status: 404, body: { error: 'not_found' } },
    { status: 503, body: { error: 'secret detail' } },
    { status: 200, body: {} },
  ]) {
    answer = broken
    const failed = await call('GET')

    expect(failed.status).toBe(503)
    expect(await failed.json()).toMatchObject({ error: { code: 'pages_unreachable' } })
  }
})

import { afterAll, beforeAll, describe, expect, test } from 'bun:test'
import { Hono } from 'hono'

import { config } from '@/config'
import { clientIp, requestOrigin, signInSource } from '@/lib/request-origin'
import { NonceMemory } from '@/mexerica/gestao/channel'
import {
  openVisitor,
  signVisitor,
  WEB_CLIENT_HEADER,
  WEB_CLIENT_REFUSED,
  webClientAddress,
} from '@/mexerica/web-client-channel'

import { throughCloudflare, visitorOf } from './client-ip'
import { startWeb } from './test-support'

import type { ClientIpSource } from '@/config/core'
import type { Web } from './test-support'

const KEY = 'test-only-ip-key-'.repeat(3)
const VISITOR = { ip: '203.0.113.7', city: 'São Paulo', country: 'BR' }
/** What a caller, or the server in front, writes about itself. */
const CALLER = {
  'CF-Connecting-IP': '198.51.100.1',
  'CF-IPCity': 'Elsewhere',
  'CF-IPCountry': 'US',
  'X-Forwarded-For': '198.51.100.2',
}
const SOURCES: ClientIpSource[] = [
  { kind: 'socket' },
  { kind: 'cloudflare' },
  { kind: 'forwarded', hops: 1 },
]

const REDIS_URL = process.env.TEST_REDIS_URL

describe.each(SOURCES)('the API with CLIENT_IP_SOURCE $kind', (source) => {
  const app = new Hono()
    .use(
      '*',
      webClientAddress(() => KEY),
    )
    .get('/who', (c) =>
      c.json({
        ip: clientIp(c, source) ?? null,
        origin: requestOrigin(c, source) ?? null,
        signIn: signInSource(c, source),
      }),
    )
  const who = async (headers: Record<string, string>) => {
    const answer = await app.request('/who?a=1', { headers: { ...CALLER, ...headers } })

    return { status: answer.status, body: (await answer.json()) as Record<string, unknown> }
  }
  const signed = (key = KEY, target = '/who?a=1', method = 'GET', now = Date.now()) =>
    signVisitor(key, method, target, VISITOR, now)

  test('takes the signed address, city and country over anything else said', async () => {
    const { body } = await who({ [WEB_CLIENT_HEADER]: signed() })

    expect(body).toEqual({ ip: VISITOR.ip, origin: VISITOR, signIn: VISITOR })
  })

  test.each([
    ['made with another key', () => signed('other-key-'.repeat(4))],
    ['made for another path', () => signed(KEY, '/who?a=2')],
    ['made for another method', () => signed(KEY, '/who?a=1', 'POST')],
    ['too old', () => signed(KEY, '/who?a=1', 'GET', Date.now() - 120_000)],
    [
      'with another address put in',
      () => {
        const [body, mac] = signed().split('.') as [string, string]
        const changed = JSON.parse(Buffer.from(body, 'base64url').toString()) as { ip: string }

        changed.ip = '198.51.100.9'

        return `${Buffer.from(JSON.stringify(changed)).toString('base64url')}.${mac}`
      },
    ],
    ['not a signature at all', () => '198.51.100.9'],
  ])('refuses a header %s', async (_name, header) => {
    expect((await who({ [WEB_CLIENT_HEADER]: header() })).status).toBe(403)
  })

  test('takes one signature once', async () => {
    const once = signed()

    expect((await who({ [WEB_CLIENT_HEADER]: once })).status).toBe(200)
    expect((await who({ [WEB_CLIENT_HEADER]: once })).status).toBe(403)
  })
})

describe('the API without a key', () => {
  test('ignores the header, as before there was a web client', async () => {
    const app = new Hono()
      .use(
        '*',
        webClientAddress(() => undefined),
      )
      .get('/who', (c) => c.text(clientIp(c, { kind: 'forwarded', hops: 1 }) ?? 'none'))
    const answer = await app.request('/who', {
      headers: { ...CALLER, [WEB_CLIENT_HEADER]: signVisitor(KEY, 'GET', '/who', VISITOR) },
    })

    expect(await answer.text()).toBe('198.51.100.2')
  })

  test('the real app checks the header before anything answers', async () => {
    const { app } = await import('@/index-app')
    const before = config.web.ipKey

    config.web.ipKey = KEY
    try {
      const answer = await app.request('/health', {
        headers: {
          [WEB_CLIENT_HEADER]: signVisitor('wrong-'.repeat(8), 'GET', '/health', VISITOR),
        },
      })

      expect(answer.status).toBe(403)
    } finally {
      config.web.ipKey = before
    }
  })

  test('the signature does not open with a key it was not made with', () => {
    const header = signVisitor(KEY, 'GET', '/a', VISITOR)

    expect(openVisitor(KEY, 'GET', '/a', header, new NonceMemory())).toEqual(VISITOR)
    expect(openVisitor(`${KEY}x`, 'GET', '/a', header, new NonceMemory())).toBeNull()
  })
})

describe('the page’s server', () => {
  const headers = new Headers(CALLER)

  test('reads Cloudflare’s headers only when the connection came from there', () => {
    const source = { kind: 'cloudflare' } as const

    expect(visitorOf(headers, '104.16.1.1', source)).toEqual({
      ip: '198.51.100.1',
      city: 'Elsewhere',
      country: 'US',
    })
    expect(visitorOf(headers, '::ffff:172.18.0.3', source).ip).toBe('198.51.100.1')
    expect(visitorOf(headers, '203.0.113.50', source)).toEqual({
      ip: '203.0.113.50',
      city: '',
      country: '',
    })
    expect(throughCloudflare('8.8.8.8')).toBe(false)
  })

  test('follows its own setting otherwise', () => {
    expect(visitorOf(headers, '203.0.113.50', { kind: 'socket' }).ip).toBe('203.0.113.50')
    expect(visitorOf(headers, '10.0.0.1', { kind: 'forwarded', hops: 1 }).ip).toBe('198.51.100.2')
    expect(visitorOf(new Headers(), undefined, { kind: 'socket' }).ip).toBe('')
  })
})

describe.skipIf(!REDIS_URL)('through the page’s server', () => {
  let web: Web
  let cookie: string
  let seen: { headers: Headers; url: URL }

  beforeAll(async () => {
    web = await startWeb(REDIS_URL!, 'web-ip-test', { ipKey: KEY })
    cookie = await web.signedIn(`nus_${'a'.repeat(43)}`)
    web.answer((request) => {
      // Read while the request is alive.
      seen = { headers: new Headers(request.headers), url: new URL(request.url) }

      return new Response('{}')
    })
  })

  afterAll(() => web.close())

  test('asks to try again, and keeps the session, when the API does not take the signature', async () => {
    web.answer(() => new Response('{}', { status: 403, headers: { [WEB_CLIENT_REFUSED]: '1' } }))
    const answer = await fetch(`${web.origin}/api/agent/conversations`, {
      headers: web.headers(cookie),
    })

    expect(answer.status).toBe(503)
    expect(answer.headers.get('set-cookie')).toBeNull()
    web.answer((request) => {
      // Read while the request is alive.
      seen = { headers: new Headers(request.headers), url: new URL(request.url) }

      return new Response('{}')
    })
  })

  test('signs what it saw, whatever the browser sent', async () => {
    await fetch(`${web.origin}/api/agent/conversations?limit=1`, {
      headers: web.headers(cookie, { ...CALLER, [WEB_CLIENT_HEADER]: 'forged' }),
    })
    const header = seen.headers.get(WEB_CLIENT_HEADER)!
    const { url } = seen
    const visitor = openVisitor(
      KEY,
      'GET',
      `${url.pathname}${url.search}`,
      header,
      new NonceMemory(),
    )

    expect(visitor).toEqual({
      ip: expect.stringMatching(/^(::1|(::ffff:)?127\.0\.0\.1)$/u),
      city: '',
      country: '',
    })
    for (const name of Object.keys(CALLER)) expect(seen.headers.get(name)).toBeNull()
  })
})

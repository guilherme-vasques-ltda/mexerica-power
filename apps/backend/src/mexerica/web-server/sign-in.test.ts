import { createHash } from 'node:crypto'

import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, test } from 'bun:test'

import { startWeb, webKeys } from './test-support'

import type { Web } from './test-support'

const tokenOf = (letter: string) => `nus_${letter.repeat(43)}`
const CHALLENGE = 'test-only-mfa-challenge'
const REDIS_URL = process.env.TEST_REDIS_URL

type Seen = { method: string; path: string; authorization: string | null; body: unknown }

/** The API as these tests need it: it remembers what it was asked. */
function fakeApi() {
  const seen: Seen[] = []
  const state = { mfa: false, next: 'A', down: false }
  const session = () =>
    state.mfa
      ? Response.json(
          { error: { code: 'mfa_required', details: { mfaToken: CHALLENGE } } },
          { status: 401 },
        )
      : Response.json({ token: tokenOf(state.next), user: { id: 'u1' } })

  return {
    seen,
    state,
    asked: (path: string) => seen.filter((request) => request.path === path),
    async handle(request: Request) {
      const path = new URL(request.url).pathname
      const body = request.body ? await request.json().catch(() => null) : null

      seen.push({
        method: request.method,
        path,
        authorization: request.headers.get('authorization'),
        body,
      })
      if (path === '/auth/sessions/current')
        return new Response(null, { status: state.down ? 503 : 204 })
      if (path === '/auth/native/session') return Response.json({ handle: 'h-1' }, { status: 201 })
      if (path === '/auth/me') return Response.json({ id: 'u1' })
      if (path === '/auth/mfa/verify')
        return Response.json({ token: tokenOf(state.next), user: { id: 'u1' } })

      return session()
    },
  }
}

const setCookie = (answer: Response, name: string) =>
  answer.headers.getSetCookie().find((line) => line.startsWith(`${name}=`)) ?? ''
/** `name=value` as the browser sends it back; empty when the cookie was not set or was cleared. */
const cookieOf = (answer: Response, name: string) => {
  const pair = setCookie(answer, name).split(';')[0]!

  return pair.endsWith('=') ? '' : pair
}

describe.skipIf(!REDIS_URL)('signing in through the page’s server', () => {
  let web: Web
  let api = fakeApi()

  beforeAll(async () => {
    web = await startWeb(REDIS_URL!, 'web-sign-in-test')
  })
  afterAll(async () => {
    await web.close()
  })
  beforeEach(() => {
    api = fakeApi()
    web.answer((request) => api.handle(request))
  })
  afterEach(async () => {
    const keys = await web.admin.keys('mexerica:web:*')

    if (keys.length) await web.admin.del(...keys)
  })

  const post = (path: string, body: unknown, cookie?: string) =>
    fetch(`${web.origin}/api${path}`, {
      method: 'POST',
      headers: web.headers(cookie, { 'content-type': 'application/json' }),
      body: JSON.stringify(body),
    })
  const password = (cookie?: string) =>
    post('/auth/password/sign-in', { email: 'a@example.test', password: 'p' }, cookie)
  const me = (cookie: string) =>
    fetch(`${web.origin}/api/auth/me`, { headers: web.headers(cookie) })
  const sessionKeys = async () =>
    Object.keys(await webKeys(web.admin)).filter((key) => key.includes(':session:'))

  describe('with an email code or a password', () => {
    test('gives the page a cookie and never the token', async () => {
      const answer = await password()
      const text = await answer.text()

      expect(answer.status).toBe(200)
      expect(text).not.toContain('nus_')
      expect(JSON.parse(text).token).toBe('web-session')
      expect(setCookie(answer, '__Host-mexerica')).toContain('SameSite=Strict')
      await me(cookieOf(answer, '__Host-mexerica'))
      expect(api.asked('/auth/me')[0]!.authorization).toBe(`Bearer ${tokenOf('A')}`)
    })

    test('passes only the fields of that sign-in', async () => {
      await post('/auth/email/verify-code', {
        email: 'a@example.test',
        code: '123456',
        password: 'x',
        mfaToken: 'from-the-browser',
      })

      expect(api.asked('/auth/email/verify-code')[0]!.body).toEqual({
        email: 'a@example.test',
        code: '123456',
      })
    })

    test('refuses a body longer than a sign-in', async () => {
      const answer = await post('/auth/password/sign-in', { email: 'a'.repeat(9000) })

      expect(answer.status).toBe(413)
      expect(api.seen).toHaveLength(0)
    })

    test('has no session before the second factor, and keeps the challenge here', async () => {
      api.state.mfa = true
      const first = await password()
      const text = await first.text()

      expect(first.status).toBe(401)
      expect(text).not.toContain(CHALLENGE)
      expect(JSON.parse(text).error.details).toEqual({ mfaToken: 'web-session' })
      expect(setCookie(first, '__Host-mexerica')).toBe('')
      expect(await sessionKeys()).toHaveLength(0)
      expect(JSON.stringify(await webKeys(web.admin))).not.toContain(CHALLENGE)

      const pending = cookieOf(first, '__Host-mexerica-mfa')
      const second = await post(
        '/auth/mfa/verify',
        { code: '123456', mfaToken: 'from-the-browser' },
        pending,
      )

      expect(second.status).toBe(200)
      expect(api.asked('/auth/mfa/verify')[0]!.body).toEqual({
        code: '123456',
        mfaToken: CHALLENGE,
      })
      expect(cookieOf(second, '__Host-mexerica')).not.toBe('')
      expect((await post('/auth/mfa/verify', { code: '123456' }, pending)).status).toBe(401)
    })

    test('asks for no code without the cookie of a sign-in', async () => {
      const answer = await post('/auth/mfa/verify', { code: '123456', mfaToken: CHALLENGE })

      expect(answer.status).toBe(401)
      expect(api.seen).toHaveLength(0)
    })

    test.each([false, true])(
      'ends the session the browser had, here and in the API (second factor: %p)',
      async (mfa) => {
        const old = cookieOf(await password(), '__Host-mexerica')

        api.state.next = 'B'
        api.state.mfa = mfa
        let answer = await password(old)

        if (mfa) {
          expect(api.asked('/auth/sessions/current')).toHaveLength(0)
          answer = await post(
            '/auth/mfa/verify',
            { code: '123456' },
            `${old}; ${cookieOf(answer, '__Host-mexerica-mfa')}`,
          )
        }
        const fresh = cookieOf(answer, '__Host-mexerica')

        expect(fresh).not.toBe(old)
        expect(api.asked('/auth/sessions/current')).toEqual([
          expect.objectContaining({ method: 'DELETE', authorization: `Bearer ${tokenOf('A')}` }),
        ])
        expect((await me(fresh)).status).toBe(200)
        expect(api.asked('/auth/me').at(-1)!.authorization).toBe(`Bearer ${tokenOf('B')}`)
      },
    )

    test('a late refusal of the session before leaves the new one signed in', async () => {
      const old = cookieOf(await password(), '__Host-mexerica')

      api.state.next = 'B'
      const fresh = cookieOf(await password(old), '__Host-mexerica')

      web.answer((request) =>
        request.headers.get('authorization') === `Bearer ${tokenOf('A')}`
          ? new Response('{}', { status: 401 })
          : api.handle(request),
      )
      for (let i = 0; i < 2; i++) {
        const late = await me(old)

        expect(late.status).toBe(401)
        expect(setCookie(late, '__Host-mexerica')).toBe('')
      }
      expect((await me(fresh)).status).toBe(200)
    })

    test('holds the old token when the API cannot end it now', async () => {
      const old = cookieOf(await password(), '__Host-mexerica')

      api.state.down = true
      api.state.next = 'B'
      expect((await password(old)).status).toBe(200)

      expect(await web.admin.hlen('mexerica:web:pending')).toBe(1)
      expect(JSON.stringify(await webKeys(web.admin))).not.toContain('nus_')
    })
  })

  describe('with a provider', () => {
    const navigate = (path: string, cookie?: string, site = 'same-origin') =>
      fetch(`${web.origin}${path}`, {
        headers: { 'sec-fetch-site': site, ...(cookie ? { cookie } : {}) },
        redirect: 'manual',
      })

    const ask = (provider: string, cookie?: string, extra: Record<string, string> = {}) =>
      fetch(`${web.origin}/api/web-auth/start?provider=${provider}`, {
        method: 'POST',
        headers: web.headers(cookie, extra),
        redirect: 'manual',
      })

    async function started(cookie?: string) {
      const answer = await ask('google', cookie)
      const registered = api.asked('/auth/native/session').at(-1)!.body as Record<string, string>

      return { answer, registered, attempt: cookieOf(answer, '__Host-mexerica-oauth') }
    }
    const returned = (state: string, rest = 'code=c-1') =>
      `/api/web-auth/callback?${rest}&state=${state}&handle=from-the-url`
    const redeemed = () => api.asked('/auth/native/session/redeem')
    const failed = (answer: Response, outcome = 'failed') => {
      expect(answer.status).toBe(303)
      expect(answer.headers.get('location')).toBe(`/?web-signin=${outcome}`)
      expect(cookieOf(answer, '__Host-mexerica')).toBe('')
    }

    test('registers the sign-in with its own return, and tells the page where to go', async () => {
      const { answer, registered } = await started()
      const next = new URL(((await answer.json()) as { location: string }).location)

      expect(answer.status).toBe(200)
      expect(next.href).toStartWith('https://api.example.test/auth/social/google/start?')
      expect(Object.fromEntries(next.searchParams)).toEqual({ handle: 'h-1', confirm_link: '1' })
      expect(registered.redirectUri).toBe(`${web.origin}/api/web-auth/callback`)
      expect(registered.codeChallengeMethod).toBe('S256')
      const line = setCookie(answer, '__Host-mexerica-oauth')

      for (const part of ['HttpOnly', 'Secure', 'SameSite=Lax', 'Path=/', 'Max-Age=600'])
        expect(line).toContain(part)
    })

    test('starts nothing for a link from elsewhere or an unknown provider', async () => {
      expect((await ask('google', '', { 'sec-fetch-site': 'cross-site' })).status).toBe(403)
      expect((await ask('google', '', { origin: 'https://other.example.test' })).status).toBe(403)
      expect((await ask('nope')).status).toBe(404)
      expect(api.seen).toHaveLength(0)
    })

    test('no address starts a sign-in, loaded or opened', async () => {
      for (const dest of ['image', 'iframe', 'document']) {
        const answer = await fetch(`${web.origin}/api/web-auth/start?provider=google`, {
          headers: { 'sec-fetch-site': 'same-origin', 'sec-fetch-dest': dest },
          redirect: 'manual',
        })

        expect(answer.status).toBe(404)
        expect(answer.headers.get('set-cookie')).toBeNull()
      }
      // A form can post, without the header of the page's script.
      expect((await ask('google', '', { 'x-mexerica-web': '' })).status).toBe(403)
      expect(api.seen).toHaveLength(0)
    })

    test('redeems with what it kept, not what the address says, and cleans the address', async () => {
      const { registered, attempt } = await started()
      const answer = await navigate(returned(registered.clientState!), attempt, 'cross-site')
      const body = redeemed()[0]!.body as Record<string, string>

      expect(answer.status).toBe(303)
      expect(answer.headers.get('location')).toBe('/')
      expect(answer.headers.get('cache-control')).toBe('no-store')
      expect(answer.headers.get('referrer-policy')).toBe('no-referrer')
      expect(body.handle).toBe('h-1')
      expect(body.code).toBe('c-1')
      expect(createHash('sha256').update(body.codeVerifier!).digest('base64url')).toBe(
        registered.codeChallenge!,
      )
      expect(cookieOf(answer, '__Host-mexerica')).not.toBe('')
      expect(cookieOf(answer, '__Host-mexerica-oauth')).toBe('')
    })

    test('redeems nothing without the cookie of that sign-in', async () => {
      const one = await started()
      const other = await started()
      const state = one.registered.clientState!

      failed(await navigate(returned(state)))
      failed(await navigate(returned(state), other.attempt))
      failed(await navigate(returned('changed'), one.attempt))
      expect(redeemed()).toHaveLength(0)
      // None of those used the sign-in up.
      expect((await navigate(returned(state), one.attempt)).headers.get('location')).toBe('/')
    })

    test('takes a return once, also when it arrives twice at the same moment', async () => {
      const first = await started()
      const address = returned(first.registered.clientState!)
      const both = await Promise.all([
        navigate(address, first.attempt),
        navigate(address, first.attempt),
      ])

      failed(await navigate(address, first.attempt))
      expect(redeemed()).toHaveLength(1)
      expect(
        both.map((answer) => answer.headers.get('location')!).sort((a, b) => a.localeCompare(b)),
      ).toEqual(['/', '/?web-signin=failed'])
    })

    test('takes no return past its ten minutes', async () => {
      const { registered, attempt } = await started()

      for (const key of await web.admin.keys('mexerica:web:oauth:*')) {
        expect(await web.admin.pttl(key)).toBeLessThanOrEqual(600_000)
        await web.admin.pexpire(key, 1)
      }
      await Bun.sleep(20)

      failed(await navigate(returned(registered.clientState!), attempt))
      expect(redeemed()).toHaveLength(0)
    })

    test.each([
      ['error=account_exists', 'account_exists'],
      ['error=anything%3Cscript%3E', 'failed'],
    ])('tells the page only a refusal it knows (%s)', async (query, outcome) => {
      const { registered, attempt } = await started()

      failed(await navigate(returned(registered.clientState!, query), attempt), outcome)
      expect(redeemed()).toHaveLength(0)
    })

    test('asks for the second factor before there is a session', async () => {
      api.state.mfa = true
      const { registered, attempt } = await started()
      const answer = await navigate(returned(registered.clientState!), attempt)

      failed(answer, 'mfa')
      expect(await sessionKeys()).toHaveLength(0)
      const second = await post(
        '/auth/mfa/verify',
        { code: '123456' },
        cookieOf(answer, '__Host-mexerica-mfa'),
      )

      expect(cookieOf(second, '__Host-mexerica')).not.toBe('')
      expect(api.asked('/auth/mfa/verify')[0]!.body).toEqual({
        code: '123456',
        mfaToken: CHALLENGE,
      })
    })

    test('ends the session the browser had when it started', async () => {
      const old = cookieOf(await password(), '__Host-mexerica')

      api.state.next = 'B'
      const { registered, attempt } = await started(old)

      // The way back comes from another site: the Strict cookie is not with it.
      await navigate(returned(registered.clientState!), attempt, 'cross-site')

      expect(api.asked('/auth/sessions/current')).toEqual([
        expect.objectContaining({ authorization: `Bearer ${tokenOf('A')}` }),
      ])
    })
  })
})

describe.skipIf(!REDIS_URL)('signing in with Redis out', () => {
  let web: Web
  const api = fakeApi()

  beforeAll(async () => {
    web = await startWeb(REDIS_URL!, 'web-sign-in-out-test', {
      redisUrl: 'redis://127.0.0.1:1/0',
    })
    web.answer((request) => api.handle(request))
  })
  afterAll(async () => {
    await web.close()
  })

  test('asks to try again, and sends nobody to a provider', async () => {
    const posted = await fetch(`${web.origin}/api/auth/password/sign-in`, {
      method: 'POST',
      headers: web.headers(undefined, { 'content-type': 'application/json' }),
      body: '{}',
    })
    const started = await fetch(`${web.origin}/api/web-auth/start?provider=google`, {
      method: 'POST',
      headers: web.headers(),
    })

    expect(posted.status).toBe(503)
    expect(posted.headers.getSetCookie()).toEqual([])
    expect(started.status).toBe(503)
    expect(started.headers.getSetCookie()).toEqual([])
  })
})

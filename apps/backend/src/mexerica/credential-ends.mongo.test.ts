// Runs when TEST_MONGODB_URI is set, with MONGODB_URI pointing at the same replica set. Google,
// Linear and Mexerica Plugins are played by a local fetch: nothing here reaches them.
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, test } from 'bun:test'

import { config } from '@/config'
import { closeDb, connectDb, db } from '@/lib/db'
import { seal } from '@/lib/personal-credentials/seal'

import { endPersonalCredentials } from './credential-ends'

const realFetch = globalThis.fetch
const sealKey = process.env.LINEAR_TOKEN_ENCRYPTION_KEY
const realLinear = { ...config.byos.linear }
const USER = 'credential-ends-user'
const rows = (name: string) => db().collection(name)
let calls: string[] = []
const accepted = (_body: string) => new Response(null, { status: 200 })
let answer = accepted

const credential = (provider: 'gmail' | 'linear', extra: Record<string, unknown> = {}) =>
  rows('personal_credentials').insertOne({
    userId: USER,
    provider,
    providerUserId: 'p',
    login: 'p',
    encryptedAccessToken: seal(provider, `${provider} access`),
    encryptedRefreshToken: seal(provider, `${provider} refresh`),
    accessTokenExpiresAt: null,
    createdAt: new Date(),
    updatedAt: new Date(),
    ...extra,
  })

describe.skipIf(!process.env.TEST_MONGODB_URI)('ending the accounts a person connected', () => {
  beforeAll(connectDb)
  afterAll(closeDb)
  beforeEach(() => {
    process.env.LINEAR_TOKEN_ENCRYPTION_KEY = Buffer.alloc(32, 7).toString('base64')
    calls = []
    answer = accepted
    globalThis.fetch = (async (url: unknown, init?: RequestInit) => {
      const auth = new Headers(init?.headers).get('authorization') ?? ''
      const body = typeof init?.body === 'string' ? init.body : ''

      calls.push(`${String(url)} ${auth} ${body}`.replaceAll('+', ' '))

      return answer(body)
    }) as typeof fetch
  })
  afterEach(async () => {
    globalThis.fetch = realFetch
    Object.assign(config.byos.linear, realLinear)
    if (sealKey === undefined) delete process.env.LINEAR_TOKEN_ENCRYPTION_KEY
    else process.env.LINEAR_TOKEN_ENCRYPTION_KEY = sealKey
    for (const name of ['personal_credentials', 'personal_credential_oauth_pending'])
      await rows(name).deleteMany({ userId: USER })
  })

  test('Google: the refresh token ends first, and an unknown one counts as ended', async () => {
    await credential('gmail')
    answer = (body) =>
      body.includes('access')
        ? Response.json({ error: 'invalid_token' }, { status: 400 })
        : new Response(null, { status: 200 })
    await endPersonalCredentials(USER)
    expect(calls.map((call) => call.split('token=')[1])).toEqual(['gmail refresh', 'gmail access'])
    answer = () => new Response(null, { status: 500 })
    await expect(endPersonalCredentials(USER)).rejects.toThrow('500')
  })

  test('Linear: throws until it confirms, and accepts a token already revoked', async () => {
    await credential('linear')
    answer = () => new Response(null, { status: 500 })
    await expect(endPersonalCredentials(USER)).rejects.toThrow('500')
    answer = () => new Response(null, { status: 400 })
    await endPersonalCredentials(USER)
    expect(calls.at(-1)).toContain('Bearer linear access')
  })

  test('Linear: an expired token whose renewal is refused had already ended', async () => {
    Object.assign(config.byos.linear, { clientId: 'id', clientSecret: 'invented' })
    await credential('linear', { accessTokenExpiresAt: new Date(0) })
    answer = () => new Response('busy', { status: 503 })
    await expect(endPersonalCredentials(USER)).rejects.toThrow('did not renew')
    answer = () => Response.json({ error: 'invalid_grant' }, { status: 400 })
    await endPersonalCredentials(USER)
    expect(calls.some((call) => call.includes('/oauth/revoke'))).toBe(false)
  })

  test('a connection that was started and never claimed ends too', async () => {
    await rows('personal_credential_oauth_pending').insertOne({
      _id: 'credential-ends-state' as never,
      userId: USER,
      provider: 'linear',
      staged: {
        providerUserId: 'p',
        login: 'p',
        encryptedAccessToken: seal('linear', 'staged access'),
        encryptedRefreshToken: null,
        accessTokenExpiresAt: null,
      },
      expiresAt: new Date(Date.now() + 60_000),
    })
    await endPersonalCredentials(USER)
    expect(calls).toHaveLength(1)
    expect(calls[0]).toContain('Bearer staged access')
  })
})

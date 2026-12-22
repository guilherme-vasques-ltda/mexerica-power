// Signing in with Google or Apple in the middle of connecting another app: the person comes back to
// the same request, now signed in. The provider is a stand-in; the rest is the real code, against a
// throwaway database. Runs when TEST_MONGODB_URI is set.
import { createHash, generateKeyPairSync, randomBytes, sign } from 'node:crypto'

import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, test } from 'bun:test'
import { Hono } from 'hono'
import { MongoClient } from 'mongodb'

import { config } from '@/config'
import { errorHandler } from '@/lib/errors'
import { useDb } from '@/lib/test/doubles/db'

import type { Db } from 'mongodb'

const uri = process.env.TEST_MONGODB_URI
const useFixtureDb = useDb({})
const BASE = 'https://mexerica.test'
const BACK = 'https://app.example/back'
const ISSUERS = { google: 'https://accounts.google.com', apple: 'https://appleid.apple.com' }

type Provider = keyof typeof ISSUERS

describe.skipIf(!uri)('signing in with a provider to answer another app', () => {
  const originalFetch = globalThis.fetch
  const settings = { google: { ...config.auth.google }, apple: { ...config.auth.apple } }
  let mongo: MongoClient
  let database: Db
  let app: Hono

  beforeAll(async () => {
    mongo = new MongoClient(uri!)
    database = mongo.db(`external_sign_in_test_${randomBytes(8).toString('hex')}`)
    useFixtureDb({ db: () => database })
    const { createExternalMcp } = await import('@/mexerica/external-mcp/routes')
    const { requireAuth } = await import('@/middleware/auth/core')
    const { socialAuth } = await import('@/routes/auth-social')
    const parts = createExternalMcp(requireAuth, {
      baseUrl: () => BASE,
      available: () => true,
      manageable: () => true,
    })

    app = new Hono().onError(errorHandler)
    app.route('/mexerica/oauth', parts.issuer)
    app.route('/auth/social', socialAuth)
  })

  beforeEach(() => {
    useFixtureDb({ db: () => database })
    Object.assign(config.auth.google, { clientId: 'test-client', clientSecret: 'test-secret' })
    Object.assign(config.auth.apple, {
      clientId: 'test-client',
      teamId: 'TEAM',
      keyId: 'KEY',
      privateKey: generateKeyPairSync('ec', { namedCurve: 'P-256' }).privateKey.export({
        format: 'pem',
        type: 'pkcs8',
      }),
    })
  })

  afterEach(() => {
    globalThis.fetch = originalFetch
    Object.assign(config.auth.google, settings.google)
    Object.assign(config.auth.apple, settings.apple)
  })

  afterAll(async () => {
    await database.dropDatabase()
    await mongo.close()
  })

  /** What the provider answers once the person signed in there. */
  function signedInThere(provider: Provider, nonce: string, email: string) {
    const rsa = generateKeyPairSync('rsa', { modulusLength: 2048 })
    const kid = randomBytes(8).toString('hex')
    const now = Math.floor(Date.now() / 1000)
    const part = (value: object) => Buffer.from(JSON.stringify(value)).toString('base64url')
    const unsigned = `${part({ alg: 'RS256', kid })}.${part({
      iss: ISSUERS[provider],
      aud: 'test-client',
      sub: `${provider}-subject`,
      email,
      email_verified: true,
      nonce,
      iat: now,
      exp: now + 300,
    })}`
    const idToken = `${unsigned}.${sign('RSA-SHA256', Buffer.from(unsigned), rsa.privateKey).toString('base64url')}`

    globalThis.fetch = (async (address: unknown) =>
      Response.json(
        String(address).endsWith('/token')
          ? { id_token: idToken }
          : { keys: [{ ...rsa.publicKey.export({ format: 'jwk' }), kid, alg: 'RS256' }] },
      )) as typeof fetch
  }

  test.each(['google', 'apple'] as const)('%s brings the person back signed in', async (name) => {
    const registered = await app.request(`${BASE}/mexerica/oauth/register`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ redirect_uris: [BACK], client_name: 'App de Teste' }),
    })
    const { client_id } = (await registered.json()) as { client_id: string }
    const asked = await app.request(
      `${BASE}/mexerica/oauth/authorize?${new URLSearchParams({
        response_type: 'code',
        client_id,
        redirect_uri: BACK,
        code_challenge: createHash('sha256').update('v'.repeat(43)).digest('base64url'),
        code_challenge_method: 'S256',
        resource: `${BASE}/mexerica/mcp`,
      })}`,
    )
    const consent = asked.headers.get('Location')!
    const page = await (await app.request(new URL(consent, BASE).href)).text()
    const link = new RegExp(`href="([^"]*/auth/social/${name}/start[^"]*)"`, 'u').exec(page)![1]!
    const start = await app.request(new URL(link.replaceAll('&amp;', '&'), BASE).href)
    const there = new URL(start.headers.get('Location')!)
    const state = there.searchParams.get('state')!

    expect(there.origin).toBe(ISSUERS[name])
    signedInThere(name, there.searchParams.get('nonce')!, `${name}.person@gmail.com`)
    const answer = new URLSearchParams({ state, code: 'provider-code' })
    const headers = { Cookie: `__Host-nuphos-oauth=${state}` }
    const callback = `${BASE}/auth/social/${name}/callback`
    const back =
      name === 'apple'
        ? await app.request(callback, { method: 'POST', headers, body: answer })
        : await app.request(`${callback}?${answer}`, { headers })
    const session = back.headers
      .getSetCookie()
      .find((item) => item.startsWith('__Host-nuphos-social='))!

    expect(back.status).toBe(302)
    expect(back.headers.get('Location')).toBe(consent)
    expect(session).toContain('SameSite=Lax')
    const signedIn = await app.request(new URL(consent, BASE).href, {
      headers: { Cookie: session.split(';')[0]! },
    })

    expect(signedIn.status).toBe(200)
    expect(await signedIn.text()).toContain(`${name}.person@gmail.com`)
  })
})

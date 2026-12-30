// Runs when TEST_MONGODB_URI is set, with MONGODB_URI pointing at the same replica set. Apple is
// played by a local fetch: nothing here reaches it.
import { generateKeyPairSync, sign } from 'node:crypto'

import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, test } from 'bun:test'

import { config } from '@/config'
import { closeDb, connectDb } from '@/lib/db'
import { exchangeSocialCode, signInSocial } from '@/lib/identity/social'

import { appleEndsByHand, appleGrants, eraseAppleGrants } from './apple-grants'
import { NOW, ago, col, reset, seedUser } from './team-data/origin/fixtures'
import { ORIGIN_DOMAINS, eraseOriginData } from './team-data/origin/run'
import { jobs } from './team-data/origin/store'

const rsa = generateKeyPairSync('rsa', { modulusLength: 2048 })
const jwk = { ...rsa.publicKey.export({ format: 'jwk' }), kid: 'grants', alg: 'RS256' }
const realFetch = globalThis.fetch
const realApple = { ...config.auth.apple }
const mode = config.mexericaAccountErasure
const sealKey = process.env.LINEAR_TOKEN_ENCRYPTION_KEY
let answer = 200
let revoked: URLSearchParams[] = []
let refresh: string | undefined

function idToken(sub: string) {
  const now = Math.floor(Date.now() / 1000)
  const part = (value: unknown) => Buffer.from(JSON.stringify(value)).toString('base64url')
  const body = `${part({ alg: 'RS256', kid: 'grants' })}.${part({
    iss: 'https://appleid.apple.com',
    aud: 'client',
    sub,
    email: `${sub}@x.test`,
    email_verified: true,
    exp: now + 300,
    iat: now,
    nonce: 'nonce',
  })}`

  return `${body}.${sign('RSA-SHA256', Buffer.from(body), rsa.privateKey).toString('base64url')}`
}

async function signIn(sub: string) {
  globalThis.fetch = (async (url: unknown, init?: RequestInit) => {
    const path = String(url)

    if (path === 'https://appleid.apple.com/auth/revoke') {
      revoked.push(init!.body as URLSearchParams)

      return new Response(null, { status: answer })
    }
    if (path.endsWith('/token'))
      return Response.json({
        id_token: idToken(sub),
        access_token: 'access',
        refresh_token: refresh,
      })
    if (path.endsWith('/keys')) return Response.json({ keys: [jwk] })
    throw new Error(`unexpected call to ${path}`)
  }) as typeof fetch

  const claims = await exchangeSocialCode('apple', 'the-authorization-code', 'nonce')

  return (await signInSocial('apple', claims)).user.id
}

const request = (id: string) =>
  col('account_deletion_requests').insertOne({
    _id: id as never,
    email: 'x',
    requestedAt: ago(31),
    dueAt: ago(1),
    status: 'requested',
    updatedAt: ago(31),
  })
const erase = (now = NOW) => eraseOriginData(now, ORIGIN_DOMAINS, () => [])
const state = async (id: string) => (await jobs().findOne({ identity: id }))?.state

describe.skipIf(!process.env.TEST_MONGODB_URI)('Sign in with Apple grants', () => {
  beforeAll(connectDb)
  afterAll(async () => {
    await reset()
    await closeDb()
  })
  beforeEach(async () => {
    await reset()
    await appleGrants().deleteMany({})
    await col('users').deleteMany({ email: /@x\.test$/ })
    const ec = generateKeyPairSync('ec', { namedCurve: 'P-256' })

    Object.assign(config.auth.apple, {
      clientId: 'client',
      teamId: 'team',
      keyId: 'key',
      privateKey: ec.privateKey.export({ type: 'pkcs8', format: 'pem' }),
    })
    process.env.LINEAR_TOKEN_ENCRYPTION_KEY = Buffer.alloc(32, 7).toString('base64')
    config.mexericaAccountErasure = { mode: 'erase' }
    answer = 200
    revoked = []
    refresh = 'the-refresh-token'
  })
  afterEach(() => {
    globalThis.fetch = realFetch
    Object.assign(config.auth.apple, realApple)
    if (sealKey === undefined) delete process.env.LINEAR_TOKEN_ENCRYPTION_KEY
    else process.env.LINEAR_TOKEN_ENCRYPTION_KEY = sealKey
    config.mexericaAccountErasure = mode
  })

  test('keeps the sealed refresh token, never the code, and only with the erasure on', async () => {
    const id = await signIn('ana')
    const row = await appleGrants().findOne({ _id: 'ana' })
    const raw = JSON.stringify(row)

    expect(row).toMatchObject({ userId: id })
    expect(row?.expiresAt).toBeUndefined()
    for (const secret of ['the-refresh-token', 'the-authorization-code', 'access"'])
      expect(raw).not.toContain(secret)
    expect(await appleEndsByHand(id)).toBe(false)

    config.mexericaAccountErasure = { mode: 'off' }
    const other = await signIn('bia')

    expect(await appleGrants().countDocuments({ _id: 'bia' })).toBe(0)
    expect(await appleEndsByHand(other)).toBe(true)
  })

  test('deleting the account ends the refresh token at Apple, and no one else’s', async () => {
    const ana = await signIn('ana')

    refresh = 'token of bia'
    await signIn('bia')
    await request(ana)
    await erase()
    expect(await state(ana)).toBe('done')
    expect(revoked.map((body) => [body.get('token'), body.get('token_type_hint')])).toEqual([
      ['the-refresh-token', 'refresh_token'],
    ])
    expect(await appleGrants().distinct('_id')).toEqual(['bia'])
  })

  test('waits while Apple refuses, keeps the token and ends it on a later run', async () => {
    const ana = await signIn('ana')

    answer = 503
    await request(ana)
    await erase()
    expect(await state(ana)).toBe('external')
    expect(await appleGrants().countDocuments({ _id: 'ana' })).toBe(1)
    answer = 200
    await erase(new Date(NOW.getTime() + 24 * 60 * 60 * 1000))
    expect(await state(ana)).toBe('done')
    expect(await appleGrants().countDocuments({})).toBe(0)
  })

  test('an account with no token is deleted all the same, and says it ends by hand', async () => {
    refresh = undefined
    const ana = await signIn('ana')

    expect(await appleEndsByHand(ana)).toBe(true)
    await request(ana)
    await erase()
    expect(await state(ana)).toBe('done')
    expect(revoked).toEqual([])
    expect(await col('users').countDocuments({ appleID: 'ana' })).toBe(0)
  })

  test('an account without Sign in with Apple is told nothing about it', async () => {
    const user = await seedUser('cleo@x.test')

    expect(await appleEndsByHand(user.toHexString())).toBe(false)
    await eraseAppleGrants(user.toHexString(), () => Promise.reject(new Error('not asked')))
  })
})

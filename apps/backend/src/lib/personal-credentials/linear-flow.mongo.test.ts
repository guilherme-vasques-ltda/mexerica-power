import { afterAll, beforeAll, beforeEach, describe, expect, test } from 'bun:test'

import { config } from '@/config'
import { closeDb, connectDb } from '@/lib/db'
import { personalCredentialPendingOAuth } from '@/models'

import { startPersonalCredentialOAuth } from './index'

const saved = { ...config.byos.linear }
const savedKey = process.env.LINEAR_TOKEN_ENCRYPTION_KEY
const userId = '64b5f1c2e4b0a1d2c3e4f5a6'

describe.skipIf(!process.env.TEST_MONGODB_URI)('Linear personal OAuth flow on MongoDB', () => {
  beforeAll(async () => {
    if (
      config.mongoUri !== process.env.TEST_MONGODB_URI ||
      !/^nuphos_test(?:_|$)/u.test(config.mongoDb)
    )
      throw new Error('Use an isolated nuphos_test database')
    await connectDb()
  })

  afterAll(async () => {
    Object.assign(config.byos.linear, saved)
    if (savedKey === undefined) delete process.env.LINEAR_TOKEN_ENCRYPTION_KEY
    else process.env.LINEAR_TOKEN_ENCRYPTION_KEY = savedKey
    await closeDb()
  })

  beforeEach(async () => {
    process.env.LINEAR_TOKEN_ENCRYPTION_KEY = 'c'.repeat(64)
    Object.assign(config.byos.linear, saved, {
      clientId: 'client-test',
      clientSecret: 'secret-test',
      setupRedirect: 'https://unit-test.invalid/linear-app/setup',
      encryptionKey: 'c'.repeat(64),
      encryptionKeyId: 'default',
    })
    await personalCredentialPendingOAuth().deleteMany({ userId })
  })

  test('the personal flow asks for PKCE S256 and consent and seals the verifier', async () => {
    const started = await startPersonalCredentialOAuth(userId, 'linear')
    const url = new URL(started.authorizeUrl)
    const pending = await personalCredentialPendingOAuth().findOne({ _id: started.state })
    const verifier = pending?.encryptedCodeVerifier

    expect(url.origin + url.pathname).toBe('https://linear.app/oauth/authorize')
    expect(url.searchParams.get('actor')).toBe('user')
    expect(url.searchParams.get('code_challenge')).toMatch(/^[A-Za-z0-9_-]{43,}$/u)
    expect(url.searchParams.get('code_challenge_method')).toBe('S256')
    expect(url.searchParams.get('prompt')).toBe('consent')
    expect(verifier).toMatchObject({ v: 1, alg: 'A256GCM' })
    expect(JSON.stringify(pending)).not.toContain('code_verifier')
    await personalCredentialPendingOAuth().deleteOne({ _id: started.state })
  })
})

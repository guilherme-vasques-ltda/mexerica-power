import { useDb } from '@/lib/test/doubles/db'
import { createHash } from 'node:crypto'

import { describe, expect, test } from 'bun:test'
import { Hono } from 'hono'

import { useIdentity } from '@/lib/test/doubles/identity'
import { useOauthStore } from '@/lib/test/doubles/oauth-store'

const VERIFIER = 'v'.repeat(50)
const CHALLENGE = createHash('sha256').update(VERIFIER).digest('base64url')
const record = (userId: string) => ({
  _id: 'x',
  clientId: 'client-1',
  userId,
  redirectUri: 'https://app.example/cb',
  codeChallenge: CHALLENGE,
  scope: 'mcp',
  resource: 'https://api.example/mcp',
  expiresAt: new Date(Date.now() + 60_000),
})

useDb({
  db: () =>
    ({
      collection: () => ({
        findOne: async () => null,
        findOneAndUpdate: async () => ({ grantId: 'current', connectedAt: new Date() }),
      }),
    }) as never,
})
useIdentity({
  getNuphosUserForCredential: async (id: string) =>
    ({ id, email: id === 'temp' ? 'ana@mailinator.com' : 'ana@gmail.com' }) as never,
})
useOauthStore({
  consumeAuthCode: async () => record(user) as never,
  consumeRefreshToken: async () => record(user) as never,
  issueRefreshToken: async () => 'refresh-2',
})

let user = 'temp'

const { registerOauthTokenRoute } = await import('@/routes/oauth/token')
const app = new Hono()

registerOauthTokenRoute(app)

const post = async (fields: Record<string, string>) => {
  const res = await app.request('/token', {
    method: 'POST',
    headers: { 'content-type': 'application/x-www-form-urlencoded' },
    body: new URLSearchParams(fields),
  })

  return { status: res.status, body: (await res.json()) as Record<string, unknown> }
}

const code = {
  grant_type: 'authorization_code',
  code: 'c',
  client_id: 'client-1',
  redirect_uri: 'https://app.example/cb',
  code_verifier: VERIFIER,
}
const refresh = { grant_type: 'refresh_token', client_id: 'client-1', refresh_token: 'r' }

describe('OAuth tokens for an account on a temporary address', () => {
  test.each([
    ['code exchange', code],
    ['refresh', refresh],
  ])('%s is refused', async (_name, fields) => {
    user = 'temp'
    expect(await post(fields)).toMatchObject({ status: 400, body: { error: 'invalid_grant' } })
  })

  test.each([
    ['code exchange', code],
    ['refresh', refresh],
  ])('%s still works for a personal address', async (_name, fields) => {
    user = '64b7f0c2a1b2c3d4e5f60001'
    expect(await post(fields)).toMatchObject({
      status: 200,
      body: { token_type: 'Bearer', refresh_token: 'refresh-2' },
    })
  })
})

describe('the OAuth sign-in page', () => {
  test('says why a temporary address gets no code, and still answers ok for any other', async () => {
    const { registerOauthAuthorizeRoutes } = await import('@/routes/oauth/authorize')
    const authorize = new Hono()

    registerOauthAuthorizeRoutes(authorize)
    const send = (email: string) =>
      authorize.request('/authorize/email', {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ email }),
      })
    const refused = await send('Ana@Mailinator.com')

    expect(refused.status).toBe(400)
    expect(await refused.json()).toEqual({ error: 'disposable_email_not_allowed' })
    expect((await send('ana@gmail.com')).status).toBe(200)
  })
})

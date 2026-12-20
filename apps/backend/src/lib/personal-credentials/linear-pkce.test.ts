import { afterAll, beforeAll, describe, expect, test } from 'bun:test'

import { config } from '@/config'
import { LINEAR_GRAPHQL_URL, LINEAR_TOKEN_URL } from '@/lib/byos/linear-http'

import { exchangeGrant } from './exchange'
import { seal } from './seal'

import type { PersonalCredentialPendingOAuth } from '@/models'

const saved = { ...config.byos.linear }
const savedKey = process.env.LINEAR_TOKEN_ENCRYPTION_KEY
const realFetch = globalThis.fetch

beforeAll(() => {
  Object.assign(config.byos.linear, {
    clientId: 'client-test',
    clientSecret: 'secret-test',
    setupRedirect: 'https://unit-test.invalid/linear-app/setup',
    encryptionKey: 'c'.repeat(64),
    encryptionKeyId: 'default',
  })
  process.env.LINEAR_TOKEN_ENCRYPTION_KEY = 'c'.repeat(64)
})

afterAll(() => {
  Object.assign(config.byos.linear, saved)
  if (savedKey === undefined) delete process.env.LINEAR_TOKEN_ENCRYPTION_KEY
  else process.env.LINEAR_TOKEN_ENCRYPTION_KEY = savedKey
  globalThis.fetch = realFetch
})

describe('Linear personal OAuth code exchange', () => {
  test('the token request carries the sealed PKCE verifier', async () => {
    const requests: { url: string; body: URLSearchParams | null }[] = []

    globalThis.fetch = (async (url: string | URL | Request, init?: RequestInit) => {
      const target = typeof url === 'string' ? url : url instanceof URL ? url.href : url.url
      const body =
        typeof init?.body === 'string' && init.body.startsWith('client_id=')
          ? new URLSearchParams(init.body)
          : null

      requests.push({ url: target, body })
      if (target === LINEAR_TOKEN_URL) {
        return new Response(
          JSON.stringify({
            access_token: 'lin_oauth_access_synthetic',
            token_type: 'Bearer',
            expires_in: 3600,
            refresh_token: 'lin_oauth_refresh_synthetic',
          }),
          { status: 200, headers: { 'content-type': 'application/json' } },
        )
      }
      if (target === LINEAR_GRAPHQL_URL) {
        return new Response(
          JSON.stringify({
            data: {
              viewer: { id: 'user-1', name: 'Ana Exemplo' },
              organization: { id: 'org-1', name: 'Org Exemplo', urlKey: 'exemplo' },
            },
          }),
          { status: 200, headers: { 'content-type': 'application/json' } },
        )
      }

      return new Response('{}', { status: 404, headers: { 'content-type': 'application/json' } })
    }) as unknown as typeof fetch
    const verifier = 'verifier-SINTETICO-1234567890'
    const pending: PersonalCredentialPendingOAuth = {
      _id: 'state-1',
      userId: 'user-1',
      provider: 'linear',
      encryptedCodeVerifier: seal('linear', verifier),
      expiresAt: new Date(Date.now() + 60_000),
    }
    const staged = await exchangeGrant('linear', pending, 'code-1', null)
    const tokenRequest = requests.find((request) => request.url === LINEAR_TOKEN_URL)

    expect(tokenRequest?.body?.get('code')).toBe('code-1')
    expect(tokenRequest?.body?.get('code_verifier')).toBe(verifier)
    expect(tokenRequest?.body?.get('grant_type')).toBe('authorization_code')
    expect(staged).toMatchObject({
      providerUserId: 'user-1',
      login: 'Ana Exemplo',
      workspaceId: 'org-1',
      workspaceName: 'Org Exemplo',
    })
    expect(JSON.stringify(staged)).not.toContain('lin_oauth_access_synthetic')
    expect(JSON.stringify(staged)).not.toContain(verifier)
  })
})

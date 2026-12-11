// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.

/**
 * The consent page's CSP governs the whole form submission: the POST to
 * /oauth/authorize AND the redirect that follows it back to the MCP client.
 * `form-action` must therefore allow the client's registered return origin —
 * and only that origin, taken from validation (which exact-matches the
 * requested redirect_uri against the registered URIs), never from the raw
 * request. These tests pin both halves: the validated cross-origin return
 * is allowed, and an unvalidated one is never reflected into the policy.
 */

import { createHash } from 'node:crypto'

import { describe, expect, test } from 'bun:test'
import { Hono } from 'hono'

import { useOauthStore } from '@/lib/test/doubles/oauth-store'

const RETURN_URI = 'https://client.example.test/callback'
const VERIFIER = 'v'.repeat(50)
const CHALLENGE = createHash('sha256').update(VERIFIER).digest('base64url')

useOauthStore({
  getClient: async (clientId: string) =>
    clientId === 'client-1'
      ? {
          _id: 'client-1',
          clientName: 'Client',
          redirectUris: [RETURN_URI],
          scope: 'mcp',
          createdAt: new Date(),
        }
      : null,
})

const { registerOauthAuthorizeRoutes } = await import('@/routes/oauth/authorize')

const app = new Hono()

registerOauthAuthorizeRoutes(app)

const authorizeQuery = (redirectUri: string) =>
  `/authorize?${new URLSearchParams({
    response_type: 'code',
    client_id: 'client-1',
    redirect_uri: redirectUri,
    state: 'state-1',
    scope: 'mcp',
    code_challenge: CHALLENGE,
    code_challenge_method: 'S256',
  })}`

const formActionOf = (res: Response) =>
  /form-action ([^;]+);/.exec(res.headers.get('content-security-policy') ?? '')?.[1]?.trim()

describe('consent page CSP form-action', () => {
  test('allows the validated cross-origin return (registered redirect_uri)', async () => {
    const res = await app.request(authorizeQuery(RETURN_URI))

    expect(res.status).toBe(200)
    expect(formActionOf(res)).toBe(`'self' https://client.example.test`)
  })

  test('does not reflect an unregistered redirect_uri into the policy', async () => {
    const res = await app.request(authorizeQuery('https://attacker.example.test/cb'))
    const policy = res.headers.get('content-security-policy') ?? ''

    expect(res.status).toBe(400)
    expect(formActionOf(res)).toBe(`'self'`)
    expect(policy).not.toContain('attacker.example.test')
  })

  test('POST completion carries the same policy on the redirect response', async () => {
    const res = await app.request('/authorize', {
      method: 'POST',
      headers: { 'content-type': 'application/x-www-form-urlencoded' },
      body: new URLSearchParams({
        response_type: 'code',
        client_id: 'client-1',
        redirect_uri: RETURN_URI,
        state: 'state-1',
        scope: 'mcp',
        code_challenge: CHALLENGE,
        code_challenge_method: 'S256',
        resource: '',
      }),
    })

    // No valid OTP here: the re-rendered page must still carry the policy
    // that lets the eventual successful POST redirect back to the client.
    expect(formActionOf(res)).toBe(`'self' https://client.example.test`)
  })
})

import { describe, expect, test } from 'bun:test'

import { buildAuthorizeUrl, exchangeCodeForTokens, parseTokenResponse } from './linear'

describe('buildAuthorizeUrl', () => {
  test('targets the Linear authorize endpoint with the required OAuth params', () => {
    const url = new URL(
      buildAuthorizeUrl({
        clientId: 'client-123',
        redirectUri: 'https://api.nuphos.ai/linear-app/setup',
        state: 'abc123',
        scope: 'read,write',
      }),
    )

    expect(url.origin + url.pathname).toBe('https://linear.app/oauth/authorize')
    expect(url.searchParams.get('client_id')).toBe('client-123')
    expect(url.searchParams.get('redirect_uri')).toBe('https://api.nuphos.ai/linear-app/setup')
    expect(url.searchParams.get('response_type')).toBe('code')
    expect(url.searchParams.get('state')).toBe('abc123')
    expect(url.searchParams.get('scope')).toBe('read,write')
    expect(url.searchParams.get('actor')).toBe('app')
    expect(url.searchParams.get('code_challenge')).toBeNull()
    expect(url.searchParams.get('prompt')).toBeNull()
  })

  test('a personal grant asks for PKCE S256 and prompt=consent', () => {
    const url = new URL(
      buildAuthorizeUrl({
        clientId: 'client-123',
        redirectUri: 'https://unit-test.invalid/personal-credentials/linear/callback',
        state: 'abc123',
        scope: 'read,write',
        actor: 'user',
        codeChallenge: 'challenge-value',
        prompt: 'consent',
      }),
    )

    expect(url.searchParams.get('actor')).toBe('user')
    expect(url.searchParams.get('code_challenge')).toBe('challenge-value')
    expect(url.searchParams.get('code_challenge_method')).toBe('S256')
    expect(url.searchParams.get('prompt')).toBe('consent')
  })
})

describe('exchangeCodeForTokens', () => {
  test('sends the PKCE code_verifier when given, and omits it otherwise', async () => {
    const realFetch = globalThis.fetch
    const bodies: URLSearchParams[] = []

    globalThis.fetch = (async (_url: string | URL | Request, init?: RequestInit) => {
      const body = typeof init?.body === 'string' ? init.body : ''

      bodies.push(new URLSearchParams(body))

      return new Response(
        JSON.stringify({ access_token: 'acc', token_type: 'Bearer', refresh_token: 'ref' }),
        { status: 200, headers: { 'content-type': 'application/json' } },
      )
    }) as unknown as typeof fetch
    try {
      await exchangeCodeForTokens(
        'client',
        'secret',
        'code-1',
        'https://unit-test.invalid/cb',
        'verifier-1',
      )
      await exchangeCodeForTokens('client', 'secret', 'code-2', 'https://unit-test.invalid/cb')
      expect(bodies[0]!.get('grant_type')).toBe('authorization_code')
      expect(bodies[0]!.get('code')).toBe('code-1')
      expect(bodies[0]!.get('code_verifier')).toBe('verifier-1')
      expect(bodies[1]!.get('code_verifier')).toBeNull()
    } finally {
      globalThis.fetch = realFetch
    }
  })
})

describe('parseTokenResponse', () => {
  test('keeps the refresh token and expiry from an authorization_code exchange', () => {
    const before = Date.now()
    const out = parseTokenResponse({
      access_token: 'acc-tok',
      token_type: 'Bearer',
      expires_in: 86399,
      refresh_token: 'ref-tok',
      scope: 'read,write',
    })

    expect(out.accessToken).toBe('acc-tok')
    expect(out.refreshToken).toBe('ref-tok')
    expect(out.scope).toBe('read,write')
    expect(out.expiresAt).not.toBeNull()
    const ms = out.expiresAt!.getTime()

    expect(ms).toBeGreaterThanOrEqual(before + 86399 * 1000)
    expect(ms).toBeLessThanOrEqual(Date.now() + 86399 * 1000)
  })

  test('takes the rotated refresh token over the stored one', () => {
    const out = parseTokenResponse(
      {
        access_token: 'new-acc',
        token_type: 'Bearer',
        expires_in: 86399,
        refresh_token: 'rotated',
      },
      'stored-refresh',
    )

    expect(out.refreshToken).toBe('rotated')
  })

  test('falls back to the stored refresh token when the response omits one', () => {
    const out = parseTokenResponse(
      { access_token: 'new-acc', token_type: 'Bearer', expires_in: 86399 },
      'stored-refresh',
    )

    expect(out.accessToken).toBe('new-acc')
    expect(out.refreshToken).toBe('stored-refresh')
  })

  test('joins an array-shaped scope', () => {
    const out = parseTokenResponse({
      access_token: 'a',
      token_type: 'Bearer',
      scope: ['read', 'write'],
    })

    expect(out.scope).toBe('read,write')
  })

  test('null refresh token and expiry when neither is present', () => {
    const out = parseTokenResponse({ access_token: 'a', token_type: 'Bearer' })

    expect(out.refreshToken).toBeNull()
    expect(out.expiresAt).toBeNull()
    expect(out.scope).toBe('')
  })
})

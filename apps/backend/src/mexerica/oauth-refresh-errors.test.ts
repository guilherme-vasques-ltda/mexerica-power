import { afterEach, describe, expect, spyOn, test } from 'bun:test'

import { exchangeGithubCode } from '@/lib/personal-credentials/github'

import {
  extractOAuthErrorCode,
  extractOAuthErrorDescription,
  extractWwwAuthenticateErrorCode,
  extractWwwAuthenticateErrorDescription,
  isRevokedRefreshError,
  isRevokedRefreshErrorObject,
  isRevokedRefreshFailure,
  isRevokedTokenDescription,
  isRevokedTokenResponse,
  isTransientRefreshStatus,
} from './oauth-refresh-errors'

describe('isTransientRefreshStatus', () => {
  test.each([undefined, 0, -1, Number.NaN, 301, 302, 408, 429, 500, 502, 503, 504])(
    'treats %p as transient',
    (status) => {
      expect(isTransientRefreshStatus(status)).toBe(true)
    },
  )

  test.each([200, 400, 401, 403, 404, 422])('does not treat %p as transient', (status) => {
    expect(isTransientRefreshStatus(status)).toBe(false)
  })
})

describe('isRevokedRefreshError', () => {
  test.each(['invalid_grant', 'invalid_token', 'INVALID_GRANT', 'Invalid_Token'])(
    'treats %p unconditionally as a revoked refresh token',
    (code) => {
      expect(isRevokedRefreshError(code)).toBe(true)
    },
  )

  test.each([
    'Value passed for the token was invalid.',
    'Token has been expired or revoked.',
    'The refresh token is expired',
    'Refresh token expired',
    'The refresh token is invalid',
    'Refresh token is invalid',
    'Refresh token has been revoked',
    'The refresh token has expired.',
    'Refresh token was revoked by user',
    'Grant is no longer valid',
  ])(
    'treats invalid_request with explicit token revocation description (%p) as revoked',
    (desc) => {
      expect(isRevokedRefreshError('invalid_request', desc)).toBe(true)
      expect(isRevokedRefreshError(' INVALID_REQUEST ', desc)).toBe(true)
    },
  )

  test.each([
    undefined,
    '',
    'Missing required parameter: grant_type',
    'Invalid client_id for token request',
    'Unsupported redirect_uri in request',
    'Token has insufficient_scope for this resource',
    'Malformed JSON body',
    'Invalid token request format.',
    'The refresh token is not expired, but the request format is malformed.',
    'The refresh token is not revoked.',
    'The token is not invalid.',
    'This is not an expired refresh token.',
    'No expired refresh token was found.',
    'Never expired refresh token.',
    'Neither refresh token nor client secret was provided.',
    'Invalid token request',
  ])('does not treat ambiguous invalid_request (%p) as a revoked token', (desc) => {
    expect(isRevokedRefreshError('invalid_request', desc)).toBe(false)
  })

  test('enforces the 512-character boundary before trimming consistently across JSON and header paths', () => {
    const phrase = 'Token has been expired or revoked'
    const padCount = 512 - phrase.length

    for (const padChar of [' ', '\u2003']) {
      const exact512 = `${padChar.repeat(padCount)}${phrase}`
      const over513 = `${padChar.repeat(padCount + 1)}${phrase}`

      expect(exact512).toHaveLength(512)
      expect(over513).toHaveLength(513)

      expect(isRevokedTokenDescription(exact512)).toBe(true)
      expect(isRevokedRefreshError('invalid_request', exact512)).toBe(true)
      expect(
        extractOAuthErrorDescription({ error: 'invalid_request', error_description: exact512 }),
      ).toBe(phrase)
      expect(
        isRevokedTokenResponse(400, { error: 'invalid_request', error_description: exact512 }),
      ).toBe(true)
      expect(
        extractWwwAuthenticateErrorDescription(
          `Bearer error="invalid_request", error_description="${exact512}"`,
        ),
      ).toBe(phrase)

      expect(isRevokedTokenDescription(over513)).toBe(false)
      expect(isRevokedRefreshError('invalid_request', over513)).toBe(false)
      expect(
        extractOAuthErrorDescription({ error: 'invalid_request', error_description: over513 }),
      ).toBeUndefined()
      expect(
        isRevokedTokenResponse(400, { error: 'invalid_request', error_description: over513 }),
      ).toBe(false)
      expect(
        extractWwwAuthenticateErrorDescription(
          `Bearer error="invalid_request", error_description="${over513}"`,
        ),
      ).toBeUndefined()
    }

    const jsonUnicodeEscaped512 = `{"error":"invalid_request","error_description":"${'\\u2003'.repeat(padCount)}${phrase}"}`
    const jsonUnicodeEscaped513 = `{"error":"invalid_request","error_description":"${'\\u2003'.repeat(padCount + 1)}${phrase}"}`

    expect(isRevokedTokenResponse(400, jsonUnicodeEscaped512)).toBe(true)
    expect(isRevokedTokenResponse(400, jsonUnicodeEscaped513)).toBe(false)
  })

  test('treats descriptions longer than 512 characters as inconclusive without truncating', () => {
    const paddedCaveat = `Token has been expired or revoked${' '.repeat(500)}— actually no, request format invalid`
    const paddedRefresh = `The refresh token has expired.${' '.repeat(500)}caveat`

    for (const longDesc of [paddedCaveat, paddedRefresh]) {
      expect(longDesc.length).toBeGreaterThan(512)
      expect(isRevokedTokenDescription(longDesc)).toBe(false)
      expect(isRevokedRefreshError('invalid_request', longDesc)).toBe(false)
      expect(
        extractOAuthErrorDescription({ error: 'invalid_request', error_description: longDesc }),
      ).toBeUndefined()
      expect(
        isRevokedTokenResponse(400, { error: 'invalid_request', error_description: longDesc }),
      ).toBe(false)
      expect(
        extractWwwAuthenticateErrorDescription(
          `Bearer error="invalid_request", error_description="${longDesc}"`,
        ),
      ).toBeUndefined()
    }
  })

  test.each([
    'invalid_client',
    'unauthorized_client',
    'unsupported_grant_type',
    'invalid_scope',
    'insufficient_scope',
    'bad_refresh_token',
    'server_error',
    'temporarily_unavailable',
    '',
    '   ',
    null,
    undefined,
    400,
    { error: 'invalid_grant' },
    'invalid_grant https://evil.test',
  ])('does not treat %p as a revoked refresh token', (code) => {
    expect(isRevokedRefreshError(code)).toBe(false)
  })
})

describe('extractOAuthErrorCode & extractOAuthErrorDescription', () => {
  test('extracts normalized error or code from JSON strings and objects', () => {
    expect(extractOAuthErrorCode('{"error":"invalid_request"}')).toBe('invalid_request')
    expect(extractOAuthErrorCode('{"code":"INVALID_TOKEN"}')).toBe('invalid_token')
    expect(extractOAuthErrorCode({ error: 'invalid_client' })).toBe('invalid_client')
    expect(extractOAuthErrorCode({ code: 'invalid_grant' })).toBe('invalid_grant')
    expect(
      extractOAuthErrorDescription({
        error: 'invalid_request',
        error_description: 'The refresh token has expired.',
      }),
    ).toBe('The refresh token has expired.')
    expect(extractOAuthErrorDescription('{"detail":"Token revoked"}')).toBe('Token revoked')
  })

  test('ignores non-JSON payloads, arrays, and unsafe values', () => {
    expect(extractOAuthErrorCode('invalid_grant')).toBeUndefined()
    expect(extractOAuthErrorCode('<html>400</html>')).toBeUndefined()
    expect(extractOAuthErrorCode(['invalid_grant'])).toBeUndefined()
    expect(
      extractOAuthErrorCode({ error: 'https://auth.example.com/authorize?token=secret' }),
    ).toBeUndefined()
    expect(extractOAuthErrorCode({ error: 'a'.repeat(100) })).toBeUndefined()
    expect(extractOAuthErrorDescription('not json')).toBeUndefined()
  })
})

describe('extractWwwAuthenticateErrorCode & Description', () => {
  test('reads quoted and unquoted OAuth error parameters', () => {
    const header = 'Bearer realm="mcp", error="invalid_token", error_description="token expired"'

    expect(extractWwwAuthenticateErrorCode(header)).toBe('invalid_token')
    expect(extractWwwAuthenticateErrorDescription(header)).toBe('token expired')
    expect(extractWwwAuthenticateErrorCode('Bearer error=insufficient_scope')).toBe(
      'insufficient_scope',
    )
    expect(extractWwwAuthenticateErrorCode('Bearer realm="mcp"')).toBeUndefined()
    expect(extractWwwAuthenticateErrorCode(null)).toBeUndefined()
  })
})

describe('isRevokedRefreshFailure', () => {
  test('evaluates transient HTTP/network status BEFORE OAuth error codes', () => {
    expect(isRevokedRefreshFailure({ status: 503, errorCode: 'invalid_grant' })).toBe(false)
    expect(isRevokedRefreshFailure({ status: 500, errorCode: 'invalid_grant' })).toBe(false)
    expect(isRevokedRefreshFailure({ status: 429, errorCode: 'invalid_token' })).toBe(false)
    expect(isRevokedRefreshFailure({ status: 408, errorCode: 'invalid_grant' })).toBe(false)
    expect(isRevokedRefreshFailure({ status: 0, errorCode: 'invalid_grant' })).toBe(false)
    expect(isRevokedRefreshFailure({ status: undefined, errorCode: 'invalid_grant' })).toBe(false)
    expect(isRevokedRefreshFailure({ status: 302, errorCode: 'invalid_grant' })).toBe(false)
  })

  test('requires explicit grant rejection evidence (never bare 400/401 or ambiguous invalid_request)', () => {
    expect(isRevokedRefreshFailure({ status: 400, errorCode: 'invalid_grant' })).toBe(true)
    expect(isRevokedRefreshFailure({ status: 401, errorCode: 'invalid_token' })).toBe(true)
    expect(
      isRevokedRefreshFailure({
        status: 400,
        errorCode: 'invalid_request',
        errorDescription: 'Value passed for the token was invalid.',
      }),
    ).toBe(true)

    expect(isRevokedRefreshFailure({ status: 400, errorCode: undefined })).toBe(false)
    expect(isRevokedRefreshFailure({ status: 401, errorCode: undefined })).toBe(false)
    expect(isRevokedRefreshFailure({ status: 403, errorCode: 'invalid_grant' })).toBe(false)
    expect(isRevokedRefreshFailure({ status: 400, errorCode: 'invalid_request' })).toBe(false)
    expect(
      isRevokedRefreshFailure({
        status: 400,
        errorCode: 'invalid_request',
        errorDescription: 'Missing required parameter: grant_type',
      }),
    ).toBe(false)
    expect(isRevokedRefreshFailure({ status: 400, errorCode: 'invalid_client' })).toBe(false)
    expect(isRevokedRefreshFailure({ status: 401, errorCode: 'invalid_client' })).toBe(false)
    expect(isRevokedRefreshFailure({ status: 400, errorCode: 'unauthorized_client' })).toBe(false)
  })

  test('restricts HTTP 200 OAuth errors and provider-specific codes (e.g. GitHub bad_refresh_token) to opt-in contexts', () => {
    const githubCodes = new Set(['bad_refresh_token'])

    expect(isRevokedRefreshFailure({ status: 200, errorCode: 'invalid_grant' })).toBe(false)
    expect(isRevokedRefreshFailure({ status: 400, errorCode: 'bad_refresh_token' })).toBe(false)
    expect(
      isRevokedRefreshFailure({
        status: 200,
        errorCode: 'bad_refresh_token',
        extraRevokedCodes: githubCodes,
        allowHttp200Error: true,
      }),
    ).toBe(true)
    expect(
      isRevokedRefreshFailure({
        status: 200,
        errorCode: undefined,
        extraRevokedCodes: githubCodes,
        allowHttp200Error: true,
      }),
    ).toBe(false)
    expect(
      isRevokedRefreshFailure({
        status: 503,
        errorCode: 'bad_refresh_token',
        extraRevokedCodes: githubCodes,
        allowHttp200Error: true,
      }),
    ).toBe(false)
  })
})

describe('github tokenRequest HTTP 200 error classification', () => {
  afterEach(() => {
    ;(globalThis.fetch as unknown as { mockRestore?: () => void }).mockRestore?.()
  })

  const githubOpts = {
    extraRevokedCodes: new Set(['bad_refresh_token']),
    allowHttp200Error: true,
    fallbackMessageCode: 'bad_refresh_token',
  }

  test.each([
    { label: 'empty object {}', body: {} },
    { label: 'JSON null', body: null },
    { label: 'JSON array []', body: [] },
  ])(
    'HTTP 200 with $label (no access_token, no error) is classified as 502 (non-revocation)',
    async ({ body }) => {
      spyOn(globalThis, 'fetch').mockResolvedValue(Response.json(body))

      const error = await exchangeGithubCode({
        clientId: 'Iv1.client',
        clientSecret: 'secret',
        code: 'code-1',
        redirectUri: 'https://api.example.com/callback',
        codeVerifier: 'verifier',
      }).catch((err: unknown) => err)

      expect(error).toMatchObject({ status: 502, code: undefined })
      expect(isRevokedRefreshErrorObject(error, githubOpts)).toBe(false)
    },
  )

  test('HTTP 200 with explicit bad_refresh_token is classified as revocation only for GitHub', async () => {
    spyOn(globalThis, 'fetch').mockResolvedValue(
      Response.json({
        error: 'bad_refresh_token',
        error_description: 'The refresh token is invalid',
      }),
    )

    const error = await exchangeGithubCode({
      clientId: 'Iv1.client',
      clientSecret: 'secret',
      code: 'code-1',
      redirectUri: 'https://api.example.com/callback',
      codeVerifier: 'verifier',
    }).catch((err: unknown) => err)

    expect(error).toMatchObject({ status: 200, code: 'bad_refresh_token' })
    expect(isRevokedRefreshErrorObject(error, githubOpts)).toBe(true)
    expect(isRevokedRefreshErrorObject(error)).toBe(false)
  })
})

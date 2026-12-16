import { describe, expect, test } from 'bun:test'

import {
  extractOAuthErrorCode,
  extractWwwAuthenticateErrorCode,
  isRevokedRefreshError,
  isRevokedRefreshFailure,
} from './oauth-refresh-errors'

describe('isRevokedRefreshError', () => {
  test.each([
    'invalid_grant',
    'invalid_request',
    'invalid_token',
    'INVALID_GRANT',
    ' invalid_request ',
    'Invalid_Token',
  ])('treats %p as a revoked refresh token', (code) => {
    expect(isRevokedRefreshError(code)).toBe(true)
  })

  test.each([
    'invalid_client',
    'unauthorized_client',
    'unsupported_grant_type',
    'invalid_scope',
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

describe('extractOAuthErrorCode', () => {
  test('extracts normalized error or code from JSON strings and objects', () => {
    expect(extractOAuthErrorCode('{"error":"invalid_request"}')).toBe('invalid_request')
    expect(extractOAuthErrorCode('{"code":"INVALID_TOKEN"}')).toBe('invalid_token')
    expect(extractOAuthErrorCode({ error: 'invalid_client' })).toBe('invalid_client')
    expect(extractOAuthErrorCode({ code: 'invalid_grant' })).toBe('invalid_grant')
  })

  test('ignores non-JSON payloads, arrays, and unsafe values', () => {
    expect(extractOAuthErrorCode('invalid_grant')).toBeUndefined()
    expect(extractOAuthErrorCode('<html>400</html>')).toBeUndefined()
    expect(extractOAuthErrorCode(['invalid_grant'])).toBeUndefined()
    expect(
      extractOAuthErrorCode({ error: 'https://auth.example.com/authorize?token=secret' }),
    ).toBeUndefined()
    expect(extractOAuthErrorCode({ error: 'a'.repeat(100) })).toBeUndefined()
  })
})

describe('extractWwwAuthenticateErrorCode', () => {
  test('reads quoted and unquoted OAuth error parameters', () => {
    expect(
      extractWwwAuthenticateErrorCode(
        'Bearer realm="mcp", error="invalid_token", error_description="expired"',
      ),
    ).toBe('invalid_token')
    expect(extractWwwAuthenticateErrorCode('Bearer error=invalid_request')).toBe('invalid_request')
    expect(extractWwwAuthenticateErrorCode('Bearer realm="mcp"')).toBeUndefined()
    expect(extractWwwAuthenticateErrorCode(null)).toBeUndefined()
  })
})

describe('isRevokedRefreshFailure', () => {
  test('distinguishes user token revocation from setup and transient errors', () => {
    expect(isRevokedRefreshFailure(400, 'invalid_grant')).toBe(true)
    expect(isRevokedRefreshFailure(400, 'invalid_request')).toBe(true)
    expect(isRevokedRefreshFailure(401, 'invalid_token')).toBe(true)
    expect(isRevokedRefreshFailure(200, 'invalid_grant')).toBe(true)

    expect(isRevokedRefreshFailure(400, 'invalid_client')).toBe(false)
    expect(isRevokedRefreshFailure(401, 'invalid_client')).toBe(false)
    expect(isRevokedRefreshFailure(400, 'unauthorized_client')).toBe(false)
    expect(isRevokedRefreshFailure(400, 'unsupported_grant_type')).toBe(false)

    expect(isRevokedRefreshFailure(500, 'server_error')).toBe(false)
    expect(isRevokedRefreshFailure(503, undefined)).toBe(false)
    expect(isRevokedRefreshFailure(429, undefined)).toBe(false)
    expect(isRevokedRefreshFailure(0, undefined)).toBe(false)

    expect(isRevokedRefreshFailure(400, undefined)).toBe(true)
    expect(isRevokedRefreshFailure(401, undefined)).toBe(true)

    expect(isRevokedRefreshFailure(400, 'bad_refresh_token', new Set(['bad_refresh_token']))).toBe(
      true,
    )
  })
})

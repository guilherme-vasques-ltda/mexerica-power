import { expect, test } from 'bun:test'

import { composioTokenRevoked } from './composio-connector'

test('only a tool error carrying HTTP 401 means the token was revoked', () => {
  expect(composioTokenRevoked('{"status":401,"err":"Invalid token"}')).toBe(true)

  for (const error of ['{"status":404,"err":"Not found"}', 'Invalid token', 'null', undefined])
    expect(composioTokenRevoked(error)).toBe(false)
})

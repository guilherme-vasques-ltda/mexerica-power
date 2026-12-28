import { afterEach, describe, expect, test } from 'bun:test'
import { Hono } from 'hono'

import { errorHandler } from '@/lib/errors'
import { assertLegacyGoogleSignIn } from '@/mexerica/legacy-google-sign-in'

const LEGACY_GOOGLE_SIGN_IN_FLAG = 'MEXERICA_LEGACY_GOOGLE_SIGN_IN'

const app = new Hono()

app.onError(errorHandler)
app.post('/auth/google/sign-in', (c) => {
  assertLegacyGoogleSignIn()

  return c.json({ ok: true })
})

const call = () => app.request('/auth/google/sign-in', { method: 'POST' })
const saved = process.env[LEGACY_GOOGLE_SIGN_IN_FLAG]

afterEach(() => {
  if (saved === undefined) delete process.env[LEGACY_GOOGLE_SIGN_IN_FLAG]
  else process.env[LEGACY_GOOGLE_SIGN_IN_FLAG] = saved
})

describe('the Google code-exchange route', () => {
  test('is off by default and answers as unavailable', async () => {
    delete process.env[LEGACY_GOOGLE_SIGN_IN_FLAG]
    const res = await call()

    expect(res.status).toBe(503)
    expect(((await res.json()) as { error: { code?: string } }).error.code).toBe(
      'feature_unavailable',
    )
  })

  test('stays off for any value but "true"', async () => {
    process.env[LEGACY_GOOGLE_SIGN_IN_FLAG] = '1'
    expect((await call()).status).toBe(503)
  })

  test('opens only when the flag is "true"', async () => {
    process.env[LEGACY_GOOGLE_SIGN_IN_FLAG] = 'true'
    expect((await call()).status).toBe(200)
  })
})

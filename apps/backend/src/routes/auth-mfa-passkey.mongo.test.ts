// How recent the check must be to add a passkey. Runs when TEST_MONGODB_URI is set.
import { randomBytes } from 'node:crypto'

import { afterAll, beforeAll, describe, expect, test } from 'bun:test'
import { Hono } from 'hono'

import { errorHandler } from '@/lib/errors'

// Seals the authenticator secret, as in mfa.test.ts.
process.env.LINODE_BYOK_ENCRYPTION_KEY ??= 'a'.repeat(64)

const { closeDb, connectDb } = await import('@/lib/db')
const { signInWithVerifiedEmail } = await import('@/lib/identity')
const mfa = await import('@/lib/identity/mfa')
const { base32Decode, totpCode } = await import('@/lib/identity/mfa-codes')
const { createUserSession, userSessions } = await import('@/lib/identity/sessions')
const { users } = await import('@/lib/identity/shared')
const { authMfa } = await import('@/routes/auth-mfa')

const EMAIL = `passkey-${randomBytes(4).toString('hex')}@example.com`
const app = new Hono().onError(errorHandler).route('/auth/mfa', authMfa)

describe.skipIf(!process.env.TEST_MONGODB_URI)('adding a passkey', () => {
  let userId = ''
  let session = ''

  const add = async (path: string, minutesAgo: number) => {
    await userSessions().updateMany(
      { userId },
      { $set: { verifiedAt: new Date(Date.now() - minutesAgo * 60_000) } },
    )
    const response = await app.request(`/auth/mfa${path}`, {
      method: 'POST',
      headers: { authorization: `Bearer ${session}`, 'content-type': 'application/json' },
      body: JSON.stringify({ response: {}, name: 'key' }),
    })
    const { error } = (await response.json()) as { error?: { code: string } }

    return error?.code
  }

  beforeAll(async () => {
    await connectDb()
    userId = (await signInWithVerifiedEmail(EMAIL)).id
    session = await createUserSession(userId)
    const { secret } = await mfa.startTotpSetup(userId)

    await mfa.confirmTotpSetup(
      userId,
      totpCode(base32Decode(secret), Math.floor(Date.now() / 30_000)),
    )
  })

  afterAll(async () => {
    await userSessions().deleteMany({ userId })
    await users().deleteMany({ email: EMAIL })
    await closeDb()
  })

  test('takes a check from the last 10 minutes, to start and to finish', async () => {
    for (const path of ['/passkeys/options', '/passkeys']) {
      expect(await add(path, 11)).toBe('reauth_required')
      expect(await add(path, 9)).not.toBe('reauth_required')
    }
  })
})

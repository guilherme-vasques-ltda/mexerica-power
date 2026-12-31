// The time a password change ends older sign-ins. Runs when TEST_MONGODB_URI is set.
import { randomBytes } from 'node:crypto'

import { afterAll, beforeAll, describe, expect, test } from 'bun:test'
import { MongoServerError } from 'mongodb'

import { useEmailOtp } from '@/lib/test/doubles/email-otp'

useEmailOtp({ consumeEmailOtp: async () => {} })

const { closeDb, connectDb } = await import('@/lib/db')
const { signInWithVerifiedEmail } = await import('@/lib/identity')
const { resetFromSupport } = await import('@/lib/identity/password')
const { users } = await import('@/lib/identity/shared')

const email = `recovery-${randomBytes(4).toString('hex')}@example.com`

describe.skipIf(!process.env.TEST_MONGODB_URI)('a password reset with a support code', () => {
  beforeAll(async () => {
    await connectDb()
    await signInWithVerifiedEmail(email)
    await users().updateOne({ email }, { $set: { passwordHash: 'earlier' } })
  })

  afterAll(async () => {
    await users().deleteMany({ email })
    await closeDb()
  })

  test('is dated when it stands, not when a first attempt began', async () => {
    let attempts = 0
    let stands = 0

    await resetFromSupport(
      { email, password: randomBytes(20).toString('hex'), code: '123456' },
      async () => false,
      async () => {
        attempts++
        if (attempts === 1) {
          await Bun.sleep(2_100)
          throw new MongoServerError({
            message: 'try again',
            errorLabels: ['TransientTransactionError'],
          })
        }
        stands = Math.floor((Date.now() - 500) / 1000)
      },
    )
    expect(attempts).toBe(2)
    expect((await users().findOne({ email }))?.sessionsInvalidBefore).toBeGreaterThanOrEqual(stands)
  })
})

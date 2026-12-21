// Removing a team's computer account asks for the same recent check as connecting or changing it.
import { beforeEach, expect, spyOn, test } from 'bun:test'
import { Hono } from 'hono'

import { errorHandler } from '@/lib/errors'
import { useDb } from '@/lib/test/doubles/db'
import { useIdentity } from '@/lib/test/doubles/identity'
import { requireAuth } from '@/middleware/auth/core'

const user = { id: '507f1f77bcf86cd799439011', email: 'person@example.test', name: 'Fixture' }
const sessionId = '64b7f0c2a1b2c3d4e5f60001'
const account = `/teams/${user.id}/box-accounts/box-1`
const now = new Date('2026-12-20T12:00:00Z').getTime()
const windowMs = 10 * 60 * 1000
let mfa: boolean
let verified: Date | undefined
let signedIn: Date

useIdentity({
  authenticateToken: () => ({ user, cacheHit: false, provider: 'nuphos', sessionId }),
  getNuphosUserForCredential: () => user,
})

useDb({
  db: () => ({
    collection: (name: string) => ({
      findOne: () => {
        if (name === 'users') return { mfa }
        if (name === 'user_sessions') return { createdAt: signedIn, verifiedAt: verified }

        throw new Error('Unexpected synthetic collection')
      },
    }),
  }),
})

const app = new Hono().onError(errorHandler).use('*', requireAuth)

app.delete(account, (c) => c.json({ removed: true }))

const remove = () =>
  app.request(account, { method: 'DELETE', headers: { Authorization: 'Bearer session' } })

beforeEach(() => {
  mfa = true
  verified = undefined
  signedIn = new Date(now - windowMs)
})

test('removing an account without a recent check is refused; after one it goes ahead', async () => {
  using clock = spyOn(Date, 'now')

  clock.mockReturnValue(now)
  const stale = await remove()

  expect(stale.status).toBe(403)
  expect(await stale.json()).toMatchObject({
    error: { code: 'reauth_required', details: { method: 'mfa' } },
  })

  verified = new Date(now - 1000)
  expect(await (await remove()).json()).toEqual({ removed: true })
})

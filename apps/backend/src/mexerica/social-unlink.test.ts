import { beforeEach, describe, expect, test } from 'bun:test'
import { Hono } from 'hono'
import { ObjectId } from 'mongodb'

import { config } from '@/config'
import { errorHandler } from '@/lib/errors'
import { useDb } from '@/lib/test/doubles/db'
import { useIdentity } from '@/lib/test/doubles/identity'
import { FakeCollection } from '@/lib/test/fake-mfa-collection'

import type * as identityActual from '@/lib/identity'

// Run with: cd apps/backend && bun test src/mexerica/social-unlink.test.ts

class Collection extends FakeCollection {
  async createIndex() {
    return 'index'
  }
  async deleteOne(filter: Record<string, unknown>) {
    const before = this.docs.length

    this.docs = this.docs.filter((doc) => !Object.entries(filter).every(([k, v]) => doc[k] === v))

    return { deletedCount: before - this.docs.length }
  }
}

const collections = new Map<string, Collection>()
const collection = (name: string) => {
  if (!collections.has(name)) collections.set(name, new Collection())

  return collections.get(name)!
}

useDb({ db: () => ({ collection }) })

const ANA = '507f1f77bcf86cd799439011'
const BIA = '507f1f77bcf86cd799439022'
const SESSIONS: Record<string, { userId: string; sessionId: string }> = {
  'ana-token': { userId: ANA, sessionId: '64b7f0c2a1b2c3d4e5f60718' },
  'bia-token': { userId: BIA, sessionId: '64b7f0c2a1b2c3d4e5f60729' },
}
const person = (id: string) => ({
  id,
  email: `${id}@example.com`,
  name: 'Person',
  username: id,
  avatarURL: '',
  language: 'en-US',
  createdAt: '2026-01-01T00:00:00.000Z',
})

useIdentity({
  authenticateToken: (async (token: string) => {
    const session = SESSIONS[token]

    return session
      ? {
          user: person(session.userId),
          cacheHit: false,
          provider: 'nuphos' as const,
          sessionId: session.sessionId,
        }
      : null
  }) as unknown as typeof identityActual.authenticateToken,
  getNuphosUserById: async (id: string) => person(id),
  getNuphosUserForCredential: async (id: string) => person(id),
})

const { socialAuth } = await import('@/routes/auth-social')
const app = new Hono().onError(errorHandler).route('/auth/social', socialAuth)

const remove = (provider: string, token = 'ana-token') =>
  app.request(`/auth/social/account-links/${provider}`, {
    method: 'DELETE',
    headers: { authorization: `Bearer ${token}` },
  })
const errorOf = async (res: Response) => ((await res.json()) as { error: unknown }).error
const user = (id: string) => collection('users').docs.find((doc) => String(doc._id) === id)!

function signedIn(token: string, minutesAgo: number) {
  const { sessionId, userId } = SESSIONS[token]!

  collection('user_sessions').docs.push({
    _id: new ObjectId(sessionId),
    userId,
    createdAt: new Date(Date.now() - minutesAgo * 60_000),
  })
}

const originalApple = { ...config.auth.apple }
const originalOidc = { ...config.auth.oidc }

beforeEach(() => {
  collections.clear()
  // The email code counts as a way in whenever this server can send it.
  config.email.devLogOtp = true
  Object.assign(config.auth.apple, originalApple)
  Object.assign(config.auth.oidc, originalOidc)
  config.auth.google.clientId = undefined
  config.auth.apple.clientId = undefined
  config.auth.oidc.issuer = undefined
  collection('users').docs.push(
    {
      _id: new ObjectId(ANA),
      email: `${ANA}@example.com`,
      appleID: 'ana-apple',
      oidcID: 'ana-oidc',
    },
    { _id: new ObjectId(BIA), email: `${BIA}@example.com`, appleID: 'bia-apple' },
  )
})

describe('removing Apple or OIDC from the account', () => {
  test('a recent sign-in removes Apple, keeps the account and records it', async () => {
    signedIn('ana-token', 2)
    const res = await remove('apple')

    expect(res.status).toBe(200)
    expect(await res.json()).toEqual({ linked: false })
    expect(user(ANA).appleID).toBeUndefined()
    expect(user(ANA).oidcID).toBe('ana-oidc')
    expect(collection('mexerica_google_links').docs[0]).toMatchObject({
      kind: 'event',
      provider: 'apple',
      action: 'unlinked',
      userId: ANA,
    })
    expect(JSON.stringify(collection('mexerica_google_links').docs)).not.toContain('ana-apple')
  })

  test('OIDC is removed the same way, and a second removal says it is not connected', async () => {
    signedIn('ana-token', 2)
    expect((await remove('oidc')).status).toBe(200)
    expect(user(ANA).oidcID).toBeUndefined()
    const again = await remove('oidc')

    expect(again.status).toBe(404)
    expect(await errorOf(again)).toMatchObject({ code: 'social_not_linked' })
  })

  test('an old sign-in must sign in again, and nothing changes', async () => {
    signedIn('ana-token', 30)
    for (const provider of ['apple', 'oidc']) {
      const res = await remove(provider)

      expect(res.status).toBe(403)
      expect(await errorOf(res)).toMatchObject({ code: 'reauth_required' })
    }
    expect(user(ANA)).toMatchObject({ appleID: 'ana-apple', oidcID: 'ana-oidc' })
  })

  test('without a sign-in, or with an unknown provider, nothing changes', async () => {
    signedIn('ana-token', 2)
    expect((await remove('apple', 'nobody')).status).toBe(401)
    expect((await remove('github')).status).toBe(404)
    expect(user(ANA).appleID).toBe('ana-apple')
  })

  test("one person's session only ever changes their own account", async () => {
    signedIn('bia-token', 2)
    expect((await remove('apple', 'bia-token')).status).toBe(200)
    expect(user(BIA).appleID).toBeUndefined()
    expect(user(ANA)).toMatchObject({ appleID: 'ana-apple', oidcID: 'ana-oidc' })
    const none = await remove('oidc', 'bia-token')

    expect(none.status).toBe(404)
    expect(user(ANA).oidcID).toBe('ana-oidc')
  })

  test('the email code counts as a way to sign in, so the only provider can go', async () => {
    signedIn('bia-token', 2)
    expect((await remove('apple', 'bia-token')).status).toBe(200)
    expect(user(BIA).appleID).toBeUndefined()
  })

  test('without the email code, the last way to sign in stays', async () => {
    config.email.devLogOtp = false
    signedIn('bia-token', 2)
    const res = await remove('apple', 'bia-token')

    expect(res.status).toBe(409)
    expect(await errorOf(res)).toMatchObject({ code: 'last_sign_in_method' })
    expect(user(BIA).appleID).toBe('bia-apple')
  })

  test('without the email code, another working provider or a password lets it go', async () => {
    config.email.devLogOtp = false
    Object.assign(config.auth.oidc, {
      issuer: 'https://id.example.com',
      clientId: 'c',
      clientSecret: 's',
    })
    signedIn('ana-token', 2)
    expect((await remove('apple')).status).toBe(200)
    const last = await remove('oidc')

    expect(last.status).toBe(409)
    expect(user(ANA).oidcID).toBe('ana-oidc')

    user(ANA).passwordHash = 'hash'
    expect((await remove('oidc')).status).toBe(200)
  })

  test('an Apple private relay address does not count as the email code', async () => {
    user(BIA).email = 'abc123@privaterelay.appleid.com'
    signedIn('bia-token', 2)
    const res = await remove('apple', 'bia-token')

    expect(res.status).toBe(409)
    expect(await errorOf(res)).toMatchObject({ code: 'last_sign_in_method' })
    expect(user(BIA).appleID).toBe('bia-apple')
    expect(collection('mexerica_google_links').docs).toHaveLength(0)
  })

  test('the removal is recorded before the account changes, and undone when it cannot', async () => {
    signedIn('ana-token', 2)
    const users = collection('users')
    const update = users.updateOne.bind(users)

    users.updateOne = async () => {
      expect(collection('mexerica_google_links').docs).toHaveLength(1)
      users.updateOne = update

      return { matchedCount: 0, modifiedCount: 0 }
    }
    const res = await remove('apple')

    expect(res.status).toBe(409)
    expect(await errorOf(res)).toMatchObject({ code: 'sign_in_methods_changed' })
    expect(collection('mexerica_google_links').docs).toHaveLength(0)
    expect(user(ANA).appleID).toBe('ana-apple')
  })

  test('an OIDC id kept after OIDC was turned off does not count as a way in', async () => {
    config.email.devLogOtp = false
    config.auth.oidc.issuer = undefined
    signedIn('ana-token', 2)
    expect((await remove('apple')).status).toBe(409)
    expect(user(ANA).appleID).toBe('ana-apple')
  })
})

test('the list tells newer apps that removal exists', async () => {
  signedIn('ana-token', 2)
  config.email.devLogOtp = false
  const res = await app.request('/auth/social/account-links', {
    headers: { authorization: 'Bearer ana-token' },
  })

  expect(await res.json()).toEqual({ providers: [], unlink: true })
})

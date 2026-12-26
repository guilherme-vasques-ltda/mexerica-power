import { afterAll, beforeAll, beforeEach, describe, expect, spyOn, test } from 'bun:test'
import { Hono } from 'hono'
import { ObjectId } from 'mongodb'

import { config } from '@/config'
import { closeDb, connectDb } from '@/lib/db'
import { AppError } from '@/lib/errors'
import { useByosSecrets } from '@/lib/test/doubles/byos-secrets'
import { deletePersonalCredential } from '@/lib/personal-credentials'
import { personalCredentials, teamByosBindings } from '@/models'
import { googleOAuthClientRoutes } from '@/routes/google-oauth-client'

import { MAX_REVOCATION_ATTEMPTS } from './composio-revocation-queue'
import {
  eraseGoogleRevocations,
  googleRevocations,
  processGoogleRevocations,
} from './google-direct-revocations'

import type { EncryptedSecret } from '@/lib/byos/secrets'
import type { PersonalCredential } from '@/models'
import type { TeamAuthVariables } from '@/middleware/auth'

const mongoEnabled = Boolean(process.env.TEST_MONGODB_URI)
const team = new ObjectId().toHexString()
const sealed = (token: string) => ({ sealed: token }) as unknown as EncryptedSecret

const unseal = (envelope: EncryptedSecret) => {
  const { sealed: plaintext } = envelope as unknown as { sealed?: string }

  if (!plaintext) throw new Error('unreadable envelope')

  return plaintext
}

useByosSecrets({
  encryptLinearSecret: sealed,
  decryptLinearSecret: unseal,
  encryptGoogleOAuthClientSecret: sealed,
  decryptGoogleOAuthClientSecret: unseal,
})

const revoked: string[] = []
let googleStatus = 200
let beforeRevoke: (() => Promise<void>) | undefined
const fetchSpy = spyOn(globalThis, 'fetch').mockImplementation(((
  input: string | URL | Request,
  init?: RequestInit,
) => {
  const url = String(input instanceof Request ? input.url : input)

  if (!url.includes('oauth2.googleapis.com/revoke')) {
    return Promise.reject(new Error(`unexpected fetch ${url}`))
  }
  const token = new URLSearchParams((init?.body as string | undefined) ?? '').get('token') ?? ''
  const answer = () => {
    if (googleStatus === 200) revoked.push(token)

    return new Response(null, { status: googleStatus })
  }

  return beforeRevoke ? beforeRevoke().then(answer) : Promise.resolve(answer())
}) as typeof fetch)

const app = new Hono<{ Variables: TeamAuthVariables }>()

app.onError((error, c) =>
  error instanceof AppError
    ? c.json({ code: error.code }, error.status as 400)
    : c.json({ code: 'internal' }, 500),
)
app.use('*', async (c, next) => {
  c.set('userId', 'admin-1')
  c.set('teamId', team)
  c.set('teamRole', 'ADMINISTRATOR' as never)
  await next()
})
app.route('/', googleOAuthClientRoutes)

const put = (clientId: string) =>
  app.request('/', {
    method: 'PUT',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ clientId, clientSecret: 'GOCSPX-test' }),
  })

function grant(userId: string, providerUserId: string, provider = 'gmail'): PersonalCredential {
  const now = new Date(Date.now() - 1000)

  return {
    _id: new ObjectId(),
    userId,
    teamId: team,
    provider: provider as PersonalCredential['provider'],
    providerUserId,
    login: `${providerUserId}@example.test`,
    encryptedAccessToken: sealed(`${providerUserId}-access`),
    encryptedRefreshToken: sealed(`${providerUserId}-refresh`),
    accessTokenExpiresAt: null,
    createdAt: now,
    updatedAt: now,
  }
}

const clientOf = async () =>
  (await teamByosBindings().findOne({ _id: new ObjectId(team) }))?.googleOAuthClient?.clientId

describe.skipIf(!mongoEnabled)('revoking a team’s direct Google grants', () => {
  const previousDirectOAuth = config.byos.mexericaGoogleDirectOAuth

  beforeAll(async () => {
    await connectDb()
    config.byos.mexericaGoogleDirectOAuth = true
  })

  beforeEach(async () => {
    revoked.length = 0
    googleStatus = 200
    beforeRevoke = undefined
    await teamByosBindings().deleteMany({ _id: new ObjectId(team) })
    await personalCredentials().deleteMany({ teamId: team })
    await googleRevocations().deleteMany({ teamId: team })
  })

  afterAll(async () => {
    config.byos.mexericaGoogleDirectOAuth = previousDirectOAuth
    fetchSpy.mockRestore()
    await teamByosBindings().deleteMany({ _id: new ObjectId(team) })
    await personalCredentials().deleteMany({ teamId: team })
    await googleRevocations().deleteMany({ teamId: team })
    await closeDb()
  })

  test('replacing the client revokes each Google account of each member once', async () => {
    expect((await put('one.apps.googleusercontent.com')).status).toBe(200)
    await personalCredentials().insertMany([
      grant('alice', 'alice-work'),
      grant('alice', 'alice-work', 'google-drive'),
      grant('alice', 'alice-home'),
      grant('bob', 'bob-main'),
    ])

    expect((await put('two.apps.googleusercontent.com')).status).toBe(200)
    expect([...revoked].sort((a, b) => a.localeCompare(b))).toEqual([
      'alice-home-refresh',
      'alice-work-refresh',
      'bob-main-refresh',
    ])
    expect(await personalCredentials().countDocuments({ teamId: team })).toBe(0)
    expect(await googleRevocations().countDocuments({ teamId: team })).toBe(0)
  })

  test('a removal Google refuses deletes the grant here and retries it until Google confirms', async () => {
    expect((await put('one.apps.googleusercontent.com')).status).toBe(200)
    // Refresh token only, so one row stands for the whole grant.
    const { encryptedAccessToken: _access, ...refreshOnly } = grant('alice', 'alice-work')

    await personalCredentials().insertOne(refreshOnly)
    googleStatus = 503

    expect((await app.request('/', { method: 'DELETE' })).status).toBe(204)
    expect(await personalCredentials().countDocuments({ teamId: team })).toBe(0)
    expect(await clientOf()).toBeUndefined()
    const [row] = await googleRevocations().find({ teamId: team }).toArray()

    expect(row).toMatchObject({ userId: 'alice', attempts: 1, provider: 'gmail' })

    // Due now: Google still refuses, so it waits longer and stays queued.
    await googleRevocations().updateOne({ _id: row!._id }, { $set: { nextAttemptAt: new Date(0) } })
    await processGoogleRevocations()
    const retried = await googleRevocations().findOne({ _id: row!._id })

    expect(retried?.attempts).toBe(2)
    expect(retried?.nextAttemptAt.getTime()).toBeGreaterThan(Date.now())
    expect(retried?.leaseId).toBeUndefined()

    // Google answers again: revoked, and the sealed token leaves the queue.
    googleStatus = 200
    await googleRevocations().updateOne({ _id: row!._id }, { $set: { nextAttemptAt: new Date(0) } })
    await processGoogleRevocations()
    expect(revoked).toEqual(['alice-work-refresh'])
    expect(await googleRevocations().countDocuments({ teamId: team })).toBe(0)
  })

  test('the queue gives up after its last attempt and leaves the row for an operator', async () => {
    await googleRevocations().insertOne({
      _id: new ObjectId(),
      teamId: team,
      userId: 'alice',
      provider: 'gmail',
      encryptedToken: sealed('alice-refresh'),
      attempts: MAX_REVOCATION_ATTEMPTS - 1,
      nextAttemptAt: new Date(0),
      createdAt: new Date(),
    })
    googleStatus = 500
    await processGoogleRevocations()

    const row = await googleRevocations().findOne({ teamId: team })

    expect(row?.failedAt).toBeInstanceOf(Date)
    await googleRevocations().updateOne({ _id: row!._id }, { $set: { nextAttemptAt: new Date(0) } })
    googleStatus = 200
    await processGoogleRevocations()
    expect(revoked).toEqual([])
  })

  const disconnect = () => deletePersonalCredential('alice', 'gmail', team)
  const sweepNow = async () => {
    await googleRevocations().updateMany({ teamId: team }, { $set: { nextAttemptAt: new Date(0) } })
    await processGoogleRevocations()
  }

  test('a member who disconnects ends the grant itself, not its short-lived access token', async () => {
    await personalCredentials().insertOne(grant('alice', 'alice-work'))

    expect(await disconnect()).toBe(true)
    expect(revoked).toEqual(['alice-work-refresh'])
    expect(await googleRevocations().countDocuments({ teamId: team })).toBe(0)
  })

  test('a disconnect Google does not confirm says so, ends here and is asked again later', async () => {
    await personalCredentials().insertOne(grant('alice', 'alice-work'))
    googleStatus = 503

    expect(await disconnect()).toBe(false)
    expect(await personalCredentials().countDocuments({ teamId: team })).toBe(0)

    googleStatus = 200
    await sweepNow()
    expect(revoked).toContain('alice-work-refresh')
    expect(await googleRevocations().countDocuments({ teamId: team })).toBe(0)
  })

  test('an account connected again keeps its new access: the late revocation is dropped', async () => {
    await personalCredentials().insertOne(grant('alice', 'alice-work'))
    googleStatus = 503
    await disconnect()
    await personalCredentials().insertOne(grant('alice', 'alice-work'))

    googleStatus = 200
    await sweepNow()
    expect(revoked).toEqual([])
    expect(await googleRevocations().countDocuments({ teamId: team })).toBe(0)
  })

  test('replacing the client still ends an older grant of an account connected again', async () => {
    expect((await put('one.apps.googleusercontent.com')).status).toBe(200)
    await personalCredentials().insertOne(grant('alice', 'alice-work'))
    googleStatus = 503
    await disconnect()
    googleStatus = 200
    expect((await put('two.apps.googleusercontent.com')).status).toBe(200)
    await personalCredentials().insertOne(grant('alice', 'alice-work'))

    await sweepNow()
    expect(revoked).toContain('alice-work-refresh')
  })

  test('erasing the team tries Google one last time and drops the sealed tokens', async () => {
    await googleRevocations().insertOne({
      _id: new ObjectId(),
      teamId: team,
      userId: 'alice',
      provider: 'gmail',
      encryptedToken: sealed('alice-refresh'),
      attempts: 3,
      nextAttemptAt: new Date(Date.now() + 60_000),
      createdAt: new Date(),
    })
    await eraseGoogleRevocations({ teamId: team })

    expect(revoked).toEqual(['alice-refresh'])
    expect(await googleRevocations().countDocuments({ teamId: team })).toBe(0)
  })

  test('an unreadable token does not stop erasure from trying the others and dropping all', async () => {
    const row = {
      teamId: team,
      userId: 'alice',
      provider: 'gmail' as const,
      attempts: 3,
      nextAttemptAt: new Date(Date.now() + 60_000),
      createdAt: new Date(),
    }

    await googleRevocations().insertMany([
      {
        ...row,
        _id: new ObjectId(),
        encryptedToken: { ciphertext: 'x' } as unknown as EncryptedSecret,
      },
      { ...row, _id: new ObjectId(), encryptedToken: sealed('alice-refresh') },
    ])
    await eraseGoogleRevocations({ teamId: team })

    expect(revoked).toEqual(['alice-refresh'])
    expect(await googleRevocations().countDocuments({ teamId: team })).toBe(0)
  })

  test('two replacements at once: one client is written, the other is refused, no grant remains', async () => {
    expect((await put('one.apps.googleusercontent.com')).status).toBe(200)
    await personalCredentials().insertMany([grant('alice', 'alice-work'), grant('bob', 'bob-main')])
    let arrived = 0
    let release: () => void = () => undefined
    const bothRead = new Promise<void>((resolve) => {
      release = resolve
    })

    beforeRevoke = () => {
      if (++arrived === 2) release()

      return bothRead
    }
    const results = await Promise.all([
      put('first.apps.googleusercontent.com'),
      put('second.apps.googleusercontent.com'),
    ])
    const winner = results[0]!.status === 200 ? 'first' : 'second'

    expect(results.map((res) => res.status).sort((a, b) => a - b)).toEqual([200, 409])
    expect(await clientOf()).toBe(`${winner}.apps.googleusercontent.com`)
    expect(await personalCredentials().countDocuments({ teamId: team })).toBe(0)
  })
})

// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
import { afterAll, beforeEach, describe, expect, spyOn, test } from 'bun:test'
import { Hono } from 'hono'
import { MongoServerError, ObjectId } from 'mongodb'

import { config } from '@/config'
import * as composioService from '@/lib/agent/trigger-service/composio'
import { GOOGLE_PROVIDERS } from '@/lib/personal-credentials/google'
import { AppError } from '@/lib/errors'
import * as composioAccounts from '@/lib/personal-credentials/composio'
import { useByosSecrets } from '@/lib/test/doubles/byos-secrets'
import { useDb } from '@/lib/test/doubles/db'
import { useModels } from '@/lib/test/doubles/models'

import { googleOAuthClientRoutes } from './google-oauth-client'

import type { EncryptedSecret } from '@/lib/byos/secrets'
import type { TeamAuthVariables } from '@/middleware/auth'

type Grant = {
  _id?: ObjectId
  createdAt?: Date
  updatedAt?: Date
  encryptedRefreshToken?: EncryptedSecret
  teamId: string
  provider: string
  userId: string
  providerUserId?: string
  encryptedAccessToken?: EncryptedSecret
  composioAccountId?: string
}

const TEAM = new ObjectId().toHexString()
const ORIGINAL_PUBLIC_URL = config.agent.publicBackendUrl
const ORIGINAL_BACKEND_URL = config.agent.backendUrl
let doc: Record<string, unknown> | null = null
let grants: Grant[] = []
let failDelete = false

type GrantFilter = {
  teamId: string
  provider: { $in: string[] }
  createdAt?: { $lt: Date }
  _id?: { $in: ObjectId[] }
}
let duringClear: (() => void) | undefined

function matches(g: Grant, filter: GrantFilter) {
  g._id ??= new ObjectId()

  return (
    g.teamId === filter.teamId &&
    filter.provider.$in.includes(g.provider) &&
    (!filter.createdAt || (g.createdAt ?? new Date(0)) < filter.createdAt.$lt) &&
    (!filter._id || filter._id.$in.includes(g._id))
  )
}

type ClientFilter = {
  'googleOAuthClient.clientId'?: string
  googleOAuthClient?: { $exists: false }
}

// As Mongo applies the write: only over the client it read, and an upsert that
// finds the team changed collides with its _id.
const clientIs = (filter: ClientFilter) => {
  const current = (doc?.googleOAuthClient as { clientId?: string } | undefined)?.clientId

  return 'googleOAuthClient.clientId' in filter
    ? current === filter['googleOAuthClient.clientId']
    : current === undefined
}

useModels({
  teamByosBindings: () =>
    ({
      findOne: () => Promise.resolve(doc),
      findOneAndUpdate: (filter: ClientFilter, update: { $set: Record<string, unknown> }) => {
        const before = doc

        if (doc && !clientIs(filter)) {
          return Promise.reject(new MongoServerError({ message: 'duplicate key', code: 11000 }))
        }
        doc = { ...doc, ...update.$set }

        return Promise.resolve(before)
      },
      updateOne: (
        filter: ClientFilter,
        update: { $set?: Record<string, unknown>; $unset?: Record<string, unknown> },
      ) => {
        if (!doc || !clientIs(filter)) return Promise.resolve({ matchedCount: 0 })
        doc = { ...doc, ...update.$set }
        for (const key of Object.keys(update.$unset ?? {})) delete doc[key]

        return Promise.resolve({ matchedCount: 1 })
      },
    }) as never,
  personalCredentials: () =>
    ({
      find: (filter: GrantFilter) => ({
        toArray: () => {
          duringClear?.()

          return Promise.resolve(grants.filter((g) => matches(g, filter)))
        },
      }),
      // Only the versions that were read: one rewritten since keeps its row.
      deleteMany: (filter: { $or: { _id: ObjectId; updatedAt?: Date }[] }) => {
        if (failDelete) return Promise.reject(new Error('mongo is down'))
        const before = grants.length

        grants = grants.filter(
          (g) => !filter.$or.some((v) => v._id === g._id && v.updatedAt === g.updatedAt),
        )

        return Promise.resolve({ deletedCount: before - grants.length })
      },
    }) as never,
})
// Grants Google did not confirm, kept sealed for the sweep to retry.
let queued: { userId: string; encryptedToken: EncryptedSecret }[] = []
let failQueue = false

useDb({
  db: () =>
    ({
      collection: () => ({
        updateMany: () => Promise.resolve({}),
        insertOne: (row: { userId: string; encryptedToken: EncryptedSecret }) => {
          if (failQueue) return Promise.reject(new Error('mongo is down'))
          queued.push(row)

          return Promise.resolve({})
        },
      }),
    }) as never,
})
useByosSecrets({
  encryptGoogleOAuthClientSecret: (plaintext: string) =>
    ({ sealed: plaintext }) as unknown as EncryptedSecret,
  decryptLinearSecret: (envelope: EncryptedSecret) =>
    (envelope as unknown as { sealed: string }).sealed,
})

const revokeSpy = spyOn(globalThis, 'fetch')
const revoked: string[] = []
let failRevoke = false
let revokeStatus = 200
let revokeError = ''
let beforeRevoke: (() => Promise<void>) | undefined
// Per token: the status and error Google answers, when not the default.
let tokenAnswers: Record<string, [number, string]> = {}

// A Composio connection is deleted at Composio, never revoked at Google.
const composioDeleted: string[] = []
const composioDeleteSpy = spyOn(composioAccounts, 'deleteComposioAccount').mockImplementation(
  (accountId) => {
    composioDeleted.push(accountId)

    return Promise.resolve()
  },
)
const composioPaused: string[] = []
const composioPauseSpy = spyOn(
  composioService,
  'pauseComposioTriggersForAccount',
).mockImplementation((accountId, reason) => {
  composioPaused.push(`${accountId}: ${reason}`)

  return Promise.resolve()
})

afterAll(() => {
  config.agent.publicBackendUrl = ORIGINAL_PUBLIC_URL
  config.agent.backendUrl = ORIGINAL_BACKEND_URL
  revokeSpy.mockRestore()
  composioDeleteSpy.mockRestore()
  composioPauseSpy.mockRestore()
})
revokeSpy.mockImplementation(((input: string | URL | Request, init?: RequestInit) => {
  const url = String(input instanceof Request ? input.url : input)

  if (!url.includes('oauth2.googleapis.com/revoke'))
    return Promise.reject(new Error(`unexpected fetch ${url}`))
  if (failRevoke) return Promise.reject(new Error('network down'))
  const token = new URLSearchParams((init?.body as string | undefined) ?? '').get('token') ?? ''
  const answer = () => {
    const [status, error] = tokenAnswers[token] ?? [revokeStatus, revokeError]

    if (status === 200) revoked.push(token)

    return new Response(error ? JSON.stringify({ error }) : null, { status })
  }

  return beforeRevoke ? beforeRevoke().then(answer) : Promise.resolve(answer())
}) as typeof fetch)

// The caller's team role is whatever the test names in x-test-role.
const app = new Hono<{ Variables: TeamAuthVariables }>()

app.onError((error, c) =>
  error instanceof AppError
    ? c.json({ code: error.code }, error.status as 400)
    : c.json({ code: 'internal' }, 500),
)
app.use('*', async (c, next) => {
  c.set('userId', 'admin-1')
  c.set('teamId', TEAM)
  c.set('teamRole', (c.req.header('x-test-role') ?? 'MEMBER') as never)
  await next()
})
app.route('/', googleOAuthClientRoutes)

const CLIENT = { clientId: 'team.apps.googleusercontent.com', clientSecret: 'GOCSPX-secret' }

function put(role: string, body: unknown) {
  return app.request('/', {
    method: 'PUT',
    headers: { 'x-test-role': role, 'content-type': 'application/json' },
    body: JSON.stringify(body),
  })
}

const remove = () =>
  app.request('/', { method: 'DELETE', headers: { 'x-test-role': 'ADMINISTRATOR' } })

function grant(
  userId: string,
  provider: string,
  teamId = TEAM,
  token = `${userId}-${provider}`,
  providerUserId = `${userId}-google`,
): Grant {
  return {
    teamId,
    provider,
    userId,
    providerUserId,
    encryptedAccessToken: { sealed: token } as unknown as EncryptedSecret,
  }
}

const remaining = () => grants.map((g) => `${g.userId}:${g.provider}`)
const previousDirectOAuth = config.byos.mexericaGoogleDirectOAuth

afterAll(() => {
  config.byos.mexericaGoogleDirectOAuth = previousDirectOAuth
})

beforeEach(() => {
  config.byos.mexericaGoogleDirectOAuth = true
  doc = null
  failDelete = false
  failRevoke = false
  revokeStatus = 200
  revokeError = ''
  beforeRevoke = undefined
  queued = []
  failQueue = false
  duringClear = undefined
  tokenAnswers = {}
  revoked.length = 0
  composioDeleted.length = 0
  composioPaused.length = 0
  grants = [
    grant('alice', 'gmail'),
    grant('alice', 'google-drive'),
    grant('bob', 'gmail'),
    grant('alice', 'github'),
    grant('carol', 'gmail', 'other-team'),
  ]
})

describe('team Google OAuth client', () => {
  test('an admin saves it with the secret sealed, and no read returns the secret', async () => {
    const res = await put('ADMINISTRATOR', CLIENT)

    expect(res.status).toBe(200)
    expect(await res.json()).toEqual({ clientId: CLIENT.clientId })
    expect(doc?.googleOAuthClient).toMatchObject({
      clientId: CLIENT.clientId,
      encryptedClientSecret: { sealed: CLIENT.clientSecret },
      updatedBy: 'admin-1',
    })
    const read = await app.request('/', { headers: { 'x-test-role': 'MEMBER' } })
    const text = await read.text()

    expect(JSON.parse(text)).toEqual({
      clientId: CLIENT.clientId,
      composio: false,
      directOAuth: true,
      redirectUris: expect.any(Array),
    })
    expect(text).not.toContain(CLIENT.clientSecret)
  })

  test('members cannot change or remove it', async () => {
    expect((await put('MEMBER', CLIENT)).status).toBe(403)
    expect((await app.request('/', { method: 'DELETE' })).status).toBe(403)
    expect(doc).toBeNull()
  })

  test('rejects something that is not a Google client ID', async () => {
    expect((await put('ADMINISTRATOR', { ...CLIENT, clientId: 'not-a-client' })).status).toBe(400)
    expect(doc).toBeNull()
  })

  test('an admin removes it, and reads report none', async () => {
    await put('ADMINISTRATOR', CLIENT)
    const res = await remove()

    expect(res.status).toBe(204)
    expect(await (await app.request('/')).json()).toEqual({
      clientId: null,
      composio: false,
      directOAuth: true,
      redirectUris: expect.any(Array),
    })
  })

  test('when disabled, old clients cannot change or remove the saved client or its grants', async () => {
    expect((await put('ADMINISTRATOR', CLIENT)).status).toBe(200)
    grants.push({
      teamId: TEAM,
      provider: 'gmail',
      userId: 'dana',
      composioAccountId: 'ca_managed',
    })
    const before = doc
    const original = remaining()

    config.byos.mexericaGoogleDirectOAuth = false

    expect(await (await app.request('/')).json()).toEqual({
      clientId: null,
      composio: false,
      directOAuth: false,
    })
    expect(
      (await put('ADMINISTRATOR', { ...CLIENT, clientId: 'other.apps.googleusercontent.com' }))
        .status,
    ).toBe(409)
    expect((await remove()).status).toBe(409)
    expect(doc).toEqual(before)
    expect(remaining()).toEqual(original)
    expect(revoked).toHaveLength(0)
    expect(composioDeleted).toHaveLength(0)
    expect(composioPaused).toHaveLength(0)
  })

  test('a different client revokes the team’s grants once per Google account, and drops them', async () => {
    await put('ADMINISTRATOR', CLIENT)
    // The first save had no client before it, so it ended nothing.
    expect(revoked).toEqual([])
    expect(grants).toHaveLength(5)

    await put('ADMINISTRATOR', { ...CLIENT, clientId: 'other.apps.googleusercontent.com' })

    // Alice's two grants share one authorization, so one revoke covers both.
    expect([...revoked].sort((a, b) => a.localeCompare(b))).toEqual(['alice-gmail', 'bob-gmail'])
    // Only this team's Google grants went: neither GitHub nor another team.
    expect(remaining()).toEqual(['alice:github', 'carol:gmail'])
  })

  test('each of a member’s Composio connections is deleted, not just the first', async () => {
    grants = [
      { teamId: TEAM, provider: 'gmail', userId: 'dana', composioAccountId: 'ca_gmail' },
      { teamId: TEAM, provider: 'google-calendar', userId: 'dana', composioAccountId: 'ca_cal' },
      grant('dana', 'google-drive'),
    ]
    await put('ADMINISTRATOR', CLIENT)
    await put('ADMINISTRATOR', { ...CLIENT, clientId: 'other.apps.googleusercontent.com' })

    expect([...composioDeleted].sort((a, b) => a.localeCompare(b))).toEqual(['ca_cal', 'ca_gmail'])
    // Their Triggers are paused, saying why, before each connection goes.
    expect([...composioPaused].sort((a, b) => a.localeCompare(b))).toEqual(
      ['ca_cal', 'ca_gmail'].map(
        (id) => `${id}: The account this Trigger watched was disconnected. The Trigger was paused.`,
      ),
    )
    // The Google grant is still revoked once, though the Composio rows came first.
    expect(revoked).toEqual(['dana-google-drive'])
    expect(remaining()).toEqual([])
  })

  test('a new secret for the same client keeps the grants and their authorization', async () => {
    await put('ADMINISTRATOR', CLIENT)
    await put('ADMINISTRATOR', { ...CLIENT, clientSecret: 'rotated' })

    // The refresh tokens still work with the same client, so nothing ends.
    expect(revoked).toEqual([])
    expect(grants).toHaveLength(5)
  })

  test('each of a member’s Google accounts is revoked, not just the first', async () => {
    grants = [
      grant('alice', 'gmail', TEAM, 'alice-work-gmail', 'alice-work'),
      grant('alice', 'google-drive', TEAM, 'alice-work-drive', 'alice-work'),
      grant('alice', 'gmail', TEAM, 'alice-home-gmail', 'alice-home'),
    ]
    await put('ADMINISTRATOR', CLIENT)
    expect((await remove()).status).toBe(204)

    // Each Google account has its own grant; its two providers still share one revoke.
    expect([...revoked].sort((a, b) => a.localeCompare(b))).toEqual([
      'alice-home-gmail',
      'alice-work-gmail',
    ])
    expect(remaining()).toEqual([])
  })

  test('the refresh token is what gets revoked, since it ends the whole grant', async () => {
    grants = [
      {
        ...grant('alice', 'gmail'),
        encryptedRefreshToken: { sealed: 'alice-refresh' } as unknown as EncryptedSecret,
      } as Grant,
    ]
    await put('ADMINISTRATOR', CLIENT)
    expect((await remove()).status).toBe(204)

    expect(revoked).toEqual(['alice-refresh'])
  })

  test('a refresh token anywhere in the account goes first, whatever the order', async () => {
    const accessOnly = grant('alice', 'gmail', TEAM, 'alice-expired-access', 'alice-work')
    const withRefresh = {
      ...grant('alice', 'google-drive', TEAM, 'alice-drive-access', 'alice-work'),
      encryptedRefreshToken: { sealed: 'alice-drive-refresh' } as unknown as EncryptedSecret,
    }

    tokenAnswers = { 'alice-expired-access': [400, 'invalid_token'] }
    for (const order of [
      [accessOnly, withRefresh],
      [withRefresh, accessOnly],
    ]) {
      grants = order.map((g) => ({ ...g, _id: undefined }))
      revoked.length = 0
      doc = null
      await put('ADMINISTRATOR', CLIENT)
      expect((await remove()).status).toBe(204)

      expect(revoked).toEqual(['alice-drive-refresh'])
      expect(remaining()).toEqual([])
    }
  })

  test('a token Google no longer knows does not stand for the rest of the account', async () => {
    grants = [
      grant('alice', 'gmail', TEAM, 'alice-expired', 'alice-work'),
      grant('alice', 'google-drive', TEAM, 'alice-live', 'alice-work'),
    ]
    tokenAnswers = { 'alice-expired': [400, 'invalid_token'] }
    await put('ADMINISTRATOR', CLIENT)
    expect((await remove()).status).toBe(204)

    expect(revoked).toEqual(['alice-live'])
    expect(queued).toEqual([])
    expect(remaining()).toEqual([])
  })

  test('a grant rewritten while the team’s grants are ended is read and ended again', async () => {
    await put('ADMINISTRATOR', CLIENT)
    let rounds = 0

    duringClear = () => {
      // The first deletion is about to run; bob reconnects in place just before it.
      if (++rounds !== 1) return
      const bob = grants.find((g) => g.userId === 'bob')!

      beforeRevoke = () => {
        beforeRevoke = undefined
        bob.encryptedAccessToken = { sealed: 'bob-reconnected' } as unknown as EncryptedSecret
        bob.updatedAt = new Date()

        return Promise.resolve()
      }
    }
    expect((await remove()).status).toBe(204)

    // Nothing vanished unrevoked: the new version was revoked before it was deleted.
    expect(revoked).toContain('bob-reconnected')
    expect(remaining()).toEqual(['alice:github', 'carol:gmail'])
  })

  test('a grant added while the old client is ended is not deleted unrevoked', async () => {
    await put('ADMINISTRATOR', CLIENT)
    let added = false

    beforeRevoke = () => {
      if (!added) {
        added = true
        grants.push({ ...grant('dana', 'gmail'), createdAt: new Date(Date.now() - 1) })
      }

      return Promise.resolve()
    }
    expect(
      (await put('ADMINISTRATOR', { ...CLIENT, clientId: 'other.apps.googleusercontent.com' }))
        .status,
    ).toBe(200)

    // Finished with the old client before the write: revoked by the pass after it.
    expect(revoked).toContain('dana-gmail')
    expect(remaining()).toEqual(['alice:github', 'carol:gmail'])
  })

  test('the replacement that loses a race does not end the winner’s new grants', async () => {
    await put('ADMINISTRATOR', CLIENT)
    let arrived = 0
    let release: () => void = () => undefined
    const bothRead = new Promise<void>((resolve) => {
      release = resolve
    })

    // After both requests read the client, a member connects through the winner's: a grant
    // newer than either read, already there when the loser lists what to end.
    duringClear = () => {
      duringClear = undefined
      grants.push({ ...grant('erin', 'gmail'), createdAt: new Date(Date.now() + 60_000) })
    }
    beforeRevoke = () => {
      if (++arrived === 2) release()

      return bothRead
    }
    const results = await Promise.all([
      put('ADMINISTRATOR', { ...CLIENT, clientId: 'first.apps.googleusercontent.com' }),
      put('ADMINISTRATOR', { ...CLIENT, clientId: 'second.apps.googleusercontent.com' }),
    ])

    expect(results.map((res) => res.status).sort((a, b) => a - b)).toEqual([200, 409])
    expect(revoked).not.toContain('erin-gmail')
    expect(remaining()).toEqual(['alice:github', 'carol:gmail', 'erin:gmail'])
  })

  test('removing the client revokes its grants too', async () => {
    await put('ADMINISTRATOR', CLIENT)
    expect((await remove()).status).toBe(204)

    expect([...revoked].sort((a, b) => a.localeCompare(b))).toEqual(['alice-gmail', 'bob-gmail'])
    expect(remaining()).toEqual(['alice:github', 'carol:gmail'])
    expect(doc?.googleOAuthClient).toBeUndefined()
  })

  test('a failed cleanup changes nothing, so the save can be retried', async () => {
    await put('ADMINISTRATOR', CLIENT)
    failDelete = true

    const failed = await put('ADMINISTRATOR', {
      ...CLIENT,
      clientId: 'other.apps.googleusercontent.com',
    })

    expect(failed.status).toBe(500)
    // The client was not replaced: its grants still belong to it.
    expect((doc?.googleOAuthClient as { clientId: string }).clientId).toBe(CLIENT.clientId)
    expect(grants).toHaveLength(5)

    failDelete = false

    expect(
      (
        await put('ADMINISTRATOR', {
          ...CLIENT,
          clientId: 'other.apps.googleusercontent.com',
        })
      ).status,
    ).toBe(200)
    expect(remaining()).toEqual(['alice:github', 'carol:gmail'])
  })

  test('a failed revoke at Google still deletes the grants locally', async () => {
    await put('ADMINISTRATOR', CLIENT)
    failRevoke = true

    const res = await put('ADMINISTRATOR', {
      ...CLIENT,
      clientId: 'other.apps.googleusercontent.com',
    })

    expect(res.status).toBe(200)
    // Not confirmed at Google, so queued for retry, and no stored token outlives the client.
    expect(remaining()).toEqual(['alice:github', 'carol:gmail'])
    // Neither of alice's tokens was confirmed, so both wait for the sweep.
    expect(queued.map((row) => row.userId).sort((a, b) => a.localeCompare(b))).toEqual([
      'alice',
      'alice',
      'bob',
    ])
  })

  test('a refusal from Google queues the grant on removal as well', async () => {
    await put('ADMINISTRATOR', CLIENT)
    revokeStatus = 503

    expect((await remove()).status).toBe(204)
    expect(remaining()).toEqual(['alice:github', 'carol:gmail'])
    expect(queued.map((row) => row.encryptedToken)).toEqual([
      { sealed: 'alice-gmail' },
      { sealed: 'alice-google-drive' },
      { sealed: 'bob-gmail' },
    ] as unknown as EncryptedSecret[])
  })

  test('a token Google no longer knows counts as revoked and is not queued', async () => {
    await put('ADMINISTRATOR', CLIENT)
    revokeStatus = 400
    revokeError = 'invalid_token'

    expect((await remove()).status).toBe(204)
    expect(queued).toEqual([])
    expect(remaining()).toEqual(['alice:github', 'carol:gmail'])
  })

  test('when the retry cannot be recorded, the grants stay so the removal can be retried', async () => {
    await put('ADMINISTRATOR', CLIENT)
    failRevoke = true
    failQueue = true

    expect((await remove()).status).toBe(500)
    expect(grants).toHaveLength(5)
    expect((doc?.googleOAuthClient as { clientId: string }).clientId).toBe(CLIENT.clientId)
  })

  test('of two replacements at once, only one is written and the other is told to retry', async () => {
    await put('ADMINISTRATOR', CLIENT)
    let arrived = 0
    let release: () => void = () => undefined
    const bothRead = new Promise<void>((resolve) => {
      release = resolve
    })

    // Both read the same client before either writes.
    beforeRevoke = () => {
      if (++arrived === 2) release()

      return bothRead
    }
    const [first, second] = await Promise.all([
      put('ADMINISTRATOR', { ...CLIENT, clientId: 'first.apps.googleusercontent.com' }),
      put('ADMINISTRATOR', { ...CLIENT, clientId: 'second.apps.googleusercontent.com' }),
    ])
    const statuses = [first.status, second.status].sort((a, b) => a - b)

    expect(statuses).toEqual([200, 409])
    const winner = first.status === 200 ? 'first' : 'second'

    expect((doc?.googleOAuthClient as { clientId: string }).clientId).toBe(
      `${winner}.apps.googleusercontent.com`,
    )
    expect(remaining()).toEqual(['alice:github', 'carol:gmail'])
  })

  test('a removal racing a replacement does not erase the new client', async () => {
    await put('ADMINISTRATOR', CLIENT)
    let arrived = 0
    let release: () => void = () => undefined
    const bothRead = new Promise<void>((resolve) => {
      release = resolve
    })

    beforeRevoke = () => {
      if (++arrived === 2) release()

      return bothRead
    }
    const [replaced, removed] = await Promise.all([
      put('ADMINISTRATOR', { ...CLIENT, clientId: 'other.apps.googleusercontent.com' }),
      remove(),
    ])

    expect([replaced.status, removed.status].filter((status) => status === 409)).toHaveLength(1)
    // Whichever won, the team ends with exactly what it asked for, and no grant is left.
    expect((doc?.googleOAuthClient as { clientId: string } | undefined)?.clientId).toBe(
      replaced.status === 200 ? 'other.apps.googleusercontent.com' : undefined,
    )
    expect(remaining()).toEqual(['alice:github', 'carol:gmail'])
  })

  test('returns redirectUris for all Google providers when public backend URL is configured', async () => {
    config.agent.publicBackendUrl = 'https://api.example.com/'

    const res = await app.request('/', { headers: { 'x-test-role': 'ADMINISTRATOR' } })

    expect(res.status).toBe(200)
    expect(await res.json()).toEqual({
      clientId: null,
      composio: false,
      directOAuth: true,
      redirectUris: GOOGLE_PROVIDERS.map(
        (provider) => `https://api.example.com/personal-credentials/${provider}/callback`,
      ),
    })
  })
})

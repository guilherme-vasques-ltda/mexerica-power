import { readFileSync } from 'node:fs'
import { join } from 'node:path'

import { afterAll, beforeAll, beforeEach, describe, expect, test } from 'bun:test'
import { Hono } from 'hono'
import { ObjectId } from 'mongodb'

import { config } from '@/config'
import { closeDb, connectDb, db } from '@/lib/db'
import { AppError, errorHandler, notFoundHandler } from '@/lib/errors'
import { teams } from '@/lib/identity/shared'

import { createComposioConnectionStore } from './composio-connection-flow'
import { createComposioConnectionRoutes } from './composio-connection-routes'
import { withMemberLock } from './composio-connection-slots'
import { composioConnections, pendingConnections } from './composio-connections'
import { departures, normalizeId } from './composio-departure-marks'
import { createComposioDepartures, departPair } from './composio-departures'
import {
  MAX_REVOCATION_ATTEMPTS,
  revocationBackoff,
  revocations,
} from './composio-revocation-queue'

import type { ComposioConnection, PendingConnection } from './composio-connections'
import type { TeamAuthVariables } from '@/middleware/auth'

const mongoEnabled = Boolean(process.env.TEST_MONGODB_URI)
const team = new ObjectId().toHexString()
const otherTeam = new ObjectId().toHexString()
const alice = new ObjectId().toHexString()
const bob = new ObjectId().toHexString()
const carol = new ObjectId().toHexString()
const originalPublicBackendUrl = config.agent.publicBackendUrl
// Account ids are global keys of the queue, so each run uses its own.
const run = new ObjectId().toHexString().slice(-8)

let accounts = new Map<
  string,
  { status: string; user_id: string; toolkit: { slug: string }; auth_config: { id: string } }
>()
let deleted: string[] = []
let failDeletes = false
let nextAccount = 0
let duringLink: (() => Promise<void>) | undefined
let duringGet: (() => Promise<void>) | undefined

const request = <T>(method: string, path: string, body?: unknown): Promise<T> => {
  if (method === 'POST' && path === '/connected_accounts/link') {
    const { user_id, auth_config_id } = body as { user_id: string; auth_config_id: string }
    const id = `ca_dep${run}_${String(++nextAccount)}`

    accounts.set(id, {
      status: 'INITIATED',
      user_id,
      toolkit: { slug: auth_config_id.replace(/^ac_/u, '') },
      auth_config: { id: auth_config_id },
    })
    const reply = {
      redirect_url: `https://connect.composio.dev/link/${id}`,
      connected_account_id: id,
    } as T

    return duringLink ? duringLink().then(() => reply) : Promise.resolve(reply)
  }
  const match = /^\/connected_accounts\/(.+)$/u.exec(path)

  if (match?.[1]) {
    const id = decodeURIComponent(match[1])

    if (method === 'DELETE') {
      if (failDeletes) {
        return Promise.reject(
          new AppError(502, 'composio_request_failed', 'secret upstream text', {
            upstreamStatus: 503,
          }),
        )
      }
      deleted.push(id)
      accounts.delete(id)

      return Promise.resolve({} as T)
    }
    const account = accounts.get(id)

    if (!account) {
      return Promise.reject(
        new AppError(404, 'composio_request_failed', 'missing', { upstreamStatus: 404 }),
      )
    }

    return (duringGet ?? (() => Promise.resolve()))().then(() => account as unknown as T)
  }

  return Promise.reject(new Error(`unexpected ${method} ${path}`))
}

const catalog = {
  findService: (slug: string) =>
    Promise.resolve({
      slug,
      name: 'Notion',
      description: '',
      logoUrl: null,
      authState: 'composio_managed' as const,
    }),
}
const flags = {
  mexericaComposioCatalog: true,
  mexericaConnectionNames: false,
  composio: { apiKey: 'test-key' },
}
const store = createComposioConnectionStore({
  request,
  catalog,
  authConfigId: (slug: string) => Promise.resolve(`ac_${slug}`),
})
const routes = createComposioConnectionRoutes(flags, store)
const hooks = createComposioDepartures({ request, available: () => true })

function appFor(userId: string, teamId = team) {
  const app = new Hono<{ Variables: TeamAuthVariables }>()

  app.onError(errorHandler)
  app.notFound(notFoundHandler)
  app.use('*', async (c, next) => {
    c.set('userId', userId)
    c.set('teamId', teamId)
    c.set('sessionId', 'session')
    await next()
  })
  app.route('/c', routes.team)
  app.route('/public', routes.callback)

  return app
}

const sorted = (ids: string[]) => ids.toSorted((a, b) => a.localeCompare(b))

const json = (body: unknown) => ({
  method: 'POST',
  headers: { 'Content-Type': 'application/json' },
  body: JSON.stringify(body),
})

async function begin(userId: string, teamId = team) {
  const app = appFor(userId, teamId)
  const started = await app.request('/c/start', json({ toolkit: 'notion' }))

  expect(started.status).toBe(200)
  const { state, authorizeUrl } = (await started.json()) as { state: string; authorizeUrl: string }
  const accountId = authorizeUrl.split('/').pop()!

  accounts.get(accountId)!.status = 'ACTIVE'
  const page = await (await app.request(`/public/callback?state=${state}&status=success`)).text()
  const code = /code=([A-Za-z0-9_-]+)/u.exec(page)![1]!

  return { app, state, code, accountId }
}

const finish = (flow: Awaited<ReturnType<typeof begin>>) =>
  flow.app.request('/c/complete', json({ state: flow.state, code: flow.code }))

async function connected(userId: string, teamId = team) {
  const flow = await begin(userId, teamId)

  expect((await finish(flow)).status).toBe(200)

  return flow.accountId
}

const pairRows = async (teamId: string, userId: string) => ({
  connections: await composioConnections().countDocuments({ teamId, userId }),
  open: await pendingConnections().countDocuments({ teamId, userId, cancelled: { $ne: true } }),
})

async function seedTeam(
  id: string,
  members: { userId: string; deletedAt?: Date; joinedAt?: Date }[],
  deletedAt?: Date,
) {
  await teams().deleteOne({ _id: new ObjectId(id) })
  await teams().insertOne({
    _id: new ObjectId(id),
    name: 'Team',
    avatarUrl: '',
    ownerID: new ObjectId(),
    contactEmails: [],
    members: members.map((member) => ({
      userId: new ObjectId(member.userId),
      role: 'MEMBER' as const,
      joinedAt: member.joinedAt ?? new Date(Date.now() - 60_000),
      ...(member.deletedAt ? { deletedAt: member.deletedAt } : {}),
    })),
    createdAt: new Date(),
    updatedAt: new Date(),
    ...(deletedAt ? { deletedAt } : {}),
  } as never)
}

describe.skipIf(!mongoEnabled)('catalog revocation when a membership ends (MEP-187)', () => {
  beforeAll(async () => {
    await connectDb()
    config.agent.publicBackendUrl = 'https://api.example.test'
  })

  beforeEach(async () => {
    accounts = new Map()
    deleted = []
    failDeletes = false
    duringLink = undefined
    duringGet = undefined
    const teamIds = [team, otherTeam, team.toUpperCase()]

    await db()
      .collection('mexerica_composio_members')
      .deleteMany({ _id: { $in: [alice, bob, carol] } } as never)
    await composioConnections().deleteMany({ teamId: { $in: teamIds } })
    await pendingConnections().deleteMany({ teamId: { $in: teamIds } })
    await revocations().deleteMany({ teamId: { $in: [team, otherTeam] } })
    await departures().deleteMany({ teamId: { $in: [team, otherTeam] } })
    await teams().deleteMany({ _id: { $in: [new ObjectId(team), new ObjectId(otherTeam)] } })
  })

  afterAll(async () => {
    Object.assign(config.agent, { publicBackendUrl: originalPublicBackendUrl })
    await closeDb()
  })

  test('leaving the team deletes the pair locally, revokes at the provider and leaves other teams alone', async () => {
    const first = await connected(alice)
    const second = await connected(alice)
    const elsewhere = await connected(alice, otherTeam)
    const bobs = await connected(bob)
    const waiting = await begin(alice)

    await hooks.memberLeft(team, alice, 'team_leave')

    expect(await pairRows(team, alice)).toEqual({ connections: 0, open: 0 })
    expect(await pendingConnections().countDocuments({ teamId: team, userId: alice })).toBe(0)
    expect(sorted(deleted)).toEqual(sorted([first, second, waiting.accountId]))
    expect(await revocations().countDocuments({ teamId: team })).toBe(0)
    expect(
      await composioConnections().countDocuments({ composioAccountId: { $in: [elsewhere, bobs] } }),
    ).toBe(2)
    expect(await departures().findOne({ _id: `${team}:${alice}` })).toMatchObject({
      via: 'team_leave',
    })
  })

  test('a member removed by an administrator loses the same, and cannot start again', async () => {
    const account = await connected(bob)

    await hooks.memberLeft(team, bob, 'team_removal')
    expect(deleted).toEqual([account])
    expect(await pairRows(team, bob)).toEqual({ connections: 0, open: 0 })
    const again = await appFor(bob).request('/c/start', json({ toolkit: 'notion' }))

    expect(again.status).toBe(403)
    expect(((await again.json()) as { error: { code: string } }).error.code).toBe(
      'composio_team_membership_ended',
    )
    expect(await pendingConnections().countDocuments({ teamId: team, userId: bob })).toBe(0)
  })

  test('deleting the team revokes every member, including one with nothing connected yet', async () => {
    await seedTeam(team, [{ userId: alice }, { userId: bob }, { userId: carol }])
    const a = await connected(alice)
    const b = await connected(bob)
    const kept = await connected(alice, otherTeam)

    await hooks.teamDeleted(team)

    expect(sorted(deleted)).toEqual(sorted([a, b]))
    expect(await composioConnections().countDocuments({ teamId: team })).toBe(0)
    expect(await composioConnections().countDocuments({ composioAccountId: kept })).toBe(1)
    expect(await departures().countDocuments({ teamId: team })).toBe(3)
  })

  test('a provider failure keeps the request and retries with a growing wait until it succeeds', async () => {
    const account = await connected(alice)

    failDeletes = true
    await hooks.memberLeft(team, alice, 'team_leave')

    expect(await composioConnections().countDocuments({ composioAccountId: account })).toBe(0)
    const queued = await revocations().findOne({ _id: account })

    expect(queued).toMatchObject({ attempts: 1, teamId: team, userId: alice, via: 'team_leave' })
    expect(queued!.nextAttemptAt.getTime()).toBeGreaterThan(
      Date.now() + revocationBackoff(1) - 5_000,
    )
    expect(queued?.failedAt).toBeUndefined()

    // Not due yet: the sweep leaves it alone.
    failDeletes = false
    await store.sweep()
    expect(deleted).toEqual([])

    await revocations().updateOne({ _id: account }, { $set: { nextAttemptAt: new Date(0) } })
    await store.sweep()
    expect(deleted).toEqual([account])
    expect(await revocations().countDocuments({ _id: account })).toBe(0)
  })

  test('after the last attempt the request stays recorded as failed and is not retried', async () => {
    const account = await connected(alice)

    failDeletes = true
    await hooks.memberLeft(team, alice, 'team_leave')
    for (let i = 1; i < MAX_REVOCATION_ATTEMPTS; i++) {
      await revocations().updateOne({ _id: account }, { $set: { nextAttemptAt: new Date(0) } })
      await store.sweep()
    }
    const failed = await revocations().findOne({ _id: account })

    expect(failed?.attempts).toBe(MAX_REVOCATION_ATTEMPTS)
    expect(failed?.failedAt).toBeInstanceOf(Date)
    expect(JSON.stringify(failed)).not.toContain('secret upstream text')
    failDeletes = false
    await revocations().updateOne({ _id: account }, { $set: { nextAttemptAt: new Date(0) } })
    await store.sweep()
    expect(deleted).toEqual([])
  })

  test('departing twice is one request per account and keeps its attempt count', async () => {
    const account = await connected(alice)

    failDeletes = true
    await hooks.memberLeft(team, alice, 'team_leave')
    await hooks.memberLeft(team, alice, 'team_leave')
    await departPair(team, alice, 'team_leave')

    expect(await revocations().countDocuments({ _id: account })).toBe(1)
    expect((await revocations().findOne({ _id: account }))?.attempts).toBe(1)
    failDeletes = false
    await revocations().updateOne({ _id: account }, { $set: { nextAttemptAt: new Date(0) } })
    await hooks.memberLeft(team, alice, 'team_leave')
    await store.sweep()
    expect(deleted).toEqual([account])
  })

  test('a write holding the lock finishes first and is then removed: the departure never runs in its middle', async () => {
    let inside!: () => void
    const entered = new Promise<void>((resolve) => {
      inside = resolve
    })
    let departureDone = false
    const connection: ComposioConnection = {
      _id: new ObjectId(),
      teamId: team,
      userId: alice,
      space: 'personal',
      toolkit: 'notion',
      serviceName: 'Notion',
      composioUserId: `${team}:${alice}`,
      composioAccountId: `ca_dep${run}_locked`,
      authConfigId: 'ac_notion',
      identity: null,
      status: 'active',
      createdAt: new Date(),
      updatedAt: new Date(),
    }
    const write = withMemberLock(alice, async (session) => {
      await composioConnections().insertOne(connection, { session })
      inside()
      await Bun.sleep(300)
      expect(departureDone).toBe(false)
    })

    await entered
    const departure = departPair(team, alice, 'team_leave').then((result) => {
      departureDone = true

      return result
    })

    await write
    const result = await departure

    expect(result.accounts).toEqual([`ca_dep${run}_locked`])
    expect(await composioConnections().countDocuments({ _id: connection._id })).toBe(0)
    expect(await revocations().countDocuments({ _id: `ca_dep${run}_locked` })).toBe(1)
  })

  test('a connection started before leaving and finished after it is refused and revoked', async () => {
    const flow = await begin(alice)

    // The member leaves while the completion reads the account from the provider.
    duringGet = async () => {
      duringGet = undefined
      await hooks.memberLeft(team, alice, 'team_leave')
    }
    const late = await finish(flow)

    expect(late.status).toBeGreaterThanOrEqual(400)
    expect(await composioConnections().countDocuments({ teamId: team, userId: alice })).toBe(0)
    await store.sweep()
    expect(deleted).toContain(flow.accountId)
    expect(await pendingConnections().countDocuments({ _id: flow.state })).toBe(0)
  })

  test('an attempt an earlier build left open after the departure cannot become a connection', async () => {
    await hooks.memberLeft(team, alice, 'team_leave')
    const late: PendingConnection = {
      _id: 'state-from-an-earlier-build',
      teamId: team,
      userId: alice,
      toolkit: 'notion',
      serviceName: 'Notion',
      composioAccountId: `ca_dep${run}_old_build`,
      authConfigId: 'ac_notion',
      codeHash: new Bun.CryptoHasher('sha256').update('the-code').digest('hex'),
      expiresAt: new Date(Date.now() + 60_000),
      openedAt: new Date(),
    }

    accounts.set(late.composioAccountId, {
      status: 'ACTIVE',
      user_id: `${team}:${alice}`,
      toolkit: { slug: 'notion' },
      auth_config: { id: 'ac_notion' },
    })
    await pendingConnections().insertOne(late)
    const res = await appFor(alice).request(
      '/c/complete',
      json({ state: late._id, code: 'the-code' }),
    )

    expect(res.status).toBe(403)
    expect(await composioConnections().countDocuments({ teamId: team, userId: alice })).toBe(0)
    expect(deleted).toContain(late.composioAccountId)
  })

  test('a start in flight when the member leaves revokes the account it gets back', async () => {
    duringLink = async () => {
      duringLink = undefined
      await hooks.memberLeft(team, alice, 'team_leave')
    }
    const started = await appFor(alice).request('/c/start', json({ toolkit: 'notion' }))

    expect(started.status).toBe(404)
    expect(deleted).toEqual([`ca_dep${run}_${String(nextAccount)}`])
    expect(await pendingConnections().countDocuments({ teamId: team, userId: alice })).toBe(0)
  })

  test('ids in another case reach the same rows', async () => {
    const lower = await connected(alice)
    const upperApp = appFor(alice.toUpperCase(), team.toUpperCase())
    const list = (await (await upperApp.request('/c')).json()) as { connections: unknown[] }

    expect(list.connections).toHaveLength(1)
    // A row an earlier build stored as it received the ids.
    await composioConnections().insertOne({
      _id: new ObjectId(),
      teamId: team.toUpperCase(),
      userId: alice.toUpperCase(),
      space: 'personal',
      toolkit: 'notion',
      serviceName: 'Notion',
      composioUserId: `${team.toUpperCase()}:${alice.toUpperCase()}`,
      composioAccountId: `ca_dep${run}_upper`,
      authConfigId: 'ac_notion',
      identity: null,
      status: 'active',
      createdAt: new Date(),
      updatedAt: new Date(),
    })

    await hooks.memberLeft(team.toUpperCase(), ` ${alice.toUpperCase()}`, 'team_leave')

    expect(sorted(deleted)).toEqual(sorted([lower, `ca_dep${run}_upper`]))
    expect(
      await composioConnections().countDocuments({
        composioAccountId: { $in: [lower, `ca_dep${run}_upper`] },
      }),
    ).toBe(0)
    expect(await departures().countDocuments({ _id: `${team}:${alice}` })).toBe(1)
    expect(normalizeId(` ${alice.toUpperCase()}`)).toBe(alice)
  })

  test('joining the team again after leaving it allows new connections', async () => {
    await hooks.memberLeft(team, alice, 'team_leave')
    await seedTeam(team, [
      {
        userId: alice,
        joinedAt: new Date(Date.now() - 120_000),
        deletedAt: new Date(Date.now() - 60_000),
      },
    ])
    expect((await appFor(alice).request('/c/start', json({ toolkit: 'notion' }))).status).toBe(403)

    await seedTeam(team, [{ userId: alice, joinedAt: new Date(Date.now() + 1_000) }])
    expect((await appFor(alice).request('/c/start', json({ toolkit: 'notion' }))).status).toBe(200)
  })

  test('the sweep finishes a departure its hook never reached, and leaves unknown teams alone', async () => {
    const gone = await connected(alice)
    const stays = await connected(bob)
    const unknown = await connected(carol, otherTeam)

    await seedTeam(team, [{ userId: alice, deletedAt: new Date() }, { userId: bob }])
    await store.sweep()

    expect(deleted).toEqual([gone])
    expect(
      await composioConnections().countDocuments({ composioAccountId: { $in: [stays, unknown] } }),
    ).toBe(2)
    expect(await departures().findOne({ _id: `${team}:${alice}` })).toMatchObject({
      via: 'reconcile',
    })

    await seedTeam(team, [{ userId: bob }], new Date())
    await store.sweep()
    expect(sorted(deleted)).toEqual(sorted([gone, stays]))
  })

  test('a provider that fails never fails the membership change', async () => {
    await connected(alice)
    const broken = createComposioDepartures({
      request: () => Promise.reject(new Error('unreachable')),
      available: () => true,
    })

    failDeletes = true
    await expect(broken.memberLeft(team, alice, 'team_leave')).resolves.toBeUndefined()
    expect(await revocations().countDocuments({ teamId: team, userId: alice })).toBe(1)
  })
})

describe('the Nuphos code calls the revocation hooks', () => {
  const root = join(import.meta.dir, '..')
  const source = (path: string) => readFileSync(join(root, path), 'utf8')

  test('leaving and removal by an administrator go through the departing member', () => {
    expect(source('lib/byos/departing-member.ts')).toContain(
      'await revokeComposioOnDeparture(teamId, userId, by.via)',
    )
    expect(
      source('routes/teams/management.ts').match(/await revokeDepartedMember\(/gu),
    ).toHaveLength(2)
  })

  test('deleting the team, by its owner or by an operator, calls the team hook', () => {
    for (const path of ['lib/identity/team-removal.ts', 'lib/identity/directory-admin.ts']) {
      expect(source(path)).toContain(
        'if (result.modifiedCount > 0) await revokeComposioOnTeamDeletion(teamId)',
      )
    }
  })
})

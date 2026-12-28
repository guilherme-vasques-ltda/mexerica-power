import { afterAll, beforeAll, beforeEach, describe, expect, spyOn, test } from 'bun:test'
import { Hono } from 'hono'
import { ObjectId } from 'mongodb'

import { config } from '@/config'
import { closeDb, connectDb, db } from '@/lib/db'
import { revokeDepartedMember } from '@/lib/byos/departing-member'
import { AppError, errorHandler, notFoundHandler } from '@/lib/errors'
import { deleteTeamForAdmin } from '@/lib/identity/directory-admin'
import * as identity from '@/lib/identity/shared'
import { teams } from '@/lib/identity/shared'
import * as observability from '@/lib/observability'
import { deleteTeam } from '@/lib/identity/team-removal'

import { createComposioConnectionStore } from './composio-connection-flow'
import {
  createComposioConnectionRoutes,
  startComposioPendingSweep,
} from './composio-connection-routes'
import { withMemberLock } from './composio-connection-slots'
import { composioConnections, pendingConnections } from './composio-connections'
import { departures, normalizeId } from './composio-departure-marks'
import { departPair } from './composio-departure-pair'
import { createComposioDepartures } from './composio-departures'
import {
  canonicalizeSetupRequest,
  canonicalizeStoredIds,
  forgetCanonicalIds,
} from './composio-id-case'
import {
  departureRevoker,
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
  {
    status: string
    user_id: string
    toolkit: { slug: string }
    auth_config: { id: string }
    id?: string
    alias?: string
  }
>()
let deleted: string[] = []
let failDeletes = false
let nextAccount = 0
let duringLink: (() => Promise<void>) | undefined
let duringGet: (() => Promise<void>) | undefined

const request = <T>(method: string, path: string, body?: unknown): Promise<T> => {
  if (method === 'GET' && path === '/org/project/config') {
    return Promise.resolve({ mask_secret_keys_in_connected_account: true } as T)
  }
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
  owner = new ObjectId().toHexString(),
) {
  await teams().deleteOne({ _id: new ObjectId(id) })
  await teams().insertOne({
    _id: new ObjectId(id),
    name: 'Team',
    avatarUrl: '',
    ownerID: new ObjectId(owner),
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

/** Rows an earlier build stored: they name no team entry. */
async function legacyRows(name: string) {
  const accountId = `ca_dep${run}_${name}`
  const attempt = `ca_dep${run}_${name}_attempt`
  const state = `state-${name}-${run}`

  for (const id of [accountId, attempt]) {
    accounts.set(id, {
      status: 'ACTIVE',
      user_id: `${team}:${alice}`,
      toolkit: { slug: 'notion' },
      auth_config: { id: 'ac_notion' },
    })
  }
  await composioConnections().insertOne({
    _id: new ObjectId(),
    teamId: team,
    userId: alice,
    space: 'personal',
    toolkit: 'notion',
    serviceName: 'Notion',
    composioUserId: `${team}:${alice}`,
    composioAccountId: accountId,
    authConfigId: 'ac_notion',
    identity: null,
    status: 'active',
    createdAt: new Date(Date.now() + 3_600_000),
    updatedAt: new Date(),
  })
  await pendingConnections().insertOne({
    _id: state,
    teamId: team,
    userId: alice,
    toolkit: 'notion',
    serviceName: 'Notion',
    composioAccountId: attempt,
    authConfigId: 'ac_notion',
    codeHash: new Bun.CryptoHasher('sha256').update('the-code').digest('hex'),
    expiresAt: new Date(Date.now() + 60_000),
    openedAt: new Date(Date.now() + 3_600_000),
  })

  return {
    accountId,
    attempt,
    complete: () => appFor(alice).request('/c/complete', json({ state, code: 'the-code' })),
  }
}

describe.skipIf(!mongoEnabled)('catalog revocation when a membership ends (MEP-187)', () => {
  beforeAll(async () => {
    await connectDb()
    config.agent.publicBackendUrl = 'https://api.example.test'
    // The sweep works on the whole queue: what earlier runs left must not reach this one.
    await pendingConnections().deleteMany({ cancelled: true })
    await revocations().deleteMany({})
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
      .deleteMany({ _id: { $in: [alice, bob, carol, carol.toUpperCase()] } } as never)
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
    await hooks.sweep()
    expect(deleted).toEqual([])

    await revocations().updateOne({ _id: account }, { $set: { nextAttemptAt: new Date(0) } })
    await hooks.sweep()
    expect(deleted).toEqual([account])
    expect(await revocations().countDocuments({ _id: account })).toBe(0)
  })

  test('after the last attempt the request stays recorded as failed and is not retried', async () => {
    const account = await connected(alice)

    failDeletes = true
    await hooks.memberLeft(team, alice, 'team_leave')
    for (let i = 1; i < MAX_REVOCATION_ATTEMPTS; i++) {
      await revocations().updateOne({ _id: account }, { $set: { nextAttemptAt: new Date(0) } })
      await hooks.sweep()
    }
    const failed = await revocations().findOne({ _id: account })

    expect(failed?.attempts).toBe(MAX_REVOCATION_ATTEMPTS)
    expect(failed?.failedAt).toBeInstanceOf(Date)
    expect(JSON.stringify(failed)).not.toContain('secret upstream text')
    failDeletes = false
    await revocations().updateOne({ _id: account }, { $set: { nextAttemptAt: new Date(0) } })
    await hooks.sweep()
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
    await hooks.sweep()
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
    await hooks.sweep()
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
    await hooks.sweep()

    expect(deleted).toEqual([gone])
    expect(
      await composioConnections().countDocuments({ composioAccountId: { $in: [stays, unknown] } }),
    ).toBe(2)
    expect(await departures().findOne({ _id: `${team}:${alice}` })).toMatchObject({
      via: 'reconcile',
    })

    await seedTeam(team, [{ userId: bob }], new Date())
    await hooks.sweep()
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

  test('a hook that arrives after the member joined again ends only the old membership', async () => {
    const first = new Date(Date.now() - 120_000)

    await seedTeam(team, [{ userId: alice, joinedAt: first }])
    const old = await connected(alice)

    await Bun.sleep(5)
    const rejoined = new Date()

    await seedTeam(team, [
      { userId: alice, joinedAt: first, deletedAt: new Date(rejoined.getTime() - 1) },
      { userId: alice, joinedAt: rejoined },
    ])
    await Bun.sleep(5)
    const fresh = await connected(alice)

    await hooks.memberLeft(team, alice, 'team_leave')

    expect(deleted).toEqual([old])
    expect(await composioConnections().countDocuments({ composioAccountId: fresh })).toBe(1)
    expect((await appFor(alice).request('/c/start', json({ toolkit: 'notion' }))).status).toBe(200)
  })

  test('a server stopped before the hook, with the member back before the sweep, still revokes the old credential', async () => {
    const first = new Date(Date.now() - 120_000)

    await seedTeam(team, [{ userId: alice, joinedAt: first }])
    const old = await connected(alice)
    const waiting = await begin(alice)

    await Bun.sleep(5)
    const rejoined = new Date()

    await seedTeam(team, [
      { userId: alice, joinedAt: first, deletedAt: new Date(rejoined.getTime() - 1) },
      { userId: alice, joinedAt: rejoined },
    ])
    await Bun.sleep(5)
    const fresh = await connected(alice)

    await hooks.sweep()

    expect(sorted(deleted)).toEqual(sorted([old, waiting.accountId]))
    expect(await composioConnections().countDocuments({ composioAccountId: fresh })).toBe(1)
    expect(await revocations().countDocuments({ teamId: team })).toBe(0)
    await hooks.sweep()
    expect(sorted(deleted)).toEqual(sorted([old, waiting.accountId]))
  })

  test('an attempt stored with ids in another case is found at the provider under them and revoked', async () => {
    const TEAM = team.toUpperCase()
    const ALICE = alice.toUpperCase()
    const accountId = `ca_dep${run}_upper_attempt`
    const state = `state-upper-${run}`

    accounts.set(accountId, {
      status: 'ACTIVE',
      user_id: `${TEAM}:${ALICE}`,
      toolkit: { slug: 'notion' },
      auth_config: { id: 'ac_notion' },
      id: accountId,
      alias: 'mx-upper',
    })
    await pendingConnections().insertOne({
      _id: state,
      teamId: TEAM,
      userId: ALICE,
      toolkit: 'notion',
      serviceName: 'Notion',
      composioAccountId: accountId,
      authConfigId: 'ac_notion',
      personalKey: true,
      personalKeyAlias: 'mx-upper',
      personalKeyCodeHash: 'hash',
      expiresAt: new Date(Date.now() + 60_000),
      openedAt: new Date(),
    })
    await canonicalizeStoredIds()
    expect(await pendingConnections().findOne({ _id: state })).toMatchObject({
      teamId: TEAM,
      userId: ALICE,
    })

    await hooks.memberLeft(team, alice, 'team_leave')

    expect(deleted).toEqual([accountId])
    expect(await pendingConnections().countDocuments({ _id: state })).toBe(0)
  })

  test('with the catalog off, the periodic sweep still finishes departures', async () => {
    const account = await connected(alice)

    await seedTeam(team, [{ userId: alice, deletedAt: new Date() }])
    const catalog: string[] = []
    const stop = startComposioPendingSweep(
      {
        sweep: () => {
          catalog.push('sweep')

          return Promise.resolve()
        },
        departures: hooks.sweep,
        ready: () => Promise.resolve(),
        flags: { ...flags, mexericaComposioCatalog: false },
      },
      0,
    )

    for (let i = 0; i < 100 && !deleted.length; i++) await Bun.sleep(20)
    stop()
    expect(catalog).toEqual([])
    expect(deleted).toEqual([account])
    expect(await composioConnections().countDocuments({ teamId: team, userId: alice })).toBe(0)
  })

  test('each request is leased when it is taken, and only the holder of its lease finishes it', async () => {
    const LEASE_MS = 5 * 60 * 1000
    const [first, second] = [`ca_dep${run}_lease_a`, `ca_dep${run}_lease_b`]

    for (const [i, id] of [first, second].entries()) {
      await revocations().insertOne({
        _id: id,
        teamId: team,
        userId: alice,
        via: 'team_leave',
        attempts: 0,
        nextAttemptAt: new Date(i),
        createdAt: new Date(),
      })
    }
    const calls: string[] = []
    let secondLease = 0
    const started = Date.now()
    const revoker = departureRevoker(async (id) => {
      calls.push(id)
      if (id === first) {
        expect((await revocations().findOne({ _id: second }))?.leaseId).toBeUndefined()
        await Bun.sleep(300)
        // Another replica took it over meanwhile.
        await revocations().updateOne({ _id: id }, { $set: { leaseId: 'another-replica' } })
      } else {
        secondLease = (await revocations().findOne({ _id: id }))!.nextAttemptAt.getTime()
      }
    })

    await revoker.processRevocations([first, second], 2)

    expect(calls).toEqual([first, second])
    expect(secondLease).toBeGreaterThanOrEqual(started + 300 + LEASE_MS)
    expect(await revocations().findOne({ _id: first })).toMatchObject({
      leaseId: 'another-replica',
    })
    expect(await revocations().countDocuments({ _id: second })).toBe(0)
  })

  test('ids stored in another case are rewritten, keeping a removed member blocked and one setup request', async () => {
    const members = db().collection<{ _id: string; revision: number; removedAt?: Date }>(
      'mexerica_composio_members',
    )
    const setup = db().collection('mexerica_composio_setup_requests')
    const CAROL = carol.toUpperCase()
    const TEAM = team.toUpperCase()

    await members.insertOne({ _id: CAROL, revision: 3, removedAt: new Date() })
    await setup.deleteMany({ userId: { $in: [carol, CAROL] } })
    await setup.insertMany([
      { teamId: TEAM, userId: CAROL, toolkit: 'notion', requestedAt: new Date() },
      { teamId: team, userId: carol, toolkit: 'notion', requestedAt: new Date() },
      { teamId: TEAM, userId: CAROL, toolkit: 'slack', requestedAt: new Date() },
    ])

    await canonicalizeStoredIds()

    expect(await members.findOne({ _id: CAROL })).toBeNull()
    expect((await members.findOne({ _id: carol }))?.removedAt).toBeInstanceOf(Date)
    const rows = await setup.find({ userId: { $in: [carol, CAROL] } }).toArray()

    expect(
      sorted(
        rows.map((row) => `${String(row.teamId)}:${String(row.userId)}:${String(row.toolkit)}`),
      ),
    ).toEqual(sorted([`${team}:${carol}:notion`, `${team}:${carol}:slack`]))
    expect((await appFor(carol).request('/c/start', json({ toolkit: 'notion' }))).status).toBe(404)
    await setup.deleteMany({ userId: carol })
  })

  test('leaving and removal by an administrator, through the departing member, queue that team only', async () => {
    const apiKey = config.byos.composio.apiKey

    Object.assign(config.byos.composio, { apiKey: '' })
    try {
      const leaving = await connected(alice)
      const removed = await connected(bob)
      const elsewhere = await connected(alice, otherTeam)

      await seedTeam(team, [
        { userId: alice, deletedAt: new Date() },
        { userId: bob, deletedAt: new Date() },
      ])
      await revokeDepartedMember(team, alice, { actorUserId: alice, via: 'team_leave' })
      await revokeDepartedMember(team, bob, { actorUserId: carol, via: 'team_removal' })

      expect(await revocations().findOne({ _id: leaving })).toMatchObject({
        teamId: team,
        userId: alice,
        via: 'team_leave',
      })
      expect(await revocations().findOne({ _id: removed })).toMatchObject({
        teamId: team,
        userId: bob,
        via: 'team_removal',
      })
      expect(await composioConnections().countDocuments({ teamId: team })).toBe(0)
      expect(await composioConnections().countDocuments({ composioAccountId: elsewhere })).toBe(1)
      expect(await revocations().countDocuments({ _id: elsewhere })).toBe(0)
      await hooks.sweep()
      expect(sorted(deleted)).toEqual(sorted([leaving, removed]))
    } finally {
      Object.assign(config.byos.composio, { apiKey })
    }
  })

  test('deleting the team, by its owner or by an operator, queues every member of that team only', async () => {
    const apiKey = config.byos.composio.apiKey
    const owner = new ObjectId().toHexString()

    Object.assign(config.byos.composio, { apiKey: '' })
    try {
      const a = await connected(alice)
      const b = await connected(bob)
      const kept = await connected(alice, otherTeam)

      await seedTeam(team, [{ userId: alice }, { userId: bob }], undefined, owner)
      expect(await deleteTeam(team, owner)).toBe('deleted')

      expect(
        sorted((await revocations().find({ teamId: team }).toArray()).map((row) => row._id)),
      ).toEqual(sorted([a, b]))
      expect(await revocations().countDocuments({ teamId: team, via: 'team_deleted' })).toBe(2)
      expect(await composioConnections().countDocuments({ composioAccountId: kept })).toBe(1)

      const c = await connected(carol, otherTeam)

      await seedTeam(otherTeam, [{ userId: alice }, { userId: carol }])
      expect(await deleteTeamForAdmin(otherTeam)).toBe('deleted')
      expect(
        sorted((await revocations().find({ teamId: otherTeam }).toArray()).map((row) => row._id)),
      ).toEqual(sorted([kept, c]))
      expect(await composioConnections().countDocuments({ teamId: otherTeam })).toBe(0)
    } finally {
      Object.assign(config.byos.composio, { apiKey })
    }
  })

  test('an attempt opened before leaving, finished after joining again and before the late hook, is refused and revoked', async () => {
    const first = new Date(Date.now() - 120_000)

    await seedTeam(team, [{ userId: alice, joinedAt: first }])
    const flow = await begin(alice)

    await seedTeam(team, [
      { userId: alice, joinedAt: first, deletedAt: new Date() },
      { userId: alice, joinedAt: new Date(Date.now() + 1_000) },
    ])
    const late = await finish(flow)

    expect(late.status).toBe(403)
    expect(await composioConnections().countDocuments({ teamId: team, userId: alice })).toBe(0)
    await hooks.memberLeft(team, alice, 'team_leave')
    await hooks.sweep()
    expect(deleted).toEqual([flow.accountId])
    expect(await pendingConnections().countDocuments({ _id: flow.state })).toBe(0)
  })

  test('replica clocks running in opposite directions change nothing: memberships are told apart by entry, not by time', async () => {
    const ahead = new Date(Date.now() + 3_600_000)
    const behind = new Date(Date.now() - 3_600_000)

    // Alice: joined on a replica an hour ahead, out with no hook, back on one an hour behind.
    await seedTeam(team, [
      { userId: alice, joinedAt: ahead },
      { userId: bob, joinedAt: ahead },
    ])
    const old = await connected(alice)

    await seedTeam(team, [
      { userId: alice, joinedAt: ahead, deletedAt: new Date() },
      { userId: alice, joinedAt: behind },
      { userId: bob, joinedAt: ahead, deletedAt: new Date() },
    ])
    const fresh = await connected(alice)

    await hooks.memberLeft(team, alice, 'team_leave')
    expect(deleted).toEqual([old])
    expect(await composioConnections().countDocuments({ composioAccountId: fresh })).toBe(1)
    expect((await composioConnections().findOne({ composioAccountId: fresh }))?.membership).toBe(1)

    // Bob: the departure is marked now, then he joins again with an entry dated an hour earlier.
    await hooks.memberLeft(team, bob, 'team_removal')
    await seedTeam(team, [
      { userId: alice, joinedAt: ahead, deletedAt: new Date() },
      { userId: alice, joinedAt: behind },
      { userId: bob, joinedAt: ahead, deletedAt: new Date() },
      { userId: bob, joinedAt: behind },
    ])
    const back = await connected(bob)

    await hooks.sweep()
    expect(deleted).toEqual([old])
    expect(
      await composioConnections().countDocuments({ composioAccountId: { $in: [fresh, back] } }),
    ).toBe(2)
  })

  test('two replicas moving the same setup request to the stored form keep it', async () => {
    const setup = db().collection<{ teamId: string; userId: string; toolkit: string }>(
      'mexerica_composio_setup_requests',
    )
    const CAROL = carol.toUpperCase()

    await setup.deleteMany({ userId: { $in: [carol, CAROL] } })
    const { insertedId } = await setup.insertOne({
      teamId: team.toUpperCase(),
      userId: CAROL,
      toolkit: 'notion',
    })
    // The slower replica read the request before the faster one moved it.
    const stale = (await setup.findOne({ _id: insertedId }))!

    await canonicalizeStoredIds()
    await canonicalizeSetupRequest(stale)
    await Promise.all([canonicalizeSetupRequest(stale), canonicalizeStoredIds()])

    expect(await setup.find({ userId: { $in: [carol, CAROL] } }).toArray()).toEqual([
      { _id: insertedId, teamId: team, userId: carol, toolkit: 'notion' },
    ])
    await setup.deleteMany({ userId: carol })
  })

  test('moving a setup request never deletes one that collides only with another team under the first index', async () => {
    const setup = db().collection<{ teamId: string; userId: string; toolkit: string }>(
      'mexerica_composio_setup_requests',
    )
    const toolkit = `legacy${run}`
    const legacyIndex = () =>
      setup.createIndex(
        { userId: 1, toolkit: 1 },
        { unique: true, partialFilterExpression: { toolkit } },
      )
    const mine = () => setup.find({ toolkit }).sort({ teamId: 1 }).toArray()

    try {
      await legacyIndex()
      await setup.insertOne({ teamId: otherTeam, userId: carol, toolkit })
      const { insertedId } = await setup.insertOne({
        teamId: team.toUpperCase(),
        userId: carol.toUpperCase(),
        toolkit,
      })
      const stale = (await setup.findOne({ _id: insertedId }))!

      // A replica still on the first index: the clash is with another team, not a twin.
      await expect(canonicalizeSetupRequest(stale)).rejects.toMatchObject({ code: 11000 })
      expect(await mine()).toHaveLength(2)

      await canonicalizeStoredIds()
      expect((await mine()).map((row) => [row.teamId, row.userId])).toEqual(
        [
          [otherTeam, carol],
          [team, carol],
        ].toSorted((a, b) => a[0]!.localeCompare(b[0]!)),
      )
    } finally {
      await setup.dropIndex('userId_1_toolkit_1').catch(() => undefined)
      await setup.deleteMany({ toolkit })
    }
  })

  test('the first listing after a start finds rows an earlier build stored in another case', async () => {
    const accountId = await connected(alice)

    await composioConnections().updateOne(
      { composioAccountId: accountId },
      { $set: { teamId: team.toUpperCase(), userId: alice.toUpperCase() } },
    )
    forgetCanonicalIds()
    const list = (await (await appFor(alice).request('/c')).json()) as { connections: unknown[] }

    expect(list.connections).toHaveLength(1)
  })

  test('a failed reconcile is logged without data and the queued revocations still go out', async () => {
    const accountId = await connected(alice)
    const events: unknown[][] = []
    const failing = spyOn(identity, 'teams').mockImplementation(
      () => ({ findOne: () => Promise.reject(new Error('down')) }) as never,
    )
    const logs = spyOn(observability, 'logEvent').mockImplementation((...args: unknown[]) => {
      events.push(args)
    })

    await revocations().insertOne({
      _id: accountId,
      teamId: team,
      userId: alice,
      via: 'team_leave',
      attempts: 0,
      nextAttemptAt: new Date(0),
      createdAt: new Date(),
    })
    try {
      await hooks.sweep()
    } finally {
      failing.mockRestore()
      logs.mockRestore()
    }

    expect(deleted).toContain(accountId)
    const failed = events.filter((event) => event[1] === 'composio.departure.sweep_failed')

    expect(failed).toEqual([
      ['warn', 'composio.departure.sweep_failed', { step: 'reconcile', errorName: 'Error' }],
    ])
    expect(events.some((event) => event[1] === 'composio.departure.sweep_done')).toBe(false)
  })

  test('a sweep that finishes says so, even with no pair to clean', async () => {
    const events: unknown[][] = []
    const logs = spyOn(observability, 'logEvent').mockImplementation((...args: unknown[]) => {
      events.push(args)
    })

    try {
      await hooks.sweep()
    } finally {
      logs.mockRestore()
    }

    expect(
      events.filter((event) => String(event[1]).startsWith('composio.departure.sweep')),
    ).toEqual([['info', 'composio.departure.sweep_done', { pairs: 0, revoking: true }]])
  })

  test('an attempt an earlier build stored with ids in another case can still be completed', async () => {
    const TEAM = team.toUpperCase()
    const ALICE = alice.toUpperCase()
    const accountId = `ca_dep${run}_upper_complete`
    const state = `state-upper-complete-${run}`

    accounts.set(accountId, {
      status: 'ACTIVE',
      user_id: `${TEAM}:${ALICE}`,
      toolkit: { slug: 'notion' },
      auth_config: { id: 'ac_notion' },
    })
    await pendingConnections().insertOne({
      _id: state,
      teamId: TEAM,
      userId: ALICE,
      toolkit: 'notion',
      serviceName: 'Notion',
      composioAccountId: accountId,
      authConfigId: 'ac_notion',
      codeHash: new Bun.CryptoHasher('sha256').update('the-code').digest('hex'),
      expiresAt: new Date(Date.now() + 60_000),
      openedAt: new Date(),
    })

    const res = await appFor(alice).request('/c/complete', json({ state, code: 'the-code' }))

    expect(res.status).toBe(200)
    expect(await composioConnections().findOne({ composioAccountId: accountId })).toMatchObject({
      teamId: team,
      userId: alice,
      composioUserId: `${TEAM}:${ALICE}`,
    })
    expect(deleted).toEqual([])
  })

  test('rows from before this version belong to the only entry the member ever had', async () => {
    await seedTeam(team, [{ userId: alice }])
    const legacy = await legacyRows('legacy_single')

    await hooks.sweep()
    expect(deleted).toEqual([])
    expect(
      await composioConnections().findOne({ composioAccountId: legacy.accountId }),
    ).toMatchObject({ membership: 0 })
    expect((await legacy.complete()).status).toBe(200)
    expect(
      await composioConnections().findOne({ composioAccountId: legacy.attempt }),
    ).toMatchObject({ membership: 0 })

    await seedTeam(team, [{ userId: alice, deletedAt: new Date() }, { userId: alice }])
    const fresh = await connected(alice)

    await hooks.sweep()
    expect(sorted(deleted)).toEqual(sorted([legacy.accountId, legacy.attempt]))
    expect(await composioConnections().countDocuments({ composioAccountId: fresh })).toBe(1)
  })

  test('once the member joined again, rows from before this version are revoked, whatever their dates say', async () => {
    await seedTeam(team, [{ userId: alice, deletedAt: new Date() }, { userId: alice }])
    const fresh = await connected(alice)
    const legacy = await legacyRows('legacy_rejoined')

    expect((await legacy.complete()).status).toBe(403)
    await hooks.sweep()
    expect(sorted(deleted)).toEqual(sorted([legacy.accountId, legacy.attempt]))
    expect(await composioConnections().countDocuments({ composioAccountId: fresh })).toBe(1)
  })

  test('two entries with the same join time are told apart by their place in the record', async () => {
    const joinedAt = new Date()

    await seedTeam(team, [{ userId: alice, joinedAt }])
    const old = await connected(alice)
    const flow = await begin(alice)

    await seedTeam(team, [
      { userId: alice, joinedAt, deletedAt: new Date() },
      { userId: alice, joinedAt },
    ])
    expect((await finish(flow)).status).toBe(403)
    const fresh = await connected(alice)

    await hooks.memberLeft(team, alice, 'team_leave')
    expect(sorted(deleted)).toEqual(sorted([old, flow.accountId]))
    expect((await composioConnections().findOne({ composioAccountId: fresh }))?.membership).toBe(1)
  })
})

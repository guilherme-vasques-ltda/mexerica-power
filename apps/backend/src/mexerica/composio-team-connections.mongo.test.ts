import { afterAll, beforeAll, beforeEach, describe, expect, test } from 'bun:test'
import { Hono } from 'hono'
import { Collection, ObjectId } from 'mongodb'

import { config } from '@/config'
import { closeDb, connectDb, db } from '@/lib/db'
import { AppError, errorHandler, notFoundHandler } from '@/lib/errors'
import { teams } from '@/lib/identity/shared'

import { catalogConnectionKey, createCatalogActions } from './composio-actions'
import { createComposioConnectionStore } from './composio-connection-flow'
import { createComposioConnectionRoutes } from './composio-connection-routes'
import { markMemberRemoved, reserveSlot } from './composio-connection-slots'
import {
  MAX_CONNECTIONS_PER_TEAM,
  MAX_PENDING_PER_MEMBER,
  composioConnections,
} from './composio-connections'
import { departPair } from './composio-departure-pair'
import { reconcileDepartures } from './composio-departures'
import { assertCurrentConnection } from './composio-google-migrated'
import { revocations } from './composio-revocation-queue'
import {
  composioTeamNameSource,
  listedTeamConnections,
  teamRowUsable,
} from './composio-team-connections'
import { teamConnectionNameRoutes } from './connection-name-routes'
import { connectionNames } from './connection-names'
import { managedConnections } from './connection-policy-routes'
import { mongoConnectionPolicyStore } from './connection-policy-store'
import { MEXERICA_TEAM_DATA } from './team-data/registry'

import type { CatalogBot } from './composio-actions'
import type { ComposioConnection } from './composio-connections'
import type { ConnectionPolicyStore } from './connection-policy-store'
import type { TeamAuthVariables } from '@/middleware/auth'

const mongoEnabled = Boolean(process.env.TEST_MONGODB_URI)
const team = new ObjectId().toHexString()
const admin = new ObjectId().toHexString()
const member = new ObjectId().toHexString()
const outsider = new ObjectId().toHexString()
const originalPublicBackendUrl = config.agent.publicBackendUrl
const originalTeamFlag = config.byos.mexericaComposioTeam
const originalCatalogFlag = config.byos.mexericaComposioCatalog
const originalNamesFlag = config.byos.mexericaConnectionNames

type Account = {
  status: string
  user_id: string
  toolkit: { slug: string }
  auth_config: { id: string }
  state?: { val?: { displayName?: string } }
}

let accounts = new Map<string, Account>()
let deleted: string[] = []
let executed: string[] = []
let nextAccount = 0
let identityForNext: string | undefined
let onAccountDelete: ((id: string) => Promise<void>) | undefined
/** Runs while the provider is asked, before anything is reserved or adopted. */
let onProviderAsked: (() => Promise<void>) | undefined
/** Runs while the provider makes the sign-in link, after the attempt is reserved. */
let onLinkMade: (() => Promise<void>) | undefined

const request = <T>(method: string, path: string, body?: unknown): Promise<T> => {
  if (method === 'POST' && path === '/connected_accounts/link') {
    const { user_id, auth_config_id } = body as { user_id: string; auth_config_id: string }
    const id = `ca_team${String(++nextAccount)}`
    const hook = onLinkMade

    onLinkMade = undefined
    if (hook) return hook().then(() => request<T>(method, path, body))

    accounts.set(id, {
      status: 'INITIATED',
      user_id,
      toolkit: { slug: auth_config_id.replace(/^ac_/u, '') },
      auth_config: { id: auth_config_id },
      ...(identityForNext ? { state: { val: { displayName: identityForNext } } } : {}),
    })

    return Promise.resolve({
      redirect_url: `https://connect.composio.dev/link/${id}`,
      connected_account_id: id,
    } as T)
  }
  if (method === 'GET' && path === '/tools/NOTION_SEARCH') {
    return Promise.resolve({
      slug: 'NOTION_SEARCH',
      toolkit: { slug: 'notion' },
      tags: ['readOnlyHint'],
    } as T)
  }
  if (method === 'POST' && path.startsWith('/tools/execute/')) {
    executed.push((body as { connected_account_id: string }).connected_account_id)

    return Promise.resolve({ successful: true, data: { ok: true } } as T)
  }
  const match = /^\/connected_accounts\/(.+)$/u.exec(path)

  if (match?.[1]) {
    const id = decodeURIComponent(match[1])

    if (method === 'DELETE') {
      deleted.push(id)
      accounts.delete(id)

      return (onAccountDelete?.(id) ?? Promise.resolve()).then(() => ({}) as T)
    }
    const account = accounts.get(id)

    if (onProviderAsked) return onProviderAsked().then(() => request<T>(method, path, body))

    return account
      ? Promise.resolve(account as unknown as T)
      : Promise.reject(
          new AppError(404, 'composio_request_failed', 'missing', { upstreamStatus: 404 }),
        )
  }

  return Promise.reject(new Error(`unexpected ${method} ${path}`))
}

const catalog = {
  findService: async (slug: string) => {
    await onProviderAsked?.()

    return {
      slug,
      name: slug[0]!.toUpperCase() + slug.slice(1),
      description: '',
      logoUrl: null,
      authState: 'composio_managed' as const,
    }
  },
}
const flags = {
  mexericaComposioCatalog: true,
  mexericaConnectionNames: true,
  mexericaComposioTeam: true,
  composio: { apiKey: 'test-key' },
}
const store = createComposioConnectionStore({
  request,
  catalog,
  authConfigId: (slug: string) => Promise.resolve(`ac_${slug}`),
})
const routes = createComposioConnectionRoutes(flags, store)
const offRoutes = createComposioConnectionRoutes({ ...flags, mexericaComposioTeam: false }, store)

/** Reads like the real store; a hook may run right as the dispatch reads the permission. */
let onDispatchRead: (() => Promise<void>) | undefined
let reads = 0
const policies: ConnectionPolicyStore = {
  read: async (pair) => {
    if (++reads === 2 && onDispatchRead) await onDispatchRead()

    return mongoConnectionPolicyStore.read(pair)
  },
  save: (...args) => mongoConnectionPolicyStore.save(...args),
}
const actions = createCatalogActions({ request, store: policies })

function appFor(
  userId: string,
  role: 'ADMINISTRATOR' | 'EDITOR',
  teamRoutes = routes,
  teamId = team,
) {
  const app = new Hono<{ Variables: TeamAuthVariables }>()

  app.onError(errorHandler)
  app.notFound(notFoundHandler)
  app.use('*', async (c, next) => {
    c.set('userId', userId)
    c.set('teamId', teamId)
    c.set('teamRole', role)
    c.set('sessionId', 'session')
    await next()
  })
  app.route('/c', teamRoutes.team)
  app.route('/public', teamRoutes.callback)

  return app
}

function teamApp(userId: string, role: 'ADMINISTRATOR' | 'EDITOR' = 'ADMINISTRATOR') {
  return appFor(userId, role)
}

const json = (body: unknown, method = 'POST') => ({
  method,
  headers: { 'Content-Type': 'application/json' },
  body: JSON.stringify(body),
})

async function connectTeam(options: { identity?: string; reconnect?: string; by?: string } = {}) {
  const app = teamApp(options.by ?? admin)

  identityForNext = options.identity
  const started = await app.request(
    '/c/team/start',
    json({ toolkit: 'notion', ...(options.reconnect ? { reconnect: options.reconnect } : {}) }),
  )

  expect(started.status).toBe(200)
  const { state, authorizeUrl } = (await started.json()) as { state: string; authorizeUrl: string }
  const accountId = authorizeUrl.split('/').pop()!

  accounts.get(accountId)!.status = 'ACTIVE'
  const page = await (await app.request(`/public/callback?state=${state}&status=success`)).text()
  const code = /code=([A-Za-z0-9_-]+)/u.exec(page)?.[1]

  expect(code).toBeString()

  return { app, state, code: code!, accountId }
}

async function teamConnection(options: { identity?: string; by?: string } = {}) {
  const flow = await connectTeam(options)
  const done = await flow.app.request(
    '/c/team/complete',
    json({ state: flow.state, code: flow.code }),
  )

  expect(done.status).toBe(200)
  const view = (await done.json()) as { id: string }

  return { ...flow, id: view.id }
}

const revisionOf = async (id: string) =>
  (await composioConnections().findOne({ _id: new ObjectId(id) }))?.listRevision ?? 0

/** Saves a list read at this revision; without one, from the list as it is now. */
const listMembers = async (id: string, list: string[], userId = admin, revision?: number) =>
  teamApp(userId).request(
    `/c/team/${id}/members`,
    json({ memberAllowList: list, listRevision: revision ?? (await revisionOf(id)) }, 'PATCH'),
  )

const botOf = (owner: string): CatalogBot => ({
  teamId: team,
  ownerUserId: owner,
  botId: `bot-${owner}`,
  stillAllowed: () => Promise.resolve(true),
})

function namesApp(userId: string, role: 'ADMINISTRATOR' | 'EDITOR') {
  const app = new Hono<{ Variables: TeamAuthVariables }>()

  app.onError(errorHandler)
  app.use('*', async (c, next) => {
    c.set('userId', userId)
    c.set('teamId', team)
    c.set('teamRole', role)
    await next()
  })
  app.route('/n', teamConnectionNameRoutes)

  return app
}

const namedIds = async (userId: string, role: 'ADMINISTRATOR' | 'EDITOR' = 'EDITOR') =>
  (
    (await (await namesApp(userId, role).request('/n/composio-notion')).json()) as {
      connections: { id: string }[]
    }
  ).connections.map((each) => each.id)

async function nameIt(id: string, name: string) {
  const named = new Hono<{ Variables: TeamAuthVariables }>()

  named.onError(errorHandler)
  named.use('*', async (c, next) => {
    c.set('userId', admin)
    c.set('teamId', team)
    c.set('teamRole', 'ADMINISTRATOR')
    await next()
  })
  named.route('/n', teamConnectionNameRoutes)
  const res = await named.request('/n/composio-notion', json({ id, name, revision: 0 }, 'PATCH'))

  expect(res.status).toBe(204)
}

async function release(id: string, owner = member) {
  const pair = { teamId: team, botId: botOf(owner).botId, connection: catalogConnectionKey(id) }

  await mongoConnectionPolicyStore.save(pair, { mode: 'all', effects: [] }, 0, owner)
}

const run = (id: string, owner = member) =>
  actions.execute(botOf(owner), { connection: id, action: 'NOTION_SEARCH', arguments: {} })

const errorCode = (promise: Promise<unknown>) =>
  promise.then(
    () => 'ran',
    (error: unknown) => (error instanceof AppError ? error.code : String(error)),
  )

async function seedMembers(
  entries: { userId: string; ended?: boolean; role?: 'ADMINISTRATOR' | 'MEMBER' }[],
) {
  await teams().deleteOne({ _id: new ObjectId(team) })
  await teams().insertOne({
    _id: new ObjectId(team),
    name: 'Team',
    avatarUrl: '',
    ownerID: new ObjectId(),
    contactEmails: [],
    members: entries.map((entry) => ({
      userId: new ObjectId(entry.userId),
      role: entry.role ?? (entry.userId === admin ? 'ADMINISTRATOR' : 'MEMBER'),
      joinedAt: new Date(0),
      ...(entry.ended ? { deletedAt: new Date() } : {}),
    })),
    createdAt: new Date(),
    updatedAt: new Date(),
  } as never)
}

async function clean() {
  await teams().deleteOne({ _id: new ObjectId(team) })
  await composioConnections().deleteMany({ teamId: team })
  await db().collection('mexerica_composio_connection_pending').deleteMany({ teamId: team })
  await db().collection('mexerica_connection_policies').deleteMany({ teamId: team })
  await db().collection('mexerica_composio_departures').deleteMany({ teamId: team })
  await revocations().deleteMany({ teamId: team })
  await db()
    .collection('mexerica_composio_members')
    .deleteMany({ _id: { $in: [admin, member, outsider, `team:${team}`] } } as never)
  await db()
    .collection('mexerica_connection_names')
    .deleteMany({ _id: { $regex: `(?:^team:${team}:|^personal:${admin}:)` } } as never)
}

describe.skipIf(!mongoEnabled)('team catalog connections (C6a) with MongoDB', () => {
  beforeAll(async () => {
    await connectDb()
    config.agent.publicBackendUrl = 'https://api.example.test'
  })

  beforeEach(async () => {
    accounts = new Map()
    deleted = []
    executed = []
    identityForNext = undefined
    onAccountDelete = undefined
    onProviderAsked = undefined
    onLinkMade = undefined
    onDispatchRead = undefined
    reads = 0
    config.byos.mexericaComposioTeam = true
    config.byos.mexericaComposioCatalog = true
    await clean()
    await seedMembers([{ userId: admin }, { userId: member }])
  })

  afterAll(async () => {
    Object.assign(config.agent, { publicBackendUrl: originalPublicBackendUrl })
    config.byos.mexericaComposioTeam = originalTeamFlag
    config.byos.mexericaComposioCatalog = originalCatalogFlag
    config.byos.mexericaConnectionNames = originalNamesFlag
    await clean()
    await closeDb()
  })

  test('with the switch off the team routes are not there and a team row stays put', async () => {
    const { id } = await teamConnection()
    const off = appFor(admin, 'ADMINISTRATOR', offRoutes)

    expect((await off.request('/c/team')).status).toBe(404)
    expect((await off.request('/c/team/start', json({ toolkit: 'notion' }))).status).toBe(404)
    expect((await off.request(`/c/team/${id}`, { method: 'DELETE' })).status).toBe(404)
    expect((await off.request(`/c/${id}`, { method: 'DELETE' })).status).toBe(404)
    expect(await composioConnections().countDocuments({ _id: new ObjectId(id) })).toBe(1)
  })

  test('with the switch off no member can offer a connection to the team', async () => {
    const res = await appFor(member, 'EDITOR', offRoutes).request(
      '/c/team/requests',
      json({ id: new ObjectId().toHexString() }),
    )

    expect(res.status).toBe(404)
    expect(JSON.stringify(await res.json())).toContain('composio_team_connections_disabled')
  })

  test('with names off no member can offer a connection to the team', async () => {
    flags.mexericaConnectionNames = false
    try {
      const res = await teamApp(member, 'EDITOR').request(
        '/c/team/requests',
        json({ id: new ObjectId().toHexString() }),
      )

      expect(res.status).toBe(404)
      expect(JSON.stringify(await res.json())).toContain('composio_share_requests_disabled')
    } finally {
      flags.mexericaConnectionNames = true
    }
  })

  test('whoever is being deleted reads and changes no request to share a connection', async () => {
    const requests = db().collection('account_deletion_requests')

    await requests.insertOne({ _id: admin, status: 'requested' } as never)
    try {
      const app = teamApp(admin)
      const id = new ObjectId().toHexString()
      const refused = [
        await app.request('/c/team/requests'),
        await app.request('/c/team/requests', json({ id })),
        await app.request(`/c/team/requests/${id}/approve`, json({ revision: 0 })),
        await app.request(`/c/team/requests/${id}`, { method: 'DELETE' }),
        await app.request(`/c/team/requests/${id}/unshare`, json({})),
      ]

      expect(refused.map((res) => res.status)).toEqual([403, 403, 403, 403, 403])
    } finally {
      await requests.deleteOne({ _id: admin } as never)
    }
  })

  test('only an administrator connects, lists members and removes', async () => {
    const plain = teamApp(member, 'EDITOR')

    expect((await plain.request('/c/team/start', json({ toolkit: 'notion' }))).status).toBe(403)
    const { id } = await teamConnection()

    expect(
      (await plain.request(`/c/team/${id}/members`, json({ memberAllowList: [member] }, 'PATCH')))
        .status,
    ).toBe(403)
    expect((await plain.request(`/c/team/${id}`, { method: 'DELETE' })).status).toBe(403)
    expect(await composioConnections().countDocuments({ teamId: team, space: 'team' })).toBe(1)
  })

  test('a new team connection starts closed, stays out of the personal lists and is named in the team', async () => {
    const { app, id, accountId } = await teamConnection({ identity: 'ops@example.test' })
    const row = await composioConnections().findOne({ _id: new ObjectId(id) })

    expect(row).not.toHaveProperty('userId')
    expect(row).toMatchObject({
      space: 'team',
      authorizedBy: admin,
      composioUserId: `${team}:${admin}`,
      composioAccountId: accountId,
      memberAllowList: [],
      identity: 'ops@example.test',
    })
    const personal = (await (await app.request('/c')).json()) as { connections: unknown[] }

    expect(personal.connections).toEqual([])
    expect((await app.request(`/c/${id}`, { method: 'DELETE' })).status).toBe(404)
    expect(await composioConnections().countDocuments({ _id: new ObjectId(id) })).toBe(1)
    const asAdmin = (await (await app.request('/c/team')).json()) as {
      connections: Record<string, unknown>[]
    }

    expect(asAdmin.connections).toEqual([
      expect.objectContaining({
        id,
        identity: 'ops@example.test',
        space: 'team',
        memberAllowList: [],
        authorizedBy: admin,
      }),
    ])
    const plain = teamApp(member, 'EDITOR')
    const before = (await (await plain.request('/c/team')).json()) as { connections: unknown[] }

    expect(before.connections).toEqual([])
    expect((await listMembers(id, [member.toUpperCase()])).status).toBe(200)
    const after = (await (await plain.request('/c/team')).json()) as {
      connections: Record<string, unknown>[]
    }

    expect(after.connections).toEqual([
      expect.objectContaining({ id, identity: null, displayName: 'Notion' }),
    ])
    expect(after.connections[0]).not.toHaveProperty('memberAllowList')
    expect(await managedConnections(member, team, 'EDITOR')).toEqual([])
    expect(await managedConnections(member, team, 'EDITOR', { team: true })).toEqual([
      expect.objectContaining({
        connection: catalogConnectionKey(id),
        account: null,
        space: 'team',
      }),
    ])
  })

  test('only an administrator names a team connection, in the team space; a listed member sees the name', async () => {
    config.byos.mexericaConnectionNames = true
    const { id } = await teamConnection()
    const hidden = await teamConnection()

    await listMembers(id, [member])
    const names = (userId: string, role: 'ADMINISTRATOR' | 'EDITOR') => {
      const app = new Hono<{ Variables: TeamAuthVariables }>()

      app.onError(errorHandler)
      app.use('*', async (c, next) => {
        c.set('userId', userId)
        c.set('teamId', team)
        c.set('teamRole', role)
        await next()
      })
      app.route('/n', teamConnectionNameRoutes)

      return app
    }
    const rename = (userId: string, role: 'ADMINISTRATOR' | 'EDITOR') =>
      names(userId, role).request(
        '/n/composio-notion',
        json({ id, name: 'Ops', revision: 0 }, 'PATCH'),
      )

    expect((await rename(member, 'EDITOR')).status).toBe(404)
    expect((await rename(admin, 'ADMINISTRATOR')).status).toBe(204)
    const seen = (await (await names(member, 'EDITOR').request('/n/composio-notion')).json()) as {
      connections: { id: string; name: string | null }[]
    }

    expect(seen.connections.map((each) => [each.id, each.name])).toEqual([[id, 'Ops']])
    const list = (await (await teamApp(member, 'EDITOR').request('/c/team')).json()) as {
      connections: { id: string; displayName: string }[]
    }

    expect(list.connections).toEqual([expect.objectContaining({ id, displayName: 'Ops' })])
    const all = (await (await teamApp(admin).request('/c/team')).json()) as {
      connections: { id: string; displayName: string }[]
    }

    expect(all.connections.map((each) => each.id)).toEqual([id, hidden.id])
    expect(
      await db()
        .collection('mexerica_connection_names')
        .countDocuments({ _id: `personal:${admin}:composio-notion` } as never),
    ).toBe(0)
  })

  test('only a current member can be listed', async () => {
    const { id } = await teamConnection()

    expect((await listMembers(id, [outsider])).status).toBe(400)
    expect((await listMembers(new ObjectId().toHexString(), [member])).status).toBe(404)
    expect(
      (await composioConnections().findOne({ _id: new ObjectId(id) }))?.memberAllowList,
    ).toEqual([])
  })

  test('a personal completion never adopts a team attempt, nor a team completion a personal one', async () => {
    const flow = await connectTeam()

    expect(
      (await flow.app.request('/c/complete', json({ state: flow.state, code: flow.code }))).status,
    ).toBe(404)
    expect(await composioConnections().countDocuments({ teamId: team })).toBe(0)
    expect(
      (await flow.app.request('/c/team/complete', json({ state: flow.state, code: flow.code })))
        .status,
    ).toBe(200)
  })

  test("the team cap counts team connections only, never the administrator's own", async () => {
    const now = new Date()
    const row = (i: number, space: 'personal' | 'team'): ComposioConnection => ({
      _id: new ObjectId(),
      teamId: team,
      userId: admin,
      space,
      toolkit: 'notion',
      serviceName: 'Notion',
      composioUserId: `${team}:${admin}`,
      composioAccountId: `ca_seed_${space}_${String(i)}`,
      authConfigId: 'ac_notion',
      identity: null,
      status: 'active',
      createdAt: now,
      updatedAt: now,
    })

    await composioConnections().insertMany(Array.from({ length: 50 }, (_, i) => row(i, 'personal')))
    await teamConnection()
    await composioConnections().insertMany(
      Array.from({ length: MAX_CONNECTIONS_PER_TEAM - 1 }, (_, i) => row(i, 'team')),
    )
    const refused = await teamApp(admin).request('/c/team/start', json({ toolkit: 'notion' }))

    expect(refused.status).toBe(409)
    // Rows stopped when their administrator left do not count: they can only be removed.
    await composioConnections().updateMany(
      { teamId: team, space: 'team', composioAccountId: /^ca_seed_/u },
      { $set: { status: 'needs_reconnect', orphanedAt: now } },
    )
    expect(
      (await teamApp(admin).request('/c/team/start', json({ toolkit: 'notion' }))).status,
    ).toBe(200)
    // Nor do the team's connections fill the administrator's own cap.
    await composioConnections().deleteMany({ teamId: team, space: 'personal' })
    expect((await teamApp(admin).request('/c/start', json({ toolkit: 'notion' }))).status).toBe(200)
    // An attempt saved under the same ids in upper case counts the same connections.
    await composioConnections().insertMany(Array.from({ length: 50 }, (_, i) => row(i, 'personal')))
    const upper = await errorCode(
      reserveSlot({
        _id: `upper-${new ObjectId().toHexString()}`,
        teamId: team.toUpperCase(),
        userId: admin.toUpperCase(),
        toolkit: 'notion',
        serviceName: 'Notion',
        composioAccountId: '',
        authConfigId: 'ac_notion',
        openedAt: now,
        expiresAt: new Date(now.getTime() + 60_000),
      }),
    )

    expect(upper).toBe('composio_connection_limit')
  })

  test("team attempts in progress never use up the administrator's own allowance", async () => {
    const app = teamApp(admin)

    for (let i = 0; i < MAX_PENDING_PER_MEMBER; i++) {
      expect((await app.request('/c/team/start', json({ toolkit: 'notion' }))).status).toBe(200)
    }
    expect((await app.request('/c/team/start', json({ toolkit: 'notion' }))).status).toBe(429)
    config.byos.mexericaComposioTeam = false
    expect((await app.request('/c/start', json({ toolkit: 'notion' }))).status).toBe(200)
  })

  test('removing one queues its account in the same step and drops its name', async () => {
    const { id, accountId } = await teamConnection()

    expect((await teamApp(admin).request(`/c/team/${id}`, { method: 'DELETE' })).status).toBe(204)
    expect(await composioConnections().countDocuments({ _id: new ObjectId(id) })).toBe(0)
    // Queued in the same step, then sent at once; confirmed, it leaves the queue.
    expect(deleted).toEqual([accountId])
    expect(await revocations().countDocuments({ _id: accountId })).toBe(0)
  })

  test('removing one by an upper-case id still drops its name', async () => {
    config.byos.mexericaConnectionNames = true
    const { id } = await teamConnection()
    const named = new Hono<{ Variables: TeamAuthVariables }>()

    named.onError(errorHandler)
    named.use('*', async (c, next) => {
      c.set('userId', admin)
      c.set('teamId', team)
      c.set('teamRole', 'ADMINISTRATOR')
      await next()
    })
    named.route('/n', teamConnectionNameRoutes)
    expect(
      (await named.request('/n/composio-notion', json({ id, name: 'Ops', revision: 0 }, 'PATCH')))
        .status,
    ).toBe(204)
    const names = db().collection('mexerica_connection_names')

    expect(await names.countDocuments({ 'entries.id': id })).toBe(1)
    const upper = id.toUpperCase()

    expect((await teamApp(admin).request(`/c/team/${upper}`, { method: 'DELETE' })).status).toBe(
      204,
    )
    expect(await names.countDocuments({ 'entries.id': id })).toBe(0)
  })

  test("a listed member's released bot runs it; anyone else, or with the switch off, is refused", async () => {
    const { id, accountId } = await teamConnection()

    await release(id)
    expect(await errorCode(run(id))).toBe('connection_policy_denied')
    expect((await listMembers(id, [member])).status).toBe(200)
    expect(await errorCode(run(id))).toBe('ran')
    expect(executed).toEqual([accountId])
    expect((await actions.granted(botOf(member))).map((row) => row._id.toHexString())).toEqual([id])

    await release(id, admin)
    expect(await errorCode(run(id, admin))).toBe('connection_policy_denied')

    config.byos.mexericaComposioTeam = false
    expect(await errorCode(run(id))).toBe('connection_policy_denied')
    expect(await actions.granted(botOf(member))).toEqual([])
    config.byos.mexericaComposioTeam = true

    await seedMembers([{ userId: admin }, { userId: member, ended: true }])
    expect(await errorCode(run(id))).toBe('connection_policy_denied')
    expect(executed).toEqual([accountId])
  })

  test('whoever only asked to delete their account reads no team connection, with names on or off', async () => {
    const { id } = await teamConnection()
    const requests = db().collection('account_deletion_requests')
    const listed = async (userId: string, role: 'ADMINISTRATOR' | 'EDITOR') =>
      (
        (await (await teamApp(userId, role).request('/c/team')).json()) as {
          connections: { id: string }[]
        }
      ).connections.map((each) => each.id)

    await listMembers(id, [member])
    try {
      for (const names of [true, false]) {
        flags.mexericaConnectionNames = names
        expect(await listed(admin, 'ADMINISTRATOR')).toEqual([id])
        expect(await listed(member, 'EDITOR')).toEqual([id])
        for (const [leaving, role] of [
          [admin, 'ADMINISTRATOR'],
          [member, 'EDITOR'],
        ] as const) {
          await requests.insertOne({ _id: leaving, status: 'requested' } as never)
          try {
            expect(await listed(leaving, role)).toEqual([])
          } finally {
            await requests.deleteOne({ _id: leaving } as never)
          }
        }
      }
    } finally {
      flags.mexericaConnectionNames = true
    }
  })

  test('race: a member whose account is erased while being listed is not left on the list', async () => {
    const { id } = await teamConnection()
    const original = Reflect.get(Collection.prototype, 'findOneAndUpdate') as (
      ...args: unknown[]
    ) => unknown
    let erasure: Promise<unknown> | undefined
    let status: number | undefined

    Collection.prototype.findOneAndUpdate = function (this: Collection, ...args: unknown[]) {
      if (!erasure && this.collectionName === 'mexerica_composio_connections') {
        erasure = store.removeAll(member)

        return new Promise((resolve) => setTimeout(resolve, 300)).then(() =>
          original.apply(this, args as never),
        )
      }

      return original.apply(this, args as never)
    } as never
    try {
      status = (await listMembers(id, [member])).status
    } finally {
      Collection.prototype.findOneAndUpdate = original as never
    }
    await erasure
    try {
      expect([200, 400]).toContain(status)
      const row = await composioConnections().findOne({ _id: new ObjectId(id) })

      expect(row?.memberAllowList ?? []).toEqual([])
      expect(row?.listedAs?.[member]).toBeUndefined()
    } finally {
      await db()
        .collection('mexerica_composio_members')
        .updateOne({ _id: member } as never, { $unset: { removedAt: '' } })
    }
  })

  test('an administrator whose deletion is only requested changes nothing', async () => {
    const { id } = await teamConnection()
    const requests = db().collection('account_deletion_requests')

    await listMembers(id, [member])
    const before = await composioConnections().findOne({ _id: new ObjectId(id) })

    await requests.insertOne({ _id: admin, status: 'requested' } as never)
    let asked = 0

    onProviderAsked = () => {
      asked += 1

      return Promise.resolve()
    }
    try {
      const app = teamApp(admin)
      const refused = [
        await listMembers(id, []),
        await app.request(`/c/team/${id}`, { method: 'DELETE' }),
        await app.request('/c/team/start', json({ toolkit: 'notion' })),
      ]

      expect(refused.map((res) => res.status)).toEqual([403, 403, 403])
      expect(asked).toBe(0)
      expect(await composioConnections().findOne({ _id: new ObjectId(id) })).toEqual(before)
      expect(await revocations().countDocuments({ teamId: team })).toBe(0)
    } finally {
      await requests.deleteOne({ _id: admin } as never)
    }
  })

  test('race: a deletion asked for while the provider answers stops /start and /complete', async () => {
    const requests = db().collection('account_deletion_requests')
    const ask = () => {
      onProviderAsked = undefined

      return requests.insertOne({ _id: admin, status: 'requested' } as never).then(() => undefined)
    }

    try {
      onProviderAsked = ask
      const started = await teamApp(admin).request('/c/team/start', json({ toolkit: 'notion' }))

      expect(started.status).toBe(403)
      expect(
        await db()
          .collection('mexerica_composio_connection_pending')
          .countDocuments({ teamId: team }),
      ).toBe(0)
      expect(accounts.size).toBe(0)
      await requests.deleteOne({ _id: admin } as never)

      const flow = await connectTeam()

      onProviderAsked = ask
      const done = await flow.app.request(
        '/c/team/complete',
        json({ state: flow.state, code: flow.code }),
      )

      expect(done.status).toBe(403)
      expect(await composioConnections().countDocuments({ teamId: team, space: 'team' })).toBe(0)
      expect(deleted).toEqual([flow.accountId])
    } finally {
      await requests.deleteOne({ _id: admin } as never)
    }
  })

  test('race: a deletion asked for while the link is made or the row adopted sends the account away', async () => {
    const requests = db().collection('account_deletion_requests')
    const ask = () =>
      requests.insertOne({ _id: admin, status: 'requested' } as never).then(() => undefined)

    try {
      onLinkMade = ask
      const started = await teamApp(admin).request('/c/team/start', json({ toolkit: 'notion' }))

      expect(started.status).toBe(403)
      expect(deleted).toHaveLength(1)
      await requests.deleteOne({ _id: admin } as never)

      const flow = await connectTeam()
      const original = Reflect.get(Collection.prototype, 'insertOne') as (
        ...args: unknown[]
      ) => unknown

      Collection.prototype.insertOne = function (this: Collection, ...args: unknown[]) {
        if (this.collectionName === 'mexerica_composio_connections') {
          Collection.prototype.insertOne = original as never

          // Saved outside the adoption, after it read the requests.
          return ask().then(() => original.apply(this, args as never))
        }

        return original.apply(this, args as never)
      } as never
      let done: Response

      try {
        done = await flow.app.request(
          '/c/team/complete',
          json({ state: flow.state, code: flow.code }),
        )
      } finally {
        Collection.prototype.insertOne = original as never
      }

      expect(done.status).toBe(403)
      expect(await composioConnections().countDocuments({ teamId: team, space: 'team' })).toBe(0)
      expect(await revocations().findOne({ _id: flow.accountId } as never)).toEqual(
        expect.objectContaining({ via: 'account_deleted' }),
      )
    } finally {
      await requests.deleteOne({ _id: admin } as never)
    }
  })

  test('race: an administrator marked as leaving while changing the list changes it first or not at all', async () => {
    const { id } = await teamConnection()
    const original = Reflect.get(Collection.prototype, 'findOneAndUpdate') as (
      ...args: unknown[]
    ) => unknown
    let marked: Promise<number> | undefined
    let hookedAt = 0
    let status: number | undefined

    Collection.prototype.findOneAndUpdate = function (this: Collection, ...args: unknown[]) {
      if (!marked && this.collectionName === 'mexerica_composio_connections') {
        hookedAt = Date.now()
        // The mark waits for the change it came in the middle of, or the change sees it.
        marked = markMemberRemoved(admin).then(() => Date.now())

        return new Promise((resolve) => setTimeout(resolve, 300)).then(() =>
          original.apply(this, args as never),
        )
      }

      return original.apply(this, args as never)
    } as never
    try {
      status = (await listMembers(id, [member])).status
    } finally {
      Collection.prototype.findOneAndUpdate = original as never
    }
    const markedAt = await marked!

    try {
      const row = await composioConnections().findOne({ _id: new ObjectId(id) })

      if (status === 200) expect(markedAt - hookedAt).toBeGreaterThanOrEqual(250)
      else expect(row!.memberAllowList).toEqual([])
    } finally {
      await db()
        .collection('mexerica_composio_members')
        .updateOne({ _id: admin } as never, { $unset: { removedAt: '' } })
    }
  })

  test('a member back in the team is out of the list the administrator reads and saves', async () => {
    const { id } = await teamConnection()
    const second = new ObjectId().toHexString()
    const listOf = async () =>
      (
        (await (await teamApp(admin).request('/c/team')).json()) as {
          connections: { memberAllowList: string[] }[]
        }
      ).connections[0]!.memberAllowList
    const saved = async (list: string[]) => {
      const res = await listMembers(id, list)

      expect(res.status).toBe(200)

      return ((await res.json()) as { memberAllowList: string[] }).memberAllowList
    }

    await seedMembers([{ userId: admin }, { userId: member }, { userId: second }])
    await listMembers(id, [member])
    await release(id)
    expect(await listOf()).toEqual([member])

    await seedMembers([
      { userId: admin },
      { userId: member, ended: true },
      { userId: member },
      { userId: second },
    ])
    expect(await listOf()).toEqual([])
    expect(await saved([...(await listOf()), second])).toEqual([second])
    expect(await errorCode(run(id))).toBe('connection_policy_denied')

    // An older screen still sends the member who came back: that takes them off.
    await composioConnections().updateOne(
      { _id: new ObjectId(id) },
      { $set: { memberAllowList: [member, second], listedAs: { [member]: 0, [second]: 0 } } },
    )
    expect(await saved([member, second])).toEqual([second])
    expect(await errorCode(run(id))).toBe('connection_policy_denied')
    expect(await saved([member, second])).toEqual([member, second])
    expect(await errorCode(run(id))).toBe('ran')
  })

  test('a listed member whose deletion is asked for is out of the list the administrator reads, which saves as read', async () => {
    const { id } = await teamConnection()
    const second = new ObjectId().toHexString()
    const requests = db().collection('account_deletion_requests')

    await seedMembers([{ userId: admin }, { userId: member }, { userId: second }])
    expect((await listMembers(id, [member, second])).status).toBe(200)
    await requests.insertOne({ _id: member, status: 'requested' } as never)
    try {
      const [read] = (
        (await (await teamApp(admin).request('/c/team')).json()) as {
          connections: { memberAllowList: string[]; listRevision: number }[]
        }
      ).connections

      expect(read!.memberAllowList).toEqual([second])
      const saved = await listMembers(id, read!.memberAllowList, admin, read!.listRevision)

      expect(saved.status).toBe(200)
      expect(((await saved.json()) as { memberAllowList: string[] }).memberAllowList).toEqual([
        second,
      ])
    } finally {
      await requests.deleteOne({ _id: member } as never)
    }
  })

  test('a list saved from an older revision is refused, a new member included', async () => {
    const { id } = await teamConnection()
    const second = new ObjectId().toHexString()

    await seedMembers([{ userId: admin }, { userId: member }, { userId: second }])
    const read = (
      (await (await teamApp(admin).request('/c/team')).json()) as {
        connections: { listRevision: number }[]
      }
    ).connections[0]!.listRevision

    expect((await listMembers(id, [member], admin, read)).status).toBe(200)
    const stale = await listMembers(id, [member, second], admin, read)

    expect(stale.status).toBe(409)
    expect((await composioConnections().findOne({ _id: new ObjectId(id) }))!).toMatchObject({
      memberAllowList: [member],
      listRevision: read + 1,
    })
    expect((await listMembers(id, [member, second], admin, read + 1)).status).toBe(200)
  })

  test('a member who left and joined again is no longer listed until listed again', async () => {
    config.byos.mexericaConnectionNames = true
    const { id, accountId } = await teamConnection()

    await listMembers(id, [member])
    await release(id)
    await nameIt(id, 'Ops')
    expect(await errorCode(run(id))).toBe('ran')
    expect(await namedIds(member)).toEqual([id])

    await seedMembers([{ userId: admin }, { userId: member, ended: true }, { userId: member }])
    expect(await errorCode(run(id))).toBe('connection_policy_denied')
    expect(await listedTeamConnections(team, member)).toEqual([])
    expect(await namedIds(member)).toEqual([])

    // Two screens read the list before: the first takes the member off, the second is refused.
    const read = await revisionOf(id)
    const first = await listMembers(id, [member], admin, read)

    expect(first.status).toBe(200)
    const saved = (await first.json()) as { memberAllowList: string[]; listRevision: number }

    expect(saved).toMatchObject({ memberAllowList: [], listRevision: read + 1 })
    expect(await errorCode(run(id))).toBe('connection_policy_denied')
    const second = await listMembers(id, [member], admin, read)

    expect(second.status).toBe(409)
    expect(((await second.json()) as { error: { code: string } }).error.code).toBe(
      'composio_team_list_changed',
    )
    expect(await errorCode(run(id))).toBe('connection_policy_denied')
    // Listed again on the current list, they are back.
    expect((await listMembers(id, [member], admin, saved.listRevision)).status).toBe(200)
    expect(await errorCode(run(id))).toBe('ran')
    expect(await namedIds(member)).toEqual([id])
    expect(executed).toEqual([accountId, accountId])
  })

  test('once its administrator is out of the team, no bot reaches it, even before the departure runs', async () => {
    const { id } = await teamConnection()

    await listMembers(id, [member])
    await release(id)
    await seedMembers([{ userId: admin, ended: true }, { userId: member }])
    expect(await errorCode(run(id))).toBe('connection_policy_denied')
    expect(executed).toEqual([])
  })

  test('the administrator leaving stops it, queues its account and keeps name, list and releases', async () => {
    const { id, accountId } = await teamConnection()

    await listMembers(id, [member])
    await release(id)
    config.byos.mexericaConnectionNames = true
    const named = new Hono<{ Variables: TeamAuthVariables }>()

    named.onError(errorHandler)
    named.use('*', async (c, next) => {
      c.set('userId', admin)
      c.set('teamId', team)
      c.set('teamRole', 'ADMINISTRATOR')
      await next()
    })
    named.route('/n', teamConnectionNameRoutes)
    expect(
      (await named.request('/n/composio-notion', json({ id, name: 'Ops', revision: 0 }, 'PATCH')))
        .status,
    ).toBe(204)
    const personal = await composioConnections().insertOne({
      _id: new ObjectId(),
      teamId: team,
      userId: admin,
      space: 'personal',
      toolkit: 'notion',
      serviceName: 'Notion',
      composioUserId: `${team}:${admin}`,
      composioAccountId: 'ca_admin_own',
      authConfigId: 'ac_notion',
      identity: null,
      status: 'active',
      createdAt: new Date(),
      updatedAt: new Date(),
    })

    await seedMembers([{ userId: admin, ended: true }, { userId: member }])
    const departed = await departPair(team, admin, 'team_leave')

    expect(new Set(departed.accounts)).toEqual(new Set([accountId, 'ca_admin_own']))
    expect(await composioConnections().countDocuments({ _id: personal.insertedId })).toBe(0)
    const row = await composioConnections().findOne({ _id: new ObjectId(id) })

    expect(row).toMatchObject({ status: 'needs_reconnect', memberAllowList: [member] })
    expect(row?.orphanedAt).toBeInstanceOf(Date)
    expect(
      await db().collection('mexerica_connection_names').countDocuments({ 'entries.id': id }),
    ).toBe(1)
    expect((await revocations().findOne({ _id: accountId }))?.via).toBe('team_leave')
    expect(
      await mongoConnectionPolicyStore.read({
        teamId: team,
        botId: botOf(member).botId,
        connection: catalogConnectionKey(id),
      }),
    ).not.toBeNull()
    // A second pass finds nothing left to do: a stopped one is not departed again and again.
    expect(await reconcileDepartures()).toBe(0)
    await departPair(team, admin, 'reconcile')
    expect((await composioConnections().findOne({ _id: new ObjectId(id) }))?.orphanedAt).toEqual(
      row!.orphanedAt!,
    )
    expect(await errorCode(run(id))).toBe('connection_policy_denied')
  })

  test('each check on its own refuses an unlisted member and a stopped row', async () => {
    const { id } = await teamConnection()

    await listMembers(id, [member])
    const row = (await composioConnections().findOne({ _id: new ObjectId(id) }))!

    expect(await teamRowUsable(team, member, row)).toBe(true)
    expect(await teamRowUsable(team, outsider, row)).toBe(false)
    expect(await teamRowUsable(team, member, { ...row, memberAllowList: [] })).toBe(false)
    await assertCurrentConnection(row, member)
    await composioConnections().updateOne({ _id: row._id }, { $set: { orphanedAt: new Date() } })
    expect(await errorCode(assertCurrentConnection(row, member))).toBe(
      'composio_reconnect_required',
    )
  })

  test('a deleted team takes its team connections with it', async () => {
    const { id, accountId } = await teamConnection()

    const departed = await departPair(team, admin, 'team_deleted')

    expect(departed.accounts).toEqual([accountId])
    expect(await composioConnections().countDocuments({ _id: new ObjectId(id) })).toBe(0)
  })

  test('a stopped one reconnects in place: same id and name, new authorizer, closed to every member', async () => {
    const second = new ObjectId().toHexString()

    await seedMembers([
      { userId: admin },
      { userId: member },
      { userId: second, role: 'ADMINISTRATOR' },
    ])
    const first = await teamConnection({ identity: 'ops@example.test' })

    await nameIt(first.id, 'Ops')
    await listMembers(first.id, [member])
    await release(first.id)
    await composioConnections().updateOne(
      { _id: new ObjectId(first.id) },
      { $set: { sharedAt: new Date() } },
    )
    await seedMembers([
      { userId: admin, ended: true },
      { userId: member },
      { userId: second, role: 'ADMINISTRATOR' },
    ])
    await departPair(team, admin, 'team_leave')
    const revision = await revisionOf(first.id)

    const again = await connectTeam({
      identity: 'other@example.test',
      reconnect: first.id,
      by: second,
    })
    const done = await again.app.request(
      '/c/team/complete',
      json({ state: again.state, code: again.code }),
    )

    expect(done.status).toBe(200)
    expect(((await done.json()) as { id: string }).id).toBe(first.id)
    expect(await composioConnections().countDocuments({ teamId: team, space: 'team' })).toBe(1)
    const row = await composioConnections().findOne({ _id: new ObjectId(first.id) })

    expect(row).toMatchObject({
      authorizedBy: second,
      composioUserId: `${team}:${second}`,
      composioAccountId: again.accountId,
      identity: 'other@example.test',
      status: 'active',
      memberAllowList: [],
      listedAs: {},
      listRevision: revision + 1,
    })
    expect(row?.orphanedAt).toBeUndefined()
    expect(row?.sharedAt).toBeUndefined()
    expect(
      (await db().collection('mexerica_connection_names').findOne({ 'entries.id': first.id }))
        ?.entries,
    ).toContainEqual(expect.objectContaining({ id: first.id, name: 'Ops' }))
    expect(
      (
        await mongoConnectionPolicyStore.read({
          teamId: team,
          botId: botOf(member).botId,
          connection: catalogConnectionKey(first.id),
        })
      )?.mode,
    ).toBe('none')
    await seedMembers([{ userId: member }, { userId: second, role: 'ADMINISTRATOR' }])
    expect((await listMembers(first.id, [member], second)).status).toBe(200)
    expect(await errorCode(run(first.id))).toBe('connection_policy_denied')
    expect(executed).toEqual([])
    await db()
      .collection('mexerica_composio_members')
      .deleteOne({ _id: second } as never)
  })

  test('race: an administrator demoted while the provider answers writes nothing, in place or as new', async () => {
    const first = await teamConnection()

    await listMembers(first.id, [member])
    await release(first.id)
    await composioConnections().updateOne(
      { _id: new ObjectId(first.id) },
      { $set: { orphanedAt: new Date(), status: 'needs_reconnect' } },
    )
    const before = await composioConnections().findOne({ _id: new ObjectId(first.id) })
    const demote = () => {
      onProviderAsked = undefined

      return seedMembers([{ userId: admin, role: 'MEMBER' }, { userId: member }])
    }

    for (const asNew of [false, true]) {
      await seedMembers([{ userId: admin }, { userId: member }])
      const again = await connectTeam({ reconnect: first.id })

      onProviderAsked = demote
      const done = await again.app.request(
        '/c/team/complete',
        json({ state: again.state, code: again.code, ...(asNew ? { asNew } : {}) }),
      )

      expect(done.status).toBe(403)
      expect(deleted).toContain(again.accountId)
      expect(await composioConnections().countDocuments({ teamId: team })).toBe(1)
      expect(await composioConnections().findOne({ _id: new ObjectId(first.id) })).toEqual(before)
      expect(
        (
          await mongoConnectionPolicyStore.read({
            teamId: team,
            botId: botOf(member).botId,
            connection: catalogConnectionKey(first.id),
          })
        )?.mode,
      ).toBe('all')
    }
    await seedMembers([{ userId: admin }, { userId: member }])
    const fresh = await connectTeam()

    onProviderAsked = demote
    expect(
      (await fresh.app.request('/c/team/complete', json({ state: fresh.state, code: fresh.code })))
        .status,
    ).toBe(403)
    expect(await composioConnections().countDocuments({ teamId: team })).toBe(1)
  })

  test('only an administrator of its team reconnects, and only a stopped team connection of that service', async () => {
    const otherTeam = new ObjectId().toHexString()
    const first = await teamConnection()
    const active = await teamConnection()

    await composioConnections().updateOne(
      { _id: new ObjectId(first.id) },
      { $set: { orphanedAt: new Date(), status: 'needs_reconnect' } },
    )
    const personal = new ObjectId()

    await composioConnections().insertOne({
      ...(await composioConnections().findOne({ _id: new ObjectId(active.id) }))!,
      _id: personal,
      composioAccountId: `ca_${personal.toHexString()}`,
      space: 'personal',
      userId: member,
      orphanedAt: new Date(),
    })
    const elsewhere = new ObjectId()

    await composioConnections().insertOne({
      ...(await composioConnections().findOne({ _id: new ObjectId(first.id) }))!,
      _id: elsewhere,
      composioAccountId: `ca_${elsewhere.toHexString()}`,
      teamId: otherTeam,
    })
    const pending = () =>
      db().collection('mexerica_composio_connection_pending').countDocuments({ teamId: team })
    const before = await pending()
    const start = (app: ReturnType<typeof teamApp>, reconnect: string, toolkit = 'notion') =>
      app.request('/c/team/start', json({ toolkit, reconnect }))

    expect((await start(teamApp(member, 'EDITOR'), first.id)).status).toBe(403)
    expect((await start(appFor(admin, 'ADMINISTRATOR', routes, otherTeam), first.id)).status).toBe(
      404,
    )
    expect((await start(teamApp(admin), elsewhere.toHexString())).status).toBe(404)
    expect((await start(teamApp(admin), active.id)).status).toBe(404)
    expect((await start(teamApp(admin), personal.toHexString())).status).toBe(404)
    expect((await start(teamApp(admin), new ObjectId().toHexString())).status).toBe(404)
    expect((await start(teamApp(admin), 'not-an-id')).status).toBe(404)
    expect((await start(teamApp(admin), first.id, 'linear')).status).toBe(404)
    expect(await pending()).toBe(before)
    expect(
      (await composioConnections().findOne({ _id: new ObjectId(first.id) }))?.orphanedAt,
    ).toBeInstanceOf(Date)
    await composioConnections().deleteMany({ teamId: otherTeam })
  })

  test('a reconnection asked for as new leaves the stopped one as it is', async () => {
    const first = await teamConnection()

    await composioConnections().updateOne(
      { _id: new ObjectId(first.id) },
      { $set: { orphanedAt: new Date() } },
    )
    const again = await connectTeam({ reconnect: first.id })
    const done = await again.app.request(
      '/c/team/complete',
      json({ state: again.state, code: again.code, asNew: true }),
    )

    expect(done.status).toBe(200)
    expect(((await done.json()) as { id: string }).id).not.toBe(first.id)
    expect(await composioConnections().findOne({ _id: new ObjectId(first.id) })).toMatchObject({
      composioAccountId: first.accountId,
      orphanedAt: expect.any(Date),
    })
  })

  test('an administrator reconnects an expired shared connection without keeping its old grants', async () => {
    const first = await teamConnection()
    const id = new ObjectId(first.id)

    await listMembers(first.id, [member])
    await release(first.id)
    await composioConnections().updateOne({ _id: id }, { $set: { status: 'needs_reconnect' } })
    const denied = await teamApp(member, 'EDITOR').request(
      '/c/team/start',
      json({ toolkit: 'notion', reconnect: first.id }),
    )

    expect(denied.status).toBe(403)
    const again = await connectTeam({ reconnect: first.id })
    const result = await again.app.request(
      '/c/team/complete',
      json({ state: again.state, code: again.code }),
    )

    expect(result.status).toBe(200)
    expect(await result.json()).toMatchObject({ id: first.id })
    expect(await composioConnections().findOne({ _id: id })).toMatchObject({
      status: 'active',
      memberAllowList: [],
      composioAccountId: again.accountId,
    })
    expect(await errorCode(run(first.id))).toBe('connection_policy_denied')
  })

  test('a reconnection keeps nothing the previous account brought that the new one does not', async () => {
    const first = await teamConnection({ identity: 'old@example.test' })
    const id = new ObjectId(first.id)

    await composioConnections().updateOne(
      { _id: id },
      {
        $set: {
          status: 'needs_reconnect',
          projectCandidate: true,
          genericKey: true,
          projectBinding: {
            revision: 'old-revision',
            project: { toolkit: 'sentry', organization: 'old-org', projectId: '1' },
          },
        },
      },
    )
    const again = await connectTeam({ reconnect: first.id })
    const done = await again.app.request(
      '/c/team/complete',
      json({ state: again.state, code: again.code }),
    )

    expect(done.status).toBe(200)
    const row = await composioConnections().findOne({ _id: id })

    expect(row).toMatchObject({ composioAccountId: again.accountId, identity: null })
    expect(row).toHaveProperty('membership')
    for (const key of ['projectCandidate', 'projectBinding', 'genericKey', 'orphanedAt'])
      expect(row).not.toHaveProperty(key)
  })

  test('race: a stopped one removed while it is reconnected is not brought back', async () => {
    const first = await teamConnection()

    await composioConnections().updateOne(
      { _id: new ObjectId(first.id) },
      { $set: { orphanedAt: new Date() } },
    )
    const again = await connectTeam({ reconnect: first.id })

    expect((await teamApp(admin).request(`/c/team/${first.id}`, { method: 'DELETE' })).status).toBe(
      204,
    )
    const done = await again.app.request(
      '/c/team/complete',
      json({ state: again.state, code: again.code }),
    )

    expect(done.status).toBe(404)
    expect(await composioConnections().countDocuments({ teamId: team })).toBe(0)
  })

  test('the list says whether it came from a share and whether the reader shared it, never who did', async () => {
    const second = new ObjectId().toHexString()

    await seedMembers([{ userId: admin }, { userId: member }, { userId: second }])
    const made = await teamConnection()
    const shared = await teamConnection()

    await listMembers(made.id, [member, second])
    await listMembers(shared.id, [member, second])
    await composioConnections().updateOne(
      { _id: new ObjectId(shared.id) },
      { $set: { authorizedBy: member, sharedAt: new Date() } },
    )
    const read = async (userId: string, role: 'ADMINISTRATOR' | 'EDITOR') =>
      (
        (await (await appFor(userId, role).request('/c/team')).json()) as {
          connections: Record<string, unknown>[]
        }
      ).connections
    const flagsOf = (views: Record<string, unknown>[]) =>
      views.map((view) => [view.id, view.fromShare, view.viewerIsOwner])

    expect(flagsOf(await read(member, 'EDITOR'))).toEqual([
      [made.id, false, false],
      [shared.id, true, true],
    ])
    expect(flagsOf(await read(second, 'EDITOR'))).toEqual([
      [made.id, false, false],
      [shared.id, true, false],
    ])
    expect(flagsOf(await read(admin, 'ADMINISTRATOR'))).toEqual([
      [made.id, false, false],
      [shared.id, true, false],
    ])
    for (const view of await read(second, 'EDITOR')) {
      expect(view).not.toHaveProperty('authorizedBy')
      expect(JSON.stringify(view)).not.toContain(member)
    }
    await composioConnections().updateOne(
      { _id: new ObjectId(shared.id) },
      { $set: { orphanedAt: new Date() } },
    )
    expect(flagsOf(await read(admin, 'ADMINISTRATOR'))[1]).toEqual([shared.id, true, false])
    await db()
      .collection('mexerica_composio_members')
      .deleteOne({ _id: second } as never)
  })

  test('only who shared it takes it back as a member; anyone else, elsewhere or unknown is refused', async () => {
    const second = new ObjectId().toHexString()
    const otherTeam = new ObjectId().toHexString()

    await seedMembers([{ userId: admin }, { userId: member }, { userId: second }])
    const made = await teamConnection()
    const shared = await teamConnection()

    await listMembers(shared.id, [member, second])
    await composioConnections().updateOne(
      { _id: new ObjectId(shared.id) },
      { $set: { authorizedBy: member, sharedAt: new Date() } },
    )
    const elsewhere = new ObjectId()

    await composioConnections().insertOne({
      ...(await composioConnections().findOne({ _id: new ObjectId(shared.id) }))!,
      _id: elsewhere,
      composioAccountId: `ca_${elsewhere.toHexString()}`,
      teamId: otherTeam,
    })
    const unshare = (app: ReturnType<typeof teamApp>, id: string) =>
      app.request(`/c/team/requests/${id}/unshare`, json({}))

    expect((await unshare(appFor(second, 'EDITOR'), shared.id)).status).toBe(404)
    expect(
      (await unshare(appFor(admin, 'ADMINISTRATOR', routes, otherTeam), shared.id)).status,
    ).toBe(404)
    expect((await unshare(appFor(member, 'EDITOR', routes, otherTeam), shared.id)).status).toBe(404)
    expect((await unshare(appFor(member, 'EDITOR'), elsewhere.toHexString())).status).toBe(404)
    expect((await unshare(appFor(member, 'EDITOR'), made.id)).status).toBe(404)
    expect((await unshare(appFor(member, 'EDITOR'), new ObjectId().toHexString())).status).toBe(404)
    expect((await unshare(appFor(member, 'EDITOR'), 'not-an-id')).status).toBe(404)
    expect(await composioConnections().findOne({ _id: new ObjectId(shared.id) })).toMatchObject({
      space: 'team',
      authorizedBy: member,
    })
    expect((await unshare(appFor(member, 'EDITOR'), shared.id)).status).toBe(204)
    expect(await composioConnections().findOne({ _id: new ObjectId(shared.id) })).toMatchObject({
      space: 'personal',
      userId: member,
    })
    await composioConnections().deleteMany({ teamId: otherTeam })
    await db()
      .collection('mexerica_composio_members')
      .deleteOne({ _id: second } as never)
  })

  test('a server without team connections never reads, removes, runs or departs a team row', async () => {
    const { id } = await teamConnection()

    await listMembers(id, [member])
    await release(id)
    await release(id, admin)
    const _id = new ObjectId(id)

    // What that server asks, always with the person's own id: here the administrator's.
    expect(await composioConnections().findOne({ _id, teamId: team, userId: admin })).toBeNull()
    expect(await composioConnections().find({ teamId: team, userId: admin }).toArray()).toEqual([])
    expect(
      await composioConnections()
        .find({ teamId: team, userId: admin, toolkit: 'notion' })
        .toArray(),
    ).toEqual([])
    expect(
      (await composioConnections().deleteOne({ _id, teamId: team, userId: admin })).deletedCount,
    ).toBe(0)
    // Its team deletion walks the owners it finds; its sweep counts what an owner left behind.
    const walked = await composioConnections().distinct('userId', { teamId: team })

    expect(walked).toEqual([null] as never)
    expect(
      await composioConnections().countDocuments({ teamId: team, userId: String(walked[0]) }),
    ).toBe(0)
    const owners = await composioConnections()
      .aggregate<{ _id: { teamId: string; userId: string } }>([
        { $match: { teamId: team } },
        { $group: { _id: { teamId: { $toLower: '$teamId' }, userId: { $toLower: '$userId' } } } },
      ])
      .toArray()

    expect(owners).toEqual([{ _id: { teamId: team, userId: '' } }])
    expect(
      await composioConnections().countDocuments(owners[0]!._id, {
        collation: { locale: 'en', strength: 2 },
      }),
    ).toBe(0)
    // Here, the administrator's own bot is refused and the listed member's runs.
    expect(await errorCode(run(id, admin))).toBe('connection_policy_denied')
    expect(await errorCode(run(id))).toBe('ran')
    expect(await composioConnections().countDocuments({ _id })).toBe(1)
  })

  test('race: a row that gets another account while it is removed keeps it', async () => {
    const { id, accountId } = await teamConnection()
    const _id = new ObjectId(id)

    onAccountDelete = async (gone) => {
      if (gone === accountId)
        await composioConnections().updateOne({ _id }, { $set: { composioAccountId: 'ca_newer' } })
    }
    await store.removeTeam(team)

    expect((await composioConnections().findOne({ _id }))?.composioAccountId).toBe('ca_newer')
    expect(deleted).toEqual([accountId])
  })

  test('race: a row that gets another holder while it is removed keeps it', async () => {
    const own = await composioConnections().insertOne({
      _id: new ObjectId(),
      teamId: team,
      userId: member,
      space: 'personal',
      toolkit: 'notion',
      serviceName: 'Notion',
      composioUserId: `${team}:${member}`,
      composioAccountId: 'ca_member_own',
      authConfigId: 'ac_notion',
      identity: null,
      status: 'active',
      createdAt: new Date(),
      updatedAt: new Date(),
    })

    onAccountDelete = async () => {
      await composioConnections().updateOne({ _id: own.insertedId }, { $set: { userId: outsider } })
    }
    await store.removeAll(member)

    expect(await composioConnections().findOne({ _id: own.insertedId })).toMatchObject({
      userId: outsider,
      composioAccountId: 'ca_member_own',
    })
  })

  test('an erased account leaves no team list naming it and takes what it authorized', async () => {
    const { id, accountId } = await teamConnection()
    const other = await teamConnection()

    await listMembers(id, [member])
    await listMembers(other.id, [member])
    await store.removeAll(member)

    expect(await composioConnections().countDocuments({ memberAllowList: member })).toBe(0)
    expect(
      await composioConnections().countDocuments({ [`listedAs.${member}`]: { $exists: true } }),
    ).toBe(0)
    expect(await composioConnections().findOne({ _id: new ObjectId(id) })).toMatchObject({
      memberAllowList: [],
      listRevision: 2,
    })
    expect(await composioConnections().countDocuments({ teamId: team })).toBe(2)
    await store.removeAll(admin)

    expect(await composioConnections().countDocuments({ teamId: team })).toBe(0)
    expect(new Set(deleted)).toEqual(new Set([accountId, other.accountId]))
  })

  test('an administrator deleting their account closes and queues first, the provider after', async () => {
    config.byos.mexericaConnectionNames = true
    const { id, accountId } = await teamConnection()

    await listMembers(id, [member])
    const named = new Hono<{ Variables: TeamAuthVariables }>()

    named.onError(errorHandler)
    named.use('*', async (c, next) => {
      c.set('userId', admin)
      c.set('teamId', team)
      c.set('teamRole', 'ADMINISTRATOR')
      await next()
    })
    named.route('/n', teamConnectionNameRoutes)
    expect(
      (await named.request('/n/composio-notion', json({ id, name: 'Ops', revision: 0 }, 'PATCH')))
        .status,
    ).toBe(204)
    const names = db().collection('mexerica_connection_names')

    expect(await names.countDocuments({ 'entries.id': id })).toBe(1)
    let rowAtCall: number | undefined
    let queuedAtCall: number | undefined

    onAccountDelete = async () => {
      rowAtCall ??= await composioConnections().countDocuments({ _id: new ObjectId(id) })
      queuedAtCall ??= await revocations().countDocuments({ _id: accountId } as never)
      throw new Error('provider down')
    }
    await store.removeAll(admin)

    expect([rowAtCall, queuedAtCall]).toEqual([0, 1])
    expect(await composioConnections().countDocuments({ _id: new ObjectId(id) })).toBe(0)
    expect(await revocations().findOne({ _id: accountId } as never)).toEqual(
      expect.objectContaining({ via: 'account_deleted', teamId: team, userId: admin }),
    )
    expect(await names.countDocuments({ 'entries.id': id })).toBe(0)
  })

  test('a saved deletion request alone stops the rows its administrator authorized', async () => {
    const { id, accountId } = await teamConnection()
    const requests = db().collection('account_deletion_requests')

    await listMembers(id, [member])
    await release(id)
    expect(await errorCode(run(id))).toBe('ran')
    // The request is saved; neither the mark nor the closing ran.
    await requests.insertOne({ _id: admin, status: 'requested' } as never)
    try {
      expect(await errorCode(run(id))).not.toBe('ran')
      expect(executed).toHaveLength(1)
      expect(await listedTeamConnections(team, member)).toEqual([])
      const entry = MEXERICA_TEAM_DATA.find((e) => e.collection === 'mexerica_composio_connections')

      await entry!.sweep!(new Date(0))
      expect(await composioConnections().countDocuments({ _id: new ObjectId(id) })).toBe(0)
      expect(await revocations().countDocuments({ _id: accountId } as never)).toBe(1)
      expect(deleted).toEqual([])
      // The sweep marks no one: the request alone keeps them out, and their own sign-ins are not its business.
      const marks = db().collection<{ _id: string; removedAt?: Date }>('mexerica_composio_members')

      expect((await marks.findOne({ _id: admin }))?.removedAt).toBeUndefined()
      // An account with nothing left gets no row written for it.
      await requests.insertOne({ _id: outsider, status: 'requested' } as never)
      await entry!.sweep!(new Date(0))
      expect(await marks.countDocuments({ _id: outsider })).toBe(0)
    } finally {
      await requests.deleteMany({ _id: { $in: [admin, outsider] } } as never)
    }
  })

  test('a deletion whose first pass stopped before the mark: nothing personal starts, completes or moves, and the sweep closes the rest', async () => {
    const requests = db().collection('account_deletion_requests')
    const app = teamApp(member, 'EDITOR')

    await seedMembers([{ userId: admin }, { userId: member, role: 'ADMINISTRATOR' }])
    const authorized = await teamConnection({ by: member })
    const started = await app.request('/c/start', json({ toolkit: 'notion' }))

    expect(started.status).toBe(200)
    const { state, authorizeUrl } = (await started.json()) as {
      state: string
      authorizeUrl: string
    }
    const accountId = authorizeUrl.split('/').pop()!

    accounts.get(accountId)!.status = 'ACTIVE'
    const page = await (await app.request(`/public/callback?state=${state}&status=success`)).text()
    const code = /code=([A-Za-z0-9_-]+)/u.exec(page)?.[1]

    // The request is saved; the first pass stopped before it marked anyone.
    await requests.insertOne({ _id: member, status: 'requested' } as never)
    try {
      expect((await app.request('/c/start', json({ toolkit: 'notion' }))).status).toBe(403)
      expect((await app.request('/c/complete', json({ state, code }))).status).toBe(403)
      expect(await composioConnections().countDocuments({ teamId: team, userId: member })).toBe(0)
      expect(deleted).toContain(accountId)
      const entry = MEXERICA_TEAM_DATA.find((e) => e.collection === 'mexerica_composio_connections')

      await entry!.sweep!(new Date(0))
      expect(await composioConnections().countDocuments({ _id: new ObjectId(authorized.id) })).toBe(
        0,
      )
      expect(await revocations().findOne({ _id: authorized.accountId } as never)).toEqual(
        expect.objectContaining({ via: 'account_deleted' }),
      )
    } finally {
      await requests.deleteOne({ _id: member } as never)
    }
  })

  test("the removal mark alone stops the rows, and a leaving member's own bots stop too", async () => {
    const { id } = await teamConnection()
    const requests = db().collection('account_deletion_requests')

    await listMembers(id, [member])
    await release(id)
    const row = await composioConnections().findOne({ _id: new ObjectId(id) })

    await markMemberRemoved(admin)
    expect(await teamRowUsable(team, member, row!)).toBe(false)
    await db()
      .collection('mexerica_composio_members')
      .updateOne({ _id: admin } as never, { $unset: { removedAt: '' } })
    expect(await teamRowUsable(team, member, row!)).toBe(true)
    await requests.insertOne({ _id: member, status: 'requested' } as never)
    try {
      expect(await errorCode(run(id))).not.toBe('ran')
      expect(await listedTeamConnections(team, member)).toEqual([])
      const refused = await listMembers(id, [member])

      expect(refused.status).toBe(400)
      expect(JSON.stringify(await refused.json())).toContain('composio_team_member_unknown')
    } finally {
      await requests.deleteOne({ _id: member } as never)
    }
    await markMemberRemoved(member)
    expect(await errorCode(run(id))).not.toBe('ran')
    expect((await listMembers(id, [member])).status).toBe(400)
    expect(executed).toEqual([])
  })

  test('between a deletion request and its cleanup, the names show nothing to who leaves or through them', async () => {
    config.byos.mexericaConnectionNames = true
    const { id } = await teamConnection()
    const requests = db().collection('account_deletion_requests')

    await listMembers(id, [member])
    await nameIt(id, 'Ops')
    expect(await namedIds(member)).toEqual([id])
    for (const leaving of [admin, member]) {
      await requests.insertOne({ _id: leaving, status: 'requested' } as never)
      try {
        expect(await namedIds(member)).toEqual([])
      } finally {
        await requests.deleteOne({ _id: leaving } as never)
      }
    }
    expect(await namedIds(member)).toEqual([id])
    await requests.insertOne({ _id: admin, status: 'requested' } as never)
    try {
      expect(await namedIds(admin, 'ADMINISTRATOR')).toEqual([])
    } finally {
      await requests.deleteOne({ _id: admin } as never)
    }
  })

  test('race: a first rename in flight while the connection is removed writes no name', async () => {
    config.byos.mexericaConnectionNames = true

    for (const [named, byErasure] of [
      [false, false],
      [true, false],
      [false, true],
      [true, true],
    ]) {
      const { id } = await teamConnection()
      const names = db().collection('mexerica_connection_names')

      if (named) await nameIt((await teamConnection()).id, 'Other')
      const source = (await composioTeamNameSource(
        'composio-notion',
        team,
        admin,
        'ADMINISTRATOR',
      ))!
      let removed = false
      const load = async () => {
        const rows = await source.load()

        if (!removed) {
          removed = true
          if (byErasure) await store.removeAll(admin)
          else
            expect(
              (await teamApp(admin).request(`/c/team/${id}`, { method: 'DELETE' })).status,
            ).toBe(204)
        }

        return rows
      }

      expect(
        await errorCode(
          connectionNames(`team:${team}:shared:composio-notion`, source.label, load, {
            id,
            name: 'Ops',
            revision: 0,
          }),
        ),
      ).toBe('connection_not_found')
      expect(await names.countDocuments({ 'entries.id': id })).toBe(0)
      await names.deleteMany({ _id: `team:${team}:shared:composio-notion` } as never)
      await composioConnections().deleteMany({ teamId: team })
      await db()
        .collection('mexerica_composio_members')
        .updateOne({ _id: admin } as never, { $unset: { removedAt: '' } })
    }
  })

  test('a name leaves in the same step as its row, or neither does', async () => {
    config.byos.mexericaConnectionNames = true
    const { id } = await teamConnection()
    const other = await teamConnection()
    const names = db().collection('mexerica_connection_names')
    const freeze = async (on: boolean) => {
      await names.updateMany(
        { 'entries.id': { $in: [id, other.id] } } as never,
        on ? { $set: { frozen: true } } : { $unset: { frozen: '' } },
      )
      await db().command({
        collMod: 'mexerica_connection_names',
        validator: on
          ? { $or: [{ frozen: { $exists: false } }, { 'entries.id': { $all: [id, other.id] } }] }
          : {},
      })
    }

    await nameIt(id, 'Ops')
    await nameIt(other.id, 'Sales')
    await freeze(true)
    try {
      expect((await teamApp(admin).request(`/c/team/${id}`, { method: 'DELETE' })).status).toBe(500)
      expect(await errorCode(store.removeAll(admin))).not.toBe('ran')
    } finally {
      await freeze(false)
    }
    expect(await composioConnections().countDocuments({ teamId: team })).toBe(2)
    expect(await names.countDocuments({ 'entries.id': { $in: [id, other.id] } } as never)).toBe(1)
    await db()
      .collection('mexerica_composio_members')
      .updateOne({ _id: admin } as never, { $unset: { removedAt: '' } })
    expect((await teamApp(admin).request(`/c/team/${id}`, { method: 'DELETE' })).status).toBe(204)
    await store.removeAll(admin)
    expect(await composioConnections().countDocuments({ teamId: team })).toBe(0)
    expect(await names.countDocuments({ 'entries.id': { $in: [id, other.id] } } as never)).toBe(0)
  })

  test('an erased team leaves no lock row of its own', async () => {
    await teamConnection()
    const members = db().collection('mexerica_composio_members')

    expect(await members.countDocuments({ _id: `team:${team}` } as never)).toBe(1)
    const entry = MEXERICA_TEAM_DATA.find((e) => e.collection === 'mexerica_composio_members')

    await entry!.eraseTeam!(` ${team.toUpperCase()} `)
    expect(await members.countDocuments({ _id: `team:${team}` } as never)).toBe(0)
  })

  test('race: the member taken off the list while the call is being sent is refused', async () => {
    const { id } = await teamConnection()

    await listMembers(id, [member])
    await release(id)
    onDispatchRead = async () => {
      expect((await listMembers(id, [])).status).toBe(200)
    }
    expect(await errorCode(run(id))).toBe('composio_reconnect_required')
    expect(executed).toEqual([])
  })

  test('race: the administrator leaving while the call is being sent stops it', async () => {
    const { id } = await teamConnection()

    await listMembers(id, [member])
    await release(id)
    onDispatchRead = async () => {
      await seedMembers([{ userId: admin, ended: true }, { userId: member }])
      await departPair(team, admin, 'team_leave')
    }
    expect(await errorCode(run(id))).toBe('forbidden')
    expect(executed).toEqual([])
  })
})

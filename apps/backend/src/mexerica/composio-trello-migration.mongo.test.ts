// Runs when TEST_MONGODB_URI is set, with MONGODB_URI pointing at the same server (a replica set).
import { afterAll, beforeAll, beforeEach, describe, expect, spyOn, test } from 'bun:test'
import { Hono } from 'hono'
import { ObjectId } from 'mongodb'

import { config } from '@/config'
import { agentConversations } from '@/lib/agent/db/shared'
import * as byosAccount from '@/lib/byos/account'
import { executeTrelloTool } from '@/lib/byos/trello'
import { closeDb, connectDb, db } from '@/lib/db'
import { AppError, errorHandler } from '@/lib/errors'
import { teams } from '@/lib/identity/shared'
import { teamByosBindings } from '@/models'
import { persistTrelloBinding, trelloIntegrationsRoutes } from '@/routes/trello-integrations'

import { createCatalogActions } from './composio-actions'
import { createComposioConnectionStore } from './composio-connection-flow'
import { createComposioConnectionRoutes } from './composio-connection-routes'
import { composioConnections } from './composio-connections'
import { departPair } from './composio-departure-pair'
import { forgetMigratedBinding, migrationActor } from './composio-figma-migrated'
import { adminTeamRows, migrateBindingTeam } from './composio-figma-migration'
import { migratedCatalogToolkits } from './composio-google-toolkits'
import { revocations } from './composio-revocation-queue'
import { listedTeamConnection, listedTeamConnections } from './composio-team-connections'
import { teamConnectionNameRoutes } from './connection-name-routes'
import { catalogConnectionKey } from './connection-policy'
import { mongoConnectionPolicyStore } from './connection-policy-store'
import { closeAuthorizedBy } from './team-data/sign-in-erasure'

import type { CatalogBot } from './composio-action-parts'
import type { BindingAccess, TrelloIntegrationBinding } from '@/models'
import type { TeamAuthVariables } from '@/middleware/auth'

const mongoEnabled = Boolean(process.env.TEST_MONGODB_URI)
const team = new ObjectId().toHexString()
const otherTeam = new ObjectId().toHexString()
const admin = new ObjectId().toHexString()
const otherAdmin = new ObjectId().toHexString()
const member = new ObjectId().toHexString()
const unpicked = new ObjectId().toHexString()
const viewer = new ObjectId().toHexString()
const leaving = new ObjectId().toHexString()
const outsider = new ObjectId().toHexString()
const people = [admin, otherAdmin, member, unpicked, viewer, leaving, outsider]
const AUTH_CONFIG = 'ac_trello'
const ACCOUNT = 'ca_trello1'
const bindingId = new ObjectId()
const READ = 'TRELLO_GET_BOARDS_BY_ID_BOARD'
// A read the older route never allowed: the catalog takes every Trello tool.
const UNLISTED_READ = 'TRELLO_GET_BOARDS_MEMBERS_BY_ID_BOARD'
const WRITE = 'TRELLO_DELETE_CARDS_BY_ID_CARD'
const original = {
  catalog: config.byos.mexericaComposioCatalog,
  team: config.byos.mexericaComposioTeam,
  figma: config.byos.mexericaComposioCatalogFigma,
  trello: config.byos.mexericaComposioCatalogTrello,
  names: config.byos.mexericaConnectionNames,
}

type Account = {
  status: string
  user_id: string
  toolkit: { slug: string }
  auth_config: { id: string }
}

let accounts = new Map<string, Account>()
let executed: string[] = []
let deleted: string[] = []
const request = <T>(method: string, path: string): Promise<T> => {
  const account = /^\/connected_accounts\/([^/]+)$/u.exec(path)?.[1]

  if (account && method === 'DELETE') {
    deleted.push(decodeURIComponent(account))

    return Promise.resolve({} as T)
  }
  if (method === 'GET' && account) {
    const found = accounts.get(decodeURIComponent(account))

    return found
      ? Promise.resolve(found as T)
      : Promise.reject(new AppError(404, 'composio_request_failed', 'missing'))
  }
  const slug = /^\/tools\/([A-Z0-9_]+)$/u.exec(path)?.[1]

  if (method === 'GET' && slug) {
    const tags: Record<string, string[]> = {
      [READ]: ['readOnlyHint'],
      [UNLISTED_READ]: ['readOnlyHint'],
      [WRITE]: ['destructiveHint'],
    }

    return Promise.resolve({ slug, toolkit: { slug: 'trello' }, tags: tags[slug] ?? [] } as T)
  }
  const run = /^\/tools\/execute\/(.+)$/u.exec(path)?.[1]

  if (method === 'POST' && run) {
    executed.push(decodeURIComponent(run))

    return Promise.resolve({ successful: true, data: {}, error: null } as T)
  }

  return Promise.reject(new Error(`unexpected ${method} ${path}`))
}
const actions = createCatalogActions({ request, store: mongoConnectionPolicyStore })
const migrate = (options: Parameters<typeof migrateBindingTeam>[2] = {}) =>
  migrateBindingTeam('trello', team, {
    authConfigId: () => Promise.resolve(AUTH_CONFIG),
    ...options,
  })

const routes = createComposioConnectionRoutes(
  {
    mexericaComposioCatalog: true,
    mexericaConnectionNames: true,
    mexericaComposioTeam: true,
    composio: { apiKey: 'test-key' },
  } as never,
  createComposioConnectionStore({
    request,
    catalog: { findService: () => Promise.reject(new Error('unused')) } as never,
    authConfigId: () => Promise.resolve(AUTH_CONFIG),
  }),
)

function appAs(userId: string) {
  const app = new Hono<{ Variables: TeamAuthVariables }>()

  app.onError(errorHandler)
  app.use('*', async (c, next) => {
    c.set('userId', userId)
    c.set('teamId', team)
    c.set('teamRole', 'ADMINISTRATOR')
    c.set('sessionId', 'session')
    await next()
  })
  app.route('/c', routes.team)
  app.route('/n', teamConnectionNameRoutes)
  app.route('/trello-integrations', trelloIntegrationsRoutes)

  return app
}

/** The older screen's disconnect, with the Composio account deletes it sends. */
async function disconnectOnOlder(id = bindingId) {
  const deletes: string[] = []
  const realFetch = globalThis.fetch
  const key = config.byos.composio.apiKey

  config.byos.composio.apiKey = 'test-key'
  globalThis.fetch = (async (url: string | URL | Request, init?: RequestInit) => {
    if (init?.method === 'DELETE')
      deletes.push(
        decodeURIComponent((url instanceof Request ? url.url : url.toString()).split('/').pop()!),
      )

    return new Response('{}')
  }) as typeof fetch
  try {
    const response = await appAs(admin).request(`/trello-integrations/${id.toHexString()}`, {
      method: 'DELETE',
    })

    return { status: response.status, deletes }
  } finally {
    globalThis.fetch = realFetch
    config.byos.composio.apiKey = key
  }
}

const queued = async () =>
  (await revocations().find({ teamId: team }).toArray()).map((entry) => entry._id)

const botOf = (owner: string, teamId = team): CatalogBot => ({
  teamId,
  ownerUserId: owner,
  botId: `bot-${owner}`,
  stillAllowed: () => Promise.resolve(true),
})

const errorCode = (promise: Promise<unknown>) =>
  promise.then(
    () => 'ran',
    (error: unknown) => (error instanceof AppError ? error.code : String(error)),
  )

const run = (owner: string, id: string, action = READ, teamId = team) =>
  errorCode(actions.execute(botOf(owner, teamId), { connection: id, action, arguments: {} }))

function setFlags(trello: boolean, teamOn = true, figma = false) {
  Object.assign(config.byos, {
    mexericaComposioCatalog: true,
    mexericaComposioTeam: teamOn,
    mexericaComposioCatalogFigma: figma,
    mexericaComposioCatalogTrello: trello,
    mexericaConnectionNames: true,
  })
}

async function seedTeam(
  roles: Partial<Record<string, 'ADMINISTRATOR' | 'MEMBER' | 'VIEWER'>> = {},
) {
  await teams().deleteMany({ _id: { $in: [new ObjectId(team), new ObjectId(otherTeam)] } })
  await teams().insertMany([
    {
      _id: new ObjectId(team),
      name: 'Team',
      avatarUrl: '',
      ownerID: new ObjectId(),
      contactEmails: [],
      members: [admin, member, unpicked, viewer, leaving].map((userId) => ({
        userId: new ObjectId(userId),
        role:
          roles[userId] ??
          (userId === admin ? 'ADMINISTRATOR' : userId === viewer ? 'VIEWER' : 'MEMBER'),
        joinedAt: new Date(0),
      })),
      createdAt: new Date(),
      updatedAt: new Date(),
    },
    {
      _id: new ObjectId(otherTeam),
      name: 'Other',
      avatarUrl: '',
      ownerID: new ObjectId(),
      contactEmails: [],
      members: [otherAdmin].map((userId) => ({
        userId: new ObjectId(userId),
        role: 'ADMINISTRATOR',
        joinedAt: new Date(0),
      })),
      createdAt: new Date(),
      updatedAt: new Date(),
    },
  ] as never)
}

async function seedBinding(access: BindingAccess = { memberAllowList: ['*'] } as BindingAccess) {
  const binding: TrelloIntegrationBinding = {
    id: bindingId,
    label: 'boards',
    memberId: '5f0000000000000000000001',
    username: 'boards-team',
    composioAccountId: ACCOUNT,
    composioUserId: `${team}:${admin}`,
    authorizedBy: admin,
    createdAt: new Date(0),
    access,
  }

  await teamByosBindings().updateOne(
    { _id: new ObjectId(team) },
    { $set: { trelloIntegrations: [binding], updatedAt: new Date() } },
    { upsert: true },
  )
  accounts.set(ACCOUNT, {
    status: 'ACTIVE',
    user_id: binding.composioUserId,
    toolkit: { slug: 'trello' },
    auth_config: { id: AUTH_CONFIG },
  })
}

async function seedBots() {
  const bot = (owner: string, credentialAccess: Record<string, unknown>) => ({
    sessionId: `bot-${owner}`,
    userId: owner,
    teamId: team,
    avatar: '05-rembrandt',
    credentialAccess,
  })
  const picked = { trelloIntegrationIds: [bindingId.toHexString()] }

  await agentConversations().insertMany([
    bot(member, picked),
    bot(admin, { allCredentials: true }),
    // The Figma pick of the same id is not a Trello pick.
    bot(unpicked, { trelloIntegrationIds: [], figmaIntegrationIds: [bindingId.toHexString()] }),
    bot(viewer, picked),
    bot(leaving, picked),
  ] as never)
}

const movedRow = () => composioConnections().findOne({ teamId: team, 'migratedFrom.id': bindingId })

async function movedId() {
  const row = await movedRow()

  expect(row).not.toBeNull()

  return row!._id.toHexString()
}

const policyOf = (owner: string, id: string) =>
  mongoConnectionPolicyStore.read({
    teamId: team,
    botId: `bot-${owner}`,
    connection: catalogConnectionKey(id),
  })

const bindingsNow = async () =>
  (await teamByosBindings().findOne({ _id: new ObjectId(team) }))?.trelloIntegrations ?? []

async function clean() {
  await teams().deleteMany({ _id: { $in: [new ObjectId(team), new ObjectId(otherTeam)] } })
  await teamByosBindings().deleteMany({
    _id: { $in: [new ObjectId(team), new ObjectId(otherTeam)] },
  })
  await composioConnections().deleteMany({ teamId: { $in: [team, otherTeam] } })
  await db().collection('mexerica_connection_policies').deleteMany({ teamId: team })
  await db().collection('mexerica_composio_departures').deleteMany({ teamId: team })
  await db()
    .collection('mexerica_connection_names')
    .deleteMany({ _id: { $regex: `^team:${team}:` } } as never)
  await db()
    .collection('mexerica_composio_members')
    .deleteMany({ _id: { $in: people } } as never)
  await db()
    .collection('account_deletion_requests')
    .deleteMany({ _id: { $in: people } } as never)
  await revocations().deleteMany({ teamId: team })
  await agentConversations().deleteMany({ teamId: team })
}

describe.skipIf(!mongoEnabled)('Trello moves to the catalog as a team connection (MEP-99)', () => {
  beforeAll(async () => {
    await connectDb()
  })

  beforeEach(async () => {
    accounts = new Map()
    executed = []
    deleted = []
    setFlags(true)
    await clean()
    await seedTeam()
    await seedBinding()
    await seedBots()
    await db()
      .collection('account_deletion_requests')
      .insertOne({ _id: leaving, status: 'requested' } as never)
  })

  afterAll(async () => {
    await clean()
    Object.assign(config.byos, {
      mexericaComposioCatalog: original.catalog,
      mexericaComposioTeam: original.team,
      mexericaComposioCatalogFigma: original.figma,
      mexericaComposioCatalogTrello: original.trello,
      mexericaConnectionNames: original.names,
    })
    await closeDb()
  })

  test('its own switch needs the catalog and team connections, and is announced only then', async () => {
    const base = { mexericaComposioCatalog: true, mexericaComposioCatalogTrello: true }

    expect(migratedCatalogToolkits({ ...base, mexericaComposioTeam: true })).toEqual(['trello'])
    expect(
      migratedCatalogToolkits({
        ...base,
        mexericaComposioTeam: true,
        mexericaComposioCatalogFigma: true,
      }),
    ).toEqual(['figma', 'trello'])
    expect(migratedCatalogToolkits({ ...base, mexericaComposioTeam: false })).toEqual([])
    expect(
      migratedCatalogToolkits({
        ...base,
        mexericaComposioTeam: true,
        mexericaComposioCatalog: false,
      }),
    ).toEqual([])
    for (const [trello, teamOn, figma] of [
      [false, true, true],
      [true, false, false],
    ] as const) {
      setFlags(trello, teamOn, figma)
      await adminTeamRows(team)
      expect(await movedRow()).toBeNull()
    }
  })

  test('moves the same account with its name, today’s members and read-only bots, once', async () => {
    await db()
      .collection('mexerica_connection_names')
      .insertOne({
        _id: `team:${team}:shared:trello`,
        revision: 1,
        nextNumber: 3,
        entries: [{ id: bindingId.toHexString(), name: 'Roadmap', number: 2, revision: 1 }],
      } as never)
    // Run twice: the lazy move on the administrator's list, then again.
    await adminTeamRows(team)
    await migrate()
    const rows = await composioConnections().find({ teamId: team }).toArray()

    expect(rows).toHaveLength(1)
    const row = rows[0]!

    expect(row).toMatchObject({
      space: 'team',
      toolkit: 'trello',
      serviceName: 'Trello',
      composioAccountId: ACCOUNT,
      composioUserId: `${team}:${admin}`,
      authorizedBy: admin,
      authConfigId: AUTH_CONFIG,
      identity: 'boards-team',
      status: 'active',
      migratedFrom: { kind: 'trello', id: bindingId },
      migratedName: { name: 'Roadmap', number: 2 },
    })
    expect(row.orphanedAt).toBeUndefined()
    const byId = (a: string, b: string) => a.localeCompare(b)

    expect([...(row.memberAllowList ?? [])].sort(byId)).toEqual(
      [admin, member, unpicked].sort(byId),
    )
    const id = row._id.toHexString()

    expect(await policyOf(member, id)).toMatchObject({ mode: 'selected', effects: ['read'] })
    expect(await policyOf(admin, id)).toMatchObject({ mode: 'selected', effects: ['read'] })
    expect(
      await db()
        .collection('mexerica_connection_policies')
        .countDocuments({ teamId: team, updatedBy: migrationActor('trello') }),
    ).toBe(2)
    for (const owner of [unpicked, viewer, leaving]) expect(await policyOf(owner, id)).toBeNull()
    expect(await bindingsNow()).toHaveLength(1)
    // The name and number come along on the catalog's own list.
    const names = (await (await appAs(admin).request('/n/composio-trello')).json()) as {
      connections: { id: string; name: string; number: number }[]
    }

    expect(names.connections.find((each) => each.id === id)).toMatchObject({
      name: 'Roadmap',
      number: 2,
    })
  })

  test('a failure in the middle leaves nothing, and the next pass moves it', async () => {
    await expect(migrate({ afterMove: () => Promise.reject(new Error('boom')) })).rejects.toThrow(
      'boom',
    )
    expect(await movedRow()).toBeNull()
    expect(
      await db().collection('mexerica_connection_policies').countDocuments({ teamId: team }),
    ).toBe(0)
    await migrate()
    expect(await movedRow()).not.toBeNull()
  })

  test('an administrator demoted inside the move’s transaction authorizes nothing', async () => {
    await migrate({
      authConfigId: async () => {
        await seedTeam({ [admin]: 'MEMBER' })

        return AUTH_CONFIG
      },
    })
    const row = await movedRow()

    expect(row).toMatchObject({ status: 'needs_reconnect' })
    expect(row?.orphanedAt).toBeInstanceOf(Date)
    expect(await policyOf(member, row!._id.toHexString())).toBeNull()
    expect(await run(member, row!._id.toHexString())).toBe('connection_policy_denied')
  })

  test('runs only for a listed member’s released bot, every Trello read, no write', async () => {
    await migrate()
    const id = await movedId()

    expect(await run(member, id)).toBe('ran')
    expect(await run(member, id, UNLISTED_READ)).toBe('ran')
    expect(executed).toEqual([READ, UNLISTED_READ])
    expect(await run(member, id, WRITE)).not.toBe('ran')
    // Listed, but this bot never picked Trello (its Figma pick does not count).
    expect(await run(unpicked, id)).toBe('connection_policy_denied')
    for (const owner of [outsider, viewer, leaving]) expect(await run(owner, id)).not.toBe('ran')
    expect(await run(member, id, READ, otherTeam)).not.toBe('ran')
    expect(executed).toEqual([READ, UNLISTED_READ])
  })

  test('the older route keeps its own list of tools', async () => {
    await expect(
      executeTrelloTool(ACCOUNT, `${team}:${admin}`, UNLISTED_READ, {}),
    ).rejects.toMatchObject({ code: 'trello_tool_not_allowed' })
  })

  test('another team’s administrator or connection reaches nothing', async () => {
    await migrate()
    const id = await movedId()

    expect(await listedTeamConnection(otherTeam, otherAdmin, id)).toBeNull()
    expect(await listedTeamConnections(otherTeam, otherAdmin)).toEqual([])
    await composioConnections().updateOne(
      { _id: new ObjectId(id) },
      { $set: { teamId: otherTeam } },
    )
    expect(await run(member, id)).toBe('connection_policy_denied')
    expect(await run(otherAdmin, id, READ, otherTeam)).not.toBe('ran')
  })

  test('a member the older app removes is out of the catalog at once (P4)', async () => {
    await migrate()
    const id = await movedId()

    await teamByosBindings().updateOne(
      { _id: new ObjectId(team) },
      { $set: { 'trelloIntegrations.0.access.memberAllowList': [admin] } },
    )
    expect(await run(member, id)).toBe('connection_policy_denied')
    expect(await listedTeamConnections(team, member)).toEqual([])
    expect(await run(admin, id)).toBe('ran')
  })

  test('a bot whose owner takes Trello off on the older screen runs nothing (P4)', async () => {
    await migrate()
    const id = await movedId()

    expect(await run(member, id)).toBe('ran')
    await agentConversations().updateOne(
      { sessionId: `bot-${member}` },
      { $set: { 'credentialAccess.trelloIntegrationIds': [] } },
    )
    expect(await run(member, id)).toBe('forbidden')
  })

  test('the older app reconnecting moves the account: the row waits, then follows', async () => {
    await migrate()
    const id = await movedId()

    accounts.set('ca_trello2', { ...accounts.get(ACCOUNT)! })
    await teamByosBindings().updateOne(
      { _id: new ObjectId(team) },
      { $set: { 'trelloIntegrations.0.composioAccountId': 'ca_trello2' } },
    )
    expect(await run(member, id)).toBe('connection_policy_denied')
    await migrate()
    expect((await movedRow())?.composioAccountId).toBe('ca_trello2')
    expect(await run(member, id)).toBe('ran')
  })

  test('a catalog removal racing an older reconnect never takes the new binding or account', async () => {
    await migrate()
    const id = await movedId()

    await teamByosBindings().updateOne(
      { _id: new ObjectId(team) },
      { $set: { 'trelloIntegrations.0.composioAccountId': 'ca_trello2' } },
    )
    const res = await appAs(admin).request(`/c/team/${id}`, { method: 'DELETE' })

    expect(res.status).toBe(204)
    expect(await movedRow()).toBeNull()
    expect((await bindingsNow()).map((each) => each.composioAccountId)).toEqual(['ca_trello2'])
    expect(await revocations().findOne({ _id: 'ca_trello2' } as never)).toBeNull()
    expect(deleted).not.toContain('ca_trello2')
  })

  test('removing it on the catalog takes the binding too, never another member’s private one', async () => {
    await migrate()
    const id = await movedId()

    await teamByosBindings().updateOne(
      { _id: new ObjectId(team) },
      {
        $set: {
          'trelloIntegrations.0.access': { memberAllowList: [member], ownerUserId: member },
        },
      },
    )
    expect((await appAs(admin).request(`/c/team/${id}`, { method: 'DELETE' })).status).toBe(403)
    expect(await bindingsNow()).toHaveLength(1)
    await seedBinding()
    expect((await appAs(admin).request(`/c/team/${id}`, { method: 'DELETE' })).status).toBe(204)
    expect(await bindingsNow()).toEqual([])
    expect(await movedRow()).toBeNull()
  })

  test('the older disconnect without a reconnect takes the binding and the row, then the account', async () => {
    await migrate()

    expect(await disconnectOnOlder()).toEqual({ status: 204, deletes: [ACCOUNT] })
    expect(await bindingsNow()).toEqual([])
    expect(await movedRow()).toBeNull()
    expect(await queued()).toEqual([ACCOUNT])
  })

  test('the older disconnect keeps an account another binding still holds', async () => {
    await migrate()
    const holder = (await bindingsNow())[0]!

    await teamByosBindings().updateOne(
      { _id: new ObjectId(team) },
      { $push: { trelloIntegrations: { ...holder, id: new ObjectId(), memberId: 'trello-2' } } },
    )
    expect(await disconnectOnOlder()).toEqual({ status: 204, deletes: [] })
    expect((await bindingsNow()).map((each) => each.composioAccountId)).toEqual([ACCOUNT])
    expect(await movedRow()).toBeNull()
    expect(await queued()).toEqual([])
  })

  test('the older disconnect of a binding with no moved row keeps an account another binding holds', async () => {
    await migrate()
    const holder = (await bindingsNow())[0]!
    const unmoved = new ObjectId()

    await teamByosBindings().updateOne(
      { _id: new ObjectId(team) },
      { $push: { trelloIntegrations: { ...holder, id: unmoved, memberId: 'trello-2' } } },
    )
    expect(await disconnectOnOlder(unmoved)).toEqual({ status: 204, deletes: [] })
    expect((await bindingsNow()).map((each) => each.id.toHexString())).toEqual([
      bindingId.toHexString(),
    ])
    expect(await movedRow()).not.toBeNull()
    expect(await queued()).toEqual([])
  })

  test('the older disconnect of the only binding, never moved, revokes its account as before', async () => {
    expect(await disconnectOnOlder()).toEqual({ status: 204, deletes: [ACCOUNT] })
    expect(await bindingsNow()).toEqual([])
    expect(await queued()).toEqual([])
  })

  test('with the switch off, the older disconnect still keeps an account another binding holds', async () => {
    const holder = (await bindingsNow())[0]!
    const other = new ObjectId()

    setFlags(false)
    await teamByosBindings().updateOne(
      { _id: new ObjectId(team) },
      { $push: { trelloIntegrations: { ...holder, id: other, memberId: 'trello-2' } } },
    )
    expect(await disconnectOnOlder(other)).toEqual({ status: 204, deletes: [] })
    expect(await disconnectOnOlder()).toEqual({ status: 204, deletes: [ACCOUNT] })
    expect(await queued()).toEqual([])
  })

  test('an older reconnect landing inside the older disconnect keeps the new binding', async () => {
    await migrate()
    const NEW = 'ca_trello2'
    const read = byosAccount.findTrelloIntegration
    const spy = spyOn(byosAccount, 'findTrelloIntegration').mockImplementation(async (...args) => {
      const binding = await read(...args)

      // The disconnect read the binding; the older screen reconnects it before its pull.
      await persistTrelloBinding(
        new ObjectId(team),
        { ...binding!, composioAccountId: NEW },
        binding!.access!,
      )

      return binding
    })

    try {
      const { status, deletes } = await disconnectOnOlder()

      // The reconnect won: the disconnect reports the conflict, like every provider's.
      expect(status).toBe(409)
      expect(deletes).not.toContain(NEW)
      expect(spy).toHaveBeenCalled()
    } finally {
      spy.mockRestore()
    }
    expect((await bindingsNow()).map((each) => each.composioAccountId)).toEqual([NEW])
    expect(await queued()).toEqual([])
    // The row waits for its binding, then follows the new account.
    expect((await movedRow())?.composioAccountId).toBe(ACCOUNT)
    await migrate()
    expect((await movedRow())?.composioAccountId).toBe(NEW)
  })

  test('the older disconnect takes the row: unusable at once, then removed and queued', async () => {
    await migrate()
    const id = await movedId()

    await teamByosBindings().updateOne(
      { _id: new ObjectId(team) },
      { $set: { trelloIntegrations: [] } },
    )
    expect(await run(member, id)).toBe('connection_policy_denied')
    await forgetMigratedBinding('trello', team, bindingId)
    expect(await movedRow()).toBeNull()
    expect(await revocations().findOne({ _id: ACCOUNT } as never)).toMatchObject({
      via: 'migrated_disconnect',
    })
    expect(await policyOf(member, id)).toMatchObject({ mode: 'none' })
  })

  test('its authorizer leaving stops the row; the account stays while the binding uses it (P2)', async () => {
    await migrate()
    const id = await movedId()

    await teams().updateOne(
      { _id: new ObjectId(team), 'members.userId': new ObjectId(admin) },
      { $set: { 'members.$.deletedAt': new Date() } },
    )
    await departPair(team, admin, 'team_removal')
    expect((await movedRow())?.orphanedAt).toBeInstanceOf(Date)
    expect(await revocations().findOne({ _id: ACCOUNT } as never)).toBeNull()
    expect(await run(member, id)).not.toBe('ran')
  })

  test('the authorizer’s account deleted: the row goes, the account the binding uses stays', async () => {
    await migrate()

    expect(await closeAuthorizedBy(admin)).toEqual([])
    expect(await movedRow()).toBeNull()
    expect(await revocations().findOne({ _id: ACCOUNT } as never)).toBeNull()
    expect((await bindingsNow()).map((each) => each.composioAccountId)).toEqual([ACCOUNT])

    await migrate()
    await teamByosBindings().updateOne(
      { _id: new ObjectId(team) },
      { $set: { trelloIntegrations: [] } },
    )
    expect(await closeAuthorizedBy(admin)).toEqual([ACCOUNT])
    expect(await revocations().findOne({ _id: ACCOUNT } as never)).not.toBeNull()
  })

  test('the switch off hides the row from every bot and deletes nothing', async () => {
    await migrate()
    const id = await movedId()

    setFlags(false, true, true)
    expect(await run(member, id)).not.toBe('ran')
    expect(await listedTeamConnections(team, member)).toEqual([])
    expect(await adminTeamRows(team)).toEqual([])
    expect(await movedRow()).not.toBeNull()
    setFlags(true)
    expect(await run(member, id)).toBe('ran')
  })

  test('a rename on the older Trello name follows to the moved row', async () => {
    await migrate()
    const id = await movedId()
    const res = await appAs(admin).request('/n/trello', {
      method: 'PATCH',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ id: bindingId.toHexString(), name: 'Sprint', revision: 0 }),
    })

    expect(res.status).toBe(204)
    const state = await db()
      .collection<{ _id: string; entries: { id: string; name: string | null }[] }>(
        'mexerica_connection_names',
      )
      .findOne({ _id: `team:${team}:shared:composio-trello` })

    expect(state?.entries.find((entry) => entry.id === id)?.name).toBe('Sprint')
  })
})

// Runs when TEST_MONGODB_URI is set, with MONGODB_URI pointing at the same server (a replica set).
import { afterAll, beforeAll, beforeEach, describe, expect, spyOn, test } from 'bun:test'
import { Hono } from 'hono'
import { ObjectId } from 'mongodb'

import { config } from '@/config'
import { agentConversations } from '@/lib/agent/db/shared'
import * as figmaLib from '@/lib/byos/figma'
import { closeDb, connectDb, db } from '@/lib/db'
import { AppError, errorHandler } from '@/lib/errors'
import { teams } from '@/lib/identity/shared'
import { teamByosBindings } from '@/models'
import { figmaIntegrationsRoutes, persistFigmaBinding } from '@/routes/figma-integrations'

import { createCatalogActions } from './composio-actions'
import { createComposioConnectionStore } from './composio-connection-flow'
import { createComposioConnectionRoutes } from './composio-connection-routes'
import { composioConnections } from './composio-connections'
import { departPair } from './composio-departure-pair'
import { mirrorBindingRename } from './composio-binding-rename'
import {
  forgetMigratedBinding,
  migrationActor,
  removeBindingOrigin,
} from './composio-figma-migrated'
import { migrateBindingTeam } from './composio-figma-migration'
import { migratedCatalogToolkits } from './composio-google-toolkits'
import { revocations } from './composio-revocation-queue'
import { withTeamRow } from './composio-connection-slots'
import { listedTeamConnection, listedTeamConnections } from './composio-team-connections'
import { catalogConnectionKey } from './connection-policy'
import { mongoConnectionPolicyStore } from './connection-policy-store'
import { closeAuthorizedBy } from './team-data/sign-in-erasure'

import type { CatalogBot } from './composio-action-parts'
import type { ComposioConnection } from './composio-connections'
import type { TeamAuthVariables } from '@/middleware/auth'
import type { BindingAccess, FigmaIntegrationBinding } from '@/models'

const mongoEnabled = Boolean(process.env.TEST_MONGODB_URI)
const team = new ObjectId().toHexString()
const otherTeam = new ObjectId().toHexString()
const admin = new ObjectId().toHexString()
const member = new ObjectId().toHexString()
const unpicked = new ObjectId().toHexString()
const viewer = new ObjectId().toHexString()
const leaving = new ObjectId().toHexString()
const outsider = new ObjectId().toHexString()
const people = [admin, member, unpicked, viewer, leaving, outsider]
const AUTH_CONFIG = 'ac_figma'
const ACCOUNT = 'ca_figma1'
const bindingId = new ObjectId()
const original = {
  catalog: config.byos.mexericaComposioCatalog,
  team: config.byos.mexericaComposioTeam,
  figma: config.byos.mexericaComposioCatalogFigma,
}

type Account = {
  status: string
  user_id: string
  toolkit: { slug: string }
  auth_config: { id: string }
}

let accounts = new Map<string, Account>()
let executed: string[] = []
const request = <T>(method: string, path: string): Promise<T> => {
  const account = /^\/connected_accounts\/([^/]+)$/u.exec(path)?.[1]

  if (method === 'GET' && account) {
    const found = accounts.get(decodeURIComponent(account))

    return found
      ? Promise.resolve(found as T)
      : Promise.reject(new AppError(404, 'composio_request_failed', 'missing'))
  }
  const slug = /^\/tools\/([A-Z0-9_]+)$/u.exec(path)?.[1]

  if (method === 'GET' && slug) {
    const tags: Record<string, string[]> = {
      FIGMA_GET_FILE: ['readOnlyHint'],
      FIGMA_POST_COMMENT: ['destructiveHint'],
      FIGMA_NO_HINT: [],
    }

    return Promise.resolve({ slug, toolkit: { slug: 'figma' }, tags: tags[slug] ?? [] } as T)
  }
  const run = /^\/tools\/execute\/(.+)$/u.exec(path)?.[1]

  if (method === 'POST' && run) {
    executed.push(decodeURIComponent(run))

    return Promise.resolve({ successful: true, data: {}, error: null } as T)
  }

  return Promise.reject(new Error(`unexpected ${method} ${path}`))
}
const actions = createCatalogActions({ request, store: mongoConnectionPolicyStore })
const routes = createComposioConnectionRoutes(
  {
    mexericaComposioCatalog: true,
    mexericaConnectionNames: true,
    mexericaComposioTeam: true,
    composio: { apiKey: 'test-key' },
  },
  createComposioConnectionStore({ request, authConfigId: () => Promise.resolve(AUTH_CONFIG) }),
)

function removeOnCatalog(id: string) {
  const app = new Hono<{ Variables: TeamAuthVariables }>()

  app.onError(errorHandler)
  app.use('*', async (c, next) => {
    c.set('userId', admin)
    c.set('teamId', team)
    c.set('teamRole', 'ADMINISTRATOR')
    c.set('sessionId', 'session')
    await next()
  })
  app.route('/c', routes.team)

  return app.request(`/c/team/${id}`, { method: 'DELETE' })
}

/** The older screen's disconnect, with the Composio account deletes it sends. */
async function disconnectOnOlder(id = bindingId) {
  const app = new Hono<{ Variables: TeamAuthVariables }>()
  const deletes: string[] = []
  const realFetch = globalThis.fetch
  const key = config.byos.composio.apiKey

  app.onError(errorHandler)
  app.use('*', async (c, next) => {
    c.set('userId', admin)
    c.set('teamId', team)
    c.set('teamRole', 'ADMINISTRATOR')
    await next()
  })
  app.route('/figma-integrations', figmaIntegrationsRoutes)
  config.byos.composio.apiKey = 'test-key'
  globalThis.fetch = (async (url: string | URL | Request, init?: RequestInit) => {
    if (init?.method === 'DELETE')
      deletes.push(
        decodeURIComponent((url instanceof Request ? url.url : url.toString()).split('/').pop()!),
      )

    return new Response('{}')
  }) as typeof fetch
  try {
    const response = await app.request(`/figma-integrations/${id.toHexString()}`, {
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
const bindingAccounts = async () =>
  (await teamByosBindings().findOne({ _id: new ObjectId(team) }))?.figmaIntegrations?.map(
    (binding) => binding.composioAccountId,
  )

const migrate = (options: Parameters<typeof migrateBindingTeam>[2] = {}) =>
  migrateBindingTeam('figma', team, {
    authConfigId: () => Promise.resolve(AUTH_CONFIG),
    ...options,
  })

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

const run = (owner: string, id: string, action = 'FIGMA_GET_FILE', teamId = team) =>
  errorCode(actions.execute(botOf(owner, teamId), { connection: id, action, arguments: {} }))

function setFlags(figma: boolean, teamOn = true) {
  Object.assign(config.byos, {
    mexericaComposioCatalog: true,
    mexericaComposioTeam: teamOn,
    mexericaComposioCatalogFigma: figma,
  })
}

async function seedTeam(
  roles: Partial<Record<string, 'ADMINISTRATOR' | 'MEMBER' | 'VIEWER'>> = {},
) {
  await teams().deleteOne({ _id: new ObjectId(team) })
  await teams().insertOne({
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
  } as never)
}

async function seedBinding(access: BindingAccess = { memberAllowList: ['*'] } as BindingAccess) {
  const binding: FigmaIntegrationBinding = {
    id: bindingId,
    label: 'design',
    handle: 'design',
    email: 'design@example.test',
    composioAccountId: ACCOUNT,
    composioUserId: `${team}:${admin}`,
    authorizedBy: admin,
    createdAt: new Date(0),
    access,
    figmaUserId: 'figma-1',
  }

  await teamByosBindings().updateOne(
    { _id: new ObjectId(team) },
    { $set: { figmaIntegrations: [binding], updatedAt: new Date() } },
    { upsert: true },
  )
  accounts.set(ACCOUNT, {
    status: 'ACTIVE',
    user_id: binding.composioUserId,
    toolkit: { slug: 'figma' },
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

  await agentConversations().insertMany([
    bot(member, { figmaIntegrationIds: [bindingId.toHexString()] }),
    bot(admin, { allCredentials: true }),
    bot(unpicked, { figmaIntegrationIds: [] }),
    bot(viewer, { figmaIntegrationIds: [bindingId.toHexString()] }),
    bot(leaving, { figmaIntegrationIds: [bindingId.toHexString()] }),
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

async function clean() {
  await teams().deleteOne({ _id: new ObjectId(team) })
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

describe.skipIf(!mongoEnabled)('Figma moves to the catalog as a team connection (MEP-99)', () => {
  beforeAll(async () => {
    await connectDb()
  })

  beforeEach(async () => {
    accounts = new Map()
    executed = []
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
    })
    await closeDb()
  })

  test('the switch needs the catalog and team connections, and is announced only then', async () => {
    const base = { mexericaComposioCatalog: true, mexericaComposioCatalogFigma: true }

    expect(migratedCatalogToolkits({ ...base, mexericaComposioTeam: true })).toEqual(['figma'])
    expect(migratedCatalogToolkits({ ...base, mexericaComposioTeam: false })).toEqual([])
    expect(
      migratedCatalogToolkits({
        ...base,
        mexericaComposioTeam: true,
        mexericaComposioCatalog: false,
      }),
    ).toEqual([])
    for (const [figma, teamOn] of [
      [false, true],
      [true, false],
    ] as const) {
      setFlags(figma, teamOn)
      await migrate()
      expect(await movedRow()).toBeNull()
    }
  })

  test('moves the same account with its name, today’s members and read-only bots, once', async () => {
    await db()
      .collection('mexerica_connection_names')
      .insertOne({
        _id: `team:${team}:shared:figma`,
        revision: 1,
        nextNumber: 3,
        entries: [{ id: bindingId.toHexString(), name: 'Design', number: 2, revision: 1 }],
      } as never)
    await migrate()
    await migrate()
    const rows = await composioConnections().find({ teamId: team }).toArray()

    expect(rows).toHaveLength(1)
    const row = rows[0]!

    expect(row).toMatchObject({
      space: 'team',
      toolkit: 'figma',
      composioAccountId: ACCOUNT,
      composioUserId: `${team}:${admin}`,
      authorizedBy: admin,
      authConfigId: AUTH_CONFIG,
      status: 'active',
      migratedFrom: { kind: 'figma', id: bindingId },
      migratedName: { name: 'Design', number: 2 },
    })
    expect(row.orphanedAt).toBeUndefined()
    // No viewer on a shared binding, no one leaving: as the older route lets them today.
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
        .countDocuments({ teamId: team, updatedBy: migrationActor('figma') }),
    ).toBe(2)
    for (const owner of [unpicked, viewer, leaving]) expect(await policyOf(owner, id)).toBeNull()
    // The binding stays: the older route goes on for the app one version behind.
    expect(
      (await teamByosBindings().findOne({ _id: new ObjectId(team) }))?.figmaIntegrations,
    ).toHaveLength(1)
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

  test('an administrator demoted during the move authorizes nothing: the row is born stopped', async () => {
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

  test('an administrator who left before the move: the row is born stopped', async () => {
    await teams().updateOne(
      { _id: new ObjectId(team), 'members.userId': new ObjectId(admin) },
      { $set: { 'members.$.deletedAt': new Date() } },
    )
    await migrate()
    expect((await movedRow())?.orphanedAt).toBeInstanceOf(Date)
  })

  test('runs only for a listed member’s released bot, and only reads', async () => {
    await migrate()
    const id = await movedId()

    expect(await run(member, id)).toBe('ran')
    expect(executed).toEqual(['FIGMA_GET_FILE'])
    // Writing takes the bot owner's explicit choice.
    expect(await run(member, id, 'FIGMA_POST_COMMENT')).not.toBe('ran')
    // No read hint from the provider: refused on the catalog, the older route goes on (P3).
    expect(await run(member, id, 'FIGMA_NO_HINT')).not.toBe('ran')
    // Listed but no release for this bot.
    expect(await run(unpicked, id)).toBe('connection_policy_denied')
    // Not a member, a viewer, someone leaving: out.
    for (const owner of [outsider, viewer, leaving]) expect(await run(owner, id)).not.toBe('ran')
    // A bot of another team.
    expect(await run(member, id, 'FIGMA_GET_FILE', otherTeam)).not.toBe('ran')
    expect(executed).toEqual(['FIGMA_GET_FILE'])
  })

  test('another team’s administrator or connection reaches nothing', async () => {
    await migrate()
    const id = await movedId()

    expect(await listedTeamConnection(otherTeam, member, id)).toBeNull()
    await composioConnections().updateOne(
      { _id: new ObjectId(id) },
      { $set: { teamId: otherTeam } },
    )
    expect(await run(member, id)).toBe('connection_policy_denied')
  })

  test('a member the older app removes is out of the catalog at once (P4)', async () => {
    await migrate()
    const id = await movedId()

    await teamByosBindings().updateOne(
      { _id: new ObjectId(team) },
      { $set: { 'figmaIntegrations.0.access.memberAllowList': [admin] } },
    )
    expect(await run(member, id)).toBe('connection_policy_denied')
    expect(await listedTeamConnections(team, member)).toEqual([])
    expect(await listedTeamConnections(team, admin)).toHaveLength(1)
    expect(await run(admin, id)).toBe('ran')
  })

  test('the older app reconnecting moves the account: the row waits, then follows', async () => {
    await migrate()
    const id = await movedId()

    accounts.set('ca_figma2', { ...accounts.get(ACCOUNT)! })
    await teamByosBindings().updateOne(
      { _id: new ObjectId(team) },
      { $set: { 'figmaIntegrations.0.composioAccountId': 'ca_figma2' } },
    )
    expect(await run(member, id)).toBe('connection_policy_denied')
    await migrate()
    expect((await movedRow())?.composioAccountId).toBe('ca_figma2')
    expect(await run(member, id)).toBe('ran')
  })

  test('the older disconnect takes the row: unusable at once, then removed and queued', async () => {
    await migrate()
    const id = await movedId()

    await teamByosBindings().updateOne(
      { _id: new ObjectId(team) },
      { $set: { figmaIntegrations: [] } },
    )
    expect(await run(member, id)).toBe('connection_policy_denied')
    await forgetMigratedBinding('figma', team, bindingId)
    expect(await movedRow()).toBeNull()
    expect(await revocations().findOne({ _id: ACCOUNT } as never)).toMatchObject({
      via: 'migrated_disconnect',
    })
    expect(await policyOf(member, id)).toMatchObject({ mode: 'none' })
  })

  test('removing it on the catalog takes the binding too, never another member’s private one', async () => {
    await migrate()
    const row = (await movedRow()) as ComposioConnection

    await teamByosBindings().updateOne(
      { _id: new ObjectId(team) },
      {
        $set: { 'figmaIntegrations.0.access': { memberAllowList: [member], ownerUserId: member } },
      },
    )
    await expect(
      withTeamRow(team, async (session) => {
        await removeBindingOrigin(row, admin, session)
      }),
    ).rejects.toMatchObject({ code: 'binding_private' })
    await seedBinding()
    await withTeamRow(team, async (session) => {
      await removeBindingOrigin(row, admin, session)
    })
    expect(
      (await teamByosBindings().findOne({ _id: new ObjectId(team) }))?.figmaIntegrations,
    ).toEqual([])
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

  test('the switch off hides the row from every bot and deletes nothing', async () => {
    await migrate()
    const id = await movedId()

    setFlags(false)
    expect(await run(member, id)).not.toBe('ran')
    expect(await listedTeamConnections(team, member)).toEqual([])
    await migrate()
    expect(await movedRow()).not.toBeNull()
    setFlags(true)
    expect(await run(member, id)).toBe('ran')
  })

  test('a rename on the older name follows to the moved row', async () => {
    await migrate()
    const id = await movedId()

    await mirrorBindingRename('figma', team, admin, {
      id: bindingId.toHexString(),
      name: 'Brand',
      revision: 0,
    })
    const state = await db()
      .collection<{ _id: string; entries: { id: string; name: string | null }[] }>(
        'mexerica_connection_names',
      )
      .findOne({ _id: `team:${team}:shared:composio-figma` })

    expect(state?.entries.find((entry) => entry.id === id)?.name).toBe('Brand')
  })

  test('a deleted account takes the row; the account is queued only when no binding uses it', async () => {
    await migrate()
    const id = await movedId()

    await mongoConnectionPolicyStore.save(
      { teamId: team, botId: `bot-${member}`, connection: catalogConnectionKey(id) },
      { mode: 'all', effects: [] },
      0,
      admin,
    )
    expect(await closeAuthorizedBy(admin)).toEqual([])
    expect(await movedRow()).toBeNull()
    // No bot keeps a choice naming the row that went.
    expect((await policyOf(member, id))?.mode).toBe('none')
    expect(await revocations().findOne({ _id: ACCOUNT } as never)).toBeNull()
    expect(
      (await teamByosBindings().findOne({ _id: new ObjectId(team) }))?.figmaIntegrations?.map(
        (binding) => binding.composioAccountId,
      ),
    ).toEqual([ACCOUNT])

    await migrate()
    await teamByosBindings().updateOne(
      { _id: new ObjectId(team) },
      { $set: { figmaIntegrations: [] } },
    )
    expect(await closeAuthorizedBy(admin)).toEqual([ACCOUNT])
    expect(await revocations().findOne({ _id: ACCOUNT } as never)).not.toBeNull()
  })

  test('a bot whose owner takes Figma off on the older screen runs nothing, read on every call', async () => {
    await migrate()
    const id = await movedId()

    expect(await run(member, id)).toBe('ran')
    await agentConversations().updateOne(
      { sessionId: `bot-${member}` },
      { $set: { 'credentialAccess.figmaIntegrationIds': [] } },
    )
    expect(await run(member, id)).toBe('forbidden')
    expect(executed).toEqual(['FIGMA_GET_FILE'])
  })

  test('removing on the catalog without a reconnect takes the binding and queues the account', async () => {
    await migrate()

    expect((await removeOnCatalog(await movedId())).status).toBe(204)
    expect(await bindingAccounts()).toEqual([])
    expect(await queued()).toEqual([ACCOUNT])
  })

  test('removing on the catalog right after an older reconnect keeps the new binding', async () => {
    await migrate()
    const id = await movedId()
    const NEW = 'ca_figma2'

    accounts.set(NEW, { ...accounts.get(ACCOUNT)! })
    await teamByosBindings().updateOne(
      { _id: new ObjectId(team) },
      { $set: { 'figmaIntegrations.0.composioAccountId': NEW } },
    )
    const holder = {
      ...(await teamByosBindings().findOne({ _id: new ObjectId(team) }))!.figmaIntegrations![0]!,
      id: new ObjectId(),
      composioAccountId: ACCOUNT,
    }

    await teamByosBindings().updateOne(
      { _id: new ObjectId(team) },
      { $push: { figmaIntegrations: holder } },
    )
    expect((await removeOnCatalog(id)).status).toBe(204)
    expect(await movedRow()).toBeNull()
    expect(await bindingAccounts()).toEqual([NEW, ACCOUNT])
    // Another binding still holds the old account: nothing is queued.
    expect(await queued()).toEqual([])

    await teamByosBindings().updateOne(
      { _id: new ObjectId(team) },
      { $pull: { figmaIntegrations: { id: holder.id } } },
    )
    await teamByosBindings().updateOne(
      { _id: new ObjectId(team) },
      { $set: { 'figmaIntegrations.0.composioAccountId': ACCOUNT } },
    )
    await migrate()
    const again = await movedId()

    await teamByosBindings().updateOne(
      { _id: new ObjectId(team) },
      { $set: { 'figmaIntegrations.0.composioAccountId': NEW } },
    )
    expect((await removeOnCatalog(again)).status).toBe(204)
    expect(await bindingAccounts()).toEqual([NEW])
    expect(await queued()).toEqual([ACCOUNT])
  })

  test('the older disconnect without a reconnect takes the binding and the row, then the account', async () => {
    await migrate()

    expect(await disconnectOnOlder()).toEqual({ status: 204, deletes: [ACCOUNT] })
    expect(await bindingAccounts()).toEqual([])
    expect(await movedRow()).toBeNull()
    expect(await queued()).toEqual([ACCOUNT])
  })

  test('the older disconnect keeps an account another binding still holds', async () => {
    await migrate()
    const holder = { ...(await figmaLib.findFigmaIntegration(new ObjectId(team), bindingId))! }

    await teamByosBindings().updateOne(
      { _id: new ObjectId(team) },
      { $push: { figmaIntegrations: { ...holder, id: new ObjectId(), figmaUserId: 'figma-2' } } },
    )
    expect(await disconnectOnOlder()).toEqual({ status: 204, deletes: [] })
    expect(await bindingAccounts()).toEqual([ACCOUNT])
    expect(await movedRow()).toBeNull()
    expect(await queued()).toEqual([])
  })

  test('the older disconnect of a binding with no moved row keeps an account another binding holds', async () => {
    await migrate()
    const holder = { ...(await figmaLib.findFigmaIntegration(new ObjectId(team), bindingId))! }
    const unmoved = new ObjectId()

    await teamByosBindings().updateOne(
      { _id: new ObjectId(team) },
      { $push: { figmaIntegrations: { ...holder, id: unmoved, figmaUserId: 'figma-2' } } },
    )
    expect(await disconnectOnOlder(unmoved)).toEqual({ status: 204, deletes: [] })
    expect(await bindingAccounts()).toEqual([ACCOUNT])
    expect(await movedRow()).not.toBeNull()
    expect(await queued()).toEqual([])
  })

  test('an older reconnect landing inside the older disconnect keeps the new binding', async () => {
    await migrate()
    const NEW = 'ca_figma2'
    const read = figmaLib.findFigmaIntegration
    const spy = spyOn(figmaLib, 'findFigmaIntegration').mockImplementation(async (...args) => {
      const binding = await read(...args)

      // The disconnect read the binding; the older screen reconnects it before its pull.
      await persistFigmaBinding(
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
    } finally {
      spy.mockRestore()
    }
    expect(await bindingAccounts()).toEqual([NEW])
    expect(await queued()).toEqual([])
    // The row waits for its binding, then follows the new account.
    expect((await movedRow())?.composioAccountId).toBe(ACCOUNT)
    await migrate()
    expect((await movedRow())?.composioAccountId).toBe(NEW)
  })
})

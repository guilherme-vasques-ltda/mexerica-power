import { afterAll, beforeAll, beforeEach, describe, expect, spyOn, test } from 'bun:test'
import { Hono } from 'hono'
import { ObjectId } from 'mongodb'

import { config } from '@/config'
import { agentConversations } from '@/lib/agent/db'
import { closeDb, connectDb, db, withTransaction } from '@/lib/db'
import { errorHandler, notFoundHandler } from '@/lib/errors'
import { teams } from '@/lib/identity/shared'
import { personalCredentials } from '@/models'

import { createComposioConnectionStore } from './composio-connection-flow'
import { holdTeamRow } from './composio-connection-slots'
import { catalogRowsOf, namedViews } from './composio-connection-views'
import * as connectionsModule from './composio-connections'
import {
  MAX_CONNECTIONS_PER_MEMBER,
  MAX_CONNECTIONS_PER_TEAM,
  composioConnections,
  offeredToTeam,
} from './composio-connections'
import { composioNameSource, removeNamed } from './composio-name-source'
import { composioShareAdapter } from './composio-share-requests'
import { composioTeamNameSource, teamRowUsable } from './composio-team-connections'
import { connectionNames } from './connection-names'
import { catalogConnectionKey } from './connection-policy'
import { createShareRequestRoutes, shareRequests } from './connection-share-requests'
import { defaultConnectionPolicyDeps } from './connection-policy-routes'
import {
  allBotsOf,
  inheritConnectionPolicies,
  mongoConnectionPolicyStore,
} from './connection-policy-store'
import { MEXERICA_TEAM_DATA } from './team-data/registry'

import type { TeamAuthVariables } from '@/middleware/auth'

const mongoEnabled = Boolean(process.env.TEST_MONGODB_URI)
const team = new ObjectId().toHexString()
const admin = new ObjectId().toHexString()
const member = new ObjectId().toHexString()
const other = new ObjectId().toHexString()
const original = { ...config.byos }
const names = () =>
  db().collection<{
    _id: string
    entries: { id: string; number: number; name: string | null; revision?: number }[]
    revision: number
    nextNumber: number
  }>('mexerica_connection_names')
const policies = () => db().collection('mexerica_connection_policies')
const personalScope = (owner = member) => `personal:${owner}:composio-notion`
const teamScope = `team:${team}:shared:composio-notion`

/** A bot is its owner's when its id starts with theirs. */
const routes = createShareRequestRoutes(
  composioShareAdapter((userId, _teamId, botId) => Promise.resolve(botId.startsWith(userId))),
)

function appFor(
  userId: string,
  role: 'ADMINISTRATOR' | 'EDITOR' = 'EDITOR',
  teamId = team,
  shares = routes,
) {
  const app = new Hono<{ Variables: TeamAuthVariables }>()

  app.onError(errorHandler)
  app.notFound(notFoundHandler)
  app.use('*', async (c, next) => {
    c.set('userId', userId)
    c.set('teamId', teamId)
    c.set('teamRole', role)
    await next()
  })
  app.route('/r', shares)

  return app
}

const json = (body: unknown, method = 'POST') => ({
  method,
  headers: { 'Content-Type': 'application/json' },
  body: JSON.stringify(body),
})
const ask = (id: string, by = member) => appFor(by).request('/r', json({ id }))
const approve = (id: string, body: object) =>
  appFor(admin, 'ADMINISTRATOR').request(`/r/${id}/approve`, json(body))
const codeOf = async (res: Response) =>
  ((await res.json()) as { error?: { code?: string } }).error?.code

type Preview = {
  name: string | null
  number: number
  displayName: string
  nameAvailable: boolean
  revision: number
}

type ShareRequest = {
  connectionId: string
  requestedBy: string
  identity: string
  preview: Preview
}

async function listed() {
  const res = await appFor(admin, 'ADMINISTRATOR').request('/r')

  expect(res.status).toBe(200)

  return (
    (await res.json()) as {
      requests: [ShareRequest, ...ShareRequest[]]
    }
  ).requests
}

async function seedMembers(ended: string[] = [], admins = [admin]) {
  await teams().deleteOne({ _id: new ObjectId(team) })
  await teams().insertOne({
    _id: new ObjectId(team),
    name: 'Team',
    avatarUrl: '',
    ownerID: new ObjectId(),
    contactEmails: [],
    members: [admin, member, other].map((userId) => ({
      userId: new ObjectId(userId),
      role: admins.includes(userId) ? ('ADMINISTRATOR' as const) : 'MEMBER',
      joinedAt: new Date(0),
      ...(ended.includes(userId) ? { deletedAt: new Date() } : {}),
    })),
    createdAt: new Date(),
    updatedAt: new Date(),
  } as never)
}

async function personal(owner = member, name?: string) {
  const _id = new ObjectId()
  const now = new Date()

  await composioConnections().insertOne({
    _id,
    teamId: team,
    userId: owner,
    space: 'personal',
    toolkit: 'notion',
    serviceName: 'Notion',
    composioUserId: `${team}:${owner}`,
    composioAccountId: `ca_${_id.toHexString()}`,
    authConfigId: 'ac_notion',
    identity: `${owner}@example.test`,
    status: 'active',
    createdAt: now,
    updatedAt: now,
  })
  const id = _id.toHexString()

  if (name !== undefined) {
    await names().updateOne(
      { _id: personalScope(owner) },
      {
        $push: { entries: { id, number: 1, name, revision: 1 } },
        $inc: { revision: 1 },
        $max: { nextNumber: 2 },
      },
      { upsert: true },
    )
  }

  return id
}

async function release(id: string, botId: string, actor: string) {
  await mongoConnectionPolicyStore.save(
    { teamId: team, botId, connection: catalogConnectionKey(id) },
    { mode: 'all', effects: [] },
    0,
    actor,
  )
}

async function clean() {
  await teams().deleteOne({ _id: new ObjectId(team) })
  await composioConnections().deleteMany({ teamId: team })
  await shareRequests().deleteMany({ teamId: team })
  await policies().deleteMany({ teamId: team })
  await names().deleteMany({
    _id: {
      $in: [
        teamScope,
        personalScope(member),
        personalScope(other),
        `team:${team}:shared:composio-linear`,
        `personal:${other}:composio-linear`,
      ],
    },
  } as never)
  await db()
    .collection('mexerica_composio_members')
    .deleteMany({ _id: { $in: [admin, member, other, `team:${team}`] } } as never)
  await db()
    .collection('account_deletion_requests')
    .deleteMany({ _id: { $in: [member, admin] } } as never)
}

describe.skipIf(!mongoEnabled)('a member offering their own connection to the team (C6b)', () => {
  beforeAll(async () => {
    await connectDb()
  })

  beforeEach(async () => {
    Object.assign(config.byos, {
      mexericaComposioCatalog: true,
      mexericaComposioTeam: true,
      mexericaConnectionNames: true,
    })
    await clean()
    await seedMembers()
  })

  afterAll(async () => {
    Object.assign(config.byos, original)
    await clean()
    await closeDb()
  })

  test('only its owner asks, once; only an administrator sees the request, nothing moves yet', async () => {
    const id = await personal()

    expect((await ask(id, other)).status).toBe(404)
    expect((await ask(id)).status).toBe(201)
    expect((await ask(id)).status).toBe(201)
    expect(await shareRequests().countDocuments({ teamId: team })).toBe(1)
    expect((await appFor(member).request('/r')).status).toBe(403)
    const [request, ...rest] = await listed()

    expect(rest).toEqual([])
    expect(request).toEqual(
      expect.objectContaining({
        connectionId: id,
        requestedBy: member,
        identity: `${member}@example.test`,
        preview: expect.objectContaining({ name: null, number: 1, displayName: 'Notion 1' }),
      }),
    )
    expect(await composioConnections().findOne({ _id: new ObjectId(id) })).toEqual(
      expect.objectContaining({ space: 'personal', userId: member }),
    )
    const moved = await personal()

    await composioConnections().updateOne(
      { _id: new ObjectId(moved) },
      { $set: { migratedFrom: { kind: 'personal', id: new ObjectId() } } },
    )
    expect((await ask(moved)).status).toBe(404)
  })

  test('the list says which rows can be offered, by the same rule the request follows', async () => {
    const own = await personal()
    const moved = await personal()

    const older = new ObjectId()

    config.byos.mexericaComposioCatalogGmail = true
    await personalCredentials().insertOne({
      _id: older,
      userId: member,
      teamId: team,
      provider: 'gmail',
      login: `${member}@example.test`,
      composioAccountId: `ca_${moved}`,
      createdAt: new Date(),
      updatedAt: new Date(),
    } as never)
    await composioConnections().updateOne(
      { _id: new ObjectId(moved) },
      {
        $set: {
          toolkit: 'gmail',
          serviceName: 'Gmail',
          migratedFrom: { kind: 'personal', id: older },
        },
      },
    )
    const views = await namedViews(member, await catalogRowsOf(team, member), true)

    expect(Object.fromEntries(views.map((view) => [view.id, view.shareable]))).toEqual({
      [own]: true,
      [moved]: false,
    })
    expect(views.find((view) => view.id === own)?.identity).toBe(`${member}@example.test`)
    expect((await ask(moved)).status).toBe(404)
    expect((await ask(own)).status).toBe(201)
    expect(offeredToTeam({ space: 'team', migratedFrom: undefined })).toBe(false)
    await personalCredentials().deleteOne({ _id: older })
  })

  test('only an administrator of its own team decides it', async () => {
    const id = await personal()
    const elsewhere = new ObjectId().toHexString()

    await ask(id)
    const [{ preview }] = await listed()
    const decide = (by: ReturnType<typeof appFor>) =>
      Promise.all([
        by.request(`/r/${id}/approve`, json({ revision: preview.revision })),
        by.request(`/r/${id}`, { method: 'DELETE' }),
      ]).then((all) => all.map((res) => res.status))

    expect(await decide(appFor(member))).toEqual([403, 204])
    await ask(id)
    expect(await decide(appFor(admin, 'ADMINISTRATOR', elsewhere))).toEqual([404, 404])
    expect(await shareRequests().countDocuments({ teamId: team })).toBe(1)
    expect(await composioConnections().findOne({ _id: new ObjectId(id) })).toEqual(
      expect.objectContaining({ space: 'personal', userId: member }),
    )
  })

  test('approving moves it under the same id, listed for its owner, numbered in the team', async () => {
    const id = await personal()

    await release(id, `${member}-bot`, member)
    await ask(id)
    const [{ preview }] = await listed()
    const res = await approve(id, { revision: preview.revision })

    expect(res.status).toBe(200)
    const row = await composioConnections().findOne({ _id: new ObjectId(id) })

    expect(row).toEqual(
      expect.objectContaining({
        space: 'team',
        authorizedBy: member,
        memberAllowList: [member],
        listedAs: { [member]: 0 },
        membership: 0,
        sharedAt: expect.any(Date),
        listRevision: 1,
      }),
    )
    expect(row!.userId).toBeUndefined()
    expect(await shareRequests().countDocuments({ teamId: team })).toBe(0)
    expect((await names().findOne({ _id: teamScope }))?.entries).toEqual([
      expect.objectContaining({ id, number: 1, name: null }),
    ])
    expect(await policies().countDocuments({ connection: catalogConnectionKey(id) })).toBe(1)
    expect(await teamRowUsable(team, member, row!)).toBe(true)
    expect(await teamRowUsable(team, other, row!)).toBe(false)

    const next = await personal(other)

    await ask(next, other)
    const [{ preview: second }] = await listed()

    expect(second).toEqual(expect.objectContaining({ number: 2, displayName: 'Notion 2' }))
    expect((await approve(next, { revision: second.revision })).status).toBe(200)
    const numbered = await names().findOne({ _id: teamScope })

    expect(numbered?.entries.map((entry) => entry.number)).toEqual([1, 2])
    expect(numbered?.nextNumber).toBe(3)
  })

  test('its own name moves with it and its private number is retired', async () => {
    const id = await personal(member, 'Ops')
    const kept = await personal(member)

    await names().updateOne({ _id: personalScope() }, { $set: { nextNumber: 5 } })
    await ask(id)
    const [{ preview }] = await listed()

    expect(preview).toEqual(expect.objectContaining({ name: 'Ops', nameAvailable: true }))
    expect((await approve(id, { revision: preview.revision })).status).toBe(200)
    const inTeam = await names().findOne({ _id: teamScope })
    const own = await names().findOne({ _id: personalScope() })

    expect(inTeam?.entries).toEqual([expect.objectContaining({ id, name: 'Ops' })])
    expect((own?.entries as { id: string }[]).map((entry) => entry.id)).not.toContain(id)
    expect(own?.nextNumber).toBe(5)
    expect(kept).toBeString()
    // The team's lists show the name it brought, to the administrator and to its owner.
    for (const [userId, role] of [
      [admin, 'ADMINISTRATOR'],
      [member, 'EDITOR'],
    ] as const) {
      const source = (await composioTeamNameSource('composio-notion', team, userId, role))!
      const views = await connectionNames(teamScope, source.label, source.load)

      expect(views).toEqual([expect.objectContaining({ id, displayName: 'Ops', name: 'Ops' })])
    }
  })

  test('a name already used in the team holds the approval until another is chosen', async () => {
    const first = await personal(other, 'Ops')

    await ask(first, other)
    let [{ preview }] = await listed()

    expect((await approve(first, { revision: preview.revision })).status).toBe(200)
    const id = await personal(member, 'ops')

    await ask(id)
    ;[{ preview }] = await listed()
    expect(preview.nameAvailable).toBe(false)
    const held = await approve(id, { revision: preview.revision })

    expect(held.status).toBe(409)
    expect(await codeOf(held)).toBe('connection_name_unavailable')
    const numbered = await approve(id, { revision: preview.revision, name: 'Notion 7' })

    expect(await codeOf(numbered)).toBe('connection_name_unavailable')
    expect((await approve(id, { revision: preview.revision, name: 'Ops two' })).status).toBe(200)
    expect(
      ((await names().findOne({ _id: teamScope }))?.entries as { name: string }[]).map(
        (entry) => entry.name,
      ),
    ).toEqual(['Ops', 'Ops two'])
  })

  test('race: a rename in either space after the preview sends the administrator back to it', async () => {
    const id = await personal(member, 'Ops')

    await ask(id)
    const [{ preview }] = await listed()

    await names().updateOne(
      { _id: personalScope(), 'entries.id': id },
      { $set: { 'entries.$.name': 'Sales' }, $inc: { revision: 1 } },
    )
    const stale = await approve(id, { revision: preview.revision })

    expect(stale.status).toBe(409)
    expect(await codeOf(stale)).toBe('connection_names_changed')
    const [{ preview: fresh }] = await listed()

    expect(fresh.name).toBe('Sales')
    await names().updateOne(
      { _id: teamScope },
      { $inc: { revision: 1 }, $setOnInsert: { entries: [], nextNumber: 1 } },
      { upsert: true },
    )
    expect(await codeOf(await approve(id, { revision: fresh.revision }))).toBe(
      'connection_names_changed',
    )
    expect(
      await composioConnections().countDocuments({ _id: new ObjectId(id), space: 'team' }),
    ).toBe(0)
  })

  test('race: a first rename in flight in the space it leaves writes no name there', async () => {
    const codeOrRan = (promise: Promise<unknown>) =>
      promise.then(
        () => 'ran',
        (error: unknown) => (error as { code?: string }).code ?? String(error),
      )

    for (const named of [false, true]) {
      const id = await personal()

      if (named) await personal(member, 'Other')
      await ask(id)
      const [{ preview }] = await listed()
      const source = (await composioNameSource('composio-notion', member))!
      let moved = false
      const load = async () => {
        const rows = await source.load()

        if (!moved) {
          moved = true
          expect((await approve(id, { revision: preview.revision })).status).toBe(200)
        }

        return rows
      }

      expect(
        await codeOrRan(
          connectionNames(personalScope(), source.label, load, { id, name: 'Mine', revision: 0 }),
        ),
      ).toBe('connection_not_found')
      expect(await names().countDocuments({ _id: personalScope(), 'entries.id': id })).toBe(0)

      const shared = (await composioTeamNameSource(
        'composio-notion',
        team,
        admin,
        'ADMINISTRATOR',
      ))!
      let back = false
      const teamLoad = async () => {
        const rows = await shared.load()

        if (!back) {
          back = true
          await names().updateOne({ _id: teamScope }, { $pull: { entries: { id } } } as never)
          expect(
            (await appFor(member).request(`/r/${id}/unshare`, { method: 'POST' })).status,
          ).toBe(204)
        }

        return rows
      }

      expect(
        await codeOrRan(
          connectionNames(teamScope, shared.label, teamLoad, { id, name: 'Ops', revision: 0 }),
        ),
      ).toBe('connection_not_found')
      expect(await names().countDocuments({ _id: teamScope, 'entries.id': id })).toBe(0)
      await clean()
      await seedMembers()
    }
  })

  test('race: a connection its owner removed after asking is not approved, and the request goes', async () => {
    const id = await personal()

    await ask(id)
    const [{ preview }] = await listed()

    await composioConnections().deleteOne({ _id: new ObjectId(id) })
    expect((await approve(id, { revision: preview.revision })).status).toBe(404)
    expect(await shareRequests().countDocuments({ teamId: team })).toBe(0)
  })

  test('race: an approval landing while its owner removes it wins; the removal changes nothing', async () => {
    const id = await personal()

    await ask(id)
    const [{ preview }] = await listed()
    let approved = 0
    const read = connectionsModule.ownedComposioConnection
    const spy = spyOn(connectionsModule, 'ownedComposioConnection').mockImplementation(
      async (...args) => {
        const row = await read(...args)

        if (!approved) approved = (await approve(id, { revision: preview.revision })).status

        return row
      },
    )
    const revoked: string[] = []
    const store = createComposioConnectionStore({
      request: async <T>(method: string, path: string) => {
        if (method === 'DELETE') revoked.push(path)

        return {} as T
      },
    })

    try {
      await expect(removeNamed(store, team, member, id)).rejects.toMatchObject({
        code: 'composio_connection_changed',
      })
    } finally {
      spy.mockRestore()
    }
    expect(approved).toBe(200)
    expect(
      await composioConnections().countDocuments({ _id: new ObjectId(id), space: 'team' }),
    ).toBe(1)
    expect(revoked).toEqual([])

    const shared = await personal()

    await ask(shared)
    const [{ preview: next }] = await listed()

    expect((await approve(shared, { revision: next.revision })).status).toBe(200)
    await expect(removeNamed(store, team, member, shared)).rejects.toMatchObject({
      code: 'composio_connection_not_found',
    })
    expect(
      await composioConnections().countDocuments({ _id: new ObjectId(shared), space: 'team' }),
    ).toBe(1)
  })

  test('race: two approvals for a team one connection short of full: only one gets in', async () => {
    const now = new Date()

    await composioConnections().insertMany(
      Array.from({ length: MAX_CONNECTIONS_PER_TEAM - 1 }, (_, at) => ({
        _id: new ObjectId(),
        teamId: team,
        space: 'team' as const,
        authorizedBy: admin,
        toolkit: 'notion',
        serviceName: 'Notion',
        composioUserId: `${team}:${admin}`,
        composioAccountId: `ca_full${String(at)}`,
        authConfigId: 'ac_notion',
        identity: null,
        status: 'active' as const,
        createdAt: now,
        updatedAt: now,
      })),
    )
    const first = await personal()
    const second = await personal(other)

    // Two administrators, so nothing but the team's own lock is between the two approvals.
    await seedMembers([], [admin, other])

    // Another service, so its names are another space and only the team's limit is shared.
    await composioConnections().updateOne(
      { _id: new ObjectId(second) },
      { $set: { toolkit: 'linear', serviceName: 'Linear', authConfigId: 'ac_linear' } },
    )
    await ask(first)
    await ask(second, other)
    const previews = Object.fromEntries(
      (await listed()).map((request) => [request.connectionId, request.preview.revision]),
    )
    const base = composioShareAdapter(() => Promise.resolve(false))
    let during: Promise<Response> | undefined
    const racing = createShareRequestRoutes({
      ...base,
      async share(teamId, shareable, actor, session) {
        await base.share(teamId, shareable, actor, session)
        if (during) return
        during = Promise.resolve(
          appFor(other, 'ADMINISTRATOR').request(
            `/r/${second}/approve`,
            json({ revision: previews[second] }),
          ),
        )
        await new Promise((resolve) => setTimeout(resolve, 300))
      },
    })
    const res = await appFor(admin, 'ADMINISTRATOR', team, racing).request(
      `/r/${first}/approve`,
      json({ revision: previews[first] }),
    )

    expect(res.status).toBe(200)
    const late = await during!

    expect(late.status).toBe(409)
    expect(await codeOf(late)).toBe('composio_connection_limit')
    expect(await composioConnections().countDocuments({ teamId: team, space: 'team' })).toBe(
      MAX_CONNECTIONS_PER_TEAM,
    )
  })

  test('an owner who left, or is leaving, is not approved', async () => {
    const id = await personal()

    await ask(id)
    const [{ preview }] = await listed()

    await db()
      .collection('account_deletion_requests')
      .insertOne({ _id: member, status: 'requested' } as never)
    expect((await approve(id, { revision: preview.revision })).status).toBe(404)
    await db()
      .collection('account_deletion_requests')
      .deleteOne({ _id: member } as never)
    await seedMembers([member])
    expect((await approve(id, { revision: preview.revision })).status).toBe(404)
    expect(
      await composioConnections().countDocuments({ _id: new ObjectId(id), space: 'team' }),
    ).toBe(0)
  })

  test('race: its owner cancelling while the approval waits for the locks fails it, and nothing moves', async () => {
    const id = await personal()
    const base = composioShareAdapter(() => Promise.resolve(false))
    let askAgain = false
    const waiting = createShareRequestRoutes({
      ...base,
      async locked(teamId, ownerId, body) {
        await appFor(member).request(`/r/${id}`, { method: 'DELETE' })
        if (askAgain) await ask(id)
        await base.locked(teamId, ownerId, body)
      },
    })
    const approveWaiting = async () => {
      await ask(id)
      const [{ preview }] = await listed()

      return appFor(admin, 'ADMINISTRATOR', team, waiting).request(
        `/r/${id}/approve`,
        json({ revision: preview.revision }),
      )
    }

    expect((await approveWaiting()).status).toBe(404)
    expect(await shareRequests().countDocuments({ teamId: team })).toBe(0)
    askAgain = true
    expect((await approveWaiting()).status).toBe(404)
    expect(await shareRequests().countDocuments({ teamId: team })).toBe(1)
    expect(await composioConnections().findOne({ _id: new ObjectId(id) })).toEqual(
      expect.objectContaining({ space: 'personal', userId: member }),
    )
    expect(await names().findOne({ _id: teamScope })).toBeNull()
  })

  test('a connection from a team entry its owner already left is not brought back', async () => {
    const id = await personal()

    await composioConnections().updateOne({ _id: new ObjectId(id) }, { $set: { membership: 0 } })
    await ask(id)
    const [{ preview }] = await listed()

    await teams().updateOne(
      { _id: new ObjectId(team) },
      { $set: { 'members.1.deletedAt': new Date() } },
    )
    await teams().updateOne({ _id: new ObjectId(team) }, {
      $push: { members: { userId: new ObjectId(member), role: 'MEMBER', joinedAt: new Date() } },
    } as never)
    expect((await approve(id, { revision: preview.revision })).status).toBe(404)
    expect(await composioConnections().findOne({ _id: new ObjectId(id) })).toEqual(
      expect.objectContaining({ space: 'personal', userId: member, membership: 0 }),
    )
  })

  test("race: a release another member's bot got while it was back with its owner goes when it is shared again", async () => {
    const id = await personal()
    const share = async () => {
      await ask(id)
      const [{ preview }] = await listed()

      expect((await approve(id, { revision: preview.revision })).status).toBe(200)
    }

    await release(id, `${member}-bot`, member)
    await share()
    expect((await appFor(member).request(`/r/${id}/unshare`, json({}))).status).toBe(204)
    // Written after the take-back read the releases, as a first release in flight would be.
    await release(id, `${other}-bot`, other)
    await share()
    expect(
      (
        await policies()
          .find({ connection: catalogConnectionKey(id) })
          .sort({ botId: 1 })
          .toArray()
      ).map((doc) => [doc.botId as string, doc.mode as string]),
    ).toEqual(
      [
        [`${member}-bot`, 'all'],
        [`${other}-bot`, 'none'],
      ].sort(([a = ''], [b = '']) => a.localeCompare(b)),
    )
  })

  test("back with its owner, it stays with their own Bots only, never a project's Bot", async () => {
    const id = await personal()
    const real = createShareRequestRoutes(composioShareAdapter())
    const bots = { own: `${member}-own`, project: `${member}-project` }

    await agentConversations().insertMany(
      Object.values(bots).map((sessionId) => ({
        sessionId,
        teamId: team,
        userId: member,
        avatar: 'base',
        ...(sessionId === bots.project ? { projectBotOf: 'project-1' } : {}),
      })) as never,
    )
    try {
      await ask(id)
      const [{ preview }] = await listed()

      expect((await approve(id, { revision: preview.revision })).status).toBe(200)
      await release(id, bots.own, member)
      await release(id, bots.project, member)
      expect(
        (await appFor(member, 'EDITOR', team, real).request(`/r/${id}/unshare`, json({}))).status,
      ).toBe(204)
      const kept = await policies()
        .find({ connection: catalogConnectionKey(id) })
        .toArray()

      expect(Object.fromEntries(kept.map((doc) => [doc.botId, doc.mode]))).toEqual({
        [bots.own]: 'all',
        [bots.project]: 'none',
      })
    } finally {
      await agentConversations().deleteMany({ sessionId: { $in: Object.values(bots) } })
    }
  })

  /** Lists `other` on the shared row, as the administrator's list does. */
  const list = (id: string) =>
    composioConnections().updateOne({ _id: new ObjectId(id) }, [
      {
        $set: {
          memberAllowList: [member, other],
          listedAs: { [member]: '$membership', [other]: '$membership' },
        },
      },
    ])
  const reaches = async (id: string) =>
    (await catalogRowsOf(team, other, true)).some((row) => row._id.toHexString() === id)
  const open = (id: string, botId = `${other}-bot`, revision = 0) =>
    defaultConnectionPolicyDeps.store.save(
      { teamId: team, botId, connection: catalogConnectionKey(id) },
      { mode: 'all', effects: [] },
      revision,
      other,
    )
  const modes = async (id: string) =>
    Object.fromEntries(
      (
        await policies()
          .find({ connection: catalogConnectionKey(id) })
          .toArray()
      ).map((doc) => [doc.botId as string, doc.mode as string]),
    )

  test("race: a listed member's release that read the connection before it went back and was shared again is not written", async () => {
    const id = await personal()
    const share = async () => {
      await ask(id)
      const [{ preview }] = await listed()

      expect((await approve(id, { revision: preview.revision })).status).toBe(200)
    }

    await share()
    await list(id)
    // What the save reads first: the connection is one this member's bots may use.
    expect(await reaches(id)).toBe(true)
    expect(await open(id, `${other}-first`)).toEqual({ mode: 'all', effects: [], revision: 1 })
    expect((await appFor(member).request(`/r/${id}/unshare`, json({}))).status).toBe(204)
    await share()
    // The write comes only now, after both clean-ups: it is refused and nothing is stored.
    await expect(open(id)).rejects.toMatchObject({ status: 404 })
    await list(id)
    expect(await modes(id)).toEqual({ [`${other}-first`]: 'none' })
    // Listed again, a release asked now is a new one.
    expect(await open(id)).toEqual({ mode: 'all', effects: [], revision: 1 })
  })

  test("a release, and a new bot copying its maker's, wait for a change of space in flight", async () => {
    const id = await personal()

    await ask(id)
    const [{ preview }] = await listed()

    expect((await approve(id, { revision: preview.revision })).status).toBe(200)
    await list(id)
    await open(id, `${other}-maker`)
    const done: string[] = []
    let waiting: Promise<unknown>[] = []

    await withTransaction(async (session) => {
      await holdTeamRow(team, session)
      if (waiting.length) return
      waiting = [
        open(id).then(() => done.push('release')),
        inheritConnectionPolicies(team, `${other}-maker`, `${other}-child`, other).then(() =>
          done.push('copy'),
        ),
      ]
      await new Promise((resolve) => setTimeout(resolve, 300))
      expect(done).toEqual([])
      expect(await modes(id)).toEqual({ [`${other}-maker`]: 'all' })
    })
    await Promise.all(waiting)
    expect(new Set(done)).toEqual(new Set(['copy', 'release']))
    expect(await modes(id)).toEqual({
      [`${other}-maker`]: 'all',
      [`${other}-child`]: 'all',
      [`${other}-bot`]: 'all',
    })
  })

  test('race: a cancel drops only the offer it read, not one asked again meanwhile', async () => {
    const id = await personal()
    const proto = Object.getPrototypeOf(shareRequests()) as {
      findOne: (...args: unknown[]) => Promise<unknown>
    }
    const findOne = proto.findOne
    let again = true

    await ask(id)
    proto.findOne = async function (this: unknown, ...args: unknown[]) {
      const doc = await findOne.apply(this, args)

      // Right after the cancel read the request, its owner cancels and asks again.
      if (
        again &&
        (this as { collectionName: string }).collectionName === shareRequests().collectionName
      ) {
        again = false
        await shareRequests().updateOne({ teamId: team }, { $set: { offer: 'asked-again' } })
      }

      return doc
    }
    try {
      expect((await appFor(member).request(`/r/${id}`, { method: 'DELETE' })).status).toBe(204)
    } finally {
      proto.findOne = findOne
    }
    expect(await shareRequests().findOne({ teamId: team })).toEqual(
      expect.objectContaining({ offer: 'asked-again' }),
    )
    expect((await appFor(member).request(`/r/${id}`, { method: 'DELETE' })).status).toBe(204)
    expect(await shareRequests().countDocuments({ teamId: team })).toBe(0)
  })

  /** The routes with something happening while a request waits for the locks. */
  const waitingRoutes = (meanwhile: () => Promise<unknown>) => {
    const base = composioShareAdapter(() => Promise.resolve(false))

    return createShareRequestRoutes({
      ...base,
      async locked(teamId, ownerId, body) {
        await meanwhile()
        await base.locked(teamId, ownerId, body)
      },
    })
  }

  test('race: an administrator demoted while the approval waits for the locks approves nothing', async () => {
    const id = await personal()

    await ask(id)
    const [{ preview }] = await listed()
    const demote = waitingRoutes(() => seedMembers([], []))
    const res = await appFor(admin, 'ADMINISTRATOR', team, demote).request(
      `/r/${id}/approve`,
      json({ revision: preview.revision }),
    )

    expect(res.status).toBe(403)
    expect(await shareRequests().countDocuments({ teamId: team })).toBe(1)
    expect(await composioConnections().findOne({ _id: new ObjectId(id) })).toEqual(
      expect.objectContaining({ space: 'personal', userId: member }),
    )
    expect(await names().findOne({ _id: teamScope })).toBeNull()
    await seedMembers()
    const leaving = waitingRoutes(() =>
      db()
        .collection('account_deletion_requests')
        .insertOne({ _id: admin, status: 'requested' } as never),
    )

    try {
      expect(
        (
          await appFor(admin, 'ADMINISTRATOR', team, leaving).request(
            `/r/${id}/approve`,
            json({ revision: preview.revision }),
          )
        ).status,
      ).toBe(403)
    } finally {
      await db()
        .collection('account_deletion_requests')
        .deleteOne({ _id: admin } as never)
    }
    expect(
      await composioConnections().countDocuments({ _id: new ObjectId(id), space: 'team' }),
    ).toBe(0)
    expect((await approve(id, { revision: preview.revision })).status).toBe(200)
  })

  test('race: an administrator demoted while the take-back waits takes nothing back; its owner still may', async () => {
    const id = await personal()

    await ask(id)
    const [{ preview }] = await listed()

    expect((await approve(id, { revision: preview.revision })).status).toBe(200)
    const demote = waitingRoutes(() => seedMembers([], []))
    const unshare = (userId: string, role: 'ADMINISTRATOR' | 'EDITOR') =>
      appFor(userId, role, team, demote).request(`/r/${id}/unshare`, json({}))

    expect((await unshare(admin, 'ADMINISTRATOR')).status).toBe(403)
    expect(
      await composioConnections().countDocuments({ _id: new ObjectId(id), space: 'team' }),
    ).toBe(1)
    expect((await unshare(member, 'EDITOR')).status).toBe(204)
  })

  test('race: an account whose deletion is asked while its request waits records none', async () => {
    const id = await personal()
    const leaving = waitingRoutes(() =>
      db()
        .collection('account_deletion_requests')
        .insertOne({ _id: member, status: 'requested' } as never),
    )

    try {
      expect(
        (await appFor(member, 'EDITOR', team, leaving).request('/r', json({ id }))).status,
      ).toBe(403)
    } finally {
      await db()
        .collection('account_deletion_requests')
        .deleteOne({ _id: member } as never)
    }
    expect(await shareRequests().countDocuments({ teamId: team })).toBe(0)
    expect((await ask(id)).status).toBe(201)
  })

  test("taking it back never passes its owner's own limit", async () => {
    const id = await personal()

    await ask(id)
    const [{ preview }] = await listed()

    expect((await approve(id, { revision: preview.revision })).status).toBe(200)
    const now = new Date()

    await composioConnections().insertMany(
      Array.from({ length: MAX_CONNECTIONS_PER_MEMBER }, (_, at) => ({
        _id: new ObjectId(),
        teamId: team,
        userId: member,
        space: 'personal' as const,
        toolkit: 'linear',
        serviceName: 'Linear',
        composioUserId: `${team}:${member}`,
        composioAccountId: `ca_own${String(at)}`,
        authConfigId: 'ac_linear',
        identity: null,
        status: 'active' as const,
        createdAt: now,
        updatedAt: now,
      })),
    )
    const full = await appFor(member).request(`/r/${id}/unshare`, json({}))

    expect(full.status).toBe(409)
    expect(await codeOf(full)).toBe('composio_connection_limit')
    expect(await composioConnections().findOne({ _id: new ObjectId(id) })).toEqual(
      expect.objectContaining({ space: 'team', authorizedBy: member }),
    )
    await composioConnections().deleteOne({ teamId: team, userId: member, toolkit: 'linear' })
    expect((await appFor(member).request(`/r/${id}/unshare`, json({}))).status).toBe(204)
  })

  test('refusing drops the request and nothing else; only the administrator or the owner may', async () => {
    const id = await personal()

    await ask(id)
    expect((await appFor(other).request(`/r/${id}`, { method: 'DELETE' })).status).toBe(404)
    expect(
      (await appFor(admin, 'ADMINISTRATOR').request(`/r/${id}`, { method: 'DELETE' })).status,
    ).toBe(204)
    expect(await shareRequests().countDocuments({ teamId: team })).toBe(0)
    expect(await composioConnections().findOne({ _id: new ObjectId(id) })).toEqual(
      expect.objectContaining({ space: 'personal', userId: member }),
    )
  })

  test("taking it back returns it to its owner and drops other members' releases", async () => {
    const id = await personal()

    await ask(id)
    const [{ preview }] = await listed()

    await approve(id, { revision: preview.revision })
    await composioConnections().updateOne(
      { _id: new ObjectId(id) },
      { $push: { memberAllowList: other } },
    )
    await release(id, `${member}-bot`, member)
    await release(id, `${other}-bot`, other)
    expect((await appFor(other).request(`/r/${id}/unshare`, { method: 'POST' })).status).toBe(404)
    expect((await appFor(member).request(`/r/${id}/unshare`, { method: 'POST' })).status).toBe(204)
    const row = await composioConnections().findOne({ _id: new ObjectId(id) })

    expect(row).toEqual(expect.objectContaining({ space: 'personal', userId: member }))
    expect(row!.authorizedBy).toBeUndefined()
    expect(row!.memberAllowList).toBeUndefined()
    expect(row!.listedAs).toBeUndefined()
    expect(row!.sharedAt).toBeUndefined()
    expect(row!.listRevision).toBe(2)
    expect(
      (
        await policies()
          .find({ connection: catalogConnectionKey(id) })
          .sort({ botId: 1 })
          .toArray()
      ).map((doc) => [doc.botId as string, doc.mode as string, doc.updatedBy as string]),
    ).toEqual(
      [
        [`${member}-bot`, 'all', member],
        [`${other}-bot`, 'none', member],
      ].sort(([a = ''], [b = '']) => a.localeCompare(b)),
    )
    expect(
      (await names().findOne({ _id: teamScope }))?.entries as { id: string }[],
    ).not.toContainEqual(expect.objectContaining({ id }))
    expect((await appFor(member).request(`/r/${id}/unshare`, { method: 'POST' })).status).toBe(404)

    const next = await personal(other)

    await ask(next, other)
    expect((await listed())[0].preview).toEqual(expect.objectContaining({ number: 2 }))
  })

  test("its owner's choice for all their Bots goes along and comes back; it is only theirs", async () => {
    const id = await personal()

    await release(id, allBotsOf(member), member)
    await release(id, allBotsOf(other), other)
    const modeOf = async (owner: string) =>
      (
        await mongoConnectionPolicyStore.read({
          teamId: team,
          botId: allBotsOf(owner),
          connection: catalogConnectionKey(id),
        })
      )?.mode

    await ask(id)
    const [request] = await listed()

    expect((await approve(id, { revision: request.preview.revision })).status).toBe(200)
    expect([await modeOf(member), await modeOf(other)]).toEqual(['all', 'none'])
    expect((await appFor(member).request(`/r/${id}/unshare`, { method: 'POST' })).status).toBe(204)
    expect([await modeOf(member), await modeOf(other)]).toEqual(['all', 'none'])
  })

  test('a team connection made by an administrator is never taken back through here', async () => {
    const id = await personal()

    await composioConnections().updateOne(
      { _id: new ObjectId(id) },
      {
        $set: { space: 'team', authorizedBy: admin, memberAllowList: [] },
        $unset: { userId: '' },
      },
    )
    expect(
      (await appFor(admin, 'ADMINISTRATOR').request(`/r/${id}/unshare`, { method: 'POST' })).status,
    ).toBe(404)
  })

  test('the requests go with the team and with the account of who asked', async () => {
    const entry = MEXERICA_TEAM_DATA.find(
      (each) => each.collection === 'mexerica_connection_share_requests',
    )!

    await ask(await personal())
    await ask(await personal(other), other)
    await entry.eraseAccount!(member.toUpperCase())
    expect(
      (await shareRequests().find({ teamId: team }).toArray()).map((each) => each.requestedBy),
    ).toEqual([other])
    await entry.eraseTeam!(team.toUpperCase())
    expect(await shareRequests().countDocuments({ teamId: team })).toBe(0)
  })
})

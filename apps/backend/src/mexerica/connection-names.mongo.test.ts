import { afterAll, beforeAll, describe, expect, test } from 'bun:test'
import { Hono } from 'hono'
import { ObjectId } from 'mongodb'
import { createHash } from 'node:crypto'

import { config } from '@/config'
import { closeDb, connectDb, db } from '@/lib/db'
import { errorHandler, notFoundHandler } from '@/lib/errors'
import { teamMcpServers } from '@/lib/mcp/team-servers'
import {
  databaseConnections,
  personalCredentialPendingOAuth,
  personalCredentials,
  teamByosBindings,
} from '@/models'

import { connectionNames, connectionRename } from './connection-names'

import type { PersonalCredentialSummary } from '@/lib/personal-credentials'
import type { NuphosTeam } from '@/lib/identity'
import type { PersonalCredential } from '@/models'

const team = new ObjectId()
const secondTeam = new ObjectId()
const alice = new ObjectId().toHexString()
const bob = new ObjectId().toHexString()
const stranger = new ObjectId().toHexString()
const teamPath = `/teams/${team.toHexString()}`
const personal = '/personal-credentials'
const trello = `${teamPath}/connection-names/trello`
const mcp = `${teamPath}/mcp-servers`
const originalFlag = config.byos.mexericaConnectionNames
const mongoEnabled = Boolean(process.env.TEST_MONGODB_URI)
let app: typeof import('@/index-app').app
let bobInSecondTeam = true

if (mongoEnabled) {
  const { useIdentity } = await import('@/lib/test/doubles/identity')

  useIdentity({
    authenticateToken: (token: string) =>
      Promise.resolve(
        [alice, bob, stranger].includes(token)
          ? { user: { id: token, email: 'fixture@example.com', name: 'Fixture' } }
          : null,
      ),
    getTeamMembership: (userId, teamId) =>
      Promise.resolve(
        (teamId === team.toHexString() && userId !== stranger) ||
          (teamId === secondTeam.toHexString() && userId === bob && bobInSecondTeam)
          ? { role: userId === bob ? 'ADMINISTRATOR' : 'EDITOR' }
          : null,
      ),
    getMyTeams: (userId) =>
      Promise.resolve(
        userId === stranger
          ? []
          : [
              {
                id: team.toHexString(),
                role: userId === bob ? 'ADMINISTRATOR' : 'EDITOR',
              } as NuphosTeam,
              ...(userId === bob && bobInSecondTeam
                ? [{ id: secondTeam.toHexString(), role: 'ADMINISTRATOR' } as NuphosTeam]
                : []),
            ],
      ),
  })
  app = (await import('@/index-app')).app
}

const request = (path: string, user = bob, body?: object, method = body ? 'PATCH' : 'GET') =>
  app.request(path, {
    method,
    headers: { Authorization: `Bearer ${user}`, 'Content-Type': 'application/json' },
    body: body === undefined ? undefined : JSON.stringify(body),
  })

type Named = {
  id: string
  name: string | null
  displayName: string
  revision: number
  number: number | null
}

async function list(path: string, user = bob): Promise<Named[]> {
  const response = await request(path, user)

  expect(response.status).toBe(200)
  const payload = (await response.json()) as { version: number; connections: Named[] }

  expect(payload.version).toBe(1)

  return payload.connections
}

function credential(userId: string, login: string): PersonalCredential {
  const _id = new ObjectId()

  return {
    _id,
    userId,
    login,
    provider: 'github',
    providerUserId: _id.toHexString(),
    encryptedRefreshToken: null,
    accessTokenExpiresAt: null,
    createdAt: new Date(),
    updatedAt: new Date(),
  }
}

describe.skipIf(!mongoEnabled)('connection names API with MongoDB', () => {
  beforeAll(async () => {
    await connectDb()
    config.byos.mexericaConnectionNames = true
  })

  afterAll(async () => {
    config.byos.mexericaConnectionNames = originalFlag
    await personalCredentialPendingOAuth().deleteMany({ userId: alice })
    await personalCredentials().deleteMany({ userId: { $in: [alice, bob] } })
    await databaseConnections().deleteMany({ teamId: team })
    await teamByosBindings().deleteMany({ _id: { $in: [team, secondTeam] } })
    await teamMcpServers().deleteMany({ teamId: team.toHexString() })
    await db()
      .collection('mexerica_connection_names')
      .deleteMany({
        _id: {
          $regex: `^(?:personal:(?:${alice}|${bob}):|team:${team.toHexString()}:|mcp:${team.toHexString()}$)`,
        },
      } as never)
    await closeDb()
  })

  test('new clients fall back on old or disabled servers; old clients keep their original fields', async () => {
    const doc = credential(alice, 'original-label')
    const names = `${personal}/connection-names/github`

    await personalCredentials().insertOne(doc)
    const oldPayload = (await (await request(personal, alice)).json()) as {
      credentials: PersonalCredentialSummary[]
    }

    expect(oldPayload).toEqual({
      credentials: [
        {
          id: doc._id.toHexString(),
          provider: 'github',
          login: doc.login,
          workspaceName: null,
          teamId: null,
          connectedAt: doc.createdAt.toISOString(),
          status: 'connected',
        },
      ],
    })
    const oldServer = new Hono()

    oldServer.notFound(notFoundHandler)
    oldServer.onError(errorHandler)
    oldServer.get(personal, (c) => c.json(oldPayload))
    expect((await oldServer.request(names)).status).toBe(404)
    expect(await (await oldServer.request(personal)).json()).toEqual(oldPayload)

    const [entry] = await list(names, alice)

    expect(entry?.displayName).toBe('original-label')
    expect(
      (await request(names, alice, { id: entry!.id, name: 'Custom', revision: 0 })).status,
    ).toBe(204)
    expect(await list(names)).toEqual([])

    const code = 'fixture-code'
    const state = new ObjectId().toHexString()
    const sibling = {
      ...credential(alice, 'another-connection'),
      createdAt: new Date(doc.createdAt.getTime() + 1),
    }

    await personalCredentials().insertOne(sibling)
    const [numbered] = await list(names, alice)

    expect(numbered).toMatchObject({ id: doc._id.toHexString(), number: 1 })
    await personalCredentialPendingOAuth().insertOne({
      _id: state,
      userId: alice,
      provider: 'github',
      codeHash: createHash('sha256').update(code).digest('hex'),
      expiresAt: new Date(Date.now() + 60_000),
      staged: {
        login: 'reconnected',
        providerUserId: doc.providerUserId,
        encryptedRefreshToken: null,
        accessTokenExpiresAt: null,
      },
    })
    const reconnect = await request(`${personal}/github/complete`, alice, { state, code }, 'POST')

    expect(reconnect.status).toBe(200)
    expect(await reconnect.json()).toMatchObject({ id: entry!.id, login: 'reconnected' })
    expect((await list(names, alice))[0]).toMatchObject({
      id: entry!.id,
      displayName: 'Custom',
      number: 1,
    })
    await personalCredentials().deleteOne({ _id: sibling._id })
    const legacy = await (await request(personal, alice)).json()

    expect(legacy).toEqual({
      credentials: [{ ...oldPayload.credentials[0], login: 'reconnected' }],
    })
    config.byos.mexericaConnectionNames = false
    try {
      expect((await request(names, alice)).status).toBe(404)
      expect(await (await request(personal, alice)).json()).toEqual(legacy)
    } finally {
      config.byos.mexericaConnectionNames = true
    }
    expect((await list(names, alice))[0]?.displayName).toBe('Custom')
  })

  test('a new type and opaque ID share the same naming contract without granting access', async () => {
    const type = 'catalog_example'
    const id = 'local:example/01'
    const input = { id, name: 'Custom catalog label', revision: 0 }
    const scope = `personal:${alice}:${type}`
    const load = () =>
      Promise.resolve(
        [id, 'local:example/02'].map((id, index) => ({
          id,
          createdAt: new Date(index),
          fallback: 'Example',
          visible: true,
          editable: true,
        })),
      )

    const entries = await connectionNames(scope, 'Example', load, connectionRename.parse(input))

    expect(entries.map(({ id, displayName, number }) => ({ id, displayName, number }))).toEqual([
      { id, displayName: input.name, number: 1 },
      { id: 'local:example/02', displayName: 'Example 2', number: 2 },
    ])
    const personalNames = `${personal}/connection-names/${type}`
    const teamNames = `${teamPath}/connection-names/${type}`

    expect(await list(personalNames, alice)).toEqual([])
    expect(await list(teamNames)).toEqual([])
    expect((await request(personalNames, alice, input)).status).toBe(404)
    expect((await request(teamNames, bob, input)).status).toBe(404)
    expect((await request(teamNames, stranger)).status).toBe(403)
    expect((await request(`${personal}/connection-names/invalid.type`, alice)).status).toBe(400)
    expect((await connectionNames(scope, 'Example', load))[0]?.name).toBe(input.name)
  })

  test('a replacement of an unverified managed identity cannot inherit its custom name or number', async () => {
    const makeManaged = (remote: string): PersonalCredential => ({
      ...credential(alice, 'Google account'),
      provider: 'google-drive',
      providerUserId: remote,
      composioAccountId: remote,
    })
    const first = makeManaged('fixture-original')
    const second = makeManaged('fixture-other')
    const names = `${personal}/connection-names/google-drive`

    await personalCredentials().insertMany([first, second])
    const [entry, other] = await list(names, alice)
    const custom = { id: entry!.id, name: 'Original Composio', revision: 0 }

    expect((await request(names, alice, custom)).status).toBe(204)
    await personalCredentials().updateOne(
      { _id: first._id },
      { $set: { composioAccountId: 'fixture-replacement', providerUserId: 'fixture-replacement' } },
    )
    expect((await list(names, alice))[0]).toMatchObject({
      displayName: 'Google account',
      name: null,
      number: null,
      editable: false,
    })
    const rename = await request(names, alice, { ...custom, revision: 1 })

    expect(rename.status).toBe(409)
    expect(await rename.json()).toMatchObject({ error: { code: 'connection_identity_changed' } })
    expect((await request(names, alice, { ...custom, id: other!.id })).status).toBe(409)
    await personalCredentials().updateOne(
      { _id: first._id },
      {
        $set: { composioAccountId: first.composioAccountId, providerUserId: first.providerUserId },
      },
    )
    expect((await list(names, alice))[0]).toMatchObject({
      name: custom.name,
      number: entry!.number,
      editable: true,
    })
  })

  test('private bindings cannot cause observable number gaps or name conflicts for another member', async () => {
    const [a, b, c, d] = Array.from({ length: 4 }, () => new ObjectId()) as [
      ObjectId,
      ObjectId,
      ObjectId,
      ObjectId,
    ]
    const bind = (id: ObjectId, at: number, owner?: string) => ({
      id,
      label: 'Original Trello',
      createdAt: new Date(at),
      ...(owner ? { access: { ownerUserId: owner, memberAllowList: [owner] } } : {}),
    })

    await teamByosBindings().updateOne(
      { _id: team },
      {
        $set: { trelloIntegrations: [bind(a, 0, alice), bind(b, 1), bind(c, 2, bob), bind(d, 3)] },
      } as never,
      { upsert: true },
    )
    expect(await list(trello)).toMatchObject([
      { id: b.toHexString(), number: 1, displayName: 'Trello 1' },
      { id: d.toHexString(), number: 2, displayName: 'Trello 2' },
    ])
    const mine = `${trello}?space=mine`
    const name = (id: ObjectId) => ({ id: id.toHexString(), name: 'Quarterly work', revision: 0 })

    expect((await request(mine, alice, name(a))).status).toBe(204)
    expect((await request(mine, bob, name(a))).status).toBe(404)
    expect((await request(mine, bob, name(c))).status).toBe(204)
    expect((await request(trello, bob, name(b))).status).toBe(204)
    expect(await list(`${trello}?space=mine`)).toMatchObject([
      { id: c.toHexString(), number: null, name: 'Quarterly work' },
    ])
    expect((await request(trello, stranger)).status).toBe(403)

    const replaceSharedBinding = (owner?: string) =>
      teamByosBindings().updateOne({ _id: team, 'trelloIntegrations.id': b }, {
        $set: { 'trelloIntegrations.$': bind(b, 1, owner) },
      } as never)

    await replaceSharedBinding(alice)
    expect((await request(trello, bob, name(d))).status).toBe(204)
    await replaceSharedBinding()
    expect(await list(trello)).toMatchObject([
      { id: b.toHexString(), number: 1, name: null, displayName: 'Trello 1', revision: 2 },
      { id: d.toHexString(), number: 2, name: 'Quarterly work' },
    ])
    expect(
      (await request(trello, bob, { ...name(d), name: 'Quarterly Work', revision: 1 })).status,
    ).toBe(204)
    expect((await list(trello))[1]).toMatchObject({ name: 'Quarterly Work', revision: 2 })
    expect((await request(trello, bob, { ...name(b), revision: 2 })).status).toBe(409)
  })

  test.each(['figma', 'database-postgresql'] as const)(
    '%s restricted connections cannot affect either naming space',
    async (type) => {
      const [first, restricted, second] = Array.from({ length: 3 }, () => new ObjectId()) as [
        ObjectId,
        ObjectId,
        ObjectId,
      ]
      const names = `${teamPath}/connection-names/${type}`
      const mine = `${names}?space=mine`
      const restrictedUsers = [bob, new ObjectId().toHexString()]
      const bind = (id: ObjectId, at: number, memberAllowList = ['*']) => ({
        id,
        label: 'Original label',
        createdAt: new Date(at),
        access: { memberAllowList, ownerUserId: bob, agentPolicy: 'disabled' as const },
      })
      const write = async (...bindings: ReturnType<typeof bind>[]) => {
        if (type === 'figma') {
          await teamByosBindings().updateOne(
            { _id: team },
            { $set: { figmaIntegrations: bindings } } as never,
            { upsert: true },
          )

          return
        }
        await databaseConnections().deleteMany({ teamId: team })
        await databaseConnections().insertMany(
          bindings.map(({ id, label, ...binding }) => ({
            ...binding,
            _id: id,
            teamId: team,
            name: label,
            engine: 'postgresql',
          })) as never,
        )
      }

      await write(bind(first, 1))
      const before = await list(names, alice)

      expect(before).toMatchObject([{ id: first.toHexString(), number: null }])
      await write(bind(restricted, 0, restrictedUsers), bind(first, 1))
      expect(await list(names, alice)).toEqual(before)
      expect(await list(names, bob)).toMatchObject([{ id: first.toHexString(), number: null }])
      expect(await list(mine, bob)).toEqual([])
      expect(
        (await request(names, bob, { id: restricted.toHexString(), name: 'Chosen', revision: 0 }))
          .status,
      ).toBe(404)
      expect(
        (await request(names, bob, { id: first.toHexString(), name: 'Chosen', revision: 0 }))
          .status,
      ).toBe(204)

      await write(bind(restricted, 0, restrictedUsers), bind(first, 1), bind(second, 2))
      const numbered = await list(names, alice)

      expect(numbered).toMatchObject([
        { id: first.toHexString(), number: 1, name: 'Chosen' },
        { id: second.toHexString(), number: 2 },
      ])
      await write(
        bind(restricted, 0, restrictedUsers),
        bind(first, 1, restrictedUsers),
        bind(second, 2),
      )
      expect(await list(names, alice)).toEqual(numbered.slice(1))
      expect(await list(names, bob)).toMatchObject([{ id: second.toHexString(), number: 2 }])
      await write(bind(first, 1), bind(second, 2))
      expect(await list(names, alice)).toEqual(numbered)
    },
  )

  test('personal and private team GitHub connections use one owner sequence and name space', async () => {
    const account = credential(bob, 'personal-label')
    const privateBinding = account._id
    const sharedBinding = new ObjectId()
    const otherTeamBinding = new ObjectId()
    const names = `${teamPath}/connection-names/github`
    const mine = `${names}?space=mine`
    const personalNames = `${personal}/connection-names/github`
    const rename = { id: account._id.toHexString(), name: 'Chosen', revision: 0 }

    await personalCredentials().deleteMany({ userId: bob, provider: 'github' })
    await personalCredentials().insertOne(account)
    const original = await list(personalNames, bob)
    const bind = (id: ObjectId, access?: { memberAllowList: string[]; ownerUserId: string }) => ({
      id,
      accountLogin: 'team-label',
      createdAt: new Date(0),
      access,
    })

    await teamByosBindings().updateOne(
      { _id: team },
      {
        $set: {
          githubInstallations: [
            bind(sharedBinding),
            bind(privateBinding, { ownerUserId: bob, memberAllowList: [bob] }),
          ],
        },
      } as never,
      { upsert: true },
    )
    const privateRows = await list(mine, bob)
    const personalRows = await list(personalNames, bob)
    const sharedRows = await list(names, bob)

    expect(privateRows).toMatchObject([{ id: rename.id, displayName: 'GitHub 1', number: 1 }])
    expect(personalRows).toMatchObject([{ id: rename.id, displayName: 'GitHub 2', number: 2 }])
    expect(sharedRows).toMatchObject([{ id: sharedBinding.toHexString(), number: null }])
    expect(original).toMatchObject([{ id: rename.id, number: null }])
    expect(await list(mine, alice)).toEqual([])
    expect((await request(mine, alice, rename)).status).toBe(404)
    expect((await request(personalNames, bob, rename)).status).toBe(204)
    expect((await request(mine, bob, rename)).status).toBe(409)
    expect((await request(mine, bob, { ...rename, name: 'Team private' })).status).toBe(204)
    expect(await list(personalNames, bob)).toMatchObject([{ name: 'Chosen', number: 2 }])
    expect(await list(mine, bob)).toMatchObject([{ name: 'Team private', number: 1 }])
    expect(await list(names, bob)).toEqual(sharedRows)

    await teamByosBindings().updateOne(
      { _id: secondTeam },
      {
        $set: {
          githubInstallations: [
            bind(otherTeamBinding, { ownerUserId: bob, memberAllowList: [bob] }),
          ],
        },
      } as never,
      { upsert: true },
    )
    const otherMine = `/teams/${secondTeam.toHexString()}/connection-names/github?space=mine`

    expect(await list(otherMine, bob)).toMatchObject([
      { id: otherTeamBinding.toHexString(), number: 3 },
    ])
    expect(await list(mine, bob)).toMatchObject([{ id: rename.id, number: 1 }])
    expect(
      (await request(mine, bob, { ...rename, id: otherTeamBinding.toHexString() })).status,
    ).toBe(404)
    expect((await request(otherMine, alice)).status).toBe(403)
  })

  test('private bindings without personal adapters preserve numbers across membership changes', async () => {
    const [first, second, third] = Array.from({ length: 3 }, () => new ObjectId()) as [
      ObjectId,
      ObjectId,
      ObjectId,
    ]
    const firstSpace = `${teamPath}/connection-names/figma?space=mine`
    const secondSpace = `/teams/${secondTeam.toHexString()}/connection-names/figma?space=mine`
    const bind = (id: ObjectId, at: number) => ({
      id,
      label: 'Original label',
      createdAt: new Date(at),
      access: { ownerUserId: bob, memberAllowList: [bob] },
    })
    const update = (teamId: ObjectId, bindings: ReturnType<typeof bind>[]) =>
      teamByosBindings().updateOne(
        { _id: teamId },
        { $set: { figmaIntegrations: bindings } } as never,
        { upsert: true },
      )
    const rename = (id: ObjectId, name: string) => ({ id: id.toHexString(), name, revision: 0 })

    await update(team, [bind(first, 0)])
    await update(secondTeam, [bind(second, 1), bind(third, 2)])
    expect(await list(firstSpace)).toMatchObject([{ id: first.toHexString(), number: 1 }])
    expect(await list(secondSpace)).toMatchObject([
      { id: second.toHexString(), number: 2 },
      { id: third.toHexString(), number: 3 },
    ])
    expect((await request(secondSpace, bob, rename(second, 'Claimable'))).status).toBe(204)
    expect((await request(secondSpace, bob, rename(third, 'Still free'))).status).toBe(204)

    bobInSecondTeam = false
    try {
      expect((await request(secondSpace)).status).toBe(403)
      expect(await list(firstSpace)).toMatchObject([{ id: first.toHexString(), number: 1 }])
      expect((await request(firstSpace, bob, rename(second, 'Hidden'))).status).toBe(404)
      expect((await request(firstSpace, bob, rename(first, 'Still free'))).status).toBe(204)
      expect(
        (await request(firstSpace, bob, { ...rename(first, 'Claimable'), revision: 1 })).status,
      ).toBe(204)
    } finally {
      bobInSecondTeam = true
    }

    expect(await list(secondSpace)).toMatchObject([
      { id: second.toHexString(), number: 2, name: null, displayName: 'Figma 2' },
      { id: third.toHexString(), number: 3, name: 'Still free', displayName: 'Still free' },
    ])
    expect(await list(firstSpace)).toMatchObject([
      { id: first.toHexString(), number: 1, name: 'Claimable' },
    ])
  })

  test('Uptime Kuma uses the Desktop slug for listing and renaming', async () => {
    const id = new ObjectId()
    const names = `${teamPath}/connection-names/uptime-kuma`

    await teamByosBindings().updateOne(
      { _id: team },
      {
        $set: { uptimeKumaInstances: [{ id, label: 'Original', createdAt: new Date() }] },
      } as never,
      { upsert: true },
    )
    expect(await list(names)).toMatchObject([{ id: id.toHexString(), displayName: 'Original' }])
    expect(
      (await request(names, bob, { id: id.toHexString(), name: 'Monitoring', revision: 0 })).status,
    ).toBe(204)
    expect(await list(names)).toMatchObject([{ id: id.toHexString(), displayName: 'Monitoring' }])
    expect(await list(`${teamPath}/connection-names/uptimeKuma`)).toEqual([])
  })

  test('MCP numbers are stable through deletion; concurrent renames cannot claim the same name', async () => {
    const teamId = team.toHexString()
    const createdAt = new Date()
    const makeServer = (name: string) => ({
      _id: new ObjectId(),
      teamId,
      name,
      createdAt,
      updatedAt: createdAt,
      url: 'https://fixture.invalid',
      headers: [],
      createdBy: bob,
    })
    const [one, two, three] = ['one', 'two', 'three'].map(makeServer) as [
      ReturnType<typeof makeServer>,
      ReturnType<typeof makeServer>,
      ReturnType<typeof makeServer>,
    ]
    const names = `${teamPath}/mcp-connection-names`

    await teamMcpServers().insertMany([one, two])
    expect((await request(names, alice)).status).toBe(403)
    const [left, right] = await Promise.all([list(names), list(names)])

    expect(left).toEqual(right)
    expect(left.map(({ number }) => number)).toEqual([1, 2])
    expect(
      (await request(`${mcp}/${one._id.toHexString()}`, bob, undefined, 'DELETE')).status,
    ).toBe(200)
    expect((await list(names))[0]?.displayName).toBe('MCP 2')
    await teamMcpServers().insertOne(three)
    expect((await list(names)).map(({ number }) => number)).toEqual([2, 3])
    const results = await Promise.all([
      request(names, bob, { id: two._id.toHexString(), name: 'Équipe  outils', revision: 0 }),
      request(names, bob, {
        id: three._id.toHexString(),
        name: 'e\u0301quipe outils',
        revision: 0,
      }),
    ])

    expect(results.map(({ status }) => status).sort((a, b) => a - b)).toEqual([204, 409])
    const current = (await list(names)).find(({ name }) => name !== null)!

    expect((await request(names, bob, { id: current.id, name: 'Stale', revision: 0 })).status).toBe(
      409,
    )
    expect((await request(names, bob, { id: current.id, name: null, revision: 1 })).status).toBe(
      204,
    )
    expect((await list(names)).find(({ id }) => id === current.id)?.number).toBe(current.number)
    // The automatic "Service N" form stays the service's, in any case.
    expect((await request(names, bob, { id: current.id, name: 'mcp 9', revision: 2 })).status).toBe(
      409,
    )
    const legacy = (await (await request(mcp)).json()) as { mcpServers: { name: string }[] }

    expect(legacy.mcpServers.map(({ name }: { name: string }) => name)).toEqual(['two', 'three'])
  })
})

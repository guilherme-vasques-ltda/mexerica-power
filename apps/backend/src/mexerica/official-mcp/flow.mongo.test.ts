import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, spyOn, test } from 'bun:test'
import { Hono } from 'hono'
import { ObjectId } from 'mongodb'

import { config } from '@/config'
import { setConversationParent } from '@/lib/agent/db'
import { agentConversations } from '@/lib/agent/db/shared'
import { revokeDepartedMember } from '@/lib/byos/departing-member'
import { closeDb, connectDb, db } from '@/lib/db'
import { errorHandler } from '@/lib/errors'
import { teams } from '@/lib/identity/shared'

import { botPacksForTurn } from '../bot-packs/context'
import { eraseBotPacks, mongoPackStore } from '../bot-packs/store'
import { botPacksToolModule } from '../bot-packs/tools'
import * as webLock from '../chrome-extension/web-lock'
import { mongoConnectionPolicyStore } from '../connection-policy-store'

import { officialMcpProviders } from './availability'
import {
  disconnect,
  disconnectAccount,
  eraseWhere,
  listForPerson,
  renameAccount,
  setAccountBot,
  setBots,
} from './connections'
import { reconcileDepartures, revokeOfficialMcpOnDeparture, sweepOfficialMcp } from './departures'
import { completeSignIn, finishCallback, startSignIn } from './flow'
import { sweepAbandoned } from './grants'
import { fakeKeepaProtocol } from './keepa-protocol.fixture'
import { keptAccounts } from './kept-accounts'
import '../held-access'
import { fakeProvider } from './provider.fixture'
import { sheetsAllowed } from './sheets'
import { OFFICIAL_MCP_PROVIDERS } from './providers'
import { createOfficialMcpProxyHandler } from './proxy'
import { officialConversationMcpServers } from './session'
import { officialMcpClients, officialMcpConnections, officialMcpPending } from './store'
import { mediaAccess } from './titanos-upload-route'
import { accessTokenFor } from './tokens'

import type { PackStates } from '../bot-packs/model'
import type { ConnectionEffect } from '../connection-policy'
import type { OfficialMcpPending } from './store'
import type { AgentRef } from '@/lib/agents/identity'
import type { PreviewToolContext } from '@/lib/claude-code-preview/preview-tool-context'
import type { McpProxyFetch } from '@/lib/mcp/proxy'

const helium = OFFICIAL_MCP_PROVIDERS.helium10
const titanos = OFFICIAL_MCP_PROVIDERS.titanos
const { conty, himetrica, dinzo, monid, trello, treg } = OFFICIAL_MCP_PROVIDERS
const teamId = new ObjectId().toHexString()
const userId = new ObjectId().toHexString()
const otherId = new ObjectId().toHexString()
const otherTeam = new ObjectId().toHexString()

type Entry = { userId: string; ended?: boolean }

async function seedTeam(team: string, entries: Entry[]) {
  await teams().deleteOne({ _id: new ObjectId(team) })
  await teams().insertOne({
    _id: new ObjectId(team),
    name: 'Team',
    avatarUrl: '',
    ownerID: new ObjectId(),
    contactEmails: [],
    members: entries.map((entry, at) => ({
      userId: new ObjectId(entry.userId),
      role: 'MEMBER',
      joinedAt: new Date(at),
      ...(entry.ended ? { deletedAt: new Date() } : {}),
    })),
    createdAt: new Date(),
    updatedAt: new Date(),
  } as never)
}
const initiator = 'i'.repeat(43)
const settings = config.mexericaOfficialMcp
const publicUrl = config.agent.publicBackendUrl

let fake: ReturnType<typeof fakeProvider>
let titanosFake: ReturnType<typeof fakeProvider>
let newProviders: Map<string, ReturnType<typeof fakeProvider>>

const fetchAll = (async (url: string, init: never) => {
  const origin = new URL(url).origin
  const service = newProviders.get(origin) ?? (origin === titanos.issuer ? titanosFake : fake)

  return service.fetch(url, init)
}) as never
const deps = () => ({ fetch: fetchAll })

type Target = OfficialMcpPending['target']

async function signIn(provider = helium, user = userId, team = teamId, target?: Target) {
  const started = await startSignIn(
    {
      teamId: team,
      userId: user,
      provider: provider.id,
      initiator,
      acceptBroad: true,
      ...(target ? { target } : {}),
    },
    deps(),
  )
  const service =
    newProviders.get(provider.issuer) ?? (provider.id === 'titanos' ? titanosFake : fake)
  const back = service.approve(started.authorizeUrl)
  const callback = await finishCallback(provider.id, back, deps())

  if (!('code' in callback)) throw new Error(callback.error)

  return { started, back, callback }
}

async function connect(provider = helium, user = userId, team = teamId, target?: Target) {
  const { callback } = await signIn(provider, user, team, target)

  return completeSignIn(
    {
      teamId: team,
      userId: user,
      provider: provider.id,
      state: callback.state,
      code: callback.code,
      initiator,
    },
    deps(),
  )
}

// Real Mongo, never the default database.
describe.skipIf(!process.env.TEST_MONGODB_URI)('official MCP sign-in on MongoDB', () => {
  beforeAll(async () => {
    if (
      config.mongoUri !== process.env.TEST_MONGODB_URI ||
      !/^nuphos_test(?:_|$)/u.test(config.mongoDb)
    )
      throw new Error('Use an isolated nuphos_test database')
    await connectDb()
  })

  afterAll(async () => {
    config.mexericaOfficialMcp = settings
    config.agent.publicBackendUrl = publicUrl
    await closeDb()
  })

  beforeEach(async () => {
    await seedTeam(teamId, [{ userId }, { userId: otherId }])
    await seedTeam(otherTeam, [{ userId }])
    config.mexericaOfficialMcp = {
      enabled: true,
      providers: ['helium10', 'titanos', 'visor'],
      sheetsClientId: undefined,
      sheetsClientSecret: undefined,
      rankAgents: false,
      bling: false,
      titanosStudioRead: false,
      titanosPrivateMedia: false,
      titanosProof: undefined,
      encryptionKey: '11'.repeat(32),
      encryptionKeyPrevious: undefined,
      encryptionKeyId: 'test',
    }
    config.agent.publicBackendUrl = 'https://api.example.test'
    fake = fakeProvider(helium)
    titanosFake = fakeProvider(titanos)
    newProviders = new Map(
      [conty, himetrica, dinzo, monid, trello, treg].map((provider) => [
        provider.issuer,
        fakeProvider(provider),
      ]),
    )
    newProviders.set(new URL(monid.resource).origin, newProviders.get(monid.issuer)!)
    for (const url of [trello.resource, trello.issuer])
      newProviders.set(new URL(url).origin, newProviders.get(trello.issuer)!)
  })

  afterEach(async () => {
    await Promise.all([
      officialMcpConnections().deleteMany({}),
      officialMcpPending().deleteMany({}),
      officialMcpClients().deleteMany({}),
      agentConversations().deleteMany({ teamId }),
      teams().deleteMany({ _id: { $in: [new ObjectId(teamId), new ObjectId(otherTeam)] } }),
    ])
  })

  describe('availability', () => {
    test('the new cards are listed without a grant even when sign-in is unavailable', async () => {
      const catalog = await listForPerson({ teamId, userId })

      expect(catalog.slice(-4)).toEqual(
        [conty, himetrica, dinzo, trello].map(({ id, name, broadOnly }) => ({
          id,
          name,
          broadOnly,
          available: false,
          botAccess: true as const,
          botAccessReview: true as const,
          connections: [],
        })),
      )
    })

    test('only listed, classified providers are offered, and only with the flag on', () => {
      expect(officialMcpProviders()).toEqual(['titanos', 'helium10'])
      config.mexericaOfficialMcp = { ...config.mexericaOfficialMcp, enabled: false }
      expect(officialMcpProviders()).toEqual([])
    })

    test('with no provider named, every ready one is offered; without the key, none is', () => {
      const named = config.mexericaOfficialMcp

      config.mexericaOfficialMcp = { ...named, providers: [], rankAgents: true }
      expect(officialMcpProviders()).toEqual([
        'titanos',
        'helium10',
        'junglescout',
        'confluence',
        'rankagents',
        'clerk',
        'treg',
        'conty',
        'himetrica',
        'dinzo',
        'trello',
      ])
      config.mexericaOfficialMcp = { ...named, providers: [], encryptionKey: undefined }
      expect(officialMcpProviders()).toEqual([])
    })

    test('Monid is offered only when the server names it', () => {
      config.mexericaOfficialMcp.providers = []
      expect(officialMcpProviders()).not.toContain('monid')
      config.mexericaOfficialMcp.providers = ['monid']
      expect(officialMcpProviders()).toEqual(['monid'])
    })

    test('Treg is offered by default, and left out by a list without it', () => {
      config.mexericaOfficialMcp.providers = []
      expect(officialMcpProviders()).toContain('treg')
      config.mexericaOfficialMcp.providers = ['titanos']
      expect(officialMcpProviders()).toEqual(['titanos'])
    })

    test('a provider nobody can turn on is left out of the list', async () => {
      const ids = (await listForPerson({ teamId, userId })).map(({ id }) => id)

      expect(ids).toContain('conty')
      for (const id of ['otto', 'visor', 'higgsfield']) expect(ids).not.toContain(id)
    })

    test('a broad-only provider needs the explicit acceptance', async () => {
      await expect(
        startSignIn({ teamId, userId, provider: 'helium10', initiator }, deps()),
      ).rejects.toMatchObject({ code: 'official_mcp_broad_consent' })
    })

    test('changed metadata refuses the sign-in before anything is stored', async () => {
      fake.state.meta.as.token_endpoint = 'https://evil.example/token'
      await expect(
        startSignIn({ teamId, userId, provider: 'helium10', initiator, acceptBroad: true }, deps()),
      ).rejects.toMatchObject({ code: 'official_mcp_provider_changed' })
      expect(await officialMcpPending().countDocuments()).toBe(0)
    })
  })

  describe('sign-in', () => {
    test('the starting app claims a sealed grant with our one-time code', async () => {
      const view = await connect()

      expect(view).toMatchObject({
        provider: 'helium10',
        status: 'active',
        scopes: ['mcp:tools'],
        botIds: [],
      })
      const stored = await officialMcpConnections().findOne({ teamId, userId })

      expect(JSON.stringify(stored)).not.toContain('at-')
      expect(JSON.stringify(stored)).not.toContain('rt-')
      expect(await officialMcpPending().countDocuments()).toBe(0)
    })

    test('the app never receives the provider code', async () => {
      const { back, callback } = await signIn()

      expect(callback.code).not.toBe(back.code)
      expect(JSON.stringify(await officialMcpPending().findOne({}))).not.toContain(back.code)
    })

    test('a repeated callback is refused and changes nothing', async () => {
      const { back } = await signIn()

      expect(await finishCallback('helium10', back, deps())).toEqual({
        error: 'official_mcp_not_found',
      })
    })

    test('a callback on another provider path is refused', async () => {
      const started = await startSignIn(
        { teamId, userId, provider: 'helium10', initiator, acceptBroad: true },
        deps(),
      )
      const back = fake.approve(started.authorizeUrl)

      expect(await finishCallback('titanos', back, deps())).toEqual({
        error: 'official_mcp_not_found',
      })
    })

    test('a missing or swapped issuer is refused where the provider sends one', async () => {
      const started = await startSignIn({ teamId, userId, provider: 'titanos', initiator }, deps())
      const back = titanosFake.approve(started.authorizeUrl)

      expect(await finishCallback('titanos', { ...back, iss: undefined }, deps())).toEqual({
        error: 'official_mcp_issuer_mismatch',
      })
      const again = await startSignIn({ teamId, userId, provider: 'titanos', initiator }, deps())

      expect(
        await finishCallback(
          'titanos',
          { ...titanosFake.approve(again.authorizeUrl), iss: 'https://evil.example' },
          deps(),
        ),
      ).toEqual({ error: 'official_mcp_issuer_mismatch' })
    })

    test('scopes beyond the request are refused', async () => {
      fake.state.grantScope = 'mcp:tools mcp:admin'
      const started = await startSignIn(
        { teamId, userId, provider: 'helium10', initiator, acceptBroad: true },
        deps(),
      )

      expect(await finishCallback('helium10', fake.approve(started.authorizeUrl), deps())).toEqual({
        error: 'official_mcp_exchange_failed',
      })
      expect(fake.state.revoked).toEqual([])
      expect(await officialMcpConnections().countDocuments()).toBe(0)
    })

    test('Treg: a wider grant is refused and revoked, and nothing is stored', async () => {
      config.mexericaOfficialMcp.providers = ['treg']
      const upstream = newProviders.get(treg.issuer)!

      upstream.state.grantScope = 'treg:catalog treg:call treg:read treg:table'
      const started = await startSignIn({ teamId, userId, provider: 'treg', initiator }, deps())

      expect(await finishCallback('treg', upstream.approve(started.authorizeUrl), deps())).toEqual({
        error: 'official_mcp_exchange_failed',
      })
      expect(upstream.state.revoked).toEqual(['rt-3', 'at-3'])
      expect(await officialMcpConnections().countDocuments()).toBe(0)
    })

    test('completion needs the same person, team, code and app instance', async () => {
      const { callback } = await signIn()
      const base = {
        teamId,
        userId,
        provider: 'helium10',
        state: callback.state,
        code: callback.code,
        initiator,
      }

      for (const wrong of [
        { userId: otherId },
        { teamId: new ObjectId().toHexString() },
        { code: 'x'.repeat(43) },
        { initiator: 'j'.repeat(43) },
      ])
        await expect(completeSignIn({ ...base, ...wrong }, deps())).rejects.toMatchObject({
          code: 'official_mcp_not_ready',
        })
      expect(await completeSignIn(base, deps())).toMatchObject({ status: 'active' })
      await expect(completeSignIn(base, deps())).rejects.toMatchObject({
        code: 'official_mcp_not_ready',
      })
    })

    describe('at a provider that returns only to the computer', () => {
      beforeEach(() => {
        Object.assign(helium, { loopback: true })
      })
      afterEach(() => {
        Reflect.deleteProperty(helium, 'loopback')
      })
      const start = (loopbackPort?: number) =>
        startSignIn(
          {
            teamId,
            userId,
            provider: 'helium10',
            initiator,
            acceptBroad: true,
            ...(loopbackPort ? { loopbackPort } : {}),
          },
          deps(),
        )

      test('the browser goes to the port the app listens on, and the account is kept as usual', async () => {
        const started = await start(50123)

        expect(new URL(started.authorizeUrl).searchParams.get('redirect_uri')).toBe(
          'http://127.0.0.1:50123/callback',
        )
        const callback = await finishCallback(
          'helium10',
          fake.approve(started.authorizeUrl),
          deps(),
        )

        if (!('code' in callback)) throw new Error(callback.error)
        expect(
          await completeSignIn(
            {
              teamId,
              userId,
              provider: 'helium10',
              state: callback.state,
              code: callback.code,
              initiator,
            },
            deps(),
          ),
        ).toMatchObject({ status: 'active', botIds: [] })
      })

      test('each sign-in registers its own client and none is stored for reuse', async () => {
        const [a, b] = [await start(50123), await start(50124)].map(({ authorizeUrl }) =>
          new URL(authorizeUrl).searchParams.get('client_id'),
        )

        expect(a).not.toBe(b)
        expect(await officialMcpClients().countDocuments()).toBe(0)
      })

      test('a phone or an older app, with no port to give, is told to use the computer', async () => {
        await expect(start()).rejects.toMatchObject({ code: 'official_mcp_desktop_only' })
        expect(await officialMcpPending().countDocuments()).toBe(0)
      })

      test('the list tells the apps, and says nothing about the other providers', async () => {
        const listed = await listForPerson({ teamId, userId })

        expect(listed.filter((row) => 'desktopOnly' in row).map(({ id }) => id)).toEqual([
          'helium10',
          'bling',
        ])
      })
    })

    test('a port is ignored where the provider returns to the server', async () => {
      const started = await startSignIn(
        {
          teamId,
          userId,
          provider: 'helium10',
          initiator,
          acceptBroad: true,
          loopbackPort: 50123,
        },
        deps(),
      )

      expect(new URL(started.authorizeUrl).searchParams.get('redirect_uri')).toBe(
        'https://api.example.test/official-mcp/callback/helium10',
      )
    })

    test('a newer start replaces the older one', async () => {
      const first = await signIn()

      await startSignIn(
        { teamId, userId, provider: 'helium10', initiator, acceptBroad: true },
        deps(),
      )
      await expect(
        completeSignIn(
          {
            teamId,
            userId,
            provider: 'helium10',
            state: first.callback.state,
            code: first.callback.code,
            initiator,
          },
          deps(),
        ),
      ).rejects.toMatchObject({ code: 'official_mcp_not_ready' })
      expect(fake.state.revoked.length).toBeGreaterThan(0)
    })

    test('the flag off stops start and completion but not disconnection', async () => {
      const { callback } = await signIn()

      config.mexericaOfficialMcp = { ...config.mexericaOfficialMcp, enabled: false }
      await expect(
        completeSignIn(
          {
            teamId,
            userId,
            provider: 'helium10',
            state: callback.state,
            code: callback.code,
            initiator,
          },
          deps(),
        ),
      ).rejects.toMatchObject({ code: 'official_mcp_unavailable' })
      config.mexericaOfficialMcp = { ...config.mexericaOfficialMcp, enabled: true }
      await connect()
      config.mexericaOfficialMcp = { ...config.mexericaOfficialMcp, enabled: false }
      expect(await disconnect({ teamId, userId, provider: 'helium10' }, deps())).toEqual({
        revoked: true,
      })
    })

    test('an unclaimed grant is revoked by the sweep', async () => {
      await signIn()
      await officialMcpPending().updateMany({}, { $set: { expiresAt: new Date(0) } })
      expect(await sweepAbandoned(deps())).toBe(1)
      expect(fake.state.revoked).toContain('rt-3')
      expect(await officialMcpPending().countDocuments()).toBe(0)
    })

    test('the list shows only the person their own connection', async () => {
      await connect()
      const mine = await listForPerson({ teamId, userId })
      const theirs = await listForPerson({ teamId, userId: otherId })

      expect(mine.find((row) => row.id === 'helium10')?.connection?.status).toBe('active')
      expect(theirs.find((row) => row.id === 'helium10')?.connection).toBeUndefined()
      expect(mine.find((row) => row.id === 'conty')?.available).toBe(false)
    })
  })

  describe('renewal', () => {
    async function expired() {
      await connect()

      return (await officialMcpConnections().findOne({ teamId, userId }))!
    }

    const later = { now: () => Date.now() + 2 * 3600_000 }

    test('renews on the server and rotates the refresh token', async () => {
      const row = await expired()

      expect(await accessTokenFor(row._id, { fetch: fetchAll })).toBe('at-3')
      expect(await accessTokenFor(row._id, { fetch: fetchAll, ...later })).toBe('at-4')
      expect(fake.state.refreshCalls).toBe(1)
      expect((await officialMcpConnections().findOne({ _id: row._id }))?.generation).toBe(2)
    })

    test('concurrent calls renew once', async () => {
      const row = await expired()
      let open!: () => void

      fake.state.refreshGate = new Promise((resolve) => {
        open = resolve
      })
      const calls = [1, 2, 3].map(() =>
        accessTokenFor(row._id, {
          fetch: fetchAll,
          ...later,
          sleep: (ms) => new Promise((r) => setTimeout(r, Math.min(ms, 20))),
        }),
      )

      await new Promise((r) => setTimeout(r, 50))
      open()
      expect(new Set(await Promise.all(calls))).toEqual(new Set(['at-4']))
      expect(fake.state.refreshCalls).toBe(1)
    })

    test('invalid_grant drops the grant and asks to sign in again', async () => {
      const row = await expired()

      fake.state.refreshAnswer = Response.json({ error: 'invalid_grant' }, { status: 400 })
      await expect(accessTokenFor(row._id, { fetch: fetchAll, ...later })).rejects.toMatchObject({
        code: 'official_mcp_reconnect',
      })
      const after = await officialMcpConnections().findOne({ _id: row._id })

      expect(after?.status).toBe('reconnect')
      expect(after?.grant).toBeUndefined()
    })

    test('an ambiguous renewal is not retried or reported as revoked when disconnected', async () => {
      const row = await expired()

      fake.state.refreshAnswer = Response.json({}, { status: 503 })
      await expect(accessTokenFor(row._id, { fetch: fetchAll, ...later })).rejects.toMatchObject({
        code: 'official_mcp_reconnect',
      })
      expect(fake.state.refreshCalls).toBe(1)
      const after = await officialMcpConnections().findOne({ _id: row._id })

      expect(after?.status).toBe('reconnect')
      expect(after?.grant).toBeUndefined()
      await expect(
        disconnectAccount(
          { teamId, userId, provider: 'helium10', connection: row._id.toHexString() },
          deps(),
        ),
      ).resolves.toEqual({ revoked: false })
      expect(fake.state.revoked).toEqual([])
      expect(await officialMcpConnections().findOne({ _id: row._id })).toBeNull()
    })

    test('at another provider, a renewal with a wider grant is refused and the account stays as it was', async () => {
      const row = await expired()

      fake.state.refreshAnswer = Response.json({
        access_token: 'at-wide',
        refresh_token: 'rt-wide',
        token_type: 'Bearer',
        expires_in: 3600,
        scope: 'mcp:tools mcp:admin',
      })
      for (const calls of [1, 2]) {
        await expect(accessTokenFor(row._id, { fetch: fetchAll, ...later })).rejects.toMatchObject({
          status: 503,
          code: 'official_mcp_busy',
        })
        expect(fake.state.refreshCalls).toBe(calls)
      }
      expect(fake.state.revoked).toEqual([])
      expect(await officialMcpConnections().findOne({ _id: row._id })).toEqual(row)
    })

    test('Treg: an unreadable renewal stops the account, and a refusal page does not', async () => {
      config.mexericaOfficialMcp.providers = ['treg']
      const upstream = newProviders.get(treg.issuer)!
      const { id } = await connect(treg)
      const row = await officialMcpConnections().findOne({ _id: new ObjectId(id) })
      const renew = () => accessTokenFor(row!._id, { fetch: fetchAll, ...later })

      upstream.state.refreshAnswer = new Response('<html></html>', { status: 403 })
      await expect(renew()).rejects.toMatchObject({ code: 'official_mcp_busy' })
      expect((await officialMcpConnections().findOne({ _id: row!._id }))?.status).toBe('active')

      upstream.state.refreshAnswer = new Response('<html></html>', { status: 200 })
      await expect(renew()).rejects.toMatchObject({ code: 'official_mcp_reconnect' })
      expect(upstream.state.revoked).toEqual([])
      const after = await officialMcpConnections().findOne({ _id: row!._id })

      expect(after?.status).toBe('reconnect')
      expect(after?.grant).toBeUndefined()
    })

    for (const [name, scope] of [
      ['adds a permission', 'treg:catalog treg:call treg:read treg:table'],
      ['names no permission', undefined],
    ] as const) {
      test(`Treg: a renewal that ${name} is revoked, and only that account signs in again`, async () => {
        config.mexericaOfficialMcp.providers = ['treg']
        const upstream = newProviders.get(treg.issuer)!
        const first = await connect(treg)
        const second = await connect(treg, userId, teamId, { kind: 'add' })
        const [row, other] = await Promise.all(
          [first, second].map(({ id }) =>
            officialMcpConnections().findOne({ _id: new ObjectId(id) }),
          ),
        )

        upstream.state.refreshAnswer = Response.json({
          access_token: 'at-wide',
          refresh_token: 'rt-wide',
          token_type: 'Bearer',
          expires_in: 3600,
          ...(scope ? { scope } : {}),
        })
        for (let attempt = 0; attempt < 2; attempt += 1)
          await expect(
            accessTokenFor(row!._id, { fetch: fetchAll, ...later }),
          ).rejects.toMatchObject({ status: 409, code: 'official_mcp_reconnect' })
        expect(upstream.state.refreshCalls).toBe(1)
        expect(upstream.state.revoked).toEqual(['rt-wide', 'at-wide'])
        const after = await officialMcpConnections().findOne({ _id: row!._id })

        expect(after).toMatchObject({ status: 'reconnect', scopes: [...treg.scopes] })
        expect(after?.grant).toBeUndefined()
        expect(await officialMcpConnections().findOne({ _id: other!._id })).toEqual(other!)

        const shown = (await listForPerson({ teamId, userId })).find(({ id }) => id === 'treg')

        expect(shown?.connections.map(({ status }) => status)).toEqual(['reconnect', 'active'])
        upstream.state.refreshAnswer = null
        const again = await connect(treg, userId, teamId, {
          kind: 'replace',
          connectionId: first.id,
        })

        expect(again).toMatchObject({ status: 'active', scopes: [...treg.scopes] })
        expect(again.botIds).toEqual([])
      })
    }

    test('a renewal that ends after a disconnect restores nothing and is revoked', async () => {
      const row = await expired()
      let open!: () => void

      fake.state.refreshGate = new Promise((resolve) => {
        open = resolve
      })
      const pending = accessTokenFor(row._id, { fetch: fetchAll, ...later })

      await new Promise((r) => setTimeout(r, 30))
      await disconnect({ teamId, userId, provider: 'helium10' }, deps())
      open()
      await expect(pending).rejects.toMatchObject({ code: 'official_mcp_not_found' })
      expect(await officialMcpConnections().countDocuments()).toBe(0)
      expect(fake.state.revoked).toContain('rt-4')
    })

    test('a renewal past an expired lease is discarded', async () => {
      const row = await expired()
      let open!: () => void

      fake.state.refreshGate = new Promise((resolve) => {
        open = resolve
      })
      const pending = accessTokenFor(row._id, { fetch: fetchAll, ...later })

      await new Promise((r) => setTimeout(r, 30))
      await officialMcpConnections().updateOne(
        { _id: row._id },
        { $set: { lease: { id: 'someone-else', until: new Date(Date.now() + 60_000) } } },
      )
      open()
      await expect(pending).rejects.toMatchObject({ code: 'official_mcp_not_found' })
      expect((await officialMcpConnections().findOne({ _id: row._id }))?.generation).toBe(1)
    })
  })

  describe('use in a conversation', () => {
    const conversation = new ObjectId().toHexString()
    const bot = new ObjectId().toHexString()

    async function seed() {
      await agentConversations().insertMany([
        { sessionId: conversation, userId, teamId, createdAt: new Date() },
        { sessionId: bot, userId, teamId, avatar: 'bot', createdAt: new Date() },
      ] as never)
    }

    function app(agent: AgentRef, member = true, sheets?: typeof sheetsAllowed) {
      const handler = createOfficialMcpProxyHandler({
        sheetsAllowed: sheets,
        upstream: fetchAll,
        fetch: fetchAll,
        membership: (async () => (member ? { role: 'MEMBER' } : null)) as never,
      })
      const hono = new Hono<{ Variables: { agent: AgentRef; teamId: string } }>()

      hono.onError(errorHandler)
      hono.use('*', async (c, next) => {
        c.set('agent', agent)
        c.set('teamId', teamId)
        await next()
      })
      hono.on(['POST', 'GET', 'DELETE'], '/official-mcp/:provider', handler as never)
      hono.on(['POST', 'GET', 'DELETE'], '/official-mcp/:provider/:connection', handler as never)

      return (body: unknown, provider = 'helium10', method = 'POST') =>
        hono.request(`/official-mcp/${provider}`, {
          method,
          headers: { 'content-type': 'application/json' },
          ...(method === 'POST' ? { body: JSON.stringify(body) } : {}),
        })
    }

    const call = (name: string) => ({
      jsonrpc: '2.0',
      id: 9,
      method: 'tools/call',
      params: { name, arguments: {} },
    })

    test('Sheets reads and appends once, only for an enabled Bot and approved values', async () => {
      await seed()
      const provider = OFFICIAL_MCP_PROVIDERS.googlesheets
      const google = fakeProvider(provider)
      const rows = [['Example', 1]]
      const fetchGoogle = google.fetch

      google.state.meta.as.token_endpoint_auth_methods_supported = ['client_secret_post']
      google.fetch = async (url, init) => {
        if (url === 'https://openidconnect.googleapis.com/v1/userinfo')
          return Response.json({ sub: 'fixture-user' })
        if (url === provider.token) {
          const form = new URLSearchParams(init.body)

          expect(form.get('client_secret')).toBe('fixture')
          expect(form.has('resource')).toBe(false)
          form.set('resource', provider.resource)

          return fetchGoogle(url, { ...init, body: form.toString() })
        }
        if (url !== provider.resource) return fetchGoogle(url, init)
        await fetchGoogle(url, init)
        const { params } = JSON.parse(google.state.mcpBodies.at(-1)!) as {
          params: { name: string; arguments: { values: string[][]; spreadsheetId: string } }
        }

        if (params.arguments.spreadsheetId !== 'sample') return new Response(null, { status: 403 })
        if (params.name === 'append_values') rows.push(...params.arguments.values)

        return Response.json({
          jsonrpc: '2.0',
          id: 9,
          result: { structuredContent: { values: rows } },
        })
      }
      for (const url of [
        provider.issuer,
        provider.resource,
        provider.token,
        'https://openidconnect.googleapis.com',
      ])
        newProviders.set(new URL(url).origin, google)
      Object.assign(config.mexericaOfficialMcp, {
        providers: [provider.id],
        sheetsClientId: 'test-agent',
        sheetsClientSecret: 'fixture',
      })
      const account = await connect(provider)
      const route = `${provider.id}/${account.id}`
      const target = { spreadsheetId: 'sample', range: 'Sales!A1:B5' }
      const read = { ...call('get_values'), params: { name: 'get_values', arguments: target } }
      const write = {
        ...call('append_values'),
        params: { name: 'append_values', arguments: { ...target, values: [['Example', 2]] } },
      }
      let approved = false
      const run = app({ userId, sessionId: bot }, true, (who, body, scopes) =>
        sheetsAllowed(who, body, scopes, async (_, line) => {
          expect(JSON.parse(line)).toEqual(write.params.arguments)

          return approved
        }),
      )

      expect((await run(read, route)).status).toBe(403)
      await setAccountBot({
        teamId,
        userId,
        provider: provider.id,
        connection: account.id,
        botId: bot,
        allowed: true,
      })
      const mark = spyOn(webLock, 'markGoogleRead')

      expect(await (await run(read, route)).json()).toMatchObject({
        result: { structuredContent: { values: [['Example', 1]] } },
      })
      expect(mark.mock.calls).toEqual([[bot, 'googlesheets']])
      mark.mockRestore()
      expect(await (await run(write, route)).json()).toHaveProperty('error')
      expect(await (await run([write, write], route)).json()).toHaveProperty('error')
      expect(google.state.mcpBodies).toHaveLength(1)
      approved = true
      expect((await run(write, route)).status).toBe(200)
      expect(await (await run(read, route)).json()).toMatchObject({
        result: {
          structuredContent: {
            values: [
              ['Example', 1],
              ['Example', 2],
            ],
          },
        },
      })
      expect(google.state.mcpBodies).toHaveLength(3)
      target.spreadsheetId = 'other'
      expect((await run(read, route)).status).toBe(403)
      expect(await officialMcpClients().countDocuments({ provider: provider.id })).toBe(0)
      const again = await connect(provider, userId, teamId, { kind: 'add' })

      expect(again.id).toBe(account.id)
      expect(again.botIds).toContain(bot)
      expect(google.state.revoked).toHaveLength(0)
    })

    test('Keepa local protocol preserves account and Bot boundaries', async () => {
      await seed()
      const provider = OFFICIAL_MCP_PROVIDERS.keepa
      const oauth = fakeProvider(provider)
      const remote = fakeKeepaProtocol()

      newProviders.set(provider.issuer, oauth)
      config.mexericaOfficialMcp.providers = [provider.id]
      const person = { teamId, userId, provider: provider.id }
      const handler = createOfficialMcpProxyHandler({
        fetch: fetchAll,
        upstream: async (_url, init) => fetch(remote.url, init),
        membership: (async () => ({ role: 'MEMBER' })) as never,
      })
      const hono = new Hono<{ Variables: { agent: AgentRef; teamId: string } }>()
      let sessionId = conversation

      hono.onError(errorHandler)
      hono.use('*', async (c, next) => {
        c.set('agent', { userId, sessionId })
        c.set('teamId', teamId)
        await next()
      })
      hono.post('/official-mcp/:provider/:connection', handler as never)
      const send = (connection: string, body: unknown) =>
        hono.request(`/official-mcp/keepa/${connection}`, {
          method: 'POST',
          headers: { 'content-type': 'application/json', accept: 'application/json' },
          body: JSON.stringify(body),
        })

      try {
        const first = await connect(provider)
        const second = await connect(provider, userId, teamId, { kind: 'add' })

        await renameAccount({ ...person, connection: first.id, name: 'Loja Norte' })
        await renameAccount({ ...person, connection: second.id, name: 'Loja Sul' })
        const accounts = (await listForPerson({ teamId, userId })).find((p) => p.id === 'keepa')

        expect(accounts?.connections.map((c) => c.name)).toEqual(['Loja Norte', 'Loja Sul'])

        const initialized = await send(first.id, { jsonrpc: '2.0', id: 1, method: 'initialize' })

        expect(await initialized.json()).toMatchObject({
          jsonrpc: '2.0',
          id: 1,
          result: { capabilities: { tools: {} } },
        })
        expect(
          (await send(first.id, { jsonrpc: '2.0', method: 'notifications/initialized' })).status,
        ).toBe(202)
        const listed = await send(first.id, { jsonrpc: '2.0', id: 2, method: 'tools/list' })
        const listing = (await listed.json()) as { result: { tools: { name: string }[] } }

        expect(listing.result.tools.map((tool) => tool.name)).toEqual(remote.names)
        expect(remote.names).toHaveLength(27)
        const read = await send(first.id, call('get_products'))

        expect(await read.json()).toMatchObject({
          id: 9,
          result: { content: [{ type: 'text', text: 'Resultado fictício.' }] },
        })
        for (const name of [
          'tracking_add',
          'tracking_remove',
          'tracking_set_webhook',
          'tracking_get_notifications',
        ]) {
          const denied = await send(first.id, call(name))

          expect(await denied.json()).toMatchObject({ id: 9, error: { code: -32001 } })
        }
        expect(remote.calls).toEqual(['get_products'])
        for (const name of provider.readTools) {
          const response = await send(first.id, call(name))

          expect(await response.json()).toMatchObject({
            result: { content: [{ type: 'text', text: 'Resultado fictício.' }] },
          })
        }
        sessionId = bot
        expect((await send(first.id, call('get_products'))).status).toBe(403)
        await setAccountBot({ ...person, connection: first.id, botId: bot, allowed: true })
        expect((await send(first.id, call('get_products'))).status).toBe(200)
        expect((await send(second.id, call('get_products'))).status).toBe(403)
        await disconnectAccount({ ...person, connection: first.id }, deps())
        expect((await send(first.id, call('get_products'))).status).toBe(403)
        expect(remote.calls).toHaveLength(25)
        sessionId = conversation
        remote.setLimit(remote.calls.length)
        expect((await send(second.id, call('get_products'))).status).toBe(429)
        remote.stop()
        const unavailable = await send(second.id, call('get_products'))

        expect(unavailable.status).toBe(503)
        expect(await unavailable.json()).toMatchObject({
          error: { code: 'mcp_upstream_error', message: 'Remote MCP server request failed.' },
        })
      } finally {
        remote.stop()
      }
    })

    test('Trello: an allowed Bot reads and writes, within the choice saved for it', async () => {
      await seed()
      config.mexericaOfficialMcp.providers = ['trello']
      const upstream = newProviders.get(trello.issuer)!
      const person = { teamId, userId, provider: trello.id }
      const account = await connect(trello)
      const asBot = app({ userId, sessionId: bot })
      const run = (name: string) => asBot(call(name), `trello/${account.id}`)
      const pair = { teamId, botId: bot, connection: 'official-mcp:trello' }
      const choose = (effects: ConnectionEffect[], revision: number) =>
        mongoConnectionPolicyStore.save(pair, { mode: 'selected', effects }, revision, userId)

      expect((await run('trelloWriteCard')).status).toBe(403)
      await setAccountBot({ ...person, connection: account.id, botId: bot, allowed: true })
      expect((await run('trelloReadCard')).status).toBe(200)
      expect((await run('trelloWriteCard')).status).toBe(200)
      expect(await (await run('trelloDeleteCard')).json()).toMatchObject({
        error: { code: -32001 },
      })
      expect(upstream.state.mcpBodies).toHaveLength(2)

      await choose(['read'], 0)
      expect((await run('trelloReadCard')).status).toBe(200)
      expect((await run('trelloWriteCard')).status).toBe(403)
      await choose(['read', 'create', 'edit'], 1)
      expect((await run('trelloWriteCard')).status).toBe(200)
      expect(upstream.state.mcpBodies).toHaveLength(4)
      await db().collection('mexerica_connection_policies').deleteMany({ teamId })
    })

    for (const [provider, scope, read, write] of [
      [conty, 'campaigns:read', 'listar_campanhas', 'criar_campanha'],
      [himetrica, 'mcp', 'get_analytics', 'create_funnel'],
      [dinzo, 'dinzo:read', 'saldo_previsto', 'criar_meta'],
      [monid, 'openid offline_access user:org:read', 'monid_discover', 'monid_run'],
      [treg, 'treg:catalog treg:call treg:read', 'catalog_search', 'call'],
    ] as const) {
      test(`${provider.name}: browser consent, isolated Bot reads, and disconnect`, async () => {
        await seed()
        config.mexericaOfficialMcp.providers = [provider.id]
        const upstream = newProviders.get(provider.issuer)!
        const person = { teamId, userId, provider: provider.id }
        const asBot = app({ userId, sessionId: bot })

        if (provider.broadOnly) {
          await expect(startSignIn({ ...person, initiator }, deps())).rejects.toMatchObject({
            code: 'official_mcp_broad_consent',
          })
        }
        const first = await connect(provider)
        const second = await connect(provider, userId, teamId, { kind: 'add' })

        expect(first).toMatchObject({ provider: provider.id, scopes: scope.split(' '), botIds: [] })
        expect(second.id).not.toBe(first.id)
        expect(
          (await listForPerson({ teamId, userId: otherId })).find(({ id }) => id === provider.id)
            ?.connections,
        ).toEqual([])
        expect((await asBot(call(read), `${provider.id}/${first.id}`)).status).toBe(403)
        await setAccountBot({ ...person, connection: first.id, botId: bot, allowed: true })
        expect((await asBot(call(read), `${provider.id}/${first.id}`)).status).toBe(200)
        expect((await asBot(call(read), `${provider.id}/${second.id}`)).status).toBe(403)
        const refused = await asBot(call(write), `${provider.id}/${first.id}`)

        expect(await refused.json()).toMatchObject({ error: { code: -32001 } })
        expect(upstream.state.mcpBodies).toHaveLength(1)
        expect(upstream.state.mcpBodies[0]).toContain(read)
        await expect(
          disconnectAccount({ ...person, connection: first.id }, deps()),
        ).resolves.toEqual({
          revoked: provider.revoke !== null,
        })
        expect(upstream.state.revoked).toHaveLength(provider.revoke ? 2 : 0)
        expect((await asBot(call(read), `${provider.id}/${first.id}`)).status).toBe(403)
        expect(
          (
            await app({ userId, sessionId: conversation })(
              call(read),
              `${provider.id}/${second.id}`,
            )
          ).status,
        ).toBe(200)
      })
    }

    test('the owner reads in their own conversation; the bearer is added on the server only', async () => {
      await seed()
      await connect()
      const response = await app({ userId, sessionId: conversation })(call('get_listing_score'))

      expect(response.status).toBe(200)
      expect(fake.state.bearers).toEqual(['Bearer at-3'])
    })

    test('an unclassified tool never reaches the provider', async () => {
      await seed()
      await connect()
      const response = await app({ userId, sessionId: conversation })(call('update_everything'))

      expect(await response.json()).toMatchObject({ id: 9, error: { code: -32001 } })
      expect(fake.state.bearers).toEqual([])
    })

    test('a Bot needs the owner to allow it, and loses it when the list changes', async () => {
      await seed()
      await connect()
      const asBot = app({ userId, sessionId: bot })

      expect((await asBot(call('get_listing_score'))).status).toBe(403)
      await setBots({ teamId, userId, provider: 'helium10', botIds: [bot] })
      expect((await asBot(call('get_listing_score'))).status).toBe(200)
      await setBots({ teamId, userId, provider: 'helium10', botIds: [] })
      expect((await asBot(call('get_listing_score'))).status).toBe(403)
    })

    test("an account the Bot's packs turned off is refused before the provider, and back on works", async () => {
      await seed()
      await connect()
      await setBots({ teamId, userId, provider: 'helium10', botIds: [bot] })
      const row = await officialMcpConnections().findOne({ teamId, userId, provider: 'helium10' })
      const id = `connector:${row!._id.toHexString()}`
      const asBot = app({ userId, sessionId: bot })
      const titular = { botId: bot, teamId, ownerId: userId }
      const servers = () =>
        officialConversationMcpServers({
          teamId,
          userId,
          conversationOwnerUserId: userId,
          conversationId: bot,
          mount: 'https://api.example.test',
          authorization: 'Bearer conversation',
        })

      try {
        expect(await servers()).toHaveLength(1)
        for (const state of ['off', 'catalog'] as const) {
          await mongoPackStore.saveStates(titular, { [id]: state }, new Date())
          expect(await servers()).toEqual([])
          expect((await asBot(call('get_listing_score'))).status).toBe(403)
        }
        expect(fake.state.bearers).toEqual([])
        await mongoPackStore.saveStates(titular, {}, new Date())
        expect((await asBot(call('get_listing_score'))).status).toBe(200)
      } finally {
        await eraseBotPacks({ teamId })
      }
    })

    test('a Task out of its Bot reads only the accounts that Bot had, under the same choice', async () => {
      const sent = (task: string) => app({ userId, sessionId: task })(call('get_listing_score'))
      const task = async (sessionId: string) => {
        await agentConversations().insertOne({
          userId,
          teamId,
          sessionId,
          parentSessionId: bot,
          createdAt: new Date(),
        } as never)

        return sessionId
      }

      await seed()
      await connect()
      const shut = await task('task-shut')

      expect((await sent(shut)).status).toBe(403)
      await setConversationParent(shut, userId, teamId, null)
      await setBots({ teamId, userId, provider: 'helium10', botIds: [bot] })
      const [open, chosen] = [await task('task-open'), await task('task-chosen')]

      expect((await sent(open)).status).toBe(200)
      await setConversationParent(open, userId, teamId, null)
      const choices = db().collection('mexerica_connection_policies')

      try {
        await choices.insertOne({
          teamId,
          botId: bot,
          connection: 'official-mcp:helium10',
          mode: 'none',
          effects: [],
          revision: 1,
        })
        await setConversationParent(chosen, userId, teamId, null)

        expect((await sent(shut)).status).toBe(403)
        expect((await sent(open)).status).toBe(200)
        expect((await sent(chosen)).status).toBe(403)
      } finally {
        await choices.deleteMany({ teamId })
        await keptAccounts().deleteMany({ teamId })
      }
    })

    test("a private topic follows the Bot's own accounts and the choice made for each", async () => {
      const topic = new ObjectId().toHexString()
      const task = new ObjectId().toHexString()
      const row = { userId, teamId, createdAt: new Date() }
      const privateBot = { avatar: 'bot', agentRuntime: 'codex', generalAccess: 'none' }

      await agentConversations().insertMany([
        { ...row, ...privateBot, sessionId: bot },
        { ...row, sessionId: topic, botTopicOf: bot },
        { ...row, sessionId: task, parentSessionId: topic },
      ] as never)
      await connect()
      const account = await officialMcpConnections().findOne({ teamId, userId })
      const id = account!._id.toHexString()
      const pack = `connector:${id}`
      const input = { teamId, userId, conversationOwnerUserId: userId }
      const reach = async (sessionId: string, turnKey: string, begin = true) => {
        await botPacksForTurn({ sessionId, teamId, turn: turnKey, begin })
        const offered = await officialConversationMcpServers({
          ...input,
          conversationId: sessionId,
          turnKey,
          mount: 'https://api.example.test',
          authorization: 'Bearer conversation',
        })
        const sent = await app({ userId, sessionId, turnKey })(
          call('get_listing_score'),
          `helium10/${id}`,
        )

        return [offered.length, sent.status]
      }
      const choose = (states: PackStates) =>
        mongoPackStore.saveStates({ botId: bot, teamId, ownerId: userId }, states, new Date())
      const use = async (sessionId: string, turnKey: string, tool: string) => {
        const ctx = { ...input, sessionId, callerTurnKey: turnKey } as PreviewToolContext
        const { handlers } = await botPacksToolModule(ctx)

        return handlers(ctx)[tool]!({ name: 'mexerica-helium10' })
      }

      try {
        // Not allowed for the Bot: neither offered nor callable in its topic.
        expect(await reach(topic, 'none')).toEqual([0, 403])
        await setBots({ teamId, userId, provider: 'helium10', botIds: [bot] })
        for (const place of [topic, task]) expect(await reach(place, 'always')).toEqual([1, 200])

        await choose({ [pack]: 'off' })
        for (const place of [topic, task]) expect(await reach(place, 'off')).toEqual([0, 403])

        await choose({ [pack]: 'catalog' })
        expect(await reach(topic, 'c1')).toEqual([0, 403])
        expect(await use(topic, 'c1', 'use_pack')).not.toHaveProperty('isError', true)
        expect(await reach(topic, 'c1', false)).toEqual([0, 403])
        expect(await reach(topic, 'c2')).toEqual([1, 200])
        // Loaded in the topic only.
        expect(await reach(bot, 'b1')).toEqual([0, 403])
        await use(topic, 'c2', 'drop_pack')
        expect((await reach(topic, 'c2', false))[1]).toBe(403)

        // A Bot that is no longer private leaves its topics with nothing.
        await choose({})
        expect(await reach(topic, 'd1')).toEqual([1, 200])
        await agentConversations().updateOne(
          { sessionId: bot },
          { $set: { generalAccess: 'view' } },
        )
        expect(await reach(topic, 'd2')).toEqual([0, 403])
      } finally {
        await eraseBotPacks({ teamId })
      }
    })

    test("only the person's own Bots can be allowed", async () => {
      await seed()
      await connect()
      await expect(
        setBots({ teamId, userId, provider: 'helium10', botIds: [conversation] }),
      ).rejects.toMatchObject({
        code: 'official_mcp_bot_invalid',
      })
    })

    test('someone else, a guest turn or a former member gets nothing', async () => {
      await seed()
      await connect()

      expect(
        (await app({ userId: otherId, sessionId: conversation })(call('get_listing_score'))).status,
      ).toBe(403)
      expect(
        (
          await app({ userId: otherId, sessionId: conversation, conversationOwnerUserId: userId })(
            call('get_listing_score'),
          )
        ).status,
      ).toBe(403)
      expect(
        (await app({ userId, sessionId: conversation }, false)(call('get_listing_score'))).status,
      ).toBe(403)
      expect(await officialMcpConnections().countDocuments()).toBe(0)
      expect(fake.state.revoked).toContain('rt-3')
    })

    test('a disconnected connection stops at once', async () => {
      await seed()
      await connect()
      await disconnect({ teamId, userId, provider: 'helium10' }, deps())
      expect(
        (await app({ userId, sessionId: conversation })(call('get_listing_score'))).status,
      ).toBe(403)
    })

    test('a provider that now refuses the token asks to sign in again', async () => {
      await seed()
      await connect()
      fake.state.mcpStatus = 401
      expect(
        (await app({ userId, sessionId: conversation })(call('get_listing_score'))).status,
      ).toBe(409)
    })

    test('the conversation receives our proxy address, never the provider token', async () => {
      await seed()
      await connect()
      const input = {
        teamId,
        userId,
        conversationOwnerUserId: userId,
        conversationId: conversation,
        mount: 'https://api.example.test/agent-sessions/s/teams/t',
        authorization: 'Bearer conversation-token',
      }
      const servers = await officialConversationMcpServers(input)

      const id = (await officialMcpConnections().findOne({ teamId, userId }))!._id.toHexString()

      expect(servers).toEqual([
        {
          name: 'mexerica-helium10',
          type: 'http',
          url: `https://api.example.test/agent-sessions/s/teams/t/official-mcp/helium10/${id}`,
          headers: [{ name: 'Authorization', value: 'Bearer conversation-token' }],
        },
      ])
      expect(await officialConversationMcpServers({ ...input, conversationId: bot })).toEqual([])
      expect(
        await officialConversationMcpServers({ ...input, conversationOwnerUserId: otherId }),
      ).toEqual([])
    })
  })

  describe('several accounts', () => {
    const conversation = new ObjectId().toHexString()
    const bot = new ObjectId().toHexString()
    const add = { kind: 'add' as const }
    const mine = { teamId, userId, provider: 'helium10' }

    async function seed() {
      await agentConversations().insertMany([
        { sessionId: conversation, userId, teamId, createdAt: new Date() },
        { sessionId: bot, userId, teamId, avatar: 'bot', createdAt: new Date() },
      ] as never)
    }

    function proxy(agent: AgentRef) {
      const handler = createOfficialMcpProxyHandler({
        upstream: fetchAll,
        fetch: fetchAll,
        membership: (async () => ({ role: 'MEMBER' })) as never,
      })
      const hono = new Hono<{ Variables: { agent: AgentRef; teamId: string } }>()

      hono.onError(errorHandler)
      hono.use('*', async (c, next) => {
        c.set('agent', agent)
        c.set('teamId', teamId)
        await next()
      })
      hono.on(['POST'], '/official-mcp/:provider/:connection', handler as never)

      return async (connection: string) =>
        (
          await hono.request(`/official-mcp/helium10/${connection}`, {
            method: 'POST',
            headers: { 'content-type': 'application/json' },
            body: JSON.stringify({
              jsonrpc: '2.0',
              id: 1,
              method: 'tools/call',
              params: { name: 'get_listing_score', arguments: {} },
            }),
          })
        ).status
    }

    test('private media requires personal consent, exact account, a live Bot and current membership', async () => {
      await seed()
      config.mexericaOfficialMcp.titanosPrivateMedia = true
      config.mexericaOfficialMcp.titanosProof = 'fixture'.repeat(6)
      const previous = await connect(titanos)

      expect(previous.scopes).not.toContain('media:library:upload')
      const person = { teamId, userId, provider: 'titanos', initiator }
      const started = await startSignIn({ ...person, target: add, privateMedia: true }, deps())
      const callback = await finishCallback(
        'titanos',
        titanosFake.approve(started.authorizeUrl),
        deps(),
      )

      if (!('code' in callback)) throw new Error('Approval failed')
      const current = await completeSignIn(
        { ...person, state: callback.state, code: callback.code },
        deps(),
      )
      const choice = {
        teamId,
        userId,
        connection: current.id,
        botId: bot,
        selection: crypto.randomUUID(),
      }

      await expect(mediaAccess(choice)).rejects.toMatchObject({ code: 'forbidden' })
      for (const connection of [previous.id, current.id])
        await setAccountBot({ ...person, connection, botId: bot, allowed: true })
      expect(Boolean((await mediaAccess(choice)).bearer)).toBe(true)
      for (const other of [
        { connection: previous.id },
        { teamId: otherTeam },
        { userId: otherId },
        { botId: conversation },
      ]) {
        await expect(mediaAccess({ ...choice, ...other })).rejects.toMatchObject({
          code: 'forbidden',
        })
      }
      await setAccountBot({ ...person, connection: current.id, botId: bot, allowed: false })
      await expect(mediaAccess(choice)).rejects.toMatchObject({ code: 'forbidden' })
    })

    test('Studio needs a new grant, an explicit account and its allowed Bot', async () => {
      await seed()
      const old = await connect(titanos)

      config.mexericaOfficialMcp.titanosStudioRead = true
      const current = await connect(titanos, userId, teamId, add)
      const topic = new ObjectId().toHexString()
      let sessionId = bot
      const app = new Hono<{ Variables: { agent: AgentRef; teamId: string } }>()

      app.onError(errorHandler)
      app.use('*', async (c, next) => {
        c.set('agent', { userId, sessionId })
        c.set('teamId', teamId)
        await next()
      })
      app.post(
        '/:provider/:connection',
        createOfficialMcpProxyHandler({
          upstream: async (url, init) => {
            await titanosFake.fetch(url, init as never)

            return Response.json({
              jsonrpc: '2.0',
              id: 1,
              result: { structuredContent: { result: { data: { items: [], next_cursor: null } } } },
            })
          },
          fetch: fetchAll,
          membership: (async () => ({ role: 'MEMBER' })) as never,
        }),
      )
      const read = (account: string) =>
        app.request(`/titanos/${account}`, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            jsonrpc: '2.0',
            id: 1,
            method: 'tools/call',
            params: {
              name: 'titanos_call_tool',
              arguments: { name: 'list_media_library', arguments: {} },
            },
          }),
        })

      expect((await read(current.id)).status).toBe(403)
      for (const connection of [old.id, current.id]) {
        await setAccountBot({
          teamId,
          userId,
          provider: 'titanos',
          connection,
          botId: bot,
          allowed: true,
        })
      }
      await read(old.id)
      expect(titanosFake.state.mcpBodies).toHaveLength(0)
      expect(await (await read(current.id)).json()).toMatchObject({
        result: { structuredContent: { result: { data: { items: [], next_cursor: null } } } },
      })
      expect(titanosFake.state.mcpBodies).toHaveLength(1)
      // Not from a private topic of that Bot, which reads the rest of the account.
      await agentConversations().updateOne(
        { sessionId: bot },
        { $set: { agentRuntime: 'codex', generalAccess: 'none' } },
      )
      await agentConversations().insertOne({
        sessionId: topic,
        userId,
        teamId,
        botTopicOf: bot,
        createdAt: new Date(),
      } as never)
      sessionId = topic
      expect(await (await read(current.id)).json()).toHaveProperty('error.code', -32001)
      expect(titanosFake.state.mcpBodies).toHaveLength(1)
      sessionId = bot
      config.mexericaOfficialMcp.titanosStudioRead = false
      await read(current.id)
      expect(titanosFake.state.mcpBodies).toHaveLength(1)
    })

    test('another account is kept beside the first and numbered after the provider', async () => {
      const first = await connect()
      const second = await connect(helium, userId, teamId, add)
      const third = await connect(helium, userId, teamId, add)

      expect([first.name, second.name, third.name]).toEqual([
        'Helium 10',
        'Helium 10 2',
        'Helium 10 3',
      ])
      const row = (await listForPerson({ teamId, userId })).find(({ id }) => id === 'helium10')

      expect(row?.connections.map(({ id }) => id)).toEqual([first.id, second.id, third.id])
      expect(row?.connection?.id).toBe(first.id)
    })

    test('a name in use is numbered, and an empty name gives the provider name back', async () => {
      const first = await connect()
      const second = await connect(helium, userId, teamId, add)

      expect(
        (await renameAccount({ ...mine, connection: first.id, name: '  Loja  Sul ' })).name,
      ).toBe('Loja Sul')
      expect((await renameAccount({ ...mine, connection: second.id, name: 'loja sul' })).name).toBe(
        'loja sul 2',
      )
      expect((await renameAccount({ ...mine, connection: first.id, name: null })).name).toBe(
        'Helium 10',
      )
      await expect(
        renameAccount({ ...mine, userId: otherId, connection: first.id, name: 'X' }),
      ).rejects.toMatchObject({ code: 'official_mcp_not_found' })
      await expect(
        renameAccount({ ...mine, connection: first.id, name: '\u0007' }),
      ).rejects.toMatchObject({ code: 'invalid_connection_name' })
    })

    test('a Bot is allowed on one account only, one Bot at a time', async () => {
      await seed()
      const first = await connect()
      const second = await connect(helium, userId, teamId, add)
      const asBot = proxy({ userId, sessionId: bot })

      await setAccountBot({ ...mine, connection: second.id, botId: bot, allowed: true })
      expect(await asBot(second.id)).toBe(200)
      expect(await asBot(first.id)).toBe(403)
      expect(await proxy({ userId, sessionId: conversation })(first.id)).toBe(200)
      const other = new ObjectId().toHexString()

      await officialMcpConnections().updateOne(
        { _id: new ObjectId(second.id) },
        { $push: { botIds: other } },
      )
      const stopped = await setAccountBot({
        ...mine,
        connection: second.id,
        botId: bot,
        allowed: false,
      })

      expect(stopped.botIds).toEqual([other])
      expect(await asBot(second.id)).toBe(403)
      await expect(
        setAccountBot({ ...mine, connection: first.id, botId: conversation, allowed: true }),
      ).rejects.toMatchObject({ code: 'official_mcp_bot_invalid' })
      await expect(
        setAccountBot({
          ...mine,
          userId: otherId,
          connection: first.id,
          botId: bot,
          allowed: true,
        }),
      ).rejects.toMatchObject({ code: 'official_mcp_bot_invalid' })
    })

    test('an account signed in again keeps its name, loses its Bots, and old screens miss it', async () => {
      await seed()
      const first = await connect()
      const second = await connect(helium, userId, teamId, add)

      await renameAccount({ ...mine, connection: second.id, name: 'Loja Sul' })
      await setAccountBot({ ...mine, connection: second.id, botId: bot, allowed: true })
      const again = await connect(helium, userId, teamId, {
        kind: 'replace',
        connectionId: second.id,
      })

      expect(again).toMatchObject({ name: 'Loja Sul', botIds: [] })
      expect(again.id).not.toBe(second.id)
      await expect(
        setAccountBot({ ...mine, connection: second.id, botId: bot, allowed: true }),
      ).rejects.toMatchObject({ code: 'official_mcp_not_found' })
      expect(await officialMcpConnections().countDocuments({ teamId, userId })).toBe(2)
      expect((await officialMcpConnections().findOne({ _id: new ObjectId(first.id) }))?.name).toBe(
        'Helium 10',
      )
    })

    test('an app that knows one account signs in again the one that needs it, else adds', async () => {
      const first = await connect()
      const second = await connect(helium, userId, teamId, add)

      await officialMcpConnections().updateOne(
        { _id: new ObjectId(second.id) },
        { $set: { status: 'reconnect' } },
      )
      const again = await connect()

      expect(again.name).toBe('Helium 10 2')
      expect(
        (await officialMcpConnections().find({ teamId, userId }).toArray()).map(({ _id }) =>
          _id.toHexString(),
        ),
      ).toEqual([first.id, again.id])
    })

    test('disconnecting one account keeps the others; the old call takes the oldest', async () => {
      const first = await connect()
      const second = await connect(helium, userId, teamId, add)
      const third = await connect(helium, userId, teamId, add)

      expect(await disconnectAccount({ ...mine, connection: second.id }, deps())).toEqual({
        revoked: true,
      })
      await expect(
        disconnectAccount({ ...mine, userId: otherId, connection: first.id }, deps()),
      ).rejects.toMatchObject({ code: 'official_mcp_not_found' })
      await disconnect(mine, deps())
      expect(
        (await officialMcpConnections().find({ teamId, userId }).toArray()).map(({ _id }) =>
          _id.toHexString(),
        ),
      ).toEqual([third.id])
    })

    test('each account is its own server in a conversation, a Bot gets only its own', async () => {
      await seed()
      const first = await connect()
      const second = await connect(helium, userId, teamId, add)
      const input = {
        teamId,
        userId,
        conversationOwnerUserId: userId,
        conversationId: conversation,
        mount: 'https://m',
        authorization: 'Bearer c',
      }

      expect(
        (await officialConversationMcpServers(input)).map(({ name, url }) => [name, url]),
      ).toEqual([
        ['mexerica-helium10', `https://m/official-mcp/helium10/${first.id}`],
        ['mexerica-helium10-2', `https://m/official-mcp/helium10/${second.id}`],
      ])
      await setAccountBot({ ...mine, connection: second.id, botId: bot, allowed: true })
      expect(
        (await officialConversationMcpServers({ ...input, conversationId: bot })).map(
          ({ url }) => url,
        ),
      ).toEqual([`https://m/official-mcp/helium10/${second.id}`])
    })

    test('a person connects at most ten accounts of one provider', async () => {
      for (let n = 0; n < 10; n++) await connect(helium, userId, teamId, add)
      await expect(
        startSignIn({ ...mine, initiator, acceptBroad: true, target: add }, deps()),
      ).rejects.toMatchObject({ code: 'official_mcp_too_many' })
    })
  })

  describe('erasure', () => {
    test('deleting the account revokes and removes its connections and sign-ins', async () => {
      await connect()
      await signIn(titanos)
      await eraseWhere({ userId }, deps())
      expect(await officialMcpConnections().countDocuments()).toBe(0)
      expect(await officialMcpPending().countDocuments()).toBe(0)
      expect(fake.state.revoked).toContain('rt-3')
      expect(titanosFake.state.revoked.length).toBeGreaterThan(0)
    })
  })

  describe('departure', () => {
    const left = (entries: Entry[]) => seedTeam(teamId, entries)

    test('leaving the team revokes everything at once, with no call to the server', async () => {
      await connect()
      await signIn(titanos)
      await connect(helium, userId, otherTeam)
      await left([{ userId, ended: true }, { userId: otherId }])
      await revokeOfficialMcpOnDeparture(teamId, userId, deps())

      expect(await officialMcpConnections().countDocuments({ teamId })).toBe(0)
      expect(await officialMcpPending().countDocuments({ teamId })).toBe(0)
      expect(fake.state.revoked).toContain('rt-3')
      expect(titanosFake.state.revoked.length).toBeGreaterThan(0)
      expect(await officialMcpConnections().countDocuments({ teamId: otherTeam, userId })).toBe(1)
    })

    test('the leave and removal hook closes the sign-ins of that team only', async () => {
      await signIn()
      await signIn(helium, userId, otherTeam)
      await left([{ userId, ended: true }, { userId: otherId }])
      await revokeDepartedMember(teamId, userId, { actorUserId: otherId, via: 'team_removal' })

      expect(await officialMcpPending().countDocuments({ teamId })).toBe(0)
      expect(await officialMcpPending().countDocuments({ teamId: otherTeam })).toBe(1)
    })

    test('someone not in the team cannot start a sign-in', async () => {
      await left([{ userId, ended: true }])
      await expect(signIn()).rejects.toMatchObject({ code: 'forbidden' })
    })

    test('a sign-in finished after leaving is revoked and never stored', async () => {
      const { callback } = await signIn()

      await left([{ userId, ended: true }])
      await expect(
        completeSignIn(
          {
            teamId,
            userId,
            provider: 'helium10',
            state: callback.state,
            code: callback.code,
            initiator,
          },
          deps(),
        ),
      ).rejects.toMatchObject({ code: 'forbidden' })
      expect(await officialMcpConnections().countDocuments()).toBe(0)
      expect(fake.state.revoked.length).toBeGreaterThan(0)
    })

    test('joining again brings back no earlier connection or sign-in', async () => {
      await connect()
      const { callback } = await signIn(titanos)

      await left([{ userId, ended: true }, { userId: otherId }, { userId }])
      expect((await listForPerson({ teamId, userId })).every((row) => !row.connection)).toBe(true)
      expect(await reconcileDepartures(deps())).toBe(1)
      expect((await listForPerson({ teamId, userId })).every((row) => !row.connection)).toBe(true)
      expect(await officialMcpPending().countDocuments()).toBe(0)
      expect(fake.state.revoked).toContain('rt-3')
      await expect(
        completeSignIn(
          {
            teamId,
            userId,
            provider: 'titanos',
            state: callback.state,
            code: callback.code,
            initiator,
          },
          deps(),
        ),
      ).rejects.toMatchObject({ code: 'official_mcp_not_ready' })
    })

    test('the periodic sweep finishes departures and abandoned sign-ins without any sign-in', async () => {
      await connect()
      await signIn(helium, userId, otherTeam)
      await officialMcpPending().updateMany({}, { $set: { expiresAt: new Date(0) } })
      await left([{ userId, ended: true }, { userId: otherId }])
      await sweepOfficialMcp(deps())

      expect(await officialMcpConnections().countDocuments()).toBe(0)
      expect(await officialMcpPending().countDocuments()).toBe(0)
      expect(fake.state.revoked.length).toBeGreaterThanOrEqual(2)
    })

    test('a deleted team keeps nothing after the sweep, and members still in a team keep theirs', async () => {
      await connect()
      await connect(helium, userId, otherTeam)
      await teams().updateOne({ _id: new ObjectId(teamId) }, { $set: { deletedAt: new Date() } })
      await sweepOfficialMcp(deps())

      expect(await officialMcpConnections().countDocuments({ teamId })).toBe(0)
      expect(await officialMcpConnections().countDocuments({ teamId: otherTeam })).toBe(1)
    })
  })
})

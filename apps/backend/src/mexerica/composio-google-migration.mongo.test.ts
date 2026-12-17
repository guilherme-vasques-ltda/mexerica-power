// Runs when TEST_MONGODB_URI is set, with MONGODB_URI pointing at the same server (a replica set).
// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
import { afterAll, beforeAll, beforeEach, describe, expect, spyOn, test } from 'bun:test'
import { Hono } from 'hono'
import { ObjectId } from 'mongodb'

import { config } from '@/config'
import { mintPreviewMcpToken } from '@/lib/claude-code-preview/mcp-token'
import { agentConversations } from '@/lib/agent/db/shared'
import * as composioClient from '@/lib/composio'
import * as dbModule from '@/lib/db'
import { closeDb, connectDb, db } from '@/lib/db'
import { AppError, errorHandler, notFoundHandler } from '@/lib/errors'
import { teams } from '@/lib/identity/shared'
import { composioToolProvider } from '@/lib/personal-credentials/composio'
import { personalCredentials } from '@/models'
import * as personalCredentialModel from '@/models/personal-credentials'

import { catalogConnectionKey } from './composio-action-parts'
import { createComposioActionRoutes } from './composio-action-routes'
import { createCatalogActions } from './composio-actions'
import { createComposioConnectionRoutes } from './composio-connection-routes'
import { createComposioConnectionStore } from './composio-connection-flow'
import * as connectionsModule from './composio-connections'
import { composioConnections } from './composio-connections'
import { forgetCanonicalIds } from './composio-id-case'
import { composioNameSource } from './composio-name-source'
import { createComposioDepartures } from './composio-departures'
import { departureRevoker, revocations } from './composio-revocation-queue'
import * as policyStore from './connection-policy-store'
import {
  enforcePersonalConnectionPolicy,
  mongoConnectionPolicyStore,
} from './connection-policy-store'

import { closeRequestedDeletions } from './team-data/sign-in-erasure'

import type { CatalogBot } from './composio-action-parts'
import type { ConnectionPolicyStore } from './connection-policy-store'
import type { TeamAuthVariables } from '@/middleware/auth'
import type { PersonalCredential } from '@/models'

const mongoEnabled = Boolean(process.env.TEST_MONGODB_URI)
const team = new ObjectId().toHexString()
const alice = new ObjectId().toHexString()
const LEGACY_SESSION = `legacy-${alice}`
const store = mongoConnectionPolicyStore
const GOOGLE_FLAGS = [
  'mexericaComposioCatalogGoogledrive',
  'mexericaComposioCatalogGooglecalendar',
  'mexericaComposioCatalogGmail',
] as const

type GoogleFlag = (typeof GOOGLE_FLAGS)[number]

const spies: { mockRestore(): void }[] = []
let executed: string[] = []
let deleted: string[] = []
let providerDown = false
const accounts = new Map<string, Record<string, unknown>>()
const request = <T>(method: string, path: string): Promise<T> => {
  const account = /^\/connected_accounts\/([^/]+)$/u.exec(path)?.[1]

  if (method === 'DELETE' && account) {
    if (providerDown) return Promise.reject(new AppError(502, 'composio_request_failed', 'down'))
    deleted.push(decodeURIComponent(account))

    return Promise.resolve({} as T)
  }
  if (method === 'GET' && account) {
    const found = accounts.get(decodeURIComponent(account))

    return found
      ? Promise.resolve(found as T)
      : Promise.reject(new AppError(404, 'composio_request_failed', 'missing'))
  }
  const toolSlug = /^\/tools\/([A-Z0-9_]+)$/u.exec(path)?.[1]

  if (method === 'GET' && toolSlug) {
    return Promise.resolve({
      slug: toolSlug,
      toolkit: {
        slug: toolSlug.startsWith('GMAIL_') ? 'gmail' : toolSlug.split('_')[0]!.toLowerCase(),
      },
      tags: ['destructiveHint'],
    } as T)
  }
  const run = /^\/tools\/execute\/(.+)$/u.exec(path)?.[1]

  if (method === 'POST' && run) {
    executed.push(decodeURIComponent(run))

    return Promise.resolve({ successful: true, data: {}, error: null } as T)
  }

  return Promise.reject(new Error(`unexpected ${method} ${path}`))
}

/** Switches only for the duration of one test; every one starts off. */
function switches(...on: GoogleFlag[]) {
  Object.assign(config.byos, {
    mexericaComposioCatalog: true,
    ...Object.fromEntries(GOOGLE_FLAGS.map((flag) => [flag, on.includes(flag)])),
  })
}

const routeFlags = {
  mexericaComposioCatalog: true,
  mexericaConnectionNames: true,
  composio: { apiKey: 'test-key' },
}
const bot = (botId: string): CatalogBot => ({
  teamId: team,
  ownerUserId: alice,
  botId,
  claims: {
    sub: alice,
    own: alice,
    sid: botId,
    tid: team,
    hum: true,
    prv: 'owner_direct',
    req: 'direct-nonce-1',
  },
  stillAllowed: () => Promise.resolve(true),
})

type Routes = {
  personalCredentialRoutes: Hono
  composioRoutes: Hono
  createConnectionPolicyRoutes: typeof import('./connection-policy-routes').createConnectionPolicyRoutes
  defaultConnectionPolicyDeps: typeof import('./connection-policy-routes').defaultConnectionPolicyDeps
}
let routes: Routes

if (mongoEnabled) {
  const { useIdentity } = await import('@/lib/test/doubles/identity')

  useIdentity({
    authenticateToken: (token: string) =>
      Promise.resolve(
        token === alice
          ? { user: { id: alice, email: 'fixture@example.com', name: 'Fixture' }, sessionId: 's' }
          : null,
      ),
  } as never)
  const policyRoutes = await import('./connection-policy-routes')

  routes = {
    personalCredentialRoutes: (await import('@/routes/personal-credentials'))
      .personalCredentialRoutes as unknown as Hono,
    composioRoutes: (await import('@/routes/personal-credential-handouts'))
      .composioRoutes as unknown as Hono,
    createConnectionPolicyRoutes: policyRoutes.createConnectionPolicyRoutes,
    defaultConnectionPolicyDeps: policyRoutes.defaultConnectionPolicyDeps,
  }
}

/** The app the member uses, as it is mounted: the older routes, the bot screen and the catalog. */
function appFor(actionStore: ConnectionPolicyStore = store) {
  const app = new Hono<{ Variables: TeamAuthVariables }>()

  app.onError(errorHandler)
  app.notFound(notFoundHandler)
  app.route('/personal-credentials', routes.personalCredentialRoutes)
  app.route('/legacy', routes.composioRoutes)
  app.route(
    '/connection-policies',
    routes.createConnectionPolicyRoutes({
      ...routes.defaultConnectionPolicyDeps,
      role: () => Promise.resolve('EDITOR'),
      ownBot: () => Promise.resolve(true),
      prepareBot: () => Promise.resolve(),
    }),
  )
  const catalog = new Hono<{ Variables: TeamAuthVariables }>()

  catalog.use('*', async (c, next) => {
    c.set('userId', alice)
    c.set('teamId', team)
    c.set('sessionId', 'session')
    c.set('conversationAgent' as never, {} as never)
    await next()
  })
  catalog.route(
    '/c',
    createComposioConnectionRoutes(
      routeFlags,
      createComposioConnectionStore({
        request,
        catalog: { findService: () => Promise.reject(new Error('not used')) } as never,
        authConfigId: (slug: string) => Promise.resolve(`ac_${slug}`),
      }),
    ).team,
  )
  catalog.route(
    '/teams/:teamId/a',
    createComposioActionRoutes(routeFlags, {
      resolveBot: (authorization) => Promise.resolve(bot(authorization.replace('Bearer ', ''))),
      actions: createCatalogActions({ request, store: actionStore }),
      catalog: { listActions: () => Promise.reject(new Error('not used')) } as never,
    }),
  )
  app.route('/catalog', catalog)

  const send = (method: string, path: string, body?: unknown, authorization = alice) =>
    app.request(path, {
      method,
      headers: { Authorization: `Bearer ${authorization}`, 'Content-Type': 'application/json' },
      body: body === undefined ? undefined : JSON.stringify(body),
    })

  return {
    /** The bot screen, which runs the lazy move. */
    async screen(botId = 'bot-a') {
      const response = await send('GET', `/connection-policies/${team}/bots/${botId}/connections`)

      expect(response.status).toBe(200)

      return (
        (await response.json()) as {
          connections: { connection: string; policy: { mode: string; revision: number } }[]
        }
      ).connections
    },
    async choose(connection: string, mode: 'all' | 'none', botId = 'bot-a', revision?: number) {
      const current = await store.read({ teamId: team, botId, connection })

      return send(
        'PUT',
        `/connection-policies/${team}/bots/${botId}/connections/${encodeURIComponent(connection)}`,
        {
          mode,
          revision: revision ?? current?.revision ?? 0,
          ...(mode === 'all' ? { confirmAllActions: true } : {}),
        },
      )
    },
    async catalogList() {
      return (await this.catalogViews()).map((each) => each.id)
    },
    async catalogViews() {
      const response = await send('GET', '/catalog/c')

      expect(response.status).toBe(200)

      return ((await response.json()) as { connections: { id: string; olderRecord?: string }[] })
        .connections
    },
    /** What the bot is offered: the connections it may use now. */
    async granted(botId = 'bot-a') {
      const response = await send('GET', `/catalog/teams/${team}/a/connections`, undefined, botId)

      expect(response.status).toBe(200)

      return ((await response.json()) as { connections: { id: string }[] }).connections.map(
        (each) => each.id,
      )
    },
    removeCatalog: (id: ObjectId) => send('DELETE', `/catalog/c/${id.toHexString()}`),
    disconnectOlder: (doc: PersonalCredential) =>
      send(
        'DELETE',
        `/personal-credentials/${doc.provider}?teamId=${team}&connectionId=${doc._id.toHexString()}`,
      ),
    /** The older route a conversation runs a Google tool on, with the member's record. */
    legacyExecute: async (doc: PersonalCredential, tool: string) => {
      await agentConversations().updateOne(
        { sessionId: LEGACY_SESSION },
        { $setOnInsert: { sessionId: LEGACY_SESSION, userId: alice, teamId: team } as never },
        { upsert: true },
      )

      return app.request('/legacy/execute', {
        method: 'POST',
        headers: {
          Authorization: `Bearer ${await mintPreviewMcpToken({
            apiOrigin: 'https://unit-test.invalid',
            userId: alice,
            sessionId: LEGACY_SESSION,
            teamId: team,
            humanTurn: true,
          })}`,
          'Content-Type': 'application/json',
        },
        body: JSON.stringify({ tool, arguments: {}, connectionId: doc._id.toHexString() }),
      })
    },
    execute: (row: { _id: ObjectId }, action: string, botId = 'bot-a') =>
      send(
        'POST',
        `/catalog/teams/${team}/a/execute`,
        { connection: row._id.toHexString(), action, arguments: {} },
        botId,
      ),
  }
}

async function credential(provider: PersonalCredential['provider']) {
  const _id = new ObjectId()
  const composioAccountId = `ca_${_id.toHexString()}`
  const toolkit = {
    gmail: 'gmail',
    'google-drive': 'googledrive',
    'google-calendar': 'googlecalendar',
  }[provider as 'gmail']
  const doc = {
    _id,
    userId: alice,
    teamId: team,
    provider,
    providerUserId: `${alice}@example.test`,
    login: 'alice@example.test',
    composioAccountId,
    encryptedRefreshToken: null,
    accessTokenExpiresAt: null,
    createdAt: new Date(Date.now() - 60_000),
    updatedAt: new Date(),
  } as PersonalCredential

  await personalCredentials().insertOne(doc)
  accounts.set(composioAccountId, {
    status: 'ACTIVE',
    user_id: `${team}:${alice}`,
    toolkit: { slug: toolkit },
    auth_config: { id: `ac_${toolkit}` },
  })

  return doc
}

const migratedRow = (id: ObjectId) => composioConnections().findOne({ 'migratedFrom.id': id })
const olderKey = (doc: PersonalCredential) => `personal:${doc._id.toHexString()}`
const modes = async (doc: PersonalCredential, botId = 'bot-a') => {
  const row = await migratedRow(doc._id)

  return {
    older: (await store.read({ teamId: team, botId, connection: olderKey(doc) }))?.mode ?? 'unset',
    catalog: row
      ? ((await store.read({ teamId: team, botId, connection: catalogConnectionKey(row._id) }))
          ?.mode ?? 'unset')
      : 'no row',
  }
}

async function seatAlice(entries: { deletedAt?: Date }[]) {
  await teams().deleteOne({ _id: new ObjectId(team) })
  await teams().insertOne({
    _id: new ObjectId(team),
    name: 'Team',
    avatarUrl: '',
    ownerID: new ObjectId(),
    contactEmails: [],
    members: entries.map((entry) => ({
      userId: new ObjectId(alice),
      role: 'MEMBER',
      joinedAt: new Date(0),
      ...entry,
    })),
    createdAt: new Date(),
    updatedAt: new Date(),
  } as never)
}

describe.skipIf(!mongoEnabled)(
  'Google services move to the catalog (MEP-99), through the routes',
  () => {
    const saved = { ...config.byos }

    beforeAll(async () => {
      await connectDb()
      spies.push(
        spyOn(composioClient, 'composioRequest').mockImplementation(request as never),
        spyOn(composioClient, 'composioAuthConfigId').mockImplementation((slug: string) =>
          Promise.resolve(`ac_${slug}`),
        ),
      )
    })

    beforeEach(async () => {
      executed = []
      deleted = []
      providerDown = false
      accounts.clear()
      forgetCanonicalIds()
      Object.assign(config.byos, saved)
      switches()
      await seatAlice([{}])
      await personalCredentials().deleteMany({ userId: alice })
      await composioConnections().deleteMany({ teamId: team })
      await revocations().deleteMany({ teamId: team })
      await db().collection('mexerica_connection_policies').deleteMany({ teamId: team })
      await db()
        .collection('mexerica_connection_names')
        .deleteMany({ _id: { $regex: `^personal:${alice}:` } } as never)
      for (const sid of ['bot-a', 'bot-b']) {
        await agentConversations().updateOne(
          { sessionId: sid },
          {
            $set: {
              sessionId: sid,
              userId: alice,
              teamId: team,
              metadata: { source: 'app' },
              claudeCodePreviewContext: {
                activeTurnKey: 'turn-1',
                directTurnNonce: 'direct-nonce-1',
                activeTurnOrigin: 'user',
                activeTurnHuman: true,
                ownerRequestId: 'msg-1',
              },
            } as never,
          },
          { upsert: true },
        )
      }
    })

    afterAll(async () => {
      for (const spy of spies) spy.mockRestore()
      Object.assign(config.byos, saved)
      await teams().deleteOne({ _id: new ObjectId(team) })
      await personalCredentials().deleteMany({ userId: alice })
      await composioConnections().deleteMany({ teamId: team })
      await revocations().deleteMany({ teamId: team })
      await db().collection('mexerica_connection_policies').deleteMany({ teamId: team })
      await agentConversations().deleteMany({
        sessionId: { $in: [LEGACY_SESSION, 'bot-a', 'bot-b'] },
        teamId: team,
      })
      await closeDb()
    })

    test('a moved row names its older record, so the apps list the account once (MEP-297)', async () => {
      const drive = await credential('google-drive')
      const app = appFor()

      switches('mexericaComposioCatalogGoogledrive')
      const [view] = await app.catalogViews()
      const row = (await migratedRow(drive._id))!

      expect(view).toMatchObject({
        id: row._id.toHexString(),
        olderRecord: drive._id.toHexString(),
      })
      expect(await personalCredentials().countDocuments({ _id: drive._id })).toBe(1)

      await composioConnections().updateOne({ _id: row._id }, { $unset: { migratedFrom: '' } })
      expect((await app.catalogViews())[0]).not.toHaveProperty('olderRecord')
    })

    test('with every switch off nothing moves; a row moved earlier is out of reach once its switch is off', async () => {
      const drive = await credential('google-drive')
      const app = appFor()

      expect((await app.screen()).map((each) => each.connection)).toEqual([olderKey(drive)])
      expect(await composioConnections().countDocuments({ teamId: team })).toBe(0)

      switches('mexericaComposioCatalogGoogledrive')
      await app.screen()
      const row = (await migratedRow(drive._id))!

      expect((await app.choose(catalogConnectionKey(row._id), 'all')).status).toBe(200)
      expect((await app.execute(row, 'GOOGLEDRIVE_LIST_FILES')).status).toBe(200)

      switches()
      expect((await app.screen()).map((each) => each.connection)).toEqual([olderKey(drive)])
      expect(await app.catalogList()).toEqual([])
      expect((await app.execute(row, 'GOOGLEDRIVE_LIST_FILES')).status).toBe(403)
      expect((await app.removeCatalog(row._id)).status).toBe(404)
      expect(executed).toEqual(['GOOGLEDRIVE_LIST_FILES'])
      expect(await personalCredentials().countDocuments({ _id: drive._id })).toBe(1)
    })

    test('the move keeps the account, name and number, and opens nothing: each bot is opened again', async () => {
      const drive = await credential('google-drive')
      const app = appFor()

      await db()
        .collection('mexerica_connection_names')
        .insertOne({
          _id: `personal:${alice}:google-drive`,
          revision: 1,
          nextNumber: 3,
          entries: [{ id: drive._id.toHexString(), name: 'Trabalho', number: 2, revision: 1 }],
        } as never)
      // Open on the older path, for one bot explicitly and for the other by its older rules.
      expect((await app.choose(olderKey(drive), 'all')).status).toBe(200)

      switches('mexericaComposioCatalogGoogledrive')
      await Promise.all([app.screen(), app.screen(), app.catalogList()])
      expect(await composioConnections().countDocuments({ teamId: team })).toBe(1)
      const row = (await migratedRow(drive._id))!

      expect(row).toMatchObject({
        composioAccountId: drive.composioAccountId,
        composioUserId: `${team}:${alice}`,
        toolkit: 'googledrive',
        membership: 0,
        migratedName: { name: 'Trabalho', number: 2 },
      })
      expect(await app.catalogList()).toEqual([row._id.toHexString()])
      expect(await personalCredentials().countDocuments({ _id: drive._id })).toBe(1)

      // No choice crossed: the catalog key starts closed for every bot.
      const screen = await app.screen()

      expect(
        screen.find((each) => each.connection === catalogConnectionKey(row._id))?.policy.mode,
      ).toBe('unset')
      expect(await modes(drive)).toEqual({ older: 'all', catalog: 'unset' })
      expect(await modes(drive, 'bot-b')).toEqual({ older: 'unset', catalog: 'unset' })
      expect((await app.execute(row, 'GOOGLEDRIVE_LIST_FILES')).status).toBe(403)
      expect((await app.execute(row, 'GOOGLEDRIVE_LIST_FILES', 'bot-b')).status).toBe(403)
      expect(executed).toEqual([])

      expect((await app.choose(catalogConnectionKey(row._id), 'all')).status).toBe(200)
      expect((await app.execute(row, 'GOOGLEDRIVE_LIST_FILES')).status).toBe(200)
      expect(executed).toEqual(['GOOGLEDRIVE_LIST_FILES'])
    })

    test('closing either key closes both; opening one never opens the other, with the switch on or off', async () => {
      const drive = await credential('google-drive')
      const gmail = await credential('gmail')
      const app = appFor()

      switches('mexericaComposioCatalogGoogledrive', 'mexericaComposioCatalogGmail')
      await app.screen()
      const driveRow = (await migratedRow(drive._id))!
      const gmailRow = (await migratedRow(gmail._id))!

      // The catalog side closes: the older key, never chosen, gets an explicit closed choice.
      await app.choose(catalogConnectionKey(driveRow._id), 'all')
      expect((await app.choose(catalogConnectionKey(driveRow._id), 'none')).status).toBe(200)
      expect(await modes(drive)).toEqual({ older: 'none', catalog: 'none' })
      await expect(
        enforcePersonalConnectionPolicy({ tid: team, botId: 'bot-a' }, drive),
      ).rejects.toMatchObject({ status: 403, code: 'connection_policy_denied' })

      // Opening the catalog again opens only the catalog.
      await app.choose(catalogConnectionKey(driveRow._id), 'all')
      expect(await modes(drive)).toEqual({ older: 'none', catalog: 'all' })

      // The older side closes (an app one version behind): the catalog copy closes too.
      await app.choose(olderKey(gmail), 'all')
      await app.choose(catalogConnectionKey(gmailRow._id), 'all')
      expect((await app.choose(olderKey(gmail), 'none')).status).toBe(200)
      expect(await modes(gmail)).toEqual({ older: 'none', catalog: 'none' })
      expect((await app.execute(gmailRow, 'GMAIL_FETCH_EMAILS')).status).toBe(403)

      // Another bot is untouched; with the switch off, closing the older side still closes the copy.
      expect(await modes(gmail, 'bot-b')).toEqual({ older: 'unset', catalog: 'unset' })
      switches()
      await app.choose(olderKey(drive), 'none')
      expect(await modes(drive)).toEqual({ older: 'none', catalog: 'none' })
      expect((await app.execute(driveRow, 'GOOGLEDRIVE_LIST_FILES')).status).toBe(403)
      expect(executed).toEqual([])
    })

    test('a member who left and came back is not moved: the older record names no membership', async () => {
      const drive = await credential('google-drive')
      const app = appFor()

      await seatAlice([{ deletedAt: new Date(1) }, {}])
      switches('mexericaComposioCatalogGoogledrive')
      expect((await app.screen()).map((each) => each.connection)).toEqual([olderKey(drive)])
      expect(await app.catalogList()).toEqual([])
      expect(await composioConnections().countDocuments({ teamId: team })).toBe(0)
      expect(await personalCredentials().countDocuments({ _id: drive._id })).toBe(1)
    })

    test('a member whose deletion is asked for is not moved, even before any mark', async () => {
      const drive = await credential('google-drive')
      const app = appFor()
      const requests = db().collection('account_deletion_requests')

      switches('mexericaComposioCatalogGoogledrive')
      await requests.insertOne({ _id: alice, status: 'requested' } as never)
      try {
        await app.screen()
        expect(await app.catalogList()).toEqual([])
        expect(await composioConnections().countDocuments({ teamId: team })).toBe(0)
        expect(await personalCredentials().countDocuments({ _id: drive._id })).toBe(1)
      } finally {
        await requests.deleteOne({ _id: alice } as never)
      }
    })

    test('a deletion whose first pass stopped before its removal: no bot is given or runs the copy, and the sweep closes it', async () => {
      const drive = await credential('google-drive')
      const app = appFor()
      const requests = db().collection('account_deletion_requests')

      switches('mexericaComposioCatalogGoogledrive')
      await app.screen()
      const row = (await migratedRow(drive._id))!
      const key = catalogConnectionKey(row._id)

      expect((await app.choose(key, 'all')).status).toBe(200)
      expect((await app.execute(row, 'GOOGLEDRIVE_LIST_FILES')).status).toBe(200)
      expect(await app.granted()).toHaveLength(1)
      // Only the request is saved: no mark, and the copy is still there.
      await requests.insertOne({ _id: alice, status: 'requested' } as never)
      try {
        expect(await app.granted()).toEqual([])
        expect((await app.choose(key, 'all', 'bot-b')).status).toBe(404)
        expect((await app.execute(row, 'GOOGLEDRIVE_LIST_FILES')).status).toBe(403)
        expect((await app.screen()).map((each) => each.connection)).not.toContain(key)
        expect(executed).toEqual(['GOOGLEDRIVE_LIST_FILES'])

        await store.save(
          { teamId: team, botId: 'bot-c', connection: key },
          { mode: 'all', effects: [] },
          0,
          alice,
        )
        await db()
          .collection('mexerica_connection_names')
          .updateOne(
            { _id: `personal:${alice}:composio-googledrive` } as never,
            {
              $push: {
                entries: { id: row._id.toHexString(), name: 'Docs', number: 1, revision: 1 },
              },
              $setOnInsert: { revision: 1, nextNumber: 2 },
            } as never,
            { upsert: true },
          )
        await closeRequestedDeletions()
        expect(await migratedRow(drive._id)).toBeNull()
        expect(await revocations().findOne({ _id: row.composioAccountId } as never)).toEqual(
          expect.objectContaining({ via: 'account_deleted' }),
        )
        expect((await store.read({ teamId: team, botId: 'bot-c', connection: key }))?.mode).toBe(
          'none',
        )
        expect(
          await db()
            .collection('mexerica_connection_names')
            .countDocuments({ 'entries.id': row._id.toHexString() }),
        ).toBe(0)
        expect(deleted).toEqual([])
        // Its older record still named the queued account, so it goes in the same step.
        expect(await personalCredentials().countDocuments({ _id: drive._id })).toBe(0)
      } finally {
        await requests.deleteOne({ _id: alice } as never)
        await db()
          .collection('mexerica_composio_members')
          .deleteOne({ _id: alice } as never)
      }
    })

    test('disconnecting on the older route drops the copy and queues a revocation that outlives a provider failure', async () => {
      const drive = await credential('google-drive')
      const calendar = await credential('google-calendar')
      const app = appFor()

      switches('mexericaComposioCatalogGoogledrive', 'mexericaComposioCatalogGooglecalendar')
      await app.screen()
      const driveRow = (await migratedRow(drive._id))!
      const calendarRow = (await migratedRow(calendar._id))!

      await app.choose(catalogConnectionKey(driveRow._id), 'all')
      providerDown = true
      expect((await app.disconnectOlder(drive)).status).toBe(204)
      expect(await migratedRow(drive._id)).toBeNull()
      expect(
        (
          await store.read({
            teamId: team,
            botId: 'bot-a',
            connection: catalogConnectionKey(driveRow._id),
          })
        )?.mode,
      ).toBe('none')
      expect(await app.catalogList()).toEqual([calendarRow._id.toHexString()])
      expect((await app.execute(driveRow, 'GOOGLEDRIVE_LIST_FILES')).status).toBe(403)
      expect(await revocations().countDocuments({ _id: drive.composioAccountId! })).toBe(1)
      expect(deleted).toEqual([])

      providerDown = false
      await departureRevoker((id) =>
        request('DELETE', `/connected_accounts/${id}`),
      ).processRevocations([drive.composioAccountId!])
      expect(deleted).toEqual([drive.composioAccountId!])
      expect(await revocations().countDocuments({ _id: drive.composioAccountId! })).toBe(0)

      // A copy whose older record went without its cleanup no longer runs nor shows.
      await app.choose(catalogConnectionKey(calendarRow._id), 'all')
      await personalCredentials().deleteOne({ _id: calendar._id })
      expect(await app.catalogList()).toEqual([])
      expect((await app.execute(calendarRow, 'GOOGLECALENDAR_EVENTS_LIST')).status).toBe(403)
      expect(executed).toEqual([])
    })

    test('a disconnect racing the move never leaves a usable copy', async () => {
      switches('mexericaComposioCatalogGoogledrive')
      const app = appFor()

      for (let round = 0; round < 5; round++) {
        const drive = await credential('google-drive')

        await Promise.all([app.screen(), app.disconnectOlder(drive), app.catalogList()])
        const row = await migratedRow(drive._id)

        expect(await personalCredentials().countDocuments({ _id: drive._id })).toBe(0)
        if (row) expect(await app.catalogList()).not.toContain(row._id.toHexString())
      }
      expect(await app.catalogList()).toEqual([])
    })

    test('removing a moved row on the catalog removes the account and the older record', async () => {
      const drive = await credential('google-drive')
      const app = appFor()

      switches('mexericaComposioCatalogGoogledrive')
      await app.screen()
      const row = (await migratedRow(drive._id))!

      expect((await app.removeCatalog(row._id)).status).toBe(204)
      expect(await migratedRow(drive._id)).toBeNull()
      expect(await personalCredentials().countDocuments({ _id: drive._id })).toBe(0)
      expect(deleted).toContain(drive.composioAccountId!)
      expect((await app.screen()).map((each) => each.connection)).toEqual([])
    })

    test('Calendar: whole-calendar actions run through the catalog while the older route keeps refusing them', async () => {
      const calendar = await credential('google-calendar')
      const app = appFor()

      switches('mexericaComposioCatalogGooglecalendar')
      await app.screen()
      const row = (await migratedRow(calendar._id))!
      const whole = [
        'GOOGLECALENDAR_CREATE_CALENDAR',
        'GOOGLECALENDAR_CALENDARS_DELETE',
        'GOOGLECALENDAR_CLEAR_CALENDAR',
        'GOOGLECALENDAR_ACL_INSERT',
      ]

      await app.choose(catalogConnectionKey(row._id), 'all')
      for (const action of whole) {
        expect(composioToolProvider(action)).toBeNull()
        expect((await app.execute(row, action)).status).toBe(200)
      }
      expect(executed).toEqual(whole)
    })

    test('a disconnect landing after the policy read stops the call before the provider', async () => {
      const drive = await credential('google-drive')
      let reads = 0
      let disconnectAt = 0
      const app = appFor({
        read: async (pair) => {
          const policy = await store.read(pair)

          // The dispatch's own policy read is the last one; the older record goes right after it.
          if (++reads === disconnectAt) await personalCredentials().deleteOne({ _id: drive._id })

          return policy
        },
        save: (...args) => store.save(...args),
      })

      switches('mexericaComposioCatalogGoogledrive')
      await app.screen()
      const row = (await migratedRow(drive._id))!

      await app.choose(catalogConnectionKey(row._id), 'all')
      expect((await app.execute(row, 'GOOGLEDRIVE_LIST_FILES')).status).toBe(200)
      disconnectAt = reads * 2
      const response = await app.execute(row, 'GOOGLEDRIVE_LIST_FILES')

      expect(response.status).toBe(409)
      expect(await response.json()).toMatchObject({
        error: { code: 'composio_reconnect_required' },
      })
      expect(executed).toEqual(['GOOGLEDRIVE_LIST_FILES'])
    })

    test('a disconnect that died before its hook is queued by the sweep, and revoked', async () => {
      const drive = await credential('google-drive')
      const calendar = await credential('google-calendar')
      const app = appFor()

      switches('mexericaComposioCatalogGoogledrive', 'mexericaComposioCatalogGooglecalendar')
      await app.screen()
      const driveRow = (await migratedRow(drive._id))!
      const calendarRow = (await migratedRow(calendar._id))!

      // The older record is deleted and the process stops: no hook, no queue entry.
      await personalCredentials().deleteOne({ _id: drive._id })
      expect(await revocations().countDocuments({ teamId: team })).toBe(0)

      await createComposioDepartures({ request, available: () => true }).sweep()
      expect(await composioConnections().countDocuments({ _id: driveRow._id })).toBe(0)
      expect(deleted).toEqual([drive.composioAccountId!])
      expect(await revocations().countDocuments({ _id: drive.composioAccountId! })).toBe(0)
      // A copy whose older record is still there is left alone.
      expect(await composioConnections().countDocuments({ _id: calendarRow._id })).toBe(1)
    })

    test('an older record reconnected under its id keeps its choices when its moved row goes', async () => {
      const drive = await credential('google-drive')
      const calendar = await credential('google-calendar')
      const app = appFor()

      switches('mexericaComposioCatalogGoogledrive', 'mexericaComposioCatalogGooglecalendar')
      await app.screen()
      const removed = (await migratedRow(drive._id))!
      const swept = (await migratedRow(calendar._id))!
      const choose = (connection: string) =>
        store.save(
          { teamId: team, botId: 'bot-z', connection },
          { mode: 'all', effects: [] },
          0,
          alice,
        )
      const mode = async (connection: string) =>
        (await store.read({ teamId: team, botId: 'bot-z', connection }))?.mode

      for (const doc of [drive, calendar]) {
        const row = (await migratedRow(doc._id))!

        await choose(catalogConnectionKey(row._id))
        await choose(olderKey(doc))
        // The older route reconnected it in place: same record, another account.
        await personalCredentials().updateOne(
          { _id: doc._id },
          { $set: { composioAccountId: `ca_again_${doc._id.toHexString()}` } },
        )
      }

      expect((await app.removeCatalog(removed._id)).status).toBe(204)
      await createComposioDepartures({ request, available: () => true }).sweep()
      for (const [doc, row] of [
        [drive, removed],
        [calendar, swept],
      ] as const) {
        expect(await composioConnections().countDocuments({ _id: row._id })).toBe(0)
        expect(await mode(catalogConnectionKey(row._id))).toBe('none')
        expect(await personalCredentials().countDocuments({ _id: doc._id })).toBe(1)
        expect(await mode(olderKey(doc))).toBe('all')
      }
    })

    test('a stale close changes neither key, the owner choice on the older one included', async () => {
      const drive = await credential('google-drive')
      const app = appFor()

      expect((await app.choose(olderKey(drive), 'all')).status).toBe(200)
      switches('mexericaComposioCatalogGoogledrive')
      await app.screen()
      const row = (await migratedRow(drive._id))!
      const key = catalogConnectionKey(row._id)

      expect((await app.choose(key, 'all')).status).toBe(200)
      expect((await app.choose(key, 'none', 'bot-a', 0)).status).toBe(409)
      expect(await modes(drive)).toEqual({ older: 'all', catalog: 'all' })

      expect((await app.choose(key, 'none')).status).toBe(200)
      expect(await modes(drive)).toEqual({ older: 'none', catalog: 'none' })
    })

    test('the move never takes a member past the cap; a hidden copy does not count', async () => {
      const filler = (count: number) =>
        composioConnections().insertMany(
          Array.from({ length: count }, (_, index) => ({
            _id: new ObjectId(),
            teamId: team,
            userId: alice,
            space: 'personal' as const,
            toolkit: 'github',
            serviceName: 'GitHub',
            composioUserId: `${team}:${alice}`,
            composioAccountId: `ca_fill_${index}_${new ObjectId().toHexString()}`,
            authConfigId: 'ac_github',
            identity: null,
            status: 'active' as const,
            createdAt: new Date(),
            updatedAt: new Date(),
          })),
        )
      const drive = await credential('google-drive')
      const calendar = await credential('google-calendar')
      const app = appFor()

      await filler(49)
      switches('mexericaComposioCatalogGoogledrive', 'mexericaComposioCatalogGooglecalendar')
      await app.screen()
      expect(await composioConnections().countDocuments({ teamId: team, userId: alice })).toBe(50)
      const first = (await migratedRow(drive._id)) ?? (await migratedRow(calendar._id))
      const second = first!.toolkit === 'googledrive' ? calendar : drive

      expect(await migratedRow(second._id)).toBeNull()
      expect(await personalCredentials().countDocuments({ _id: second._id })).toBe(1)

      // With the moved one's switch off, it is hidden and leaves room for the other.
      switches(
        second.provider === 'google-drive'
          ? 'mexericaComposioCatalogGoogledrive'
          : 'mexericaComposioCatalogGooglecalendar',
      )
      await app.screen()
      expect(await migratedRow(second._id)).not.toBeNull()
    })

    test('the names route lists and renames only the copies the catalog shows', async () => {
      const drive = await credential('google-drive')
      const app = appFor()
      const names = async () => {
        const source = await composioNameSource('composio-googledrive', alice)

        return (await source!.load()).map((each) => each.id)
      }

      switches('mexericaComposioCatalogGoogledrive')
      await app.screen()
      const row = (await migratedRow(drive._id))!

      expect(await names()).toEqual([row._id.toHexString()])
      switches()
      expect(await names()).toEqual([])
      switches('mexericaComposioCatalogGoogledrive')
      await personalCredentials().deleteOne({ _id: drive._id })
      expect(await names()).toEqual([])
    })

    test('the older route stops a call whose record a disconnect removed while the policy was read', async () => {
      const drive = await credential('google-drive')
      const app = appFor()
      const enforce = policyStore.enforcePersonalConnectionPolicy
      const spy = spyOn(policyStore, 'enforcePersonalConnectionPolicy').mockImplementation(
        async (...args) => {
          const configured = await enforce(...args)

          await personalCredentials().deleteOne({ _id: drive._id })

          return configured
        },
      )

      switches('mexericaComposioCatalogGoogledrive')
      await app.screen()
      try {
        const response = await app.legacyExecute(drive, 'GOOGLEDRIVE_LIST_FILES')

        expect(response.status).toBe(404)
      } finally {
        spy.mockRestore()
      }
      expect(executed).toEqual([])
      // With every switch off the older route runs as Nuphos's does.
      switches()
      const calendar = await credential('google-calendar')

      expect((await app.legacyExecute(calendar, 'GOOGLECALENDAR_EVENTS_LIST')).status).toBe(200)
      expect(executed).toEqual(['GOOGLECALENDAR_EVENTS_LIST'])
    })

    test('leaving the team removes the moved copy, its older record and queues the account', async () => {
      const drive = await credential('google-drive')
      const calendar = await credential('google-calendar')
      const app = appFor()

      switches('mexericaComposioCatalogGoogledrive')
      await app.screen()
      expect(await migratedRow(drive._id)).not.toBeNull()

      await seatAlice([{ deletedAt: new Date() }])
      await createComposioDepartures({ request, available: () => true }).memberLeft(
        team,
        alice,
        'team_leave',
      )
      expect(await migratedRow(drive._id)).toBeNull()
      expect(await personalCredentials().countDocuments({ _id: drive._id })).toBe(0)
      expect(deleted).toEqual([drive.composioAccountId!])
      // A record that never moved is left as the older path keeps it.
      expect(await personalCredentials().countDocuments({ _id: calendar._id })).toBe(1)
    })

    test('a close holds the lock from its twin read to its save: a move waits and its copy starts closed', async () => {
      const drive = await credential('google-drive')
      const app = appFor()
      const lookup = connectionsModule.composioConnections
      const transaction = dbModule.withTransaction
      const storeIn = policyStore.connectionPolicyStoreIn
      const seen = { lock: undefined as unknown, twin: [] as unknown[], store: [] as unknown[] }
      let transactions = 0
      let blocked: (() => void) | undefined
      const waiting = new Promise<'blocked'>((resolve) => {
        blocked = () => resolve('blocked')
      })
      let moving: Promise<'finished'> | undefined
      let barrier: (() => Promise<void>) | undefined = async () => {
        switches('mexericaComposioCatalogGoogledrive')
        moving = app.screen().then(() => 'finished' as const)
        // The move reports its own try at the member's lock: no clock decides the order.
        expect(await Promise.race([waiting, moving])).toBe('blocked')
        expect(await lookup().countDocuments({ 'migratedFrom.id': drive._id })).toBe(0)
      }

      expect((await app.choose(olderKey(drive), 'all')).status).toBe(200)
      const spies = [
        spyOn(dbModule, 'withTransaction').mockImplementation((body) => {
          const first = transactions++ === 0

          return transaction(async (session) => {
            if (first) seen.lock = session
            try {
              await body(session)
            } catch (error) {
              const label = error as { hasErrorLabel?: (name: string) => boolean }

              if (!first && label.hasErrorLabel?.('TransientTransactionError')) blocked?.()
              throw error
            }
          })
        }),
        spyOn(policyStore, 'connectionPolicyStoreIn').mockImplementation((session) => {
          seen.store.push(session)

          return storeIn(session)
        }),
        spyOn(connectionsModule, 'composioConnections').mockImplementation(() => {
          const collection = lookup()

          return new Proxy(collection, {
            get(target, key) {
              const value = Reflect.get(target, key, target) as unknown

              if (typeof value !== 'function') return value
              if (key !== 'findOne') return value.bind(target)

              return async (...args: unknown[]) => {
                const result = await (value as (...a: unknown[]) => Promise<unknown>).apply(
                  target,
                  args,
                )
                const run = 'migratedFrom.id' in (args[0] as object) && barrier

                if (run) {
                  seen.twin.push((args[1] as { session?: unknown } | undefined)?.session)
                  barrier = undefined
                  await run()
                }

                return result
              }
            },
          })
        }),
      ]

      try {
        expect((await app.choose(olderKey(drive), 'none')).status).toBe(200)
      } finally {
        for (const spy of spies) spy.mockRestore()
      }
      expect(barrier).toBeUndefined()
      // The twin read and the save ran in the session that took the lock.
      expect(seen.lock).toBeDefined()
      expect(seen.twin).toEqual([seen.lock])
      expect(seen.store).toEqual([seen.lock])
      expect(await moving).toBe('finished')
      expect(await migratedRow(drive._id)).not.toBeNull()
      expect(await modes(drive)).toEqual({ older: 'none', catalog: 'unset' })
    })

    test('with its switch off, a departure landing after the policy read stops the older call', async () => {
      const drive = await credential('google-drive')
      const app = appFor()

      switches('mexericaComposioCatalogGoogledrive')
      await app.screen()
      expect(await migratedRow(drive._id)).not.toBeNull()
      switches()
      const enforce = policyStore.enforcePersonalConnectionPolicy
      const spy = spyOn(policyStore, 'enforcePersonalConnectionPolicy').mockImplementation(
        async (...args) => {
          const configured = await enforce(...args)

          await seatAlice([{ deletedAt: new Date() }])
          await createComposioDepartures({ request, available: () => true }).memberLeft(
            team,
            alice,
            'team_leave',
          )

          return configured
        },
      )

      try {
        expect((await app.legacyExecute(drive, 'GOOGLEDRIVE_LIST_FILES')).status).toBe(404)
      } finally {
        spy.mockRestore()
      }
      expect(await migratedRow(drive._id)).toBeNull()
      expect(executed).toEqual([])
    })

    test('a record moved in an earlier team entry stops on the older route, switch on or off', async () => {
      const drive = await credential('google-drive')
      const app = appFor()

      switches('mexericaComposioCatalogGoogledrive')
      await app.screen()
      expect(await migratedRow(drive._id)).not.toBeNull()
      // In the entry it was moved in, the older route still runs it, also once its switch is off.
      switches()
      expect((await app.legacyExecute(drive, 'GOOGLEDRIVE_LIST_FILES')).status).toBe(200)
      // The member leaves and joins again before any departure clears the copy.
      await seatAlice([{ deletedAt: new Date() }, {}])
      expect((await app.legacyExecute(drive, 'GOOGLEDRIVE_LIST_FILES')).status).toBe(404)
      switches('mexericaComposioCatalogGoogledrive')
      expect((await app.legacyExecute(drive, 'GOOGLEDRIVE_LIST_FILES')).status).toBe(404)
      expect(executed).toEqual(['GOOGLEDRIVE_LIST_FILES'])
    })

    test('Gmail: permanent delete stays refused on both paths, trash still runs', async () => {
      const gmail = await credential('gmail')
      const app = appFor()

      switches('mexericaComposioCatalogGmail')
      await app.screen()
      const row = (await migratedRow(gmail._id))!

      await app.choose(catalogConnectionKey(row._id), 'all')
      for (const action of [
        'GMAIL_DELETE_MESSAGE',
        'GMAIL_DELETE_THREAD',
        'GMAIL_BATCH_DELETE_MESSAGES',
      ]) {
        expect(composioToolProvider(action)).toBeNull()
        const response = await app.execute(row, action)

        expect(response.status).toBe(403)
        expect(await response.json()).toMatchObject({
          error: { code: 'composio_action_not_allowed' },
        })
      }
      expect((await app.execute(row, 'GMAIL_MOVE_TO_TRASH')).status).toBe(200)
      expect(executed).toEqual(['GMAIL_MOVE_TO_TRASH'])
    })
  },
)

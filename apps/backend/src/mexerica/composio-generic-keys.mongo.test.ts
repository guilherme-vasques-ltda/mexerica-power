import { createHash } from 'node:crypto'

import { afterAll, beforeAll, beforeEach, describe, expect, spyOn, test } from 'bun:test'
import { Hono } from 'hono'
import { Collection, ObjectId } from 'mongodb'

import { config } from '@/config'
import { closeDb, connectDb, db } from '@/lib/db'
import { AppError, errorHandler } from '@/lib/errors'

import { createCatalogActions, catalogConnectionKey } from './composio-actions'
import { createComposioConnectionStore } from './composio-connection-flow'
import { createComposioConnectionRoutes } from './composio-connection-routes'
import { composioConnections, pendingConnections } from './composio-connections'
import { GENERIC_KEY_FAILURE, genericKeyConfigs } from './composio-generic-keys'
import { MAX_SETUP_REQUESTS_PER_MEMBER } from './composio-setup-requests'
import { mongoConnectionPolicyStore } from './connection-policy-store'

import type { CatalogBot } from './composio-actions'
import type { ComposioConnection } from './composio-connections'
import type { TeamAuthVariables } from '@/middleware/auth'

const team = new ObjectId().toHexString()
const otherTeam = new ObjectId().toHexString()
const owner = new ObjectId().toHexString()
const other = new ObjectId().toHexString()
const originalUrl = config.agent.publicBackendUrl
const marker = 'fixture-not-a-real-secret'
const bot: CatalogBot = {
  teamId: team,
  ownerUserId: owner,
  botId: 'bot-generic',
  stillAllowed: () => Promise.resolve(true),
}
const flags = {
  mexericaComposioCatalog: true,
  mexericaConnectionNames: false,
  composio: { apiKey: 'fixture' },
}
const authStates: Record<string, 'composio_managed' | 'personal_key' | 'needs_setup'> = {
  tavily: 'personal_key',
  acme: 'personal_key',
  notion: 'composio_managed',
  zoho: 'needs_setup',
  posthog: 'personal_key',
}

type Account = {
  id: string
  alias?: unknown
  status: string
  user_id: string
  toolkit: { slug: string }
  auth_config: { id: string }
}

function harness() {
  const calls: { method: string; path: string; body: unknown }[] = []
  const configs = new Map<string, { toolkit: string; scheme: string; managed: boolean }>()
  const accounts = new Map<string, Account>()
  const deletedAccounts: string[] = []
  const deletedConfigs: string[] = []
  const state = {
    masking: true as unknown,
    createdConfigs: 0,
    createResponse: undefined as object | undefined,
    createStatus: 200,
    executed: [] as { slug: string; body: Record<string, unknown> }[],
    executeResult: { successful: true, data: { ok: true }, error: null } as unknown,
    executeError: undefined as Error | undefined,
  }
  const request = <T>(method: string, path: string, body?: unknown): Promise<T> => {
    calls.push({ method, path, body })
    const ok = (value: unknown) => Promise.resolve(value as T)

    if (method === 'GET' && path === '/org/project/config') {
      return ok({ mask_secret_keys_in_connected_account: state.masking })
    }
    if (method === 'POST' && path === '/auth_configs') {
      if (state.createStatus !== 200) {
        return Promise.reject(
          new AppError(502, 'composio_request_failed', marker, {
            upstreamStatus: state.createStatus,
          }),
        )
      }
      const slug = (body as { toolkit: { slug: string } }).toolkit.slug
      const id = `ac_gen${String((state.createdConfigs += 1))}`

      configs.set(id, { toolkit: slug, scheme: 'API_KEY', managed: false })

      return ok(
        state.createResponse ?? {
          toolkit: { slug },
          auth_config: { id, auth_scheme: 'API_KEY', is_composio_managed: false },
        },
      )
    }
    const cfg = /^\/auth_configs\/([^/]+)$/u.exec(path)?.[1]

    if (cfg && method === 'DELETE') {
      deletedConfigs.push(cfg)

      return ok({})
    }
    if (cfg && method === 'GET') {
      const found = configs.get(cfg)

      return found
        ? ok({
            id: cfg,
            auth_scheme: found.scheme,
            toolkit: { slug: found.toolkit },
            status: 'ENABLED',
            is_composio_managed: found.managed,
          })
        : Promise.reject(
            new AppError(404, 'composio_request_failed', marker, { upstreamStatus: 404 }),
          )
    }
    if (method === 'POST' && path === '/connected_accounts/link') {
      const link = body as { auth_config_id: string; user_id: string; alias?: string }
      const id = `ca_fixture${String(accounts.size + 1)}`

      accounts.set(id, {
        id,
        alias: link.alias,
        status: 'ACTIVE',
        user_id: link.user_id,
        toolkit: { slug: configs.get(link.auth_config_id)?.toolkit ?? 'unknown' },
        auth_config: { id: link.auth_config_id },
      })

      return ok({ connected_account_id: id, redirect_url: 'https://connect.composio.dev/link/x' })
    }
    const acc = /^\/connected_accounts\/([^/?]+)$/u.exec(path)?.[1]

    if (acc && method === 'GET') {
      const found = accounts.get(acc)

      return found
        ? ok(found)
        : Promise.reject(
            new AppError(404, 'composio_request_failed', marker, { upstreamStatus: 404 }),
          )
    }
    if (acc && method === 'DELETE') {
      deletedAccounts.push(acc)

      return ok({})
    }
    const tool = /^\/tools\/([^/]+)$/u.exec(path)?.[1]

    if (tool && method === 'GET') {
      return ok({
        slug: tool,
        toolkit: { slug: tool.split('_')[0]!.toLowerCase() },
        tags: ['readOnlyHint'],
      })
    }
    const run = /^\/tools\/execute\/(.+)$/u.exec(path)?.[1]

    if (run && method === 'POST') {
      state.executed.push({ slug: run, body: body as Record<string, unknown> })
      if (state.executeError) return Promise.reject(state.executeError)

      return ok(state.executeResult)
    }

    return Promise.reject(new Error(`unexpected ${method} ${path}`))
  }
  const catalog = {
    findService: (slug: string) =>
      Promise.resolve({
        slug,
        name: slug,
        description: '',
        logoUrl: null,
        authState: authStates[slug] ?? 'needs_setup',
      }),
  }
  const stores = new Map<boolean, ReturnType<typeof createComposioConnectionStore>>()
  const storeFor = (genericKeys: boolean) => {
    let store = stores.get(genericKeys)

    if (!store) {
      store = createComposioConnectionStore({
        request,
        genericKeys,
        personalKeyConfigs: {},
        authConfigId: (slug) => Promise.resolve(`ac_${slug}`),
        catalog,
      })
      stores.set(genericKeys, store)
    }

    return store
  }
  const app = (
    user = owner,
    { on = true, role = 'EDITOR', session = true, teamId = team } = {},
  ) => {
    const routes = createComposioConnectionRoutes(
      { ...flags, mexericaComposioGenericKeys: on },
      storeFor(on),
    )
    const server = new Hono<{ Variables: TeamAuthVariables }>()

    server.onError(errorHandler)
    server.use('*', async (c, next) => {
      c.set('teamId', teamId)
      c.set('userId', user)
      c.set('teamRole', role as never)
      if (session) c.set('sessionId', 'fixture-session')
      await next()
    })
    server.route('/connections', routes.team)
    server.route('/public', routes.callback)

    return server
  }
  const actions = (genericKeys = true) => createCatalogActions({ request, genericKeys })

  return { calls, state, accounts, configs, deletedAccounts, deletedConfigs, app, actions, request }
}

const post = (body: unknown): RequestInit => ({
  method: 'POST',
  headers: { 'Content-Type': 'application/json' },
  body: JSON.stringify(body),
})

async function begin(h: ReturnType<typeof harness>, toolkit = 'tavily', user = owner) {
  const app = h.app(user)
  const response = await app.request('/connections/start-personal-key', post({ toolkit }))

  expect(response.status).toBe(200)
  const start = (await response.json()) as { state: string; authorizeUrl: string }
  const returned = await app.request(`/public/callback?state=${start.state}&status=success`)
  const code = /code=([A-Za-z0-9_-]+)/u.exec(await returned.text())?.[1]

  expect(code).toBeString()

  return { state: start.state, code }
}

async function connect(h: ReturnType<typeof harness>, toolkit = 'tavily') {
  const response = await h.app().request('/connections/complete', post(await begin(h, toolkit)))

  expect(response.status).toBe(200)

  return (await composioConnections().findOne({ id: undefined, teamId: team, toolkit } as never))!
}

async function grant(row: ComposioConnection, mode: 'all' | 'none' = 'all') {
  const pair = { teamId: team, botId: bot.botId, connection: catalogConnectionKey(row._id) }
  const current = await mongoConnectionPolicyStore.read(pair)

  await mongoConnectionPolicyStore.save(pair, { mode, effects: [] }, current?.revision ?? 0, owner)
}

const error = async (response: Response) =>
  ((await response.json()) as { error: { code: string } }).error.code

const requestsOf = () => db().collection('mexerica_composio_setup_requests')

describe.skipIf(!process.env.TEST_MONGODB_URI)(
  'Composio generic key services and setup requests',
  () => {
    beforeAll(async () => {
      await connectDb()
      config.agent.publicBackendUrl = 'https://api.example.test'
    })
    beforeEach(async () => {
      await composioConnections().deleteMany({ teamId: team })
      await pendingConnections().deleteMany({ teamId: team })
      await genericKeyConfigs().deleteMany({})
      await requestsOf().deleteMany({})
      await db().collection('mexerica_connection_policies').deleteMany({ teamId: team })
      await db().collection('mexerica_composio_action_rate').deleteMany({})
    })
    afterAll(async () => {
      Object.assign(config.agent, { publicBackendUrl: originalUrl })
      await composioConnections().deleteMany({ teamId: team })
      await pendingConnections().deleteMany({ teamId: team })
      await genericKeyConfigs().deleteMany({})
      await requestsOf().deleteMany({})
      await closeDb()
    })

    describe('without the flag nothing changes', () => {
      test('the key flow stays closed for a service without a prepared config and Composio is never called', async () => {
        const h = harness()
        const app = h.app(owner, { on: false })

        expect(
          (await app.request('/connections/start-personal-key', post({ toolkit: 'tavily' })))
            .status,
        ).toBe(409)
        expect((await app.request('/connections/start', post({ toolkit: 'tavily' }))).status).toBe(
          409,
        )
        expect(
          (await app.request('/connections/setup-requests', post({ toolkit: 'zoho' }))).status,
        ).toBe(404)
        expect((await app.request('/connections/setup-requests')).status).toBe(404)
        expect(h.calls).toEqual([])
        expect(await genericKeyConfigs().countDocuments()).toBe(0)
      })

      test('a generic connection saved earlier is no longer reachable with the flag off', async () => {
        const h = harness()
        const row = await connect(h)

        await grant(row)
        await expect(h.actions(false).reachable(bot, row._id.toHexString())).rejects.toMatchObject({
          code: 'connection_policy_denied',
        })
        expect((await h.actions(true).reachable(bot, row._id.toHexString()))._id).toEqual(row._id)
      })
    })

    describe('starting a key connection', () => {
      test('finds or creates exactly one key-type config per service and opens only the hosted link', async () => {
        const h = harness()
        const first = await begin(h)
        const second = await begin(h, 'tavily', other)

        expect(first.state).not.toBe(second.state)
        const created = h.calls.filter((c) => c.method === 'POST' && c.path === '/auth_configs')

        expect(created).toHaveLength(1)
        expect(created[0]!.body).toEqual({
          toolkit: { slug: 'tavily' },
          auth_config: {
            type: 'use_custom_auth',
            authScheme: 'API_KEY',
            name: 'Mexerica Plugins key · tavily',
            credentials: {},
          },
        })
        expect((await genericKeyConfigs().findOne({ _id: 'tavily' }))?.authConfigId).toBe('ac_gen1')
        const links = h.calls.filter((c) => c.path === '/connected_accounts/link')

        expect(links).toHaveLength(2)
        for (const link of links) {
          const body = link.body as { auth_config_id: string; alias: string }

          expect(body.auth_config_id).toBe('ac_gen1')
          expect(body.alias).toMatch(/^mx-[0-9a-f]{32}$/u)
        }
        expect(JSON.stringify(h.calls)).not.toMatch(/api[_-]?key"?\s*:\s*"[^"]/iu)
      })

      test('two starts at once leave one config: the loser uses the winner and deletes nothing', async () => {
        const h = harness()
        const app = h.app()
        const body = post({ toolkit: 'acme' })
        const results = await Promise.all([
          app.request('/connections/start-personal-key', body),
          app.request('/connections/start-personal-key', body),
        ])

        expect(results.map((r) => r.status)).toEqual([200, 200])
        const stored = (await genericKeyConfigs().findOne({ _id: 'acme' }))!.authConfigId
        const used = h.calls
          .filter((c) => c.path === '/connected_accounts/link')
          .map((c) => (c.body as { auth_config_id: string }).auth_config_id)

        expect(new Set(used)).toEqual(new Set([stored]))
        expect(h.deletedConfigs).toEqual([])
        expect(h.state.createdConfigs).toBeGreaterThan(0)
      })

      test('a service that signs in or needs setup never gets a key config', async () => {
        const h = harness()

        for (const toolkit of ['notion', 'zoho']) {
          const response = await h
            .app()
            .request('/connections/start-personal-key', post({ toolkit }))

          expect(response.status).toBe(409)
          expect(await error(response)).toBe('composio_service_needs_setup')
        }
        expect(h.calls.some((c) => c.path === '/auth_configs')).toBe(false)
      })

      test('an app that does not know the key flow cannot open one through the sign-in route', async () => {
        const h = harness()
        const response = await h.app().request('/connections/start', post({ toolkit: 'tavily' }))

        expect(response.status).toBe(409)
        expect(h.calls.some((c) => c.path === '/auth_configs')).toBe(false)
        expect(await genericKeyConfigs().countDocuments()).toBe(0)
      })

      test('services with a restricted dispatch keep the old rule even with the flag on', async () => {
        const h = harness()
        const response = await h
          .app()
          .request('/connections/start-personal-key', post({ toolkit: 'posthog' }))

        expect(response.status).toBe(409)
        expect(h.calls).toEqual([])
      })

      test('without masked keys nothing is created and no link opens', async () => {
        const h = harness()

        h.state.masking = false
        const response = await h
          .app()
          .request('/connections/start-personal-key', post({ toolkit: 'tavily' }))

        expect(response.status).toBe(409)
        expect(h.calls.some((c) => c.path === '/connected_accounts/link')).toBe(false)
        expect(await pendingConnections().countDocuments({ teamId: team })).toBe(0)
      })

      test.each([
        ['a refused create', { createStatus: 422 }],
        [
          'an answer for another service',
          {
            createResponse: {
              toolkit: { slug: 'other' },
              auth_config: { id: 'ac_x', auth_scheme: 'API_KEY' },
            },
          },
        ],
        [
          'an answer with another scheme',
          {
            createResponse: {
              toolkit: { slug: 'tavily' },
              auth_config: { id: 'ac_x', auth_scheme: 'OAUTH2' },
            },
          },
        ],
        [
          'an answer for a managed config',
          {
            createResponse: {
              toolkit: { slug: 'tavily' },
              auth_config: { id: 'ac_x', auth_scheme: 'API_KEY', is_composio_managed: true },
            },
          },
        ],
        [
          'an answer without an id',
          { createResponse: { toolkit: { slug: 'tavily' }, auth_config: {} } },
        ],
      ])('%s ends as "needs setup" with nothing stored or linked', async (_name, change) => {
        const h = harness()

        Object.assign(h.state, change)
        const response = await h
          .app()
          .request('/connections/start-personal-key', post({ toolkit: 'tavily' }))

        expect(response.status).toBe(409)
        const text = await response.text()

        expect(text).toContain('composio_service_needs_setup')
        expect(text).not.toContain(marker)
        expect(await genericKeyConfigs().countDocuments()).toBe(0)
        expect(h.calls.some((c) => c.path === '/connected_accounts/link')).toBe(false)
        expect(h.deletedConfigs).toEqual([])
      })

      test('a lost race logs the orphan config of the loser and deletes nothing', async () => {
        const h = harness()
        const warn = spyOn(console, 'warn').mockImplementation(() => undefined)

        try {
          h.configs.set('ac_winner', { toolkit: 'tavily', scheme: 'API_KEY', managed: false })
          await genericKeyConfigs().insertOne({
            _id: 'tavily',
            authConfigId: 'ac_winner',
            createdAt: new Date(),
          })
          const original = Collection.prototype.findOne
          let hidden = true
          const spy = spyOn(Collection.prototype, 'findOne').mockImplementation(async function (
            this: Collection,
            ...args: Parameters<Collection['findOne']>
          ) {
            if (hidden && this.collectionName === 'mexerica_composio_generic_key_configs') {
              hidden = false

              return null
            }

            return original.apply(this, args as never)
          } as never)

          try {
            const response = await h
              .app()
              .request('/connections/start-personal-key', post({ toolkit: 'tavily' }))

            expect(response.status).toBe(200)
          } finally {
            spy.mockRestore()
          }
          expect(h.deletedConfigs).toEqual([])
          expect(
            h.calls
              .filter((c) => c.path === '/connected_accounts/link')
              .map((c) => (c.body as { auth_config_id: string }).auth_config_id),
          ).toEqual(['ac_winner'])
          expect(warn.mock.calls.map(([line]) => String(line)).join('\n')).toContain(
            '"event":"composio.generic_key.orphan_config","toolkit":"tavily","authConfigId":"ac_gen1","certain":true',
          )
        } finally {
          warn.mockRestore()
        }
      })

      test('a winner that cannot be read back leaves the created config logged as possibly orphaned', async () => {
        const h = harness()
        const warn = spyOn(console, 'warn').mockImplementation(() => undefined)
        let logged = ''
        const original = Collection.prototype.findOne

        await genericKeyConfigs().insertOne({
          _id: 'tavily',
          authConfigId: 'ac_winner',
          createdAt: new Date(),
        })
        const spy = spyOn(Collection.prototype, 'findOne').mockImplementation(async function (
          this: Collection,
          ...args: Parameters<Collection['findOne']>
        ) {
          if (this.collectionName === 'mexerica_composio_generic_key_configs') return null

          return original.apply(this, args as never)
        } as never)

        try {
          const response = await h
            .app()
            .request('/connections/start-personal-key', post({ toolkit: 'tavily' }))

          expect(response.status).toBe(409)
        } finally {
          logged = warn.mock.calls.map(([line]) => String(line)).join('\n')
          spy.mockRestore()
          warn.mockRestore()
        }
        expect(h.deletedConfigs).toEqual([])
        expect(logged).toContain(
          '"event":"composio.generic_key.orphan_config","toolkit":"tavily","authConfigId":"ac_gen1","certain":false',
        )
      })

      test('an uncertain write of the stored config never deletes the config it may have stored', async () => {
        const h = harness()
        const warn = spyOn(console, 'warn').mockImplementation(() => undefined)
        let logged = ''
        const original = Collection.prototype.insertOne
        const spy = spyOn(Collection.prototype, 'insertOne').mockImplementation(async function (
          this: Collection,
          ...args: Parameters<Collection['insertOne']>
        ) {
          const result = await original.apply(this, args)

          if (this.collectionName === 'mexerica_composio_generic_key_configs') {
            throw new Error('connection lost after the write')
          }

          return result
        } as never)

        try {
          const response = await h
            .app()
            .request('/connections/start-personal-key', post({ toolkit: 'tavily' }))

          expect(response.status).toBeGreaterThanOrEqual(500)
        } finally {
          logged = warn.mock.calls.map(([line]) => String(line)).join('\n')
          spy.mockRestore()
          warn.mockRestore()
        }
        expect(h.deletedConfigs).toEqual([])
        expect((await genericKeyConfigs().findOne({ _id: 'tavily' }))?.authConfigId).toBe('ac_gen1')
        expect(logged).toContain(
          '"event":"composio.generic_key.orphan_config","toolkit":"tavily","authConfigId":"ac_gen1","certain":false',
        )
      })

      test('an attempt started by the first key build (no generic mark) is refused, flag on or off', async () => {
        for (const on of [true, false]) {
          const h = harness()
          const state = `old-${String(on)}`

          await pendingConnections().insertOne({
            _id: state,
            teamId: team,
            userId: owner,
            toolkit: 'tavily',
            serviceName: 'tavily',
            composioAccountId: 'ca_old',
            authConfigId: 'ac_old',
            personalKey: true,
            personalKeyAlias: 'mx-old',
            personalKeyCodeHash: createHash('sha256').update('code-old').digest('hex'),
            codeHash: '',
            openedAt: new Date(),
            expiresAt: new Date(Date.now() + 60_000),
          })
          const response = await h
            .app(owner, { on })
            .request('/connections/complete', post({ state, code: 'code-old' }))

          expect(response.status).toBe(409)
          expect(await composioConnections().countDocuments({ teamId: team })).toBe(0)
        }
      })

      test('what the build before this one does with a finished key connection: lists it, never runs it, may mark it', async () => {
        const h = harness()
        const row = await connect(h)

        expect(row.status).toBe('active_key')
        const earlierSelection = await composioConnections()
          .find({ teamId: team, userId: owner })
          .sort({ createdAt: 1, _id: 1 })
          .toArray()

        expect(earlierSelection.map((r) => r._id)).toEqual([row._id])
        const earlierGate = (connection: ComposioConnection) => connection.status !== 'active'

        expect(earlierGate(earlierSelection[0]!)).toBe(true)
        expect(
          await composioConnections().countDocuments({
            _id: row._id,
            teamId: team,
            userId: owner,
            composioAccountId: row.composioAccountId,
            status: 'active',
          }),
        ).toBe(0)
        await composioConnections().updateOne(
          { _id: row._id, composioAccountId: row.composioAccountId },
          { $set: { status: 'needs_reconnect', updatedAt: new Date() } },
        )
        const listed = (await (await h.app().request('/connections')).json()) as {
          connections: { status: string; key?: boolean }[]
        }

        expect(listed.connections.map((c) => [c.status, c.key])).toEqual([
          ['needs_reconnect', true],
        ])
        await grant(row)
        await expect(
          h.actions().execute(bot, {
            connection: row._id.toHexString(),
            action: 'TAVILY_SEARCH',
            arguments: { query: 'x' },
          }),
        ).rejects.toMatchObject({ code: 'composio_reconnect_required' })
      })

      test('a finished key connection is listed as active with its key mark', async () => {
        const h = harness()

        await connect(h)
        const listed = (await (await h.app().request('/connections')).json()) as {
          connections: { status: string; key?: boolean }[]
        }

        expect(listed.connections.map((c) => [c.status, c.key])).toEqual([['active', true]])
      })

      test('an attempt of this build can be finished by no earlier build', async () => {
        const h = harness()
        const app = h.app()
        const started = await app.request(
          '/connections/start-personal-key',
          post({ toolkit: 'tavily' }),
        )
        const { state } = (await started.json()) as { state: string }
        const earlierMint = () =>
          pendingConnections().findOne({
            _id: state,
            $or: [
              { personalKey: { $ne: true }, codeHash: { $exists: false } },
              { personalKey: true, codeHash: '', personalKeyCodeHash: { $exists: false } },
            ],
          })

        expect(await pendingConnections().findOne({ _id: state })).toMatchObject({
          genericKey: true,
          personalKey: true,
        })
        expect(await earlierMint()).toBeNull()
        const returned = await app.request(`/public/callback?state=${state}&status=success`)
        const code = /code=([A-Za-z0-9_-]+)/u.exec(await returned.text())![1]!
        const hash = createHash('sha256').update(code).digest('hex')

        expect(await earlierMint()).toBeNull()
        expect(
          await pendingConnections().findOne({
            _id: state,
            $or: [
              { personalKey: { $ne: true }, codeHash: hash },
              { personalKey: true, personalKeyCodeHash: hash },
            ],
          }),
        ).toBeNull()
        expect((await app.request('/connections/complete', post({ state, code }))).status).toBe(200)
      })

      test('another team member cannot start for a session-less or other-team caller', async () => {
        const h = harness()

        expect(
          (
            await h
              .app(owner, { session: false })
              .request('/connections/start-personal-key', post({ toolkit: 'tavily' }))
          ).status,
        ).toBe(403)
        expect(h.calls).toEqual([])
      })
    })

    describe('completing', () => {
      test('saves a generic key connection with no identity, no project mark and no key', async () => {
        const h = harness()
        const response = await h.app().request('/connections/complete', post(await begin(h)))
        const view = (await response.json()) as Record<string, unknown>

        expect(response.status).toBe(200)
        expect(view).toMatchObject({ toolkit: 'tavily', identity: null, key: true })
        const row = (await composioConnections().findOne({ teamId: team }))!

        expect(row).toMatchObject({ genericKey: true, authConfigId: 'ac_gen1', userId: owner })
        expect(row.projectCandidate).toBeUndefined()
        expect(JSON.stringify(row)).not.toContain(marker)
        const list = (await (await h.app().request('/connections')).json()) as {
          connections: { key?: boolean }[]
        }

        expect(list.connections[0]!.key).toBe(true)
      })

      test('another member or team cannot finish the attempt', async () => {
        const h = harness()
        const body = post(await begin(h))

        expect((await h.app(other).request('/connections/complete', body)).status).toBe(404)
        expect(
          (await h.app(owner, { teamId: otherTeam }).request('/connections/complete', body)).status,
        ).toBe(404)
        expect(await composioConnections().countDocuments({ teamId: team })).toBe(0)
        expect(h.deletedAccounts).toEqual([])
      })

      test.each([
        ['another person', (a: Account) => ({ ...a, user_id: `${team}:${other}` })],
        ['another service', (a: Account) => ({ ...a, toolkit: { slug: 'notion' } })],
        ['another auth config', (a: Account) => ({ ...a, auth_config: { id: 'ac_gen9' } })],
        ['another alias', (a: Account) => ({ ...a, alias: 'mx-other' })],
        ['an inactive account', (a: Account) => ({ ...a, status: 'INITIATED' })],
      ])('refuses an account of %s and never saves it', async (_name, swap) => {
        const h = harness()
        const body = post(await begin(h))

        h.accounts.set('ca_fixture1', swap(h.accounts.get('ca_fixture1')!))
        const response = await h.app().request('/connections/complete', body)

        expect(response.status).toBe(400)
        expect(await composioConnections().countDocuments({ teamId: team })).toBe(0)
      })

      test('refuses when keys are not masked and never reads the account', async () => {
        const h = harness()
        const body = post(await begin(h))
        const before = h.calls.length

        h.state.masking = false
        const response = await h.app().request('/connections/complete', body)

        expect(response.status).toBe(409)
        expect(
          h.calls.slice(before).some((c) => c.path.startsWith('/connected_accounts/ca_')),
        ).toBe(false)
        expect(await composioConnections().countDocuments({ teamId: team })).toBe(0)
      })

      test('refuses and revokes when the stored config changed since the start', async () => {
        const h = harness()
        const body = post(await begin(h))

        await genericKeyConfigs().updateOne(
          { _id: 'tavily' },
          { $set: { authConfigId: 'ac_gen9' } },
        )
        const response = await h.app().request('/connections/complete', body)

        expect(response.status).toBe(409)
        expect(h.deletedAccounts).toEqual(['ca_fixture1'])
        expect(await composioConnections().countDocuments({ teamId: team })).toBe(0)
      })

      test('refuses and revokes when the flag was turned off meanwhile', async () => {
        const h = harness()
        const body = post(await begin(h))
        const response = await h.app(owner, { on: false }).request('/connections/complete', body)

        expect(response.status).toBe(409)
        expect(h.deletedAccounts).toEqual(['ca_fixture1'])
        expect(await composioConnections().countDocuments({ teamId: team })).toBe(0)
      })

      test('the connection ceiling and the pending ceiling still apply', async () => {
        const h = harness()
        const app = h.app()

        for (let i = 0; i < 5; i++) {
          expect(
            (await app.request('/connections/start-personal-key', post({ toolkit: 'tavily' })))
              .status,
          ).toBe(200)
        }
        const sixth = await app.request(
          '/connections/start-personal-key',
          post({ toolkit: 'tavily' }),
        )

        expect(sixth.status).toBe(429)
        expect(await error(sixth)).toBe('composio_connection_pending_limit')
      })
    })

    describe('running actions', () => {
      const run = (h: ReturnType<typeof harness>, row: ComposioConnection, genericKeys = true) =>
        h.actions(genericKeys).execute(bot, {
          connection: row._id.toHexString(),
          action: 'TAVILY_SEARCH',
          arguments: { query: 'x' },
        })

      test('a new connection has no bot and the bot is refused until the owner allows it', async () => {
        const h = harness()
        const row = await connect(h)

        await expect(run(h, row)).rejects.toMatchObject({ code: 'connection_policy_denied' })
        expect(h.state.executed).toEqual([])
        expect(await h.actions().granted(bot)).toEqual([])
        await grant(row)
        expect((await h.actions().granted(bot)).map((r) => r._id)).toEqual([row._id])
      })

      test('runs only through the server with the account id, never a key, and reads permission again', async () => {
        const h = harness()
        const row = await connect(h)

        await grant(row)
        const done = await run(h, row)

        expect(done.result).toEqual({ successful: true, data: { ok: true }, error: null })
        expect(h.state.executed).toEqual([
          {
            slug: 'TAVILY_SEARCH',
            body: {
              connected_account_id: row.composioAccountId,
              user_id: `${team}:${owner}`,
              arguments: { query: 'x' },
            },
          },
        ])
        await grant(row, 'none')
        await expect(run(h, row)).rejects.toMatchObject({ code: 'connection_policy_denied' })
        expect(h.state.executed).toHaveLength(1)
      })

      test('every use checks that keys are masked before touching the account', async () => {
        const h = harness()
        const row = await connect(h)

        await grant(row)
        h.state.masking = false
        const before = h.calls.length

        await expect(run(h, row)).rejects.toMatchObject({ code: 'composio_service_needs_setup' })
        expect(
          h.calls.slice(before).some((c) => c.path.startsWith('/connected_accounts/ca_')),
        ).toBe(false)
        expect(h.state.executed).toEqual([])
      })

      test.each([
        [
          'the stored config changed',
          async () =>
            genericKeyConfigs().updateOne({ _id: 'tavily' }, { $set: { authConfigId: 'ac_gen9' } }),
        ],
      ])('%s: the connection must be reconnected and nothing runs', async (_name, change) => {
        const h = harness()
        const row = await connect(h)

        await grant(row)
        await change()
        await expect(run(h, row)).rejects.toMatchObject({ code: 'composio_reconnect_required' })
        expect(h.state.executed).toEqual([])
        expect((await composioConnections().findOne({ _id: row._id }))?.status).toBe(
          'needs_reconnect',
        )
      })

      test.each([
        ['another owner', (a: Account) => ({ ...a, user_id: `${team}:${other}` })],
        ['another service', (a: Account) => ({ ...a, toolkit: { slug: 'notion' } })],
        ['another auth config', (a: Account) => ({ ...a, auth_config: { id: 'ac_gen9' } })],
        ['an inactive account', (a: Account) => ({ ...a, status: 'EXPIRED' })],
      ])('an account of %s is refused and the connection is marked', async (_name, swap) => {
        const h = harness()
        const row = await connect(h)

        await grant(row)
        h.accounts.set(row.composioAccountId, swap(h.accounts.get(row.composioAccountId)!))
        await expect(run(h, row)).rejects.toMatchObject({ code: 'composio_reconnect_required' })
        expect(h.state.executed).toEqual([])
      })

      test('a connection of another person or team is not reachable', async () => {
        const h = harness()
        const row = await connect(h)

        await grant(row)
        await expect(
          h
            .actions()
            .execute(
              { ...bot, ownerUserId: other },
              { connection: row._id.toHexString(), action: 'TAVILY_SEARCH', arguments: {} },
            ),
        ).rejects.toMatchObject({ code: 'connection_policy_denied' })
        await expect(
          h
            .actions()
            .execute(
              { ...bot, teamId: otherTeam },
              { connection: row._id.toHexString(), action: 'TAVILY_SEARCH', arguments: {} },
            ),
        ).rejects.toMatchObject({ code: 'connection_policy_denied' })
      })

      test('an action of another service is refused', async () => {
        const h = harness()
        const row = await connect(h)

        await grant(row)
        await expect(
          h.actions().execute(bot, {
            connection: row._id.toHexString(),
            action: 'NOTION_SEARCH',
            arguments: {},
          }),
        ).rejects.toMatchObject({ code: 'composio_action_wrong_service' })
      })

      test('a revoked conversation stops the call after the record is saved', async () => {
        const h = harness()
        const row = await connect(h)

        await grant(row)
        await expect(
          h
            .actions()
            .execute(
              { ...bot, stillAllowed: () => Promise.resolve(false) },
              { connection: row._id.toHexString(), action: 'TAVILY_SEARCH', arguments: {} },
            ),
        ).rejects.toMatchObject({ code: 'forbidden' })
        expect(h.state.executed).toEqual([])
      })

      test('text that came from the service or from Composio never reaches the bot', async () => {
        const h = harness()
        const row = await connect(h)

        await grant(row)
        h.state.executeResult = { successful: false, data: null, error: `bad key ${marker}` }
        const failed = await run(h, row)

        expect(JSON.stringify(failed)).not.toContain(marker)
        expect(failed.result.error).toBe(GENERIC_KEY_FAILURE)
        for (const answer of [
          { successful: false, data: { detail: marker }, error: null },
          { successful: false, data: { detail: marker }, error: marker },
          { successful: true, data: { detail: marker }, error: marker },
        ]) {
          h.state.executeResult = answer
          const refused = await run(h, row)

          expect(JSON.stringify(refused)).not.toContain(marker)
          expect(refused.result.data).toBeNull()
          expect(refused.result.successful).toBe(false)
          expect(
            (
              await db()
                .collection('mexerica_composio_action_log')
                .find({ connectionId: row._id })
                .sort({ _id: -1 })
                .limit(1)
                .next()
            )?.outcome,
          ).toBe('failed')
          expect(refused.result.error).toBe(GENERIC_KEY_FAILURE)
        }
        h.state.executeError = new AppError(400, 'composio_request_failed', `refused: ${marker}`, {
          upstreamStatus: 400,
        })
        const thrown = await run(h, row).catch((e: unknown) => e as AppError)

        expect(thrown).toBeInstanceOf(AppError)
        expect(
          JSON.stringify({ m: (thrown as AppError).message, d: (thrown as AppError).details }),
        ).not.toContain(marker)
      })

      test('restricted services keep waiting for their own dispatch', async () => {
        const h = harness()
        const id = new ObjectId()

        await composioConnections().insertOne({
          _id: id,
          teamId: team,
          userId: owner,
          space: 'personal',
          toolkit: 'posthog',
          serviceName: 'PostHog',
          composioUserId: `${team}:${owner}`,
          composioAccountId: 'ca_posthog',
          authConfigId: 'ac_posthog',
          projectCandidate: true,
          identity: null,
          status: 'active',
          createdAt: new Date(),
          updatedAt: new Date(),
        })
        await grant({ _id: id } as ComposioConnection)
        await expect(
          h.actions().execute(bot, {
            connection: id.toHexString(),
            action: 'POSTHOG_ANYTHING',
            arguments: {},
          }),
        ).rejects.toMatchObject({ code: 'connection_policy_denied' })
        expect(h.state.executed).toEqual([])
      })
    })

    describe('setup requests', () => {
      const ask = (h: ReturnType<typeof harness>, toolkit: string, user = owner) =>
        h.app(user).request('/connections/setup-requests', post({ toolkit }))

      test('a person asks once per service; the second ask changes nothing', async () => {
        const h = harness()
        const first = await ask(h, 'zoho')

        expect(first.status).toBe(200)
        expect(await first.json()).toMatchObject({
          toolkit: 'zoho',
          requested: true,
          created: true,
        })
        const again = await ask(h, 'zoho')

        expect(await again.json()).toMatchObject({ requested: true, created: false })
        expect(await requestsOf().countDocuments({ userId: owner })).toBe(1)
        expect(await requestsOf().findOne({})).toMatchObject({
          teamId: team,
          userId: owner,
          toolkit: 'zoho',
        })
        expect(await ask(h, 'zoho', other)).toBeDefined()
        expect(await requestsOf().countDocuments({})).toBe(2)
      })

      test('the same person asking from two teams is counted and marked per team', async () => {
        const h = harness()
        const inTeam = (teamId: string) =>
          h.app(owner, { teamId }).request('/connections/setup-requests', post({ toolkit: 'zoho' }))

        expect(await (await inTeam(team)).json()).toMatchObject({ created: true })
        expect(await (await inTeam(otherTeam)).json()).toMatchObject({ created: true })
        expect(await (await inTeam(otherTeam)).json()).toMatchObject({ created: false })
        expect(await requestsOf().countDocuments({ userId: owner, toolkit: 'zoho' })).toBe(2)
        const { requestedToolkits } = await import('./composio-setup-requests')

        expect([...(await requestedToolkits(owner, team, ['zoho']))]).toEqual(['zoho'])
        expect([
          ...(await requestedToolkits(owner, new ObjectId().toHexString(), ['zoho'])),
        ]).toEqual([])
      })

      test('a collection made with the first unique index (person and service) takes a second team', async () => {
        const { ensureSetupRequestIndexes } = await import('./composio-setup-requests')

        await requestsOf().dropIndexes()
        await requestsOf().createIndex({ userId: 1, toolkit: 1 }, { unique: true })
        await requestsOf().insertOne({
          teamId: team,
          userId: owner,
          toolkit: 'zoho',
          requestedAt: new Date(),
        })
        await ensureSetupRequestIndexes()
        await ensureSetupRequestIndexes()
        await requestsOf().insertOne({
          teamId: otherTeam,
          userId: owner,
          toolkit: 'zoho',
          requestedAt: new Date(),
        })
        expect(await requestsOf().countDocuments({ userId: owner })).toBe(2)
        await expect(
          requestsOf().insertOne({
            teamId: team,
            userId: owner,
            toolkit: 'zoho',
            requestedAt: new Date(),
          }),
        ).rejects.toMatchObject({ code: 11000 })
      })

      test('two asks at once with 19 already made leave at most the ceiling', async () => {
        const h = harness()

        await requestsOf().insertMany(
          Array.from({ length: MAX_SETUP_REQUESTS_PER_MEMBER - 1 }, (_, i) => ({
            teamId: team,
            userId: owner,
            toolkit: `old${String(i)}`,
            requestedAt: new Date(),
          })),
        )
        const statuses = (await Promise.all([ask(h, 'zoho'), ask(h, 'acmetwo')])).map(
          (r) => r.status,
        )

        expect(statuses.sort()).toEqual([200, 409])
        expect(await requestsOf().countDocuments({ userId: owner })).toBe(
          MAX_SETUP_REQUESTS_PER_MEMBER,
        )
      })

      test('a person removed from the service gets no new request', async () => {
        const h = harness()
        const { markMemberRemoved } = await import('./composio-connection-slots')
        const members = db().collection('mexerica_composio_members')

        try {
          await markMemberRemoved(owner)
          const response = await ask(h, 'zoho')

          expect(response.status).toBe(404)
          expect(await error(response)).toBe('composio_setup_member_removed')
          expect(await requestsOf().countDocuments({ userId: owner })).toBe(0)
        } finally {
          await members.deleteOne({ _id: owner as never })
        }
      })

      test('leaving a team removes that team’s catalog connections and requests, not the other team’s', async () => {
        const h = harness()
        const store = createComposioConnectionStore({ request: h.request, genericKeys: true })
        const here = await connect(h)
        const elsewhere = {
          ...here,
          _id: new ObjectId(),
          teamId: otherTeam,
          composioAccountId: 'ca_other',
        }

        await composioConnections().insertOne(elsewhere)
        await ask(h, 'zoho')
        await requestsOf().insertOne({
          teamId: otherTeam,
          userId: owner,
          toolkit: 'zoho',
          requestedAt: new Date(),
        })
        await store.removeFromTeam(team, owner)
        expect(await composioConnections().countDocuments({ teamId: team, userId: owner })).toBe(0)
        expect(h.deletedAccounts).toEqual([here.composioAccountId])
        expect(await composioConnections().countDocuments({ _id: elsewhere._id })).toBe(1)
        expect(await requestsOf().countDocuments({ userId: owner })).toBe(1)
        expect(await requestsOf().countDocuments({ teamId: otherTeam })).toBe(1)
        expect((await ask(h, 'acmeone')).status).toBe(200)
        await composioConnections().deleteMany({ teamId: otherTeam })
        await requestsOf().deleteMany({})
      })

      test('deleting a team removes every connection and request of that team only', async () => {
        const h = harness()
        const store = createComposioConnectionStore({ request: h.request, genericKeys: true })
        const mine = await connect(h)
        const outsider = {
          ...mine,
          _id: new ObjectId(),
          teamId: otherTeam,
          composioAccountId: 'ca_x',
        }

        await composioConnections().insertOne(outsider)
        await ask(h, 'zoho')
        await ask(h, 'zoho', other)
        await store.removeTeam(team)
        expect(await composioConnections().countDocuments({ teamId: team })).toBe(0)
        expect(await requestsOf().countDocuments({ teamId: team })).toBe(0)
        expect(await composioConnections().countDocuments({ _id: outsider._id })).toBe(1)
        await composioConnections().deleteMany({ teamId: otherTeam })
      })

      test('the leave and removal path of a member asks for that team’s connections to go', async () => {
        const flow = await import('./composio-connection-flow')
        const { revokeDepartedMember } = await import('@/lib/byos/departing-member')
        const spy = spyOn(flow, 'deleteComposioConnectionsOfMember').mockResolvedValue(undefined)

        try {
          await revokeDepartedMember(team, owner, { actorUserId: other, via: 'team_leave' })
          expect(spy.mock.calls).toEqual([[team, owner]])
        } finally {
          spy.mockRestore()
        }
      })

      test('a provider that fails does not stop a member from leaving', async () => {
        const { deleteComposioConnectionsOfMember } = await import('./composio-connection-flow')
        const warn = spyOn(console, 'warn').mockImplementation(() => undefined)
        const h = harness()

        try {
          await connect(h)
          await expect(deleteComposioConnectionsOfMember(team, owner)).resolves.toBeUndefined()
        } finally {
          warn.mockRestore()
        }
      })

      test('the administrator pages through every request of the team, none is cut off', async () => {
        const h = harness()
        const rows = Array.from({ length: 230 }, (_, i) => ({
          teamId: team,
          userId: new ObjectId().toHexString(),
          toolkit: `svc${String(i)}`,
          requestedAt: new Date(i),
        }))

        await requestsOf().insertMany(rows)
        const admin = h.app(other, { role: 'ADMINISTRATOR' })
        const seen: string[] = []
        let cursor: string | null = null
        let pages = 0

        do {
          const response: Response = await admin.request(
            `/connections/setup-requests${cursor ? `?cursor=${cursor}` : ''}`,
          )
          const page = (await response.json()) as {
            requests: { toolkit: string }[]
            nextCursor: string | null
          }

          expect(response.status).toBe(200)
          seen.push(...page.requests.map((r) => r.toolkit))
          cursor = page.nextCursor
          pages += 1
        } while (cursor && pages < 10)
        expect(pages).toBe(3)
        expect(new Set(seen).size).toBe(230)
        expect((await admin.request('/connections/setup-requests?cursor=nope')).status).toBe(400)
      })

      test('a service that is connectable or unknown takes no request, and no free text is accepted', async () => {
        const h = harness()

        expect((await ask(h, 'notion')).status).toBe(409)
        expect((await ask(h, 'tavily')).status).toBe(409)
        expect(
          (
            await h
              .app()
              .request('/connections/setup-requests', post({ toolkit: 'zoho', note: 'please' }))
          ).status,
        ).toBe(400)
        expect(
          (await h.app().request('/connections/setup-requests', post({ toolkit: 'Not A Slug' })))
            .status,
        ).toBe(400)
        expect(await requestsOf().countDocuments({})).toBe(0)
      })

      test('a person has a ceiling that parallel asks cannot pass', async () => {
        const h = harness()
        const slugs = Array.from(
          { length: MAX_SETUP_REQUESTS_PER_MEMBER + 5 },
          (_, i) => `svc${String(i)}`,
        )
        const statuses = (await Promise.all(slugs.map((slug) => ask(h, slug)))).map((r) => r.status)

        expect(statuses.filter((s) => s === 200).length).toBeLessThanOrEqual(
          MAX_SETUP_REQUESTS_PER_MEMBER,
        )
        expect(statuses.every((s) => s === 200 || s === 409)).toBe(true)
        expect(await requestsOf().countDocuments({ userId: owner })).toBeLessThanOrEqual(
          MAX_SETUP_REQUESTS_PER_MEMBER,
        )
      })

      test('one by one, the last allowed ask passes and the next is refused, repeats stay free', async () => {
        const h = harness()

        for (let i = 0; i < MAX_SETUP_REQUESTS_PER_MEMBER; i++) {
          expect((await ask(h, `svc${String(i)}`)).status).toBe(200)
        }
        const over = await ask(h, 'one-more')

        expect(over.status).toBe(409)
        expect(await error(over)).toBe('composio_setup_request_limit')
        expect((await ask(h, 'svc0')).status).toBe(200)
        expect(await requestsOf().countDocuments({ userId: owner })).toBe(
          MAX_SETUP_REQUESTS_PER_MEMBER,
        )
        expect((await ask(h, 'one-more', other)).status).toBe(200)
      })

      test("only a team administrator reads the list, and only that team's requests", async () => {
        const h = harness()

        await ask(h, 'zoho')
        await ask(h, 'acmeone', other)
        await requestsOf().insertOne({
          teamId: otherTeam,
          userId: other,
          toolkit: 'elsewhere',
          requestedAt: new Date(),
        })
        const member = await h.app(owner, { role: 'EDITOR' }).request('/connections/setup-requests')

        expect(member.status).toBe(403)
        const viewer = await h.app(owner, { role: 'VIEWER' }).request('/connections/setup-requests')

        expect(viewer.status).toBe(403)
        const admin = await h
          .app(other, { role: 'ADMINISTRATOR' })
          .request('/connections/setup-requests')

        expect(admin.status).toBe(200)
        const body = (await admin.json()) as {
          requests: { toolkit: string; requestedBy: string }[]
        }

        expect(body.requests.map((r) => [r.toolkit, r.requestedBy])).toEqual([
          ['zoho', owner],
          ['acmeone', other],
        ])
        expect(JSON.stringify(body)).not.toContain(otherTeam)
      })

      test('removing everything of a person removes their requests', async () => {
        const h = harness()

        await ask(h, 'zoho')
        await ask(h, 'zoho', other)
        const store = createComposioConnectionStore({ request: h.request, genericKeys: true })

        await store.removeAll(owner)
        expect(await requestsOf().countDocuments({ userId: owner })).toBe(0)
        expect(await requestsOf().countDocuments({ userId: other })).toBe(1)
      })
    })
  },
)

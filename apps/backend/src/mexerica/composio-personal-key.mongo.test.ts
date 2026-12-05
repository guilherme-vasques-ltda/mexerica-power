import { afterAll, beforeAll, beforeEach, describe, expect, test } from 'bun:test'
import { Hono } from 'hono'
import { ObjectId } from 'mongodb'

import { config } from '@/config'
import { closeDb, connectDb } from '@/lib/db'
import { AppError, errorHandler } from '@/lib/errors'

import { createCatalogActions } from './composio-actions'
import { createComposioConnectionStore } from './composio-connection-flow'
import { createComposioConnectionRoutes } from './composio-connection-routes'
import { composioConnections, pendingConnections, sha256 } from './composio-connections'
import { mongoConnectionPolicyStore } from './connection-policy-store'

import type { PersonalKeyConfigs } from './composio-personal-key'
import type { TeamAuthVariables } from '@/middleware/auth'

const team = new ObjectId().toHexString()
const owner = new ObjectId().toHexString()
const other = new ObjectId().toHexString()
const originalUrl = config.agent.publicBackendUrl
const marker = 'fixture-not-a-real-secret'
const flags = {
  mexericaComposioCatalog: true,
  mexericaConnectionNames: false,
  composio: { apiKey: 'fixture' },
}

function harness(configs: PersonalKeyConfigs = {}) {
  const calls: { method: string; path: string; body: unknown }[] = []
  let scheme = 'API_KEY'
  let accountConfig = 'ac_posthog'
  let accountOwner = owner
  let accountAlias: unknown
  let returnError = false
  let nullAccount = false
  let onAccountRead: (() => Promise<unknown>) | undefined
  let linkStatus = 200
  let masking: unknown = true
  let deleted = false
  let accountsForReconciliation: unknown[] = []
  let nextPage: unknown[] | undefined
  let unexpectedLink: object | undefined
  const request = <T>(method: string, path: string, body?: unknown): Promise<T> => {
    calls.push({ method, path, body })
    if (method === 'GET' && path === '/org/project/config') {
      return masking instanceof Error
        ? Promise.reject(masking)
        : Promise.resolve({ mask_secret_keys_in_connected_account: masking } as T)
    }
    if (method === 'GET' && path.startsWith('/connected_accounts?')) {
      const cursor = new URLSearchParams(path.split('?')[1]).get('cursor')

      return Promise.resolve({
        items: cursor ? nextPage : accountsForReconciliation,
        next_cursor: !cursor && nextPage ? 'fixture-next' : null,
      } as T)
    }
    if (path.startsWith('/auth_configs/')) {
      const id = path.slice('/auth_configs/'.length)

      return Promise.resolve({
        id,
        auth_scheme: scheme,
        toolkit: { slug: id.slice(3) },
        status: 'ENABLED',
        is_composio_managed: false,
      } as T)
    }
    if (method === 'POST' && path === '/connected_accounts/link') {
      accountAlias = (body as { alias?: unknown }).alias
      if (linkStatus !== 200) {
        return Promise.reject(
          new AppError(502, 'composio_request_failed', marker, { upstreamStatus: linkStatus }),
        )
      }
      if (unexpectedLink) return Promise.resolve(unexpectedLink as T)

      return Promise.resolve({
        connected_account_id: 'ca_fixture',
        redirect_url: 'https://connect.composio.dev/link/fixture',
      } as T)
    }
    if (method === 'DELETE' && path === '/connected_accounts/ca_fixture') {
      deleted = true

      return Promise.resolve({} as T)
    }
    if (method !== 'GET' || path !== '/connected_accounts/ca_fixture') {
      throw new Error('Unexpected provider call')
    }
    if (returnError) {
      return Promise.reject(new AppError(400, 'composio_request_failed', marker))
    }
    if (nullAccount) return Promise.resolve(null as T)

    const account = {
      id: 'ca_fixture',
      alias: accountAlias,
      status: 'ACTIVE',
      user_id: `${team}:${accountOwner}`,
      toolkit: { slug: accountConfig.slice(3) },
      auth_config: { id: accountConfig },
      state: { val: { displayName: marker, api_key: 'sk-f...' } },
    } as T

    return onAccountRead ? onAccountRead().then(() => account) : Promise.resolve(account)
  }
  const store = createComposioConnectionStore({
    request,
    personalKeyConfigs: configs,
    authConfigId: (slug) => Promise.resolve(`ac_${slug}`),
    catalog: {
      findService: (slug) =>
        Promise.resolve({
          slug,
          name: slug,
          description: '',
          logoUrl: null,
          authState: slug === 'sentry' ? 'composio_managed' : 'personal_key',
        }),
    },
  })
  const routes = createComposioConnectionRoutes(
    { ...flags, mexericaComposioProjectConnectors: true },
    store,
  )
  const app = (user = owner, token: 'session' | 'none' = 'session') => {
    const server = new Hono<{ Variables: TeamAuthVariables }>()

    server.onError(errorHandler)
    server.use('*', async (c, next) => {
      c.set('teamId', team)
      c.set('userId', user)
      if (token === 'session') c.set('sessionId', 'fixture-session')
      await next()
    })
    server.route('/connections', routes.team)
    server.route('/public', routes.callback)

    return server
  }

  return {
    app,
    calls,
    request,
    sweep: store.sweep,
    setScheme: (value: string) => {
      scheme = value
    },
    setAccountConfig: (value: string) => {
      accountConfig = value
    },
    setAccountOwner: (value: string) => {
      accountOwner = value
    },
    failAccountRead: () => {
      returnError = true
    },
    restoreAccountRead: () => {
      returnError = false
    },
    setNullAccount: () => {
      nullAccount = true
    },
    onAccountRead: (callback: () => Promise<unknown>) => {
      onAccountRead = callback
    },
    failLink: (status: number) => {
      linkStatus = status
    },
    setUnexpectedLink: (value: object) => {
      unexpectedLink = value
    },
    setMasking: (value: unknown) => {
      masking = value
    },
    setAccountsForReconciliation: (rows: unknown[], subsequent?: unknown[]) => {
      accountsForReconciliation = rows
      nextPage = subsequent
    },
    wasDeleted: () => deleted,
  }
}

const post = (body: unknown): RequestInit => ({
  method: 'POST',
  headers: { 'Content-Type': 'application/json' },
  body: JSON.stringify(body),
})

async function begin(h: ReturnType<typeof harness>, toolkit = 'posthog') {
  const app = h.app()
  const response = await app.request('/connections/start-personal-key', post({ toolkit }))

  expect(response.status).toBe(200)
  expect(response.headers.get('Cache-Control')).toBe('no-store')
  const start = (await response.json()) as { state: string; authorizeUrl: string }

  expect(start.authorizeUrl).toBe('https://connect.composio.dev/link/fixture')
  const returned = await app.request(`/public/callback?state=${start.state}&status=success`)
  const code = /code=([A-Za-z0-9_-]+)/u.exec(await returned.text())?.[1]

  expect(code).toBeString()

  return { state: start.state, code }
}

describe.skipIf(!process.env.TEST_MONGODB_URI)('Composio hosted personal key', () => {
  beforeAll(async () => {
    await connectDb()
    config.agent.publicBackendUrl = 'https://api.example.test'
  })
  beforeEach(async () => {
    await composioConnections().deleteMany({ teamId: team })
    await pendingConnections().deleteMany({ teamId: team })
  })
  afterAll(async () => {
    Object.assign(config.agent, { publicBackendUrl: originalUrl })
    await composioConnections().deleteMany({ teamId: team })
    await pendingConnections().deleteMany({ teamId: team })
    await closeDb()
  })

  test('old clients cannot start the key flow and missing configuration never calls Composio', async () => {
    const h = harness()
    const body = post({ toolkit: 'posthog' })

    expect((await h.app().request('/connections/start', body)).status).toBe(409)
    expect((await h.app().request('/connections/start-personal-key', body)).status).toBe(409)
    expect(
      (await h.app(owner, 'none').request('/connections/start-personal-key', body)).status,
    ).toBe(403)
    expect(h.calls).toEqual([])
  })

  test('never accepts a key in the Mexerica request or links a mismatched auth scheme', async () => {
    const h = harness({ posthog: 'ac_posthog' })
    const path = '/connections/start-personal-key'

    expect((await h.app().request(path, post({ toolkit: 'posthog', apiKey: marker }))).status).toBe(
      400,
    )
    expect(h.calls).toEqual([])
    h.setScheme('OAUTH2')
    expect((await h.app().request(path, post({ toolkit: 'posthog' }))).status).toBe(409)
    expect(h.calls.map(({ method }) => method)).toEqual(['GET', 'GET'])
  })

  test.each(['posthog', 'brave_search'] as const)(
    'hands %s authentication to Composio and keeps execution closed even with an all grant',
    async (toolkit) => {
      const h = harness({ [toolkit]: `ac_${toolkit}` })

      h.setAccountConfig(`ac_${toolkit}`)
      const body = post(await begin(h, toolkit))

      expect((await h.app(other).request('/connections/complete', body)).status).toBe(404)
      const response = await h.app().request('/connections/complete', body)

      expect(response.status).toBe(200)
      expect(await response.text()).not.toContain(marker)
      expect(JSON.stringify(h.calls)).not.toContain(marker)
      const row = (await composioConnections().findOne({ teamId: team }))!

      expect(row).toMatchObject({ toolkit, identity: null, userId: owner })
      expect(JSON.stringify(row)).not.toContain(marker)
      expect(await pendingConnections().countDocuments({ teamId: team })).toBe(0)
      const connection = row._id.toHexString()
      const bot = {
        teamId: team,
        ownerUserId: owner,
        botId: 'fixture-bot',
        stillAllowed: async () => true,
      }

      await mongoConnectionPolicyStore.save(
        { teamId: team, botId: bot.botId, connection: `composio:${connection}` },
        { mode: 'all', effects: [] },
        0,
        owner,
      )
      const before = h.calls.length
      const actions = createCatalogActions({ request: h.request })

      expect(await actions.granted(bot)).toEqual([])
      await expect(
        actions.execute(bot, { connection, action: 'EXAMPLE_READ', arguments: {} }),
      ).rejects.toMatchObject({
        code: 'connection_policy_denied',
      })
      expect(h.calls).toHaveLength(before)
    },
  )

  test('redacts echoed errors and retires an attempt when its configuration is disabled', async () => {
    const configs: PersonalKeyConfigs = { posthog: 'ac_posthog' }
    const h = harness(configs)
    const body = post(await begin(h))

    h.failAccountRead()
    const failed = await h.app().request('/connections/complete', body)

    expect(failed.status).toBe(503)
    expect(await failed.text()).not.toContain(marker)
    h.restoreAccountRead()
    delete configs.posthog
    expect((await h.app().request('/connections/complete', body)).status).toBe(409)
    expect(h.wasDeleted()).toBe(true)
    expect(await pendingConnections().countDocuments({ teamId: team })).toBe(0)
    expect(await composioConnections().countDocuments({ teamId: team })).toBe(0)
  })

  test('refuses another account on completion and never deletes it', async () => {
    const h = harness({ posthog: 'ac_posthog' })
    const body = post(await begin(h))

    h.setAccountOwner(other)
    expect((await h.app().request('/connections/complete', body)).status).toBe(400)
    expect(await composioConnections().countDocuments({ teamId: team })).toBe(0)
    expect(await pendingConnections().countDocuments({ teamId: team })).toBe(1)
    expect(h.wasDeleted()).toBe(false)
  })

  test('does not revoke an adopted account even when an invalid link returns its ID', async () => {
    const h = harness({ posthog: 'ac_posthog' })

    expect((await h.app().request('/connections/complete', post(await begin(h)))).status).toBe(200)
    h.setUnexpectedLink({
      connected_account_id: 'ca_fixture',
      redirect_url: 'https://example.test/invalid',
    })
    const refused = await h
      .app()
      .request('/connections/start-personal-key', post({ toolkit: 'posthog' }))

    expect(refused.status).toBe(503)
    expect(h.wasDeleted()).toBe(false)
    expect(await composioConnections().countDocuments({ teamId: team })).toBe(1)
  })

  test('a null account or legacy reservation without alias is not proof of absence', async () => {
    const h = harness({ posthog: 'ac_posthog' })
    const { state } = await begin(h)

    h.setNullAccount()
    await pendingConnections().updateOne({ _id: state }, { $set: { expiresAt: new Date(0) } })
    await h.sweep()
    expect(await pendingConnections().findOne({ _id: state })).not.toBeNull()
    const before = h.calls.length

    await pendingConnections().updateOne(
      { _id: state },
      { $unset: { personalKeyAlias: '' }, $set: { nextAttemptAt: new Date(0) } },
    )
    await h.sweep()
    expect(await pendingConnections().findOne({ _id: state })).not.toBeNull()
    expect(h.calls).toHaveLength(before)
    expect(h.wasDeleted()).toBe(false)
  })

  test('a stale sweeper cannot clear a newer claim or revoke the account', async () => {
    const h = harness({ posthog: 'ac_posthog' })
    const { state } = await begin(h)
    const newerClaim = new Date(Date.now() + 300_001)

    h.onAccountRead(() =>
      pendingConnections().updateOne({ _id: state }, { $set: { revokingAt: newerClaim } }),
    )
    await pendingConnections().updateOne({ _id: state }, { $set: { expiresAt: new Date(0) } })
    await h.sweep()
    expect((await pendingConnections().findOne({ _id: state }))?.revokingAt).toEqual(newerClaim)
    expect(h.wasDeleted()).toBe(false)
  })

  test('the old callback and completion filters cannot claim a hosted key attempt', async () => {
    const h = harness({ posthog: 'ac_posthog' })
    const { state, code } = await begin(h)

    expect(
      await pendingConnections().findOne({ _id: state, codeHash: { $exists: false } }),
    ).toBeNull()
    expect(await pendingConnections().findOne({ _id: state, codeHash: sha256(code!) })).toBeNull()
    expect((await h.app().request('/connections/complete', post({ state, code }))).status).toBe(200)
  })

  test('frees definitive link refusals but keeps an ambiguous attempt for expiry', async () => {
    const h = harness({ posthog: 'ac_posthog' })
    const start = () =>
      h.app().request('/connections/start-personal-key', post({ toolkit: 'posthog' }))

    h.failLink(400)
    expect(await (await start()).text()).not.toContain(marker)
    expect(await pendingConnections().countDocuments({ teamId: team })).toBe(0)
    h.failLink(503)
    expect((await start()).status).toBe(503)
    expect(await pendingConnections().countDocuments({ teamId: team })).toBe(1)
  })

  test('does not open a link unless project masking is explicitly enabled', async () => {
    const h = harness({ posthog: 'ac_posthog' })

    h.setMasking(false)
    const response = await h
      .app()
      .request('/connections/start-personal-key', post({ toolkit: 'posthog' }))

    expect(response.status).toBe(409)
    expect(h.calls.map(({ path }) => path)).toEqual(['/org/project/config'])
    expect(await pendingConnections().countDocuments({ teamId: team })).toBe(0)
  })

  test('rereads masking before account details and never reads them when protection is unknown', async () => {
    const h = harness({ posthog: 'ac_posthog' })
    const body = post(await begin(h))

    for (const masking of [false, undefined, 'true', new Error(marker)]) {
      h.setMasking(masking)
      const before = h.calls.length
      const response = await h.app().request('/connections/complete', body)

      expect(response.status).toBe(masking instanceof Error ? 503 : 409)
      expect(await response.text()).not.toContain(marker)
      expect(h.calls.slice(before).map(({ path }) => path)).toEqual(['/org/project/config'])
      expect(await composioConnections().countDocuments({ teamId: team })).toBe(0)
    }
    h.setMasking(true)
    const before = h.calls.length

    expect((await h.app().request('/connections/complete', body)).status).toBe(200)
    expect(h.calls.slice(before).map(({ path }) => path)).toEqual([
      '/org/project/config',
      '/connected_accounts/ca_fixture',
    ])
  })

  test('retains an ambiguous attempt until its exact account can be safely revoked', async () => {
    const h = harness({ posthog: 'ac_posthog' })

    h.failLink(503)
    expect(
      (await h.app().request('/connections/start-personal-key', post({ toolkit: 'posthog' })))
        .status,
    ).toBe(503)
    const pending = (await pendingConnections().findOne({ teamId: team }))!
    const link = h.calls.find(({ path }) => path === '/connected_accounts/link')

    expect(link?.body).toMatchObject({ alias: pending.personalKeyAlias })
    const retriable = () =>
      pendingConnections().updateOne(
        { _id: pending._id },
        { $set: { expiresAt: new Date(0), nextAttemptAt: new Date(0) } },
      )
    const account = {
      id: 'ca_fixture',
      user_id: `${team}:${owner}`,
      toolkit: { slug: 'posthog' },
      auth_config: { id: 'ac_posthog' },
    }

    for (const row of [
      { ...account, alias: 'other-attempt' },
      { ...account, alias: pending.personalKeyAlias, user_id: `${team}:${other}` },
    ]) {
      h.setAccountsForReconciliation([row])
      await retriable()
      await h.sweep()
      expect(await pendingConnections().countDocuments({ teamId: team })).toBe(1)
      expect(h.wasDeleted()).toBe(false)
    }
    const exact = { ...account, alias: pending.personalKeyAlias }

    h.setAccountsForReconciliation([exact], [exact])
    await retriable()
    await h.sweep()
    expect(h.wasDeleted()).toBe(false)
    h.setAccountsForReconciliation([], [exact])
    await retriable()
    await h.sweep()
    expect(h.wasDeleted()).toBe(true)
    expect(await pendingConnections().countDocuments({ teamId: team })).toBe(0)
  })

  test('retains an ambiguous project OAuth start with a unique remote alias', async () => {
    const h = harness()
    const body = post({ toolkit: 'sentry' })

    h.failLink(503)
    expect((await h.app().request('/connections/start', body)).status).toBe(409)
    expect((await h.app().request('/connections/start-project', body)).status).toBe(503)
    const pending = await pendingConnections().findOne({ teamId: team })

    expect(pending).toMatchObject({ toolkit: 'sentry', projectCandidate: true })
    expect(pending?.personalKeyAlias).toMatch(/^mx-[a-f0-9]{32}$/u)
    expect(h.calls.find(({ path }) => path === '/connected_accounts/link')?.body).toMatchObject({
      alias: pending?.personalKeyAlias,
    })
  })

  test.each([{}, { connected_account_id: 'invalid-id' }])(
    'retains missing or invalid provider IDs without attempting DELETE',
    async (providerReply) => {
      const h = harness({ posthog: 'ac_posthog' })

      h.setUnexpectedLink(providerReply)
      const response = await h
        .app()
        .request('/connections/start-personal-key', post({ toolkit: 'posthog' }))
      const pending = await pendingConnections().findOne({ teamId: team })

      expect(response.status).toBe(503)
      expect(pending?.composioAccountId).toBe('')
      expect(pending?.personalKeyAlias).toBeString()
      expect(h.calls.some(({ method }) => method === 'DELETE')).toBe(false)
    },
  )
})

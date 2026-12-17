import { afterAll, beforeAll, beforeEach, describe, expect, spyOn, test } from 'bun:test'
import { Hono } from 'hono'
import { ObjectId } from 'mongodb'

import { config } from '@/config'
import { closeDb, connectDb, db } from '@/lib/db'
import { AppError, errorHandler, notFoundHandler } from '@/lib/errors'

import { createComposioConnectionStore } from './composio-connection-flow'
import {
  createComposioConnectionRoutes,
  startComposioPendingSweep,
} from './composio-connection-routes'
import * as connectionsModule from './composio-connections'
import { forgetCustomAuthConfig } from './composio-custom-toolkits'
import {
  MAX_CONNECTIONS_PER_MEMBER,
  MAX_PENDING_PER_MEMBER,
  composioConnections,
  migratePendingIndexes,
  pendingConnections,
} from './composio-connections'
import { revocations } from './composio-revocation-queue'
import { catalogConnectionKey } from './connection-policy'
import { mongoConnectionPolicyStore } from './connection-policy-store'

import type { TeamAuthVariables } from '@/middleware/auth'

const mongoEnabled = Boolean(process.env.TEST_MONGODB_URI)
const team = new ObjectId().toHexString()
const alice = new ObjectId().toHexString()
const bob = new ObjectId().toHexString()
const originalPublicBackendUrl = config.agent.publicBackendUrl

type Account = {
  status: string
  user_id: string
  toolkit: { slug: string }
  auth_config: { id: string }
  state?: { val?: { displayName?: string } }
}

let accounts = new Map<string, Account>()
let deleted: string[] = []
let failDeletes = false
let failGets = false
let nextAccount = 0
let linkHost = 'connect.composio.dev'
let identityForNext: string | undefined
let duringLink: (() => Promise<void>) | undefined
let duringGet: (() => Promise<void>) | undefined
let duringFind: (() => Promise<void>) | undefined
let duringDelete: (() => Promise<void>) | undefined
let customConfigId = 'ac_custom_pomar'
let disabledConfigId: string | undefined
const authStates: Record<string, 'composio_managed' | 'personal_key' | 'needs_setup'> = {
  notion: 'composio_managed',
  airtable: 'composio_managed',
  someapikey: 'personal_key',
  custom_pomar: 'composio_managed',
}

const request = <T>(method: string, path: string, body?: unknown): Promise<T> => {
  if (method === 'GET' && path.startsWith('/auth_configs?toolkit_slug=custom_')) {
    return Promise.resolve({
      items: [
        { id: customConfigId, auth_scheme: 'DCR_OAUTH', created_at: '2026-01-01' },
        { id: 'ac_custom_pomar_key', auth_scheme: 'API_KEY', created_at: '2025-01-01' },
      ],
    } as T)
  }
  if (method === 'POST' && path === '/connected_accounts/link') {
    const { user_id, auth_config_id } = body as { user_id: string; auth_config_id: string }

    if (auth_config_id === disabledConfigId) {
      return Promise.reject(
        new AppError(400, 'composio_request_failed', 'disabled', { upstreamStatus: 400 }),
      )
    }
    const id = `ca_test${String(++nextAccount)}`

    accounts.set(id, {
      status: 'INITIATED',
      user_id,
      toolkit: { slug: auth_config_id.replace(/^ac_/u, '') },
      auth_config: { id: auth_config_id },
      ...(identityForNext ? { state: { val: { displayName: identityForNext } } } : {}),
    })

    const reply = {
      redirect_url: `https://${linkHost}/link/${id}`,
      connected_account_id: id,
    } as T

    return duringLink ? duringLink().then(() => reply) : Promise.resolve(reply)
  }
  const match = /^\/connected_accounts\/(.+)$/u.exec(path)

  if (match?.[1]) {
    const id = decodeURIComponent(match[1])

    if (method === 'DELETE') {
      return (duringDelete ?? (() => Promise.resolve()))().then(() => {
        if (failDeletes) throw new AppError(502, 'composio_request_failed', 'down')
        deleted.push(id)
        accounts.delete(id)

        return {} as T
      })
    }
    const account = accounts.get(id)

    if (failGets) return Promise.reject(new AppError(502, 'composio_request_failed', 'down'))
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
  findService: (slug: string) => {
    const authState = authStates[slug]

    if (!authState)
      return Promise.reject(new AppError(404, 'composio_catalog_service_not_found', 'x'))

    return (duringFind ?? (() => Promise.resolve()))().then(() => ({
      slug,
      name: slug[0]!.toUpperCase() + slug.slice(1),
      description: '',
      logoUrl: null,
      authState,
    }))
  },
}

const flags = {
  mexericaComposioCatalog: true,
  mexericaConnectionNames: true,
  composio: { apiKey: 'test-key' },
}
const store = createComposioConnectionStore({
  request,
  catalog,
  authConfigId: (slug: string) => Promise.resolve(`ac_${slug}`),
})
const routes = createComposioConnectionRoutes(flags, store)

function appFor(userId: string, session = true) {
  const app = new Hono<{ Variables: TeamAuthVariables }>()

  app.onError(errorHandler)
  app.notFound(notFoundHandler)
  app.use('*', async (c, next) => {
    c.set('userId', userId)
    c.set('teamId', team)
    if (session) c.set('sessionId', 'session')
    await next()
  })
  app.route('/c', routes.team)
  app.route('/public', routes.callback)

  return app
}

const json = (body: unknown) => ({
  method: 'POST',
  headers: { 'Content-Type': 'application/json' },
  body: JSON.stringify(body),
})

async function connect(
  userId: string,
  toolkit: string,
  options: { identity?: string; reconnect?: string; activate?: boolean } = {},
) {
  const app = appFor(userId)

  identityForNext = options.identity
  const started = await app.request(
    '/c/start',
    json({ toolkit, ...(options.reconnect ? { reconnect: options.reconnect } : {}) }),
  )

  expect(started.status).toBe(200)
  const { state, authorizeUrl } = (await started.json()) as { state: string; authorizeUrl: string }
  const accountId = authorizeUrl.split('/').pop()!

  if (options.activate !== false) accounts.get(accountId)!.status = 'ACTIVE'
  // The return URL carries another account id; it is never read.
  const back = await app.request(
    `/public/callback?state=${state}&status=success&connected_account_id=ca_someone_else`,
  )
  const page = await back.text()
  const code = /code=([A-Za-z0-9_-]+)/u.exec(page)?.[1]

  expect(code).toBeString()

  return { app, state, code: code!, accountId }
}

const complete = (app: ReturnType<typeof appFor>, state: string, code: string, asNew?: boolean) =>
  app.request('/c/complete', json({ state, code, ...(asNew ? { asNew } : {}) }))

describe.skipIf(!mongoEnabled)('catalog connections (C2) with MongoDB', () => {
  beforeAll(async () => {
    await connectDb()
    config.agent.publicBackendUrl = 'https://api.example.test'
  })

  beforeEach(async () => {
    accounts = new Map()
    deleted = []
    failDeletes = false
    failGets = false
    linkHost = 'connect.composio.dev'
    identityForNext = undefined
    duringLink = undefined
    duringGet = undefined
    duringFind = undefined
    duringDelete = undefined
    customConfigId = 'ac_custom_pomar'
    disabledConfigId = undefined
    forgetCustomAuthConfig('custom_pomar')
    await db()
      .collection('mexerica_composio_members')
      .deleteMany({ _id: { $in: [alice, bob] } } as never)
    await composioConnections().deleteMany({ teamId: team })
    await db().collection('mexerica_composio_connection_pending').deleteMany({ teamId: team })
    await db()
      .collection('mexerica_connection_names')
      .deleteMany({ _id: { $regex: `^personal:(?:${alice}|${bob}):composio-` } } as never)
  })

  afterAll(async () => {
    Object.assign(config.agent, { publicBackendUrl: originalPublicBackendUrl })
    await db().collection('mexerica_connection_policies').deleteMany({ teamId: team })
    await composioConnections().deleteMany({ teamId: team })
    await db().collection('mexerica_composio_connection_pending').deleteMany({ teamId: team })
    await db()
      .collection('mexerica_connection_names')
      .deleteMany({ _id: { $regex: `^personal:(?:${alice}|${bob}):composio-` } } as never)
    await closeDb()
  })

  test('a finished connection is saved with the account from the start, named and numbered', async () => {
    const first = await connect(alice, 'notion')
    const saved = await complete(first.app, first.state, first.code)

    expect(saved.status).toBe(200)
    expect(await saved.json()).toMatchObject({
      toolkit: 'notion',
      serviceName: 'Notion',
      identity: null,
      status: 'active',
      displayName: 'Notion',
      number: null,
    })
    const row = await composioConnections().findOne({ teamId: team, userId: alice })

    expect(row?.composioAccountId).toBe(first.accountId)
    expect(row?.composioUserId).toBe(`${team}:${alice}`)

    const second = await connect(alice, 'notion')

    expect((await complete(second.app, second.state, second.code)).status).toBe(200)
    const list = (await (await first.app.request('/c')).json()) as {
      connections: { displayName: string; number: number }[]
    }

    expect(list.connections.map((c) => c.displayName)).toEqual(['Notion 1', 'Notion 2'])
  })

  test("a project's own toolkit connects through the provider's sign-in config for it", async () => {
    const first = await connect(alice, 'custom_pomar')
    const saved = await complete(first.app, first.state, first.code)

    expect(accounts.get(first.accountId)?.auth_config).toEqual({ id: 'ac_custom_pomar' })
    expect(saved.status).toBe(200)
    expect(await saved.json()).toMatchObject({ toolkit: 'custom_pomar', status: 'active' })
  })

  test("a disabled sign-in config of a project's own toolkit is read again on the next try", async () => {
    await connect(alice, 'custom_pomar')
    customConfigId = 'ac_custom_pomar_new'
    disabledConfigId = 'ac_custom_pomar'
    const app = appFor(alice)

    expect((await app.request('/c/start', json({ toolkit: 'custom_pomar' }))).status).not.toBe(200)
    const retried = await app.request('/c/start', json({ toolkit: 'custom_pomar' }))

    expect(retried.status).toBe(200)
    const { authorizeUrl } = (await retried.json()) as { authorizeUrl: string }

    expect(accounts.get(authorizeUrl.split('/').pop()!)?.auth_config).toEqual({
      id: 'ac_custom_pomar_new',
    })
  })

  test('two connections without identity are two records', async () => {
    for (let i = 0; i < 2; i++) {
      const flow = await connect(alice, 'airtable')

      expect((await complete(flow.app, flow.state, flow.code)).status).toBe(200)
    }
    expect(await composioConnections().countDocuments({ teamId: team, toolkit: 'airtable' })).toBe(
      2,
    )
  })

  test('the one-time code finishes once, only for its member, and a wrong code does nothing', async () => {
    const flow = await connect(alice, 'notion')

    expect((await complete(flow.app, flow.state, 'wrong-code')).status).toBe(404)
    expect((await complete(appFor(bob), flow.state, flow.code)).status).toBe(404)
    expect((await complete(flow.app, flow.state, flow.code)).status).toBe(200)
    expect((await complete(flow.app, flow.state, flow.code)).status).toBe(404)
    const again = await flow.app.request(`/public/callback?state=${flow.state}&status=success`)

    expect(await again.text()).not.toContain('code=')
  })

  test('an account that is not active, or not this member, service or config, is refused and deleted', async () => {
    const inactive = await connect(alice, 'notion', { activate: false })

    expect((await complete(inactive.app, inactive.state, inactive.code)).status).toBe(400)
    expect(deleted).toContain(inactive.accountId)

    for (const change of [
      { user_id: `${team}:${bob}` },
      { toolkit: { slug: 'airtable' } },
      { auth_config: { id: 'ac_other' } },
    ]) {
      const flow = await connect(alice, 'notion')

      Object.assign(accounts.get(flow.accountId)!, change)
      expect((await complete(flow.app, flow.state, flow.code)).status).toBe(400)
      expect(deleted).toContain(flow.accountId)
    }
    expect(await composioConnections().countDocuments({ teamId: team })).toBe(0)
  })

  test('reconnecting without identity makes a new record and leaves the old one as it was', async () => {
    const first = await connect(alice, 'notion')
    const saved = (await (await complete(first.app, first.state, first.code)).json()) as {
      id: string
    }
    const again = await connect(alice, 'notion', { reconnect: saved.id })
    const next = (await (await complete(again.app, again.state, again.code)).json()) as {
      id: string
    }

    expect(next.id).not.toBe(saved.id)
    const old = await composioConnections().findOne({ _id: new ObjectId(saved.id) })

    expect(old?.composioAccountId).toBe(first.accountId)
    expect(old?.status).toBe('active')
    expect(deleted).not.toContain(first.accountId)
  })

  test('reconnecting the same name makes a new record and never revokes the old one; another identity is refused unless added as new', async () => {
    const first = await connect(alice, 'notion', { identity: 'workspace-a' })
    const saved = (await (await complete(first.app, first.state, first.code)).json()) as {
      id: string
    }
    const same = await connect(alice, 'notion', { identity: 'workspace-a', reconnect: saved.id })
    const kept = (await (await complete(same.app, same.state, same.code)).json()) as { id: string }

    expect(kept.id).not.toBe(saved.id)
    const old = await composioConnections().findOne({ _id: new ObjectId(saved.id) })

    expect(old?.status).toBe('active')
    expect(old?.composioAccountId).toBe(first.accountId)
    expect(
      (await composioConnections().findOne({ _id: new ObjectId(kept.id) }))?.composioAccountId,
    ).toBe(same.accountId)
    expect(deleted).not.toContain(first.accountId)

    const other = await connect(alice, 'notion', { identity: 'workspace-b', reconnect: kept.id })
    const refused = await complete(other.app, other.state, other.code)

    expect(refused.status).toBe(409)
    expect(((await refused.json()) as { error: { code: string } }).error.code).toBe(
      'composio_identity_mismatch',
    )
    expect(
      (await composioConnections().findOne({ _id: new ObjectId(kept.id) }))?.composioAccountId,
    ).toBe(same.accountId)
    const added = (await (await complete(other.app, other.state, other.code, true)).json()) as {
      id: string
      identity: string
    }

    expect(added.id).not.toBe(kept.id)
    expect(added.identity).toBe('workspace-b')
  })

  test('reconnect only targets the member own connection of that service', async () => {
    const first = await connect(alice, 'notion')
    const saved = (await (await complete(first.app, first.state, first.code)).json()) as {
      id: string
    }

    expect(
      (await appFor(bob).request('/c/start', json({ toolkit: 'notion', reconnect: saved.id })))
        .status,
    ).toBe(404)
    expect(
      (await first.app.request('/c/start', json({ toolkit: 'airtable', reconnect: saved.id })))
        .status,
    ).toBe(404)
  })

  test('limits, services that need setup, foreign links, disabled flag and non-session callers are refused', async () => {
    const app = appFor(alice)

    for (let i = 0; i < MAX_PENDING_PER_MEMBER; i++) {
      expect((await app.request('/c/start', json({ toolkit: 'notion' }))).status).toBe(200)
    }
    expect((await app.request('/c/start', json({ toolkit: 'notion' }))).status).toBe(429)
    expect((await appFor(bob).request('/c/start', json({ toolkit: 'someapikey' }))).status).toBe(
      409,
    )
    linkHost = 'evil.example'
    expect((await appFor(bob).request('/c/start', json({ toolkit: 'notion' }))).status).toBe(503)
    expect((await appFor(bob, false).request('/c')).status).toBe(403)

    flags.mexericaComposioCatalog = false
    try {
      expect((await appFor(bob).request('/c')).status).toBe(404)
      const page = await appFor(bob).request('/public/callback?state=abc&status=success')

      expect(await page.text()).not.toContain('code=')
    } finally {
      flags.mexericaComposioCatalog = true
    }
  })

  test('deleting removes the record and the Composio account; another member cannot', async () => {
    const flow = await connect(alice, 'notion')
    const saved = (await (await complete(flow.app, flow.state, flow.code)).json()) as { id: string }

    expect((await appFor(bob).request(`/c/${saved.id}`, { method: 'DELETE' })).status).toBe(404)
    expect((await flow.app.request(`/c/${saved.id}`, { method: 'DELETE' })).status).toBe(204)
    expect(deleted).toContain(flow.accountId)
    expect(await composioConnections().countDocuments({ teamId: team })).toBe(0)
  })

  test('removing a connection closes every Bot choice that names it, and only those', async () => {
    const first = await connect(alice, 'notion')
    const removed = (await (await complete(first.app, first.state, first.code)).json()) as {
      id: string
    }
    const second = await connect(alice, 'notion')
    const kept = (await (await complete(second.app, second.state, second.code)).json()) as {
      id: string
    }
    const pair = (id: string) => ({
      teamId: team,
      botId: 'bot-1',
      connection: catalogConnectionKey(id),
    })

    for (const id of [removed.id, kept.id]) {
      await mongoConnectionPolicyStore.save(pair(id), { mode: 'all', effects: [] }, 0, alice)
    }
    expect((await first.app.request(`/c/${removed.id}`, { method: 'DELETE' })).status).toBe(204)
    expect(await mongoConnectionPolicyStore.read(pair(removed.id))).toEqual(
      expect.objectContaining({ mode: 'none', effects: [] }),
    )
    expect(await mongoConnectionPolicyStore.read(pair(kept.id))).toEqual(
      expect.objectContaining({ mode: 'all' }),
    )
    await store.removeAll(alice)
    expect(await mongoConnectionPolicyStore.read(pair(kept.id))).toEqual(
      expect.objectContaining({ mode: 'none' }),
    )
  })

  describe('a removal racing a change to the same connection', () => {
    const choice = (id: ObjectId) => ({
      teamId: team,
      botId: 'bot-race',
      connection: catalogConnectionKey(id),
    })

    /** Removes a connection whose row changes after the removal read it. */
    async function raced(change: (id: ObjectId) => Promise<void>) {
      const flow = await connect(alice, 'notion')
      const saved = (await (await complete(flow.app, flow.state, flow.code)).json()) as {
        id: string
      }
      const id = new ObjectId(saved.id)
      const read = connectionsModule.ownedComposioConnection
      const spy = spyOn(connectionsModule, 'ownedComposioConnection').mockImplementation(
        async (...args) => {
          const row = await read(...args)

          await change(id)

          return row
        },
      )

      try {
        const response = await flow.app.request(`/c/${saved.id}`, { method: 'DELETE' })

        return { response, id, accountId: flow.accountId }
      } finally {
        spy.mockRestore()
      }
    }

    async function expectKept(
      outcome: Awaited<ReturnType<typeof raced>>,
      row: Record<string, unknown>,
    ) {
      expect(outcome.response.status).toBe(409)
      expect(await outcome.response.text()).toContain('composio_connection_changed')
      expect(await composioConnections().findOne({ _id: outcome.id })).toMatchObject(row)
      expect((await mongoConnectionPolicyStore.read(choice(outcome.id)))?.mode).toBe('all')
      expect(deleted).toEqual([])
      expect(await revocations().countDocuments({ teamId: team })).toBe(0)
    }

    test('one shared with the team meanwhile stays shared, with its choices and account', async () => {
      const outcome = await raced(async (id) => {
        await composioConnections().updateOne(
          { _id: id },
          {
            $set: {
              space: 'team',
              authorizedBy: alice,
              memberAllowList: [alice],
              sharedAt: new Date(),
            },
            $unset: { userId: '' },
            $inc: { listRevision: 1 },
          },
        )
        await mongoConnectionPolicyStore.save(choice(id), { mode: 'all', effects: [] }, 0, alice)
      })

      await expectKept(outcome, { space: 'team', composioAccountId: outcome.accountId })
    })

    test('one shared and taken back meanwhile is another generation, and is kept', async () => {
      const outcome = await raced(async (id) => {
        await composioConnections().updateOne(
          { _id: id },
          { $set: { listRevision: 2, updatedAt: new Date() } },
        )
        await mongoConnectionPolicyStore.save(choice(id), { mode: 'all', effects: [] }, 0, alice)
      })

      await expectKept(outcome, {
        space: 'personal',
        userId: alice,
        listRevision: 2,
        composioAccountId: outcome.accountId,
      })
    })

    test('one reconnected in place by an administrator with another account keeps the new one', async () => {
      const outcome = await raced(async (id) => {
        await composioConnections().updateOne(
          { _id: id },
          {
            $set: {
              space: 'team',
              authorizedBy: bob,
              composioAccountId: 'ca_reconnected',
              memberAllowList: [],
            },
            $unset: { userId: '' },
            $inc: { listRevision: 1 },
          },
        )
        await mongoConnectionPolicyStore.save(choice(id), { mode: 'all', effects: [] }, 0, bob)
      })

      await expectKept(outcome, {
        space: 'team',
        authorizedBy: bob,
        composioAccountId: 'ca_reconnected',
      })
    })

    test('one unchanged goes, with its choices, and its account is revoked through the queue', async () => {
      const outcome = await raced(async (id) => {
        await mongoConnectionPolicyStore.save(choice(id), { mode: 'all', effects: [] }, 0, alice)
      })

      expect(outcome.response.status).toBe(204)
      expect(await composioConnections().countDocuments({ _id: outcome.id })).toBe(0)
      expect((await mongoConnectionPolicyStore.read(choice(outcome.id)))?.mode).toBe('none')
      expect(deleted).toEqual([outcome.accountId])
      expect(await revocations().countDocuments({ _id: outcome.accountId })).toBe(0)
    })
  })

  test('removing all of a member connections clears them here and at Composio', async () => {
    const flow = await connect(alice, 'notion')

    await complete(flow.app, flow.state, flow.code)
    await store.removeAll(alice)
    expect(deleted).toContain(flow.accountId)
    expect(await composioConnections().countDocuments({ userId: alice })).toBe(0)
  })
  test('an account authorized but never finished is revoked at Composio, on expiry and on account removal', async () => {
    const abandoned = await connect(alice, 'notion')

    await db()
      .collection('mexerica_composio_connection_pending')
      .updateOne({ _id: abandoned.state } as never, {
        $set: { expiresAt: new Date(Date.now() - 1_000) },
      })
    await connect(bob, 'airtable')
    expect(deleted).toContain(abandoned.accountId)

    const open = await connect(alice, 'airtable')

    await store.removeAll(alice)
    expect(deleted).toContain(open.accountId)
    expect(
      await db()
        .collection('mexerica_composio_connection_pending')
        .countDocuments({ userId: alice }),
    ).toBe(0)
  })

  test('a reconnection that adds a record counts against the limit', async () => {
    const first = await connect(alice, 'notion')
    const saved = (await (await complete(first.app, first.state, first.code)).json()) as {
      id: string
    }
    const now = new Date()

    await composioConnections().insertMany(
      Array.from({ length: MAX_CONNECTIONS_PER_MEMBER - 1 }, (_, i) => ({
        _id: new ObjectId(),
        teamId: team,
        userId: alice,
        space: 'personal' as const,
        toolkit: 'airtable',
        serviceName: 'Airtable',
        composioUserId: 'x',
        composioAccountId: `ca_fill_${String(i)}_${team}`,
        authConfigId: 'ac_airtable',
        identity: null,
        status: 'active' as const,
        createdAt: now,
        updatedAt: now,
      })),
    )
    const again = await connect(alice, 'notion', { reconnect: saved.id })
    const refused = await complete(again.app, again.state, again.code)

    expect(refused.status).toBe(409)
    expect(deleted).toContain(again.accountId)
  })
  test('when Composio cannot revoke, the reference is kept and the next sweep revokes it', async () => {
    const abandoned = await connect(alice, 'notion')
    const pending = db().collection('mexerica_composio_connection_pending')

    await pending.updateOne({ _id: abandoned.state } as never, {
      $set: { expiresAt: new Date(Date.now() - 1_000) },
    })
    failDeletes = true
    await connect(bob, 'airtable')
    const waiting = await pending.findOne<{ attempts: number; nextAttemptAt: Date }>({
      _id: abandoned.state,
    } as never)

    expect(waiting?.attempts).toBe(1)
    expect(waiting!.nextAttemptAt.getTime()).toBeGreaterThan(Date.now())

    failDeletes = false
    await connect(bob, 'airtable')
    expect(deleted).not.toContain(abandoned.accountId)
    await pending.updateOne({ _id: abandoned.state } as never, {
      $set: { nextAttemptAt: new Date(Date.now() - 1_000) },
    })
    await store.sweep()
    expect(deleted).toContain(abandoned.accountId)
    expect(await pending.countDocuments({ _id: abandoned.state } as never)).toBe(0)
  })

  test('parallel completions and starts never go past the limits', async () => {
    const now = new Date()

    await composioConnections().insertMany(
      Array.from({ length: MAX_CONNECTIONS_PER_MEMBER - 1 }, (_, i) => ({
        _id: new ObjectId(),
        teamId: team,
        userId: alice,
        space: 'personal' as const,
        toolkit: 'airtable',
        serviceName: 'Airtable',
        composioUserId: 'x',
        composioAccountId: `ca_par_${String(i)}_${team}`,
        authConfigId: 'ac_airtable',
        identity: null,
        status: 'active' as const,
        createdAt: now,
        updatedAt: now,
      })),
    )
    const one = await connect(alice, 'notion')
    const two = await connect(alice, 'notion')
    const statuses = (
      await Promise.all([
        complete(one.app, one.state, one.code),
        complete(two.app, two.state, two.code),
      ])
    ).map((each) => each.status)

    expect(statuses.toSorted((x, y) => x - y)).toEqual([200, 409])
    expect(await composioConnections().countDocuments({ userId: alice, teamId: team })).toBe(
      MAX_CONNECTIONS_PER_MEMBER,
    )
    const loser = statuses[0] === 409 ? one : two

    expect(deleted).toContain(loser.accountId)

    await db().collection('mexerica_composio_connection_pending').deleteMany({ teamId: team })
    const app = appFor(bob)
    const starts = await Promise.all(
      Array.from({ length: MAX_PENDING_PER_MEMBER + 3 }, () =>
        app.request('/c/start', json({ toolkit: 'notion' })),
      ),
    )

    const started = starts.filter((each) => each.status === 200).length

    expect(started).toBe(MAX_PENDING_PER_MEMBER)
    expect(
      await db()
        .collection('mexerica_composio_connection_pending')
        .countDocuments({ teamId: team, userId: bob }),
    ).toBe(started)
  })

  test('Composio down while finishing keeps the attempt to retry, and a failed revoke stays retryable', async () => {
    const flow = await connect(alice, 'notion')

    failGets = true
    expect((await complete(flow.app, flow.state, flow.code)).status).toBeGreaterThanOrEqual(500)
    failGets = false
    expect((await complete(flow.app, flow.state, flow.code)).status).toBe(200)

    const unfinished = await connect(alice, 'airtable', { activate: false })

    failDeletes = true
    expect((await complete(unfinished.app, unfinished.state, unfinished.code)).status).toBe(400)
    const kept = await db()
      .collection<{ expiresAt: Date; composioAccountId: string; processing?: boolean }>(
        'mexerica_composio_connection_pending',
      )
      .findOne({ _id: unfinished.state } as never)

    expect(kept?.composioAccountId).toBe(unfinished.accountId)
    expect(kept?.expiresAt.getTime()).toBeLessThanOrEqual(Date.now())
    expect(kept?.processing).toBeUndefined()
  })

  test('a completion cut off after its claim keeps the account referenced until the sweep revokes it', async () => {
    const flow = await connect(alice, 'notion')
    const pending = db().collection('mexerica_composio_connection_pending')

    // What a crash between the claim and the saved connection leaves behind.
    await pending.updateOne({ _id: flow.state } as never, { $set: { processing: true } })
    expect((await complete(flow.app, flow.state, flow.code)).status).toBe(404)
    await store.sweep()
    expect(deleted).not.toContain(flow.accountId)

    await pending.updateOne({ _id: flow.state } as never, {
      $set: { expiresAt: new Date(Date.now() - 6 * 60_000) },
    })
    await store.sweep()
    expect(deleted).toContain(flow.accountId)
    expect(await pending.countDocuments({ _id: flow.state } as never)).toBe(0)
    expect(await composioConnections().countDocuments({ userId: alice, teamId: team })).toBe(0)
  })

  test('an account handed over after the member was removed is revoked, and never becomes a link', async () => {
    duringLink = () => store.removeAll(alice)
    const started = await appFor(alice).request('/c/start', json({ toolkit: 'notion' }))

    expect(started.status).toBe(404)
    expect(deleted).toContain(`ca_test${String(nextAccount)}`)
    expect(
      await db()
        .collection('mexerica_composio_connection_pending')
        .countDocuments({ userId: alice }),
    ).toBe(0)
  })

  test('a removal while a completion is verifying wins: no connection is saved and the account is revoked', async () => {
    const flow = await connect(alice, 'notion')

    duringGet = async () => {
      duringGet = undefined
      await store.removeAll(alice)
    }
    const done = await complete(flow.app, flow.state, flow.code)

    expect(done.status).toBe(404)
    expect(await composioConnections().countDocuments({ userId: alice, teamId: team })).toBe(0)
    expect(deleted).toContain(flow.accountId)
    expect(
      await db()
        .collection('mexerica_composio_connection_pending')
        .countDocuments({ userId: alice }),
    ).toBe(0)
  })

  test('a removal that lands before the slot is taken leaves the start with nothing', async () => {
    duringFind = async () => {
      duringFind = undefined
      await store.removeAll(alice)
    }
    const before = nextAccount
    const started = await appFor(alice).request('/c/start', json({ toolkit: 'notion' }))

    expect(started.status).toBe(404)
    expect(nextAccount).toBe(before)
    expect(await pendingConnections().countDocuments({ userId: alice })).toBe(0)
  })

  test('an account handed over for a slot that is gone is written back, so a failed revoke is retried', async () => {
    duringLink = async () => {
      await pendingConnections().deleteMany({ userId: alice })
      failDeletes = true
    }
    const started = await appFor(alice).request('/c/start', json({ toolkit: 'notion' }))
    const accountId = `ca_test${String(nextAccount)}`

    expect(started.status).toBe(404)
    expect(
      await pendingConnections().findOne({ userId: alice, composioAccountId: accountId }),
    ).toMatchObject({ cancelled: true, attempts: 1 })
  })

  test('a sweep claims an attempt before revoking it, and a claimed attempt is never adopted', async () => {
    const flow = await connect(alice, 'notion')
    let claimedAtDelete: unknown

    duringDelete = async () => {
      duringDelete = undefined
      claimedAtDelete = (await pendingConnections().findOne({ _id: flow.state }))?.revokingAt
    }
    await pendingConnections().updateOne(
      { _id: flow.state },
      { $set: { expiresAt: new Date(Date.now() - 1_000) } },
    )
    await store.sweep()
    expect(claimedAtDelete).toBeInstanceOf(Date)

    const late = await connect(alice, 'notion')

    duringGet = async () => {
      duringGet = undefined
      await pendingConnections().updateOne(
        { _id: late.state },
        { $set: { revokingAt: new Date() } },
      )
    }
    expect((await complete(late.app, late.state, late.code)).status).toBe(404)
    expect(await composioConnections().countDocuments({ userId: alice, teamId: team })).toBe(0)
  })

  test('the old TTL index is replaced at startup, even with the catalog off', async () => {
    await pendingConnections()
      .dropIndex('expiresAt_1')
      .catch(() => undefined)
    await pendingConnections().createIndex({ expiresAt: 1 }, { expireAfterSeconds: 604_800 })
    const calls: string[] = []
    const stop = startComposioPendingSweep(
      {
        sweep: () => {
          calls.push('sweep')

          return Promise.resolve()
        },
        ready: () => migratePendingIndexes().then(() => calls.push('ready')),
        flags: { ...flags, mexericaComposioCatalog: false },
      },
      0,
    )

    for (let i = 0; i < 50 && !calls.length; i++) await Bun.sleep(20)
    stop()
    expect(calls).toEqual(['ready'])
    const index = (await pendingConnections().listIndexes().toArray()).find(
      (each) => each.name === 'expiresAt_1',
    )

    expect(index).toBeDefined()
    expect(index).not.toHaveProperty('expireAfterSeconds')
  })
})

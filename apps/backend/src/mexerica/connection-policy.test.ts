import { expect, mock, test } from 'bun:test'
import { Hono } from 'hono'

import { AppError, errorHandler, notFoundHandler } from '@/lib/errors'
import { hashToken } from '@/lib/oauth/tokens'
import { useDb } from '@/lib/test/doubles/db'
import { useIdentity } from '@/lib/test/doubles/identity'
import { noReservedBots, useReservedBoundary } from '@/lib/test/doubles/reserved-boundary'

import { connectionPolicyWrite, decideConnectionAction, policyFromWrite } from './connection-policy'
import { mcpBodyNeedsCheck } from './connection-policy-mcp'
import { createConnectionPolicyRoutes } from './connection-policy-routes'
import {
  authorizeConnectionDispatch,
  enforceConfiguredConnectionPolicy,
} from './connection-policy-store'

import type { ConnectionEffect, ConnectionPolicy } from './connection-policy'
import type { ManagedConnection } from './connection-policy-routes'
import type { ConnectionPair, ConnectionPolicyStore } from './connection-policy-store'
import type { db } from '@/lib/db'

useReservedBoundary(noReservedBots)

const owner = { id: '64b5f1c2e4b0a1d2c3e4f5aa' }
const teamId = '64b5f1c2e4b0a1d2c3e4f5bb'
const botId = 'bot-session-a'
const otherBot = 'bot-session-b'
const strangerBot = 'someone-elses-bot'
const dispatchConnection = 'personal:64b5f1c2e4b0a1d2c3e4f5c1'
const handoutConnection = 'personal:64b5f1c2e4b0a1d2c3e4f5c2'
const mcpConnection = 'mcp:64b5f1c2e4b0a1d2c3e4f5c3'
const cliToken = 'nup_policy-fixture'

useDb({
  db: () => ({
    collection: (name: string) => ({
      findOne: ({ secretHash }: { secretHash: string }) =>
        Promise.resolve(
          name === 'cli_tokens' && secretHash === hashToken(cliToken)
            ? {
                _id: { toHexString: () => 'cli-fixture-id' },
                userId: owner.id,
                kind: 'personal',
                name: 'Test terminal',
                createdAt: new Date(),
                lastUsedAt: new Date(),
              }
            : null,
        ),
    }),
  }),
})

useIdentity({
  authenticateToken: (token) => {
    if (token === 'policy-session') return Promise.resolve({ user: owner, sessionId: 'sign-in' })
    if (token === 'policy-run') return Promise.resolve({ user: owner, agentRun: true })

    return Promise.resolve(null)
  },
  getNuphosUserForCredential: () => Promise.resolve(owner),
})

function memoryStore(): ConnectionPolicyStore & { rows: Map<string, ConnectionPolicy> } {
  const rows = new Map<string, ConnectionPolicy>()
  const key = (pair: ConnectionPair) => `${pair.teamId}|${pair.botId}|${pair.connection}`

  return {
    rows,
    read: (pair) => Promise.resolve(rows.get(key(pair)) ?? null),
    save: (pair, policy, expectedRevision) => {
      const current = rows.get(key(pair))?.revision ?? 0

      if (current !== expectedRevision) return Promise.resolve(null)
      const next = { ...policy, revision: expectedRevision + 1 }

      rows.set(key(pair), next)

      return Promise.resolve(next)
    },
  }
}

const connections: ManagedConnection[] = [
  {
    connection: dispatchConnection,
    source: 'personal',
    service: 'google-drive',
    name: 'Drive 1',
    account: 'owner@example.com',
    reach: 'dispatch',
    classified: true,
  },
  {
    connection: handoutConnection,
    source: 'personal',
    service: 'google-calendar',
    name: 'Agenda 1',
    account: 'owner@example.com',
    reach: 'handout',
  },
  {
    connection: mcpConnection,
    source: 'mcp',
    service: 'mcp',
    name: 'tickets',
    account: null,
    reach: 'dispatch',
  },
]

const projectBot = 'a-projects-bot'

function setup() {
  const store = memoryStore()
  const prepared: string[] = []
  const app = new Hono()

  app.onError(errorHandler)
  app.notFound(notFoundHandler)
  app.route(
    '/connection-policies',
    createConnectionPolicyRoutes({
      store,
      role: (_userId, team) => Promise.resolve(team === teamId ? 'EDITOR' : null),
      ownBot: (_userId, team, bot) => Promise.resolve(team === teamId && bot !== strangerBot),
      projectBot: (_team, bot) => Promise.resolve(bot === projectBot),
      managedConnections: () => Promise.resolve(connections),
      prepareBot: (_userId, _team, bot) => {
        prepared.push(bot)

        return Promise.resolve()
      },
    }),
  )
  const call = (path: string, body?: object, token = 'policy-session') =>
    app.request(`/connection-policies${path}`, {
      method: body ? 'PUT' : 'GET',
      headers: { Authorization: `Bearer ${token}`, 'Content-Type': 'application/json' },
      body: body && JSON.stringify(body),
    })
  const put = (connection: string, body: object, bot = botId, token?: string) =>
    call(`/${teamId}/bots/${bot}/connections/${encodeURIComponent(connection)}`, body, token)

  return { store, call, put, prepared }
}

const read = (effects: ConnectionEffect[] | null, verified = true) => ({ effects, verified })
const policy = (
  mode: ConnectionPolicy['mode'],
  effects: ConnectionEffect[] = [],
): ConnectionPolicy => ({ mode, effects, revision: 3 })

test('denies every action when the pair has no policy or was closed', () => {
  expect(decideConnectionAction(null, read(['read']))).toEqual({
    allowed: false,
    reason: 'not_granted',
    revision: 0,
  })
  expect(decideConnectionAction(policy('none'), read(['read']))).toMatchObject({
    allowed: false,
    reason: 'not_granted',
  })
})

test('an empty selection blocks everything, even in a verified call', () => {
  expect(decideConnectionAction(policy('selected'), read(['read']))).toMatchObject({
    allowed: false,
    reason: 'empty_selection',
  })
})

test('selecting all four categories still refuses an unclassified action', () => {
  const all = policy('selected', ['read', 'create', 'edit', 'delete'])

  expect(decideConnectionAction(all, read(null))).toMatchObject({ reason: 'unclassified' })
  expect(decideConnectionAction(all, read([]))).toMatchObject({ reason: 'unclassified' })
  expect(decideConnectionAction(all, read(['delete']))).toMatchObject({ allowed: true })
})

test('every effect of an action must be selected', () => {
  const readOnly = policy('selected', ['read'])

  expect(decideConnectionAction(readOnly, read(['read']))).toEqual({ allowed: true, revision: 3 })
  expect(decideConnectionAction(readOnly, read(['edit']))).toMatchObject({
    reason: 'effect_not_allowed',
  })
  expect(
    decideConnectionAction(policy('selected', ['create']), read(['create', 'edit'])),
  ).toMatchObject({ reason: 'effect_not_allowed' })
})

test('only the explicit all-actions mode runs an unclassified action, and never an unverified one', () => {
  expect(decideConnectionAction(policy('all'), read(null))).toMatchObject({ allowed: true })
  expect(decideConnectionAction(policy('all'), read(null, false))).toMatchObject({
    reason: 'unverifiable',
  })
  expect(decideConnectionAction(policy('selected', ['read']), read(['read'], false))).toMatchObject(
    { reason: 'unverifiable' },
  )
})

test('the write never infers a mode or the all-actions choice', () => {
  for (const body of [
    { revision: 0 },
    { revision: 0, effects: ['read'] },
    { mode: 'all', revision: 0 },
    { mode: 'all', confirmAllActions: false, revision: 0 },
    { mode: 'selected', effects: ['send'], revision: 0 },
    { mode: 'selected', effects: ['read'] },
    { mode: 'selected', effects: ['read'], revision: 0, confirmAllActions: true },
  ]) {
    expect(connectionPolicyWrite.safeParse(body).success).toBe(false)
  }
  expect(
    policyFromWrite({ mode: 'selected', effects: ['edit', 'read', 'read'], revision: 0 }, [
      'read',
      'create',
      'edit',
      'delete',
    ]),
  ).toEqual({ mode: 'selected', effects: ['read', 'edit'] })
  expect(policyFromWrite({ mode: 'selected', effects: ['read'], revision: 0 }, [])).toEqual({
    unsupported: ['read'],
  })
  expect(policyFromWrite({ mode: 'selected', effects: [], revision: 0 }, [])).toEqual({
    mode: 'selected',
    effects: [],
  })
})

test('a bot run, a CLI token and no session cannot read or change permissions', async () => {
  const { put, call, store } = setup()

  for (const token of ['policy-run', cliToken]) {
    const write = await put(
      dispatchConnection,
      { mode: 'all', confirmAllActions: true, revision: 0 },
      botId,
      token,
    )

    expect(write.status).toBe(403)
    expect(await write.json()).toMatchObject({ error: { code: 'session_required' } })
    expect((await call(`/${teamId}/bots/${botId}/connections`, undefined, token)).status).toBe(403)
    const account = `/${teamId}/connections/composio:64b5f1c2e4b0a1d2c3e4f5c4/bots`

    for (const path of [`/${teamId}/bots-to-confirm`, account, `${account}-to-confirm`])
      expect((await call(path, undefined, token)).status).toBe(403)
    const confirmed = await call(
      account,
      { method: 'PUT', headers: { 'Content-Type': 'application/json' }, body: '{}' },
      token,
    )

    expect(confirmed.status).toBe(403)
  }
  expect((await call('/capabilities', undefined, 'unknown')).status).toBe(401)
  expect(store.rows.size).toBe(0)
})

test('lists the connections with unset policies and announces the capability', async () => {
  const { call } = setup()
  const capabilities = await call('/capabilities')

  expect(await capabilities.json()).toEqual({ connectionPolicies: 1 })
  const listed = await call(`/${teamId}/bots/${botId}/connections`)

  expect(listed.status).toBe(200)
  const body = (await listed.json()) as { version: number; connections: unknown[] }

  expect(body.version).toBe(1)
  expect(body.connections).toEqual([
    expect.objectContaining({
      connection: dispatchConnection,
      applicableEffects: ['read', 'create', 'edit', 'delete'],
      policy: { mode: 'unset', effects: [], revision: 0 },
    }),
    expect.objectContaining({ connection: handoutConnection, applicableEffects: [] }),
    expect.objectContaining({ connection: mcpConnection, source: 'mcp', applicableEffects: [] }),
  ])
})

test('saves per pair with an optimistic revision and rejects a stale one', async () => {
  const { put, call } = setup()
  const first = await put(dispatchConnection, { mode: 'selected', effects: ['read'], revision: 0 })

  expect(first.status).toBe(200)
  expect(await first.json()).toEqual({
    policy: { mode: 'selected', effects: ['read'], revision: 1 },
  })
  const stale = await put(dispatchConnection, { mode: 'all', confirmAllActions: true, revision: 0 })

  expect(stale.status).toBe(409)
  expect(await stale.json()).toMatchObject({ error: { code: 'connection_policy_changed' } })
  const closed = await put(dispatchConnection, { mode: 'none', revision: 1 })

  expect(await closed.json()).toEqual({ policy: { mode: 'none', effects: [], revision: 2 } })
  const other = await call(`/${teamId}/bots/${otherBot}/connections`)
  const otherBody = (await other.json()) as { connections: { policy: { mode: string } }[] }

  expect(otherBody.connections[0]?.policy.mode).toBe('unset')
})

test("refuses another member's bot, an unknown connection and unsupported categories", async () => {
  const { put } = setup()

  expect((await put(dispatchConnection, { mode: 'none', revision: 0 }, strangerBot)).status).toBe(
    404,
  )
  expect(
    (await put('personal:64b5f1c2e4b0a1d2c3e4f5ff', { mode: 'none', revision: 0 })).status,
  ).toBe(404)
  expect((await put('Drive 1', { mode: 'none', revision: 0 })).status).toBe(404)
  const unclassified = await put(mcpConnection, {
    mode: 'selected',
    effects: ['read'],
    revision: 0,
  })

  expect(unclassified.status).toBe(400)
  const handout = await put(handoutConnection, { mode: 'selected', effects: ['read'], revision: 0 })

  expect(handout.status).toBe(400)
  expect(await handout.json()).toMatchObject({
    error: { code: 'connection_policy_effect_unsupported' },
  })
})

const pair = { teamId, botId, connection: dispatchConnection }

test('the dispatch gate denies by default and rereads the policy before every call', async () => {
  const store = memoryStore()
  const dispatch = mock(() => Promise.resolve('sent'))
  const attempt = () => authorizeConnectionDispatch(pair, read(['read']), dispatch, store)

  await expect(attempt()).rejects.toMatchObject({
    status: 403,
    code: 'connection_policy_denied',
    details: { reason: 'not_granted' },
  })
  await store.save(pair, { mode: 'selected', effects: ['read'] }, 0, owner.id)
  expect(await attempt()).toBe('sent')
  await store.save(pair, { mode: 'none', effects: [] }, 1, owner.id)
  const revoked = await attempt().catch((error: unknown) => error)

  expect(revoked).toBeInstanceOf(AppError)
  expect(dispatch).toHaveBeenCalledTimes(1)
})

test('a policy that cannot be read refuses the call', async () => {
  const dispatch = mock(() => Promise.resolve('sent'))
  const broken: ConnectionPolicyStore = {
    read: () => Promise.reject(new Error('database down')),
    save: () => Promise.resolve(null),
  }

  await expect(
    authorizeConnectionDispatch(pair, read(['read']), dispatch, broken),
  ).rejects.toThrow()
  expect(dispatch).not.toHaveBeenCalled()
})

test('existing paths keep their rules until the owner chooses, then follow the choice', async () => {
  const store = memoryStore()
  const unclassified = read(null)

  await expect(enforceConfiguredConnectionPolicy(pair, unclassified, store)).resolves.toBe(false)
  await store.save(
    pair,
    { mode: 'selected', effects: ['read', 'create', 'edit', 'delete'] },
    0,
    owner.id,
  )
  await expect(enforceConfiguredConnectionPolicy(pair, unclassified, store)).rejects.toMatchObject({
    details: { reason: 'unclassified' },
  })
  await store.save(pair, { mode: 'all', effects: [] }, 1, owner.id)
  await expect(enforceConfiguredConnectionPolicy(pair, unclassified, store)).resolves.toBe(true)
  await store.save(pair, { mode: 'none', effects: [] }, 2, owner.id)
  await expect(enforceConfiguredConnectionPolicy(pair, unclassified, store)).rejects.toMatchObject({
    details: { reason: 'not_granted' },
  })
})

test('reads tool calls out of MCP bodies, batches included, and distrusts unreadable ones', () => {
  const body = (value: unknown) => new TextEncoder().encode(JSON.stringify(value))
  const text = (value: string) => new TextEncoder().encode(value)

  expect(mcpBodyNeedsCheck(body({ jsonrpc: '2.0', id: 1, method: 'tools/list' }))).toBe(false)
  expect(mcpBodyNeedsCheck(body({ jsonrpc: '2.0', id: 1, method: 'tools/call' }))).toBe(true)
  expect(mcpBodyNeedsCheck(body([{ method: 'tools/list' }, { method: 'tools/call', id: 2 }]))).toBe(
    true,
  )
  for (const method of ['resources/read', 'prompts/get', 'completion/complete', 'other/new']) {
    expect(mcpBodyNeedsCheck(body({ jsonrpc: '2.0', id: 1, method }))).toBe(true)
  }
  expect(mcpBodyNeedsCheck(body({ jsonrpc: '2.0', id: 1 }))).toBe(true)
  for (const message of [
    { id: 1, result: {} },
    { jsonrpc: '2.0', result: {} },
    { jsonrpc: '2.0', id: 1, result: {}, error: {} },
    { jsonrpc: '2.0', id: 1, method: 5, result: {} },
    { jsonrpc: '2.0', id: 1, method: 'notifications/initialized' },
    { jsonrpc: '2.0', method: 'notifications/anything' },
    { method: 'notifications/initialized' },
    { jsonrpc: '2.0', id: 1, error: { message: 'x' } },
    { jsonrpc: '2.0', id: 1, result: 'text' },
    { jsonrpc: '2.0', id: 1, method: 'tools/list', params: [] },
  ]) {
    expect(mcpBodyNeedsCheck(body([{ jsonrpc: '2.0', id: 0, method: 'ping' }, message]))).toBe(true)
  }
  expect(
    mcpBodyNeedsCheck(
      body([
        { jsonrpc: '2.0', id: 1, method: 'initialize' },
        { jsonrpc: '2.0', method: 'notifications/initialized' },
        { jsonrpc: '2.0', id: 2, method: 'resources/list' },
        { jsonrpc: '2.0', id: 'srv', result: {} },
      ]),
    ),
  ).toBe(false)
  expect(mcpBodyNeedsCheck(text('{not json'))).toBeNull()
  expect(mcpBodyNeedsCheck(body([1]))).toBeNull()
  expect(mcpBodyNeedsCheck(text('\uFEFF{"method":"tools/list"}'))).toBeNull()
})

test('a key named twice anywhere makes the body unreadable', () => {
  const text = (value: string) => new TextEncoder().encode(value)

  expect(mcpBodyNeedsCheck(text('{"method":"tools/call","id":1,"method":"tools/list"}'))).toBeNull()
  expect(mcpBodyNeedsCheck(text('{"method":"tools/list","me\\u0074hod":"tools/call"}'))).toBeNull()
  expect(
    mcpBodyNeedsCheck(text('[{"method":"tools/list","params":{"a":1,"b":{"a":2},"a":3}}]')),
  ).toBeNull()
  expect(
    mcpBodyNeedsCheck(
      text(
        '[{"jsonrpc":"2.0","id":1,"method":"tools/list","params":{"a":[{"a":1},{"a":2}],"s":"\\"a\\":"}},{"jsonrpc":"2.0","id":9007199254740993,"result":{}}]',
      ),
    ),
  ).toBe(false)
})

test('older choices are brought over before a bot permission is read or saved, only for own bots', async () => {
  const { call, put, prepared } = setup()

  await call(`/${teamId}/bots/${botId}/connections`)
  await put(handoutConnection, { mode: 'none', revision: 0 })
  await call(`/${teamId}/bots/${strangerBot}/connections`)
  expect(prepared).toEqual([botId, botId])
})

test('a Google Calendar account listed for a Bot is saved through the route by the same key', async () => {
  const store = memoryStore()
  const calendar = (id: string, email: string): ManagedConnection => ({
    connection: `google-calendar:${id}`,
    source: 'personal',
    service: 'google-calendar',
    name: email,
    account: email,
    reach: 'dispatch',
    classified: true,
  })
  const mine = [
    calendar('64b5f1c2e4b0a1d2c3e4f5d1', 'ana@example.com'),
    calendar('64b5f1c2e4b0a1d2c3e4f5d2', 'ana@work.example'),
  ]
  const app = new Hono()

  app.onError(errorHandler)
  app.notFound(notFoundHandler)
  app.route(
    '/connection-policies',
    createConnectionPolicyRoutes({
      store,
      role: () => Promise.resolve('MEMBER'),
      ownBot: () => Promise.resolve(true),
      managedConnections: () => Promise.resolve(mine),
    }),
  )
  const call = (path: string, body?: object) =>
    app.request(`/connection-policies/${teamId}/bots/${botId}/connections${path}`, {
      method: body ? 'PUT' : 'GET',
      headers: { Authorization: 'Bearer policy-session', 'Content-Type': 'application/json' },
      body: body && JSON.stringify(body),
    })
  const list = async () =>
    ((await (await call('')).json()) as { connections: { connection: string; policy: object }[] })
      .connections
  const [first, second] = await list()

  expect(first?.policy).toEqual({ mode: 'unset', effects: [], revision: 0 })
  const closed = await call(`/${encodeURIComponent(first?.connection ?? '')}`, {
    mode: 'none',
    revision: 0,
  })

  expect(closed.status).toBe(200)
  const after = await list()

  expect(after[0]?.policy).toMatchObject({ mode: 'none', revision: 1 })
  expect(after[1]).toEqual(second)
  const custom = await call(`/${encodeURIComponent(second?.connection ?? '')}`, {
    mode: 'selected',
    effects: ['read', 'create'],
    revision: 0,
  })

  expect(custom.status).toBe(200)
  expect(
    (await call('/google-calendar%3A64b5f1c2e4b0a1d2c3e4f5ff', { mode: 'none', revision: 0 }))
      .status,
  ).toBe(404)
  expect((await call('/google-calendar%3Anot-an-id', { mode: 'none', revision: 0 })).status).toBe(
    404,
  )
})

test('a project’s Bot is offered and given only what the team shares, never the person’s accounts', async () => {
  const { call, put, store } = setup()
  const listed = (await (await call(`/${teamId}/bots/${projectBot}/connections`)).json()) as {
    connections: { connection: string }[]
  }
  const all = { mode: 'all', confirmAllActions: true, revision: 0 }

  expect(listed.connections.map(({ connection }) => connection)).toEqual([mcpConnection])
  for (const own of [dispatchConnection, handoutConnection])
    expect((await put(own, all, projectBot)).status).toBe(404)
  expect(store.rows.size).toBe(0)
  expect((await put(mcpConnection, all, projectBot)).status).toBe(200)
  expect((await put(dispatchConnection, { mode: 'none', revision: 0 }, projectBot)).status).toBe(
    200,
  )
  expect((await put(dispatchConnection, all)).status).toBe(200)
})

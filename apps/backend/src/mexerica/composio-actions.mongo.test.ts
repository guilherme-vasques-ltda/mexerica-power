// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
import { afterAll, beforeAll, beforeEach, describe, expect, spyOn, test } from 'bun:test'
import { Hono } from 'hono'
import { ObjectId } from 'mongodb'

import { config } from '@/config'
import { agentConversations } from '@/lib/agent/db'
import { closeDb, connectDb, db } from '@/lib/db'
import { AppError, errorHandler, notFoundHandler } from '@/lib/errors'
import { teams } from '@/lib/identity/shared'
import { personalCredentials } from '@/models/personal-credentials'

import { livePackItems } from './bot-packs/items'
import * as webLock from './chrome-extension/web-lock'
import { createComposioActionRoutes } from './composio-action-routes'
import {
  RATE_LIMIT_PER_MINUTE,
  catalogConnectionKey,
  createCatalogActions,
} from './composio-actions'
import { actionTags } from './composio-catalog'
import { composioConnections } from './composio-connections'
import * as marks from './composio-departure-marks'
import { forgetCanonicalIds } from './composio-id-case'
import { bindComposioProject } from './composio-project-tools'
import { managedConnections } from './connection-policy-routes'
import { mongoConnectionPolicyStore } from './connection-policy-store'

import type { CatalogBot } from './composio-actions'
import type { ComposioConnection } from './composio-connections'
import type { ConnectionPolicyMode, ConnectionEffect } from './connection-policy'

const mongoEnabled = Boolean(process.env.TEST_MONGODB_URI)
const team = new ObjectId().toHexString()
const otherTeam = new ObjectId().toHexString()
const alice = new ObjectId().toHexString()
const bob = new ObjectId().toHexString()
const bot: CatalogBot = {
  teamId: team,
  ownerUserId: alice,
  botId: 'bot-alice',
  claims: {
    sub: alice,
    own: alice,
    sid: 'bot-alice',
    tid: team,
    hum: true,
    prv: 'owner_direct',
    req: 'direct-nonce-1',
  },
  stillAllowed: () => Promise.resolve(true),
}

type Account = {
  status: string
  user_id: string
  toolkit: { slug: string }
  auth_config: { id: string }
  state?: { val: { region: string } }
}
type Tool = {
  slug: string
  toolkit: { slug: string }
  tags?: string[]
  no_auth?: boolean
  version?: string
}

let accounts = new Map<string, Account>()
let tools = new Map<string, Tool>()
let executed: { slug: string; body: Record<string, unknown> }[] = []
let result: unknown = { successful: true, data: { ok: true }, error: null }
let startedBeforeDispatch = 0
let toolLookups = 0

const request = <T>(method: string, path: string, body?: unknown): Promise<T> => {
  if (method === 'GET' && path === '/org/project/config') {
    return Promise.resolve({ mask_secret_keys_in_connected_account: true } as T)
  }
  const account = /^\/connected_accounts\/(.+)$/u.exec(path)?.[1]

  if (method === 'GET' && account) {
    const found = accounts.get(decodeURIComponent(account))

    return found
      ? Promise.resolve(found as unknown as T)
      : Promise.reject(new AppError(400, 'composio_request_failed', 'missing'))
  }
  const toolSlug = /^\/tools\/([^/]+)$/u.exec(path)?.[1]

  if (method === 'GET' && toolSlug) {
    toolLookups++
    const found = tools.get(decodeURIComponent(toolSlug))

    return found
      ? Promise.resolve(found as unknown as T)
      : Promise.reject(new AppError(404, 'composio_request_failed', 'missing'))
  }
  const run = /^\/tools\/execute\/(.+)$/u.exec(path)?.[1]

  if (method === 'POST' && run) {
    executed.push({ slug: decodeURIComponent(run), body: body as Record<string, unknown> })

    return (async () => {
      startedBeforeDispatch = await db()
        .collection('mexerica_composio_action_log')
        .countDocuments({ teamId: team, outcome: 'started' })
      if (result instanceof Error) throw result

      return result as T
    })()
  }

  return Promise.reject(new Error(`unexpected ${method} ${path}`))
}

const store = mongoConnectionPolicyStore
let clock = Date.now()
const actions = createCatalogActions({ request, store, now: () => clock })
const gmailActions = createCatalogActions({ request, store, now: () => clock, migrated: ['gmail'] })
const catalog = {
  listActions: (slug: string) =>
    Promise.resolve({
      items: Array.from({ length: 12 }, (_, i) => ({
        slug: `${slug.toUpperCase()}_ACTION_${String(i)}`,
        name: `Action ${String(i)}`,
        description: 'Does something',
        inputSchema: {},
        [actionTags]: [i < 2 ? 'updateHint' : 'readOnlyHint'],
      })),
      nextCursor: null,
    }),
}
const flags = {
  mexericaComposioCatalog: true,
  mexericaConnectionNames: false,
  composio: { apiKey: 'test-key' },
}
let resolved: CatalogBot = bot

function appFor(teamId = team, catalogActions = actions) {
  const app = new Hono()
  const routes = createComposioActionRoutes(flags, {
    resolveBot: () => Promise.resolve(resolved),
    actions: catalogActions,
    catalog,
  })

  app.onError(errorHandler)
  app.notFound(notFoundHandler)
  app.use('*', async (c, next) => {
    c.set('conversationAgent' as never, {} as never)
    await next()
  })
  app.route(`/teams/:teamId/a`, routes)

  return {
    request: (path: string, init?: RequestInit) => app.request(`/teams/${teamId}/a${path}`, init),
  }
}

const post = (body: unknown): RequestInit => ({
  method: 'POST',
  headers: { 'Content-Type': 'application/json' },
  body: JSON.stringify(body),
})

async function connection(
  userId: string,
  toolkit: string,
  extra: Partial<ComposioConnection> = {},
): Promise<ComposioConnection> {
  const id = new ObjectId()
  const accountId = `ca_${id.toHexString()}`
  const row: ComposioConnection = {
    _id: id,
    teamId: team,
    userId,
    space: 'personal',
    toolkit,
    serviceName: toolkit[0]!.toUpperCase() + toolkit.slice(1),
    composioUserId: `${team}:${userId}`,
    composioAccountId: accountId,
    authConfigId: `ac_${toolkit}`,
    identity: null,
    status: 'active',
    createdAt: new Date(Date.now() + accounts.size),
    updatedAt: new Date(),
    ...extra,
  }

  accounts.set(accountId, {
    status: 'ACTIVE',
    user_id: row.composioUserId,
    toolkit: { slug: toolkit },
    auth_config: { id: row.authConfigId },
  })
  await composioConnections().insertOne(row)

  return row
}

async function grant(
  row: ComposioConnection,
  mode: ConnectionPolicyMode,
  effects: ConnectionEffect[] = [],
  botId = bot.botId,
) {
  const pair = { teamId: team, botId, connection: catalogConnectionKey(row._id) }
  const current = await store.read(pair)

  await store.save(pair, { mode, effects }, current?.revision ?? 0, alice)
}

const code = async (response: Response) =>
  ((await response.json()) as { error: { code: string; details?: unknown } }).error

/** The team's own record: each of a member's joins is an entry, one that ended has deletedAt. */
async function seedMembers(entries: { userId: string; ended?: boolean }[]) {
  await teams().deleteOne({ _id: new ObjectId(team) })
  await teams().insertOne({
    _id: new ObjectId(team),
    name: 'Team',
    avatarUrl: '',
    ownerID: new ObjectId(),
    contactEmails: [],
    members: entries.map((entry) => ({
      userId: new ObjectId(entry.userId),
      role: 'MEMBER' as const,
      joinedAt: new Date(0),
      ...(entry.ended ? { deletedAt: new Date() } : {}),
    })),
    createdAt: new Date(),
    updatedAt: new Date(),
  } as never)
}

describe.skipIf(!mongoEnabled)('catalog actions (C3) with MongoDB', () => {
  beforeAll(async () => {
    await connectDb()
  })

  beforeEach(async () => {
    accounts = new Map()
    tools = new Map([
      [
        'NOTION_SEARCH',
        { slug: 'NOTION_SEARCH', toolkit: { slug: 'notion' }, tags: ['readOnlyHint'] },
      ],
      [
        'NOTION_ARCHIVE_PAGE',
        { slug: 'NOTION_ARCHIVE_PAGE', toolkit: { slug: 'notion' }, tags: ['destructiveHint'] },
      ],
      ['NOTION_NEW_THING', { slug: 'NOTION_NEW_THING', toolkit: { slug: 'notion' } }],
      [
        'AIRTABLE_LIST',
        { slug: 'AIRTABLE_LIST', toolkit: { slug: 'airtable' }, tags: ['readOnlyHint'] },
      ],
    ])
    executed = []
    result = { successful: true, data: { ok: true }, error: null }
    resolved = bot
    clock += 120_000
    await seedMembers([{ userId: alice }, { userId: bob }])
    await composioConnections().deleteMany({ teamId: team })
    await db().collection('mexerica_connection_policies').deleteMany({ teamId: team })
    await db().collection('mexerica_composio_action_log').deleteMany({ teamId: team })
    await db()
      .collection('mexerica_composio_action_rate')
      .deleteMany({ _id: { $regex: `^${team}:` } } as never)
    await agentConversations().updateOne(
      { sessionId: 'bot-alice' },
      {
        $set: {
          sessionId: 'bot-alice',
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
  })

  afterAll(async () => {
    await teams().deleteOne({ _id: new ObjectId(team) })
    await composioConnections().deleteMany({ teamId: team })
    await db().collection('mexerica_connection_policies').deleteMany({ teamId: team })
    await db().collection('mexerica_composio_action_log').deleteMany({ teamId: team })
    await agentConversations().deleteMany({ sessionId: 'bot-alice', teamId: team })
    await closeDb()
  })

  test('runs through the named connection, says which one, and records the action without its data', async () => {
    const row = await connection(alice, 'notion')

    await grant(row, 'selected', ['read'])
    const response = await appFor().request(
      '/execute',
      post({ connection: row._id.toHexString(), action: 'NOTION_SEARCH', arguments: { q: 'x' } }),
    )

    expect(response.status).toBe(200)
    expect(await response.json()).toMatchObject({
      connection: { id: row._id.toHexString(), name: 'Notion', service: 'Notion' },
      action: 'NOTION_SEARCH',
      effects: ['read'],
      successful: true,
      data: { ok: true },
    })
    expect(executed).toEqual([
      {
        slug: 'NOTION_SEARCH',
        body: {
          connected_account_id: row.composioAccountId,
          user_id: row.composioUserId,
          arguments: { q: 'x' },
        },
      },
    ])
    const logged = await db()
      .collection('mexerica_composio_action_log')
      .find({ teamId: team })
      .toArray()

    expect(startedBeforeDispatch).toBe(1)
    expect(logged).toHaveLength(1)
    expect(logged[0]).toMatchObject({
      botId: bot.botId,
      action: 'NOTION_SEARCH',
      outcome: 'succeeded',
    })
    expect(JSON.stringify(logged[0])).not.toContain('"q"')
  })

  test('what a Google service answers leaves its mark on the conversation', async () => {
    const mark = spyOn(webLock, 'markGoogleRead').mockResolvedValue()
    const mail = await connection(alice, 'gmail')

    tools.set('GMAIL_FETCH_EMAILS', {
      slug: 'GMAIL_FETCH_EMAILS',
      toolkit: { slug: 'gmail' },
      tags: ['readOnlyHint'],
    })
    await grant(mail, 'selected', ['read'])
    try {
      const response = await appFor(team, gmailActions).request(
        '/execute',
        post({ connection: mail._id.toHexString(), action: 'GMAIL_FETCH_EMAILS' }),
      )

      expect(response.status).toBe(200)
      expect(mark.mock.calls).toEqual([['bot-alice', 'gmail']])
    } finally {
      mark.mockRestore()
      tools.delete('GMAIL_FETCH_EMAILS')
    }
  })

  test('projects Gmail after one dispatch and keeps message contents out of the audit', async () => {
    const row = await connection(alice, 'gmail')
    const action = 'GMAIL_FETCH_EMAILS'
    const args = { query: 'subject:(2FA OR fatura)' }

    tools.set(action, { slug: action, toolkit: { slug: 'gmail' }, tags: ['readOnlyHint'] })
    await grant(row, 'all')
    result = {
      successful: true,
      data: { messages: [{ subject: '2FA', snippet: '381462', id: 'a1' }] },
    }
    const response = await appFor(team, gmailActions).request(
      '/execute',
      post({ connection: row._id.toHexString(), action, arguments: args }),
    )
    const content = await response.text()
    const log = await db()
      .collection('mexerica_composio_action_log')
      .find({ teamId: team })
      .toArray()

    expect(response.status).toBe(200)
    expect(content).not.toContain('381462')
    expect(JSON.parse(content)).toMatchObject({
      successful: true,
      data: { messages: [{ subject: '2FA', snippet: '[código protegido]', id: 'a1' }] },
    })
    expect(executed.map((entry) => [entry.slug, entry.body.arguments])).toEqual([[action, args]])
    expect(startedBeforeDispatch).toBe(1)
    expect(log).toHaveLength(1)
    expect(log[0]).toMatchObject({ action, outcome: 'succeeded' })
    expect(JSON.stringify(log).includes('381462')).toBe(false)
  })

  test('maps a Gmail read rejection with the catalog diagnosis and audits an unknown outcome', async () => {
    const row = await connection(alice, 'gmail')
    const action = 'GMAIL_FETCH_EMAILS'

    tools.set(action, { slug: action, toolkit: { slug: 'gmail' }, tags: ['readOnlyHint'] })
    await grant(row, 'all')
    result = new AppError(400, 'composio_request_failed', 'CANARY-MONGO', {
      upstreamStatus: 400,
      echo: 'CANARY-MONGO',
    })
    const response = await appFor(team, gmailActions).request(
      '/execute',
      post({ connection: row._id.toHexString(), action }),
    )
    const content = await response.text()
    const log = await db()
      .collection('mexerica_composio_action_log')
      .find({ teamId: team })
      .toArray()

    expect(response.status).toBe(400)
    expect(content).not.toContain('CANARY-MONGO')
    expect(JSON.parse(content)).toMatchObject({
      error: {
        code: 'composio_request_failed',
        details: { upstreamStatus: 400, connectorDiagnostic: expect.any(Object) },
      },
    })
    expect(executed).toHaveLength(1)
    expect(log).toHaveLength(1)
    expect(log[0]).toMatchObject({ action, outcome: 'started' })
  })

  test('condition 2: a connection of another member or team is refused without saying it exists', async () => {
    const bobs = await connection(bob, 'notion')
    const elsewhere = await connection(alice, 'notion', { teamId: otherTeam })

    await grant(bobs, 'all')
    for (const row of [bobs, elsewhere]) {
      const response = await appFor().request(
        '/execute',
        post({ connection: row._id.toHexString(), action: 'NOTION_SEARCH' }),
      )

      expect(response.status).toBe(403)
    }
    expect(executed).toHaveLength(0)
    await composioConnections().deleteMany({ teamId: otherTeam })
  })

  test('condition 3: the choice is read on every call, so taking it away stops the next one', async () => {
    const row = await connection(alice, 'notion')
    const body = post({ connection: row._id.toHexString(), action: 'NOTION_SEARCH' })

    expect((await appFor().request('/execute', body)).status).toBe(403)
    await grant(row, 'selected', ['read'])
    expect((await appFor().request('/execute', body)).status).toBe(200)
    await grant(row, 'none')
    expect((await appFor().request('/execute', body)).status).toBe(403)
    await grant(row, 'all', [], 'another-bot')
    expect((await appFor().request('/execute', body)).status).toBe(403)
    expect(executed).toHaveLength(1)
  })

  test('the policy decides by effect: delete needs delete, unclassified needs all actions', async () => {
    const row = await connection(alice, 'notion')
    const run = (action: string) =>
      appFor().request('/execute', post({ connection: row._id.toHexString(), action }))

    await grant(row, 'selected', ['read'])
    const denied = await run('NOTION_ARCHIVE_PAGE')

    expect(denied.status).toBe(403)
    expect(await code(denied)).toMatchObject({
      code: 'connection_policy_denied',
      details: { reason: 'effect_not_allowed' },
    })
    expect(await code(await run('NOTION_NEW_THING'))).toMatchObject({
      details: { reason: 'unclassified' },
    })

    await grant(row, 'all')
    expect((await run('NOTION_ARCHIVE_PAGE')).status).toBe(200)
    expect((await run('NOTION_NEW_THING')).status).toBe(200)
  })

  test('condition 4: a teammate speaking in the conversation cannot reach the owner connection', async () => {
    const row = await connection(alice, 'notion')

    await grant(row, 'all')
    resolved = { ...bot, ownerUserId: bob }
    expect(
      (
        await appFor().request(
          '/execute',
          post({ connection: row._id.toHexString(), action: 'NOTION_SEARCH' }),
        )
      ).status,
    ).toBe(403)
    resolved = { ...bot, teamId: otherTeam }
    expect(
      (
        await appFor().request(
          '/execute',
          post({ connection: row._id.toHexString(), action: 'NOTION_SEARCH' }),
        )
      ).status,
    ).toBe(403)
    expect(executed).toHaveLength(0)
  })

  test('condition 5: an action of another service is refused, judged by Composio data not the name', async () => {
    const row = await connection(alice, 'notion')

    await grant(row, 'all')
    tools.set('NOTION_LOOKALIKE', {
      slug: 'NOTION_LOOKALIKE',
      toolkit: { slug: 'airtable' },
      tags: ['readOnlyHint'],
    })
    for (const action of ['AIRTABLE_LIST', 'NOTION_LOOKALIKE']) {
      const response = await appFor().request(
        '/execute',
        post({ connection: row._id.toHexString(), action }),
      )

      expect(response.status).toBe(400)
      expect((await code(response)).code).toBe('composio_action_wrong_service')
    }
    expect(executed).toHaveLength(0)
  })

  test('a scoped project is closed by default and an all grant never expands the project or action', async () => {
    const row = await connection(alice, 'sentry', {
      projectCandidate: true,
      projectBinding: {
        revision: 'fixture-project-revision',
        project: { toolkit: 'sentry', organization: 'fixture-org', projectId: '1' },
      },
    })

    await grant(row, 'all')

    const id = row._id.toHexString()
    const scoped = createCatalogActions({
      request,
      store,
      now: () => clock,
      projectConnectors: true,
    })
    const action = 'SENTRY_ACCESS_PROJECT_INFORMATION'
    const args = { connection: id, action, arguments: {} }
    const lookupsBefore = toolLookups

    await expect(actions.execute(bot, args)).rejects.toMatchObject({
      code: 'connection_policy_denied',
    })
    await expect(
      scoped.execute(bot, { ...args, arguments: { project_id_or_slug: '2' } }),
    ).rejects.toMatchObject({ code: 'connection_policy_denied' })
    await expect(
      scoped.execute(bot, { ...args, action: 'SENTRY_DELETE_PROJECT_BY_ID' }),
    ).rejects.toMatchObject({ code: 'connection_policy_denied' })
    expect(executed).toHaveLength(0)
    const allowed = await scoped.execute(bot, args)

    expect(allowed.effects).toEqual(['read'])
    expect(executed).toEqual([
      {
        slug: action,
        body: {
          connected_account_id: row.composioAccountId,
          user_id: row.composioUserId,
          version: '20261116_00',
          arguments: { project_id_or_slug: '1', organization_id_or_slug: 'fixture-org' },
        },
      },
    ])
    expect(toolLookups).toBe(lookupsBefore)
    result = { successful: false, error: 'fixture-private', data: { content: 'fixture-private' } }
    expect((await scoped.execute(bot, args)).result).toEqual({ successful: false, data: null })
  })

  test('PostHog binds once, only for the owner and in the account’s verified region', async () => {
    const row = await connection(alice, 'posthog', { projectCandidate: true })

    accounts.get(row.composioAccountId)!.state = { val: { region: 'eu' } }
    const binding = {
      teamId: team,
      userId: alice,
      id: row._id.toHexString(),
      project: { toolkit: 'posthog' as const, region: 'eu' as const, projectId: '2' },
    }

    const configs = config.byos.mexericaComposioPersonalKeyConfigs
    const originalConfig = configs.posthog

    try {
      configs.posthog = undefined
      let attempted = 0

      await expect(
        bindComposioProject(() => {
          attempted++

          return Promise.reject(new Error('Must not call provider'))
        }, binding),
      ).rejects.toMatchObject({ code: 'connection_policy_denied' })
      expect(attempted).toBe(0)
      configs.posthog = row.authConfigId
      await expect(bindComposioProject(request, { ...binding, userId: bob })).rejects.toMatchObject(
        { code: 'connection_policy_denied' },
      )
      await expect(
        bindComposioProject(request, { ...binding, project: { ...binding.project, region: 'us' } }),
      ).rejects.toMatchObject({ code: 'connection_policy_denied' })
      expect(executed).toHaveLength(0)
      const bound = await bindComposioProject(request, binding)

      expect(bound.projectBinding?.project).toEqual(binding.project)
      await expect(
        bindComposioProject(request, {
          ...binding,
          project: { ...binding.project, projectId: '3' },
        }),
      ).rejects.toMatchObject({ code: 'connection_policy_denied' })
      expect(executed).toHaveLength(1)
    } finally {
      configs.posthog = originalConfig
    }
  })

  test('Brave needs both configuration gates and never executes other operations under all', async () => {
    const row = await connection(alice, 'brave_search')
    const firecrawl = await connection(alice, 'firecrawl')
    const configs = config.byos.mexericaComposioPersonalKeyConfigs
    const original = configs.brave_search
    const queryOnly = createCatalogActions({ request, store, now: () => clock, braveQuery: true })
    const args = {
      connection: row._id.toHexString(),
      action: 'BRAVE_SEARCH_SEARCH_WEB_GET',
      arguments: { query: 'fixture' },
    }

    await grant(row, 'all')
    await grant(firecrawl, 'all')
    try {
      configs.brave_search = undefined
      await composioConnections().updateOne({ _id: row._id }, { $unset: { authConfigId: '' } })
      await expect(queryOnly.execute(bot, args)).rejects.toMatchObject({
        code: 'connection_policy_denied',
      })
      await composioConnections().updateOne(
        { _id: row._id },
        { $set: { authConfigId: row.authConfigId } },
      )
      configs.brave_search = row.authConfigId
      await expect(actions.execute(bot, args)).rejects.toMatchObject({
        code: 'connection_policy_denied',
      })
      await expect(
        queryOnly.execute(bot, { ...args, action: 'BRAVE_SEARCH_UNKNOWN' }),
      ).rejects.toMatchObject({ code: 'connection_policy_denied' })
      await expect(
        queryOnly.execute(bot, {
          connection: firecrawl._id.toHexString(),
          action: 'FIRECRAWL_SCRAPE',
          arguments: {},
        }),
      ).rejects.toMatchObject({ code: 'connection_policy_denied' })
      expect(executed).toHaveLength(0)
      result = {
        successful: true,
        data: {
          credentials: { value: 'fixture-not-public' },
          query: { original: 'fixture-not-public' },
          web: {
            results: [
              {
                title: 'Fixture result',
                url: 'https://example.org/docs',
                description: 'Public snippet',
                headers: { authorization: 'fixture-not-public' },
                extra_snippets: ['fixture-not-public'],
              },
            ],
          },
        },
        error: 'fixture-not-public',
      }
      const allowed = await queryOnly.execute(bot, args)

      expect(allowed.effects).toEqual(['read'])
      expect(allowed.result).toEqual({
        successful: true,
        data: {
          results: [
            {
              title: 'Fixture result',
              url: 'https://example.org/docs',
              description: 'Public snippet',
            },
          ],
        },
      })
      expect(executed[0]?.body).toMatchObject({
        version: '00000000_00',
        arguments: { query: 'fixture', count: 5, offset: 0 },
      })
    } finally {
      configs.brave_search = original
    }
  })

  test('condition 6: the Composio account must be active and this member, service and config', async () => {
    for (const change of [
      { status: 'EXPIRED' },
      { user_id: `${team}:${bob}` },
      { toolkit: { slug: 'airtable' } },
      { auth_config: { id: 'ac_other' } },
    ]) {
      const row = await connection(alice, 'notion')

      await grant(row, 'all')
      Object.assign(accounts.get(row.composioAccountId)!, change)
      const response = await appFor().request(
        '/execute',
        post({ connection: row._id.toHexString(), action: 'NOTION_SEARCH' }),
      )

      expect(response.status).toBe(409)
      expect((await code(response)).code).toBe('composio_reconnect_required')
      expect((await composioConnections().findOne({ _id: row._id }))?.status).toBe(
        'needs_reconnect',
      )
    }
    expect(executed).toHaveLength(0)
  })

  test('without a named connection the server never picks one, even when there is only one', async () => {
    const first = await connection(alice, 'notion')
    const second = await connection(alice, 'notion')

    await connection(alice, 'notion')
    await connection(alice, 'airtable')

    await grant(first, 'all')
    for (const rows of [[first], [first, second]]) {
      for (const row of rows) await grant(row, 'all')
      const response = await appFor().request('/execute', post({ action: 'NOTION_SEARCH' }))

      expect(response.status).toBe(409)
      const error = await code(response)

      expect(error.code).toBe('composio_connection_required')
      expect(
        (error.details as { connections: { id: string }[] }).connections.map((c) => c.id),
      ).toEqual(rows.map((row) => row._id.toHexString()))
    }
    expect(executed).toHaveLength(0)
  })

  test('a failed action is not retried on another connection', async () => {
    const first = await connection(alice, 'notion')
    const second = await connection(alice, 'notion')

    await grant(first, 'all')
    await grant(second, 'all')
    result = { successful: false, data: null, error: 'upstream refused' }
    const response = await appFor().request(
      '/execute',
      post({ connection: first._id.toHexString(), action: 'NOTION_SEARCH' }),
    )

    const failed = await response.text()

    expect(failed).not.toContain('upstream refused')
    expect(JSON.parse(failed)).toMatchObject({
      successful: false,
      connectorDiagnostic: { category: 'outcome_unknown', appName: 'Notion' },
    })
    expect(executed).toHaveLength(1)
    expect(executed[0]!.body.connected_account_id).toBe(first.composioAccountId)
  })

  test('a choice left naming a removed connection is never read: not listed, not run', async () => {
    const row = await connection(alice, 'notion')

    await grant(row, 'all')
    await composioConnections().deleteOne({ _id: row._id })
    const list = (await (await appFor().request('/connections')).json()) as {
      connections: { id: string }[]
    }

    expect(list.connections).toEqual([])
    expect(
      (
        await appFor().request(
          '/execute',
          post({ connection: row._id.toHexString(), action: 'NOTION_SEARCH' }),
        )
      ).status,
    ).toBe(403)
    expect(executed).toHaveLength(0)
  })

  test('listing, searching and detailing only show what this bot may use', async () => {
    const open = await connection(alice, 'notion')
    const closed = await connection(alice, 'airtable')

    await grant(open, 'selected', ['read'])
    const list = (await (await appFor().request('/connections')).json()) as {
      connections: { id: string }[]
    }

    expect(list.connections.map((c) => c.id)).toEqual([open._id.toHexString()])
    const search = await appFor().request(
      '/search',
      post({ connection: open._id.toHexString(), query: 'pages' }),
    )

    const matches = ((await search.json()) as { actions: { slug: string }[] }).actions

    expect(matches).toHaveLength(10)
    expect(matches[0]?.slug).toBe('NOTION_ACTION_2')
    expect(matches[9]?.slug).toBe('NOTION_ACTION_11')
    expect(
      (
        await appFor().request(
          '/search',
          post({ connection: closed._id.toHexString(), query: 'x' }),
        )
      ).status,
    ).toBe(403)
    expect((await appFor().request('/search', post({ query: 'x' }))).status).toBe(409)
    expect(
      (await appFor().request(`/actions/NOTION_SEARCH?connection=${open._id.toHexString()}`))
        .status,
    ).toBe(200)
    expect(
      (await appFor().request(`/actions/AIRTABLE_LIST?connection=${open._id.toHexString()}`))
        .status,
    ).toBe(400)
  })

  test('a large result is cut, the rate limit holds, and the flag or a human session turns it off', async () => {
    const row = await connection(alice, 'notion')

    await grant(row, 'all')
    result = { successful: true, data: 'x'.repeat(300_000), error: null }
    const big = (await (
      await appFor().request(
        '/execute',
        post({ connection: row._id.toHexString(), action: 'NOTION_SEARCH' }),
      )
    ).json()) as { truncated: boolean; data: unknown; dataText: string }

    expect(big.truncated).toBe(true)
    expect(big.data).toBeNull()
    expect(big.dataText).toHaveLength(200_000)

    result = { successful: true, data: null, error: null }
    let last = 200

    for (let i = 0; i < 61; i++) {
      last = (
        await appFor().request(
          '/execute',
          post({ connection: row._id.toHexString(), action: 'NOTION_SEARCH' }),
        )
      ).status
    }
    expect(last).toBe(429)

    flags.mexericaComposioCatalog = false
    try {
      expect((await appFor().request('/connections')).status).toBe(404)
    } finally {
      flags.mexericaComposioCatalog = true
    }
    const human = new Hono()

    human.onError(errorHandler)
    human.route(
      '/teams/:teamId/a',
      createComposioActionRoutes(flags, {
        resolveBot: () => Promise.resolve(bot),
        actions,
        catalog,
      }),
    )
    expect((await human.request(`/teams/${team}/a/connections`)).status).toBe(403)
    expect((await appFor(otherTeam).request('/connections')).status).toBe(403)
  })
  test('the rate limit is shared and counts refused attempts: another replica sees the same minute', async () => {
    const row = await connection(alice, 'notion')

    await grant(row, 'all')
    const local = createCatalogActions({ request, store, now: () => clock })

    for (let i = 0; i < RATE_LIMIT_PER_MINUTE; i++) {
      await local
        .execute(bot, { connection: row._id.toHexString(), action: 'NOTION_NOPE', arguments: {} })
        .catch(() => {
          /* expected error for rate limit test */
        })
    }
    const replica = createCatalogActions({ request, store, now: () => clock })
    const refused = await replica
      .execute(bot, { connection: row._id.toHexString(), action: 'NOTION_SEARCH', arguments: {} })
      .catch((error: unknown) => error)

    expect(refused).toMatchObject({ status: 429, code: 'composio_catalog_rate_limited' })
    expect(executed).toHaveLength(0)
  })

  test('permission choices list catalog connections by their names, and none while the catalog is off', async () => {
    const work = await connection(alice, 'notion', { identity: 'shared-name' })
    const home = await connection(alice, 'notion', { identity: 'shared-name' })
    const original = { ...config.byos }

    try {
      Object.assign(config.byos, { mexericaComposioCatalog: true, mexericaConnectionNames: true })
      const listed = (await managedConnections(alice, team, 'MEMBER')).filter(
        (each) => each.source === 'composio',
      )

      expect(listed.map((each) => each.connection)).toEqual([
        catalogConnectionKey(work._id),
        catalogConnectionKey(home._id),
      ])
      expect(new Set(listed.map((each) => each.name)).size).toBe(2)
      expect(listed.every((each) => each.classified && each.reach === 'dispatch')).toBe(true)

      Object.assign(config.byos, { mexericaComposioCatalog: false })
      expect(
        (await managedConnections(alice, team, 'MEMBER')).filter(
          (each) => each.source === 'composio',
        ),
      ).toEqual([])
    } finally {
      Object.assign(config.byos, original)
      await db()
        .collection('mexerica_connection_names')
        .deleteMany({ _id: `personal:${alice}:composio-notion` } as never)
    }
  })
  test('an action without a connection takes a slot before asking Composio about it', async () => {
    await connection(alice, 'notion')
    toolLookups = 0
    let last = 200

    for (let i = 0; i <= RATE_LIMIT_PER_MINUTE; i++) {
      last = (await appFor().request('/execute', post({ action: 'NOTION_SEARCH' }))).status
    }
    expect(last).toBe(429)
    expect(toolLookups).toBe(RATE_LIMIT_PER_MINUTE)
  })
  test('a permission revoked while the record is written stops the call', async () => {
    const row = await connection(alice, 'notion')

    await grant(row, 'all')
    const log = db().collection('mexerica_composio_action_log')
    const revoking = {
      ...store,
      read: async (pair: Parameters<typeof store.read>[0]) => {
        if (await log.countDocuments({ teamId: team, outcome: 'started' })) {
          await grant(row, 'none')
        }

        return store.read(pair)
      },
    }
    const racing = createCatalogActions({ request, store: revoking, now: () => clock })
    const refused = await racing
      .execute(bot, { connection: row._id.toHexString(), action: 'NOTION_SEARCH', arguments: {} })
      .catch((error: unknown) => error)

    expect(refused).toMatchObject({ status: 403, code: 'connection_policy_denied' })
    expect(executed).toHaveLength(0)
    expect(await log.find({ teamId: team }).toArray()).toMatchObject([{ outcome: 'denied' }])
  })

  test('a token revoked after the record is written stops the call', async () => {
    const row = await connection(alice, 'notion')

    await grant(row, 'all')
    const log = db().collection('mexerica_composio_action_log')
    const revokedAfterStart: CatalogBot = {
      ...bot,
      stillAllowed: async () => !(await log.countDocuments({ teamId: team, outcome: 'started' })),
    }
    const refused = await actions
      .execute(revokedAfterStart, {
        connection: row._id.toHexString(),
        action: 'NOTION_SEARCH',
        arguments: {},
      })
      .catch((error: unknown) => error)

    expect(refused).toMatchObject({ status: 403 })
    expect(executed).toHaveLength(0)
    expect(await log.find({ teamId: team }).toArray()).toMatchObject([{ outcome: 'denied' }])
  })

  test('a pack is a granted connection, but not one the older path still reaches', async () => {
    const row = await connection(alice, 'notion')
    const moved = await connection(alice, 'notion', {
      migratedFrom: { kind: 'personal', id: new ObjectId() },
    })
    const { byos } = config
    const older = { _id: moved.migratedFrom!.id, composioAccountId: moved.composioAccountId }

    await personalCredentials().insertOne(older as never)
    await grant(row, 'all')
    await grant(moved, 'all')
    config.byos = {
      ...byos,
      mexericaComposioCatalog: true,
      composio: { ...byos.composio, apiKey: 'test-key' },
    }
    try {
      const source = { sessionId: bot.botId, teamId: team, userId: alice, mcpServerIds: [] }
      const id = row._id.toHexString()

      expect(await livePackItems(source, new Set(['plugin'] as const))).toMatchObject([
        { id: `plugin:${id}`, kind: 'plugin', name: `notion-${id.slice(-6)}` },
      ])
      expect(await actions.granted(bot)).toHaveLength(2)
    } finally {
      await personalCredentials().deleteOne({ _id: older._id })
      config.byos = byos
    }
  })

  test('what the owner connected and did not give the Bot is told apart, and never another person’s', async () => {
    const row = await connection(alice, 'notion')
    const kept = await connection(alice, 'airtable')

    await connection(bob, 'slack')
    await grant(row, 'all')
    const offered = await actions.offered(bot)

    expect(offered.map(({ row: each, given }) => [each._id, given])).toEqual([
      [row._id, true],
      [kept._id, false],
    ])
    expect((await actions.granted(bot)).map(({ _id }) => _id)).toEqual([row._id])
  })

  test("a connection the Bot's packs turned off is not listed and is refused, also after the record", async () => {
    const row = await connection(alice, 'notion')

    await grant(row, 'all')
    const log = db().collection('mexerica_composio_action_log')
    const request = {
      connection: row._id.toHexString(),
      action: 'NOTION_SEARCH',
      arguments: {},
    }
    const closed: CatalogBot = { ...bot, packGate: () => Promise.resolve(() => false) }
    const closing: CatalogBot = {
      ...bot,
      packGate: async () => {
        const started = await log.countDocuments({ teamId: team, outcome: 'started' })

        return () => started === 0
      },
    }

    expect((await actions.granted(bot)).map(({ _id }) => _id)).toContainEqual(row._id)
    expect(await actions.granted(closed)).toEqual([])
    for (const refusedBot of [closed, closing]) {
      const refused = await actions.execute(refusedBot, request).catch((error: unknown) => error)

      expect(refused).toMatchObject({ status: 403, code: 'connection_policy_denied' })
    }
    expect(executed).toHaveLength(0)
    expect(await log.find({ teamId: team }).toArray()).toMatchObject([{ outcome: 'denied' }])
  })

  test('a connection replaced or deactivated after the record is written stops the call', async () => {
    const changes: Partial<ComposioConnection>[] = [
      { composioAccountId: `ca_new_${team}` },
      { status: 'needs_reconnect' },
    ]

    for (const change of changes) {
      const row = await connection(alice, 'notion')

      await grant(row, 'all')
      const changing: CatalogBot = {
        ...bot,
        stillAllowed: async () => {
          await composioConnections().updateOne({ _id: row._id }, { $set: change })

          return true
        },
      }
      const refused = await actions
        .execute(changing, {
          connection: row._id.toHexString(),
          action: 'NOTION_SEARCH',
          arguments: {},
        })
        .catch((error: unknown) => error)

      expect(refused).toMatchObject({ status: 409, code: 'composio_reconnect_required' })
      expect(executed).toHaveLength(0)
    }
  })

  test('a call whose answer is lost stays started, never recorded as failed', async () => {
    const row = await connection(alice, 'notion')

    await grant(row, 'all')
    result = new AppError(502, 'composio_request_failed', 'connection reset')
    const lost = await actions
      .execute(bot, { connection: row._id.toHexString(), action: 'NOTION_SEARCH', arguments: {} })
      .catch((error: unknown) => error)

    expect(lost).toMatchObject({ status: 502 })
    expect(executed).toHaveLength(1)
    expect(
      await db().collection('mexerica_composio_action_log').find({ teamId: team }).toArray(),
    ).toMatchObject([{ outcome: 'started' }])
  })

  test('a 2xx answer cut before it says whether the action ran stays started and says so', async () => {
    const row = await connection(alice, 'notion')

    await grant(row, 'all')
    for (const cut of [{}, { successful: 'yes', data: null }]) {
      result = cut
      const unknown = await actions
        .execute(bot, { connection: row._id.toHexString(), action: 'NOTION_SEARCH', arguments: {} })
        .catch((error: unknown) => error)

      expect(unknown).toMatchObject({ status: 502, code: 'composio_outcome_unknown' })
    }
    expect(executed).toHaveLength(2)
    expect(
      await db().collection('mexerica_composio_action_log').find({ teamId: team }).toArray(),
    ).toMatchObject([{ outcome: 'started' }, { outcome: 'started' }])
  })

  test('left, joined again, and the Bot reaches for the old connection before any cleanup: refused', async () => {
    await seedMembers([{ userId: alice, ended: true }, { userId: alice }, { userId: bob }])
    const old = await connection(alice, 'notion', { membership: 0 })
    const ambiguous = await connection(alice, 'notion')
    const fresh = await connection(alice, 'notion', { membership: 1 })
    const stayed = await connection(bob, 'notion')
    const bobs: CatalogBot = { ...bot, ownerUserId: bob }

    for (const row of [old, ambiguous, fresh]) await grant(row, 'all')
    await grant(stayed, 'all', [], bobs.botId)
    const run = (as: CatalogBot, row: ComposioConnection) =>
      actions
        .execute(as, { connection: row._id.toHexString(), action: 'NOTION_SEARCH', arguments: {} })
        .catch((error: unknown) => error)

    expect(await run(bot, old)).toMatchObject({ status: 403, code: 'connection_policy_denied' })
    expect(await run(bot, ambiguous)).toMatchObject({
      status: 403,
      code: 'connection_policy_denied',
    })
    expect(executed).toHaveLength(0)
    expect((await actions.granted(bot)).map((row) => row._id)).toEqual([fresh._id])

    expect(await run(bot, fresh)).toMatchObject({ result: { successful: true } })
    expect(await run(bobs, stayed)).toMatchObject({ result: { successful: true } })
    expect(executed).toHaveLength(2)
  })

  test('a departure and a new join saved after the action was recorded stop the call before it is sent', async () => {
    await seedMembers([{ userId: alice }])
    const row = await connection(alice, 'notion', { membership: 0 })

    await grant(row, 'all')
    const rejoining: CatalogBot = {
      ...bot,
      stillAllowed: async () => {
        await seedMembers([{ userId: alice, ended: true }, { userId: alice }])

        return true
      },
    }
    const refused = await actions
      .execute(rejoining, {
        connection: row._id.toHexString(),
        action: 'NOTION_SEARCH',
        arguments: {},
      })
      .catch((error: unknown) => error)

    expect(refused).toMatchObject({ status: 403, code: 'forbidden' })
    expect(executed).toHaveLength(0)
    const log = db().collection('mexerica_composio_action_log')

    expect(await log.find({ teamId: team }).toArray()).toMatchObject([{ outcome: 'denied' }])
  })

  test('the permission is read after the membership, last before the call', async () => {
    const row = await connection(alice, 'notion')

    await grant(row, 'all')
    const closing: CatalogBot = {
      ...bot,
      stillAllowed: async () => {
        await grant(row, 'none')

        return true
      },
    }
    const refused = await actions
      .execute(closing, {
        connection: row._id.toHexString(),
        action: 'NOTION_SEARCH',
        arguments: {},
      })
      .catch((error: unknown) => error)

    expect(refused).toMatchObject({ status: 403, code: 'connection_policy_denied' })
    expect(executed).toHaveLength(0)
  })

  test('an allowed call reads the permission, then the membership again, then sends, with nothing between', async () => {
    const row = await connection(alice, 'notion')
    const trace: string[] = []
    const original = marks.currentMembership
    const spy = spyOn(marks, 'currentMembership').mockImplementation((teamId, userId) => {
      trace.push('membership')

      return original(teamId, userId)
    })
    const traced = createCatalogActions({
      request: <T>(method: string, path: string, body?: unknown) => {
        if (path.startsWith('/tools/execute/')) trace.push('send')

        return request<T>(method, path, body)
      },
      store: {
        ...store,
        read: (pair) => {
          trace.push('permission')

          return store.read(pair)
        },
      },
      now: () => clock,
    })
    const checking: CatalogBot = {
      ...bot,
      stillAllowed: () => {
        trace.push('token')

        return Promise.resolve(true)
      },
    }

    try {
      await grant(row, 'all')
      expect(
        await traced.execute(checking, {
          connection: row._id.toHexString(),
          action: 'NOTION_SEARCH',
          arguments: {},
        }),
      ).toMatchObject({ result: { successful: true } })
    } finally {
      spy.mockRestore()
    }
    expect(trace.slice(trace.lastIndexOf('token'))).toEqual([
      'token',
      'membership',
      'permission',
      'membership',
      'send',
    ])
  })

  test('a departure saved between the membership check and the permission read sends nothing', async () => {
    await seedMembers([{ userId: alice }])
    const row = await connection(alice, 'notion', { membership: 0 })
    let checked = false
    const leaving = createCatalogActions({
      request,
      store: {
        ...store,
        read: async (pair) => {
          if (checked) await seedMembers([{ userId: alice, ended: true }])

          return store.read(pair)
        },
      },
      now: () => clock,
    })
    const checking: CatalogBot = {
      ...bot,
      stillAllowed: () => {
        checked = true

        return Promise.resolve(true)
      },
    }

    await grant(row, 'all')
    const refused = await leaving
      .execute(checking, {
        connection: row._id.toHexString(),
        action: 'NOTION_SEARCH',
        arguments: {},
      })
      .catch((error: unknown) => error)

    expect(refused).toMatchObject({ status: 403, code: 'forbidden' })
    expect(executed).toHaveLength(0)
    const log = db().collection('mexerica_composio_action_log')

    expect(await log.find({ teamId: team }).toArray()).toMatchObject([{ outcome: 'denied' }])
  })

  test('a departure while the project account is being checked sends no project query', async () => {
    const row = await connection(alice, 'posthog', { projectCandidate: true })
    const configs = config.byos.mexericaComposioPersonalKeyConfigs
    const originalConfig = configs.posthog

    accounts.get(row.composioAccountId)!.state = { val: { region: 'eu' } }
    configs.posthog = row.authConfigId
    try {
      const leaving = <T>(method: string, path: string, body?: unknown) => {
        if (method === 'GET' && path.startsWith('/connected_accounts/')) {
          return seedMembers([{ userId: alice, ended: true }]).then(() =>
            request<T>(method, path, body),
          )
        }

        return request<T>(method, path, body)
      }

      await expect(
        bindComposioProject(leaving, {
          teamId: team,
          userId: alice,
          id: row._id.toHexString(),
          project: { toolkit: 'posthog', region: 'eu', projectId: '2' },
        }),
      ).rejects.toMatchObject({ code: 'connection_policy_denied' })
      expect(executed).toHaveLength(0)
    } finally {
      configs.posthog = originalConfig
    }
  })

  test('a connection of an ended entry reaches no provider request when a project is bound', async () => {
    await seedMembers([{ userId: alice, ended: true }, { userId: alice }])
    const row = await connection(alice, 'posthog', { projectCandidate: true, membership: 0 })
    const configs = config.byos.mexericaComposioPersonalKeyConfigs
    const originalConfig = configs.posthog
    const sent: string[] = []

    accounts.get(row.composioAccountId)!.state = { val: { region: 'eu' } }
    configs.posthog = row.authConfigId
    try {
      const recording = <T>(method: string, path: string, body?: unknown) => {
        sent.push(`${method} ${path}`)

        return request<T>(method, path, body)
      }

      await expect(
        bindComposioProject(recording, {
          teamId: team,
          userId: alice,
          id: row._id.toHexString(),
          project: { toolkit: 'posthog', region: 'eu', projectId: '2' },
        }),
      ).rejects.toMatchObject({ code: 'connection_policy_denied' })
    } finally {
      configs.posthog = originalConfig
    }
    expect(sent).toEqual([])
  })

  test('the Bot finds rows an earlier build stored in another case, before any other read moved them', async () => {
    const row = await connection(alice, 'notion')

    await grant(row, 'all')
    await composioConnections().updateOne(
      { _id: row._id },
      { $set: { teamId: team.toUpperCase(), userId: alice.toUpperCase() } },
    )
    forgetCanonicalIds()
    expect((await actions.granted(bot)).map((each) => each._id)).toEqual([row._id])

    const shouting: CatalogBot = { ...bot, ownerUserId: alice.toUpperCase() }

    expect((await actions.granted(shouting)).map((each) => each._id)).toEqual([row._id])
    expect(
      await actions.execute(shouting, {
        connection: row._id.toHexString(),
        action: 'NOTION_SEARCH',
        arguments: {},
      }),
    ).toMatchObject({ result: { successful: true } })
  })

  test('the Bot sees no catalog connection of a team this server has no record of', async () => {
    const row = await connection(alice, 'notion')

    await grant(row, 'all')
    expect((await actions.granted(bot)).map((each) => each._id)).toEqual([row._id])
    await teams().deleteOne({ _id: new ObjectId(team) })
    expect(await actions.granted(bot)).toEqual([])
  })
})

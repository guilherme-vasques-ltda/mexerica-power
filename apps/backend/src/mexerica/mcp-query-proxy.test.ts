import { afterEach, expect, test } from 'bun:test'
import { Hono } from 'hono'
import { ObjectId } from 'mongodb'

import { config } from '@/config'
import { encryptCustomMcpSecret } from '@/lib/byos/secrets'
import { errorHandler } from '@/lib/errors'
import { createTeamMcpProxyHandler } from '@/lib/mcp/proxy'
import { assembleConversationMcpServers } from '@/lib/mcp/session-servers'
import { useDb } from '@/lib/test/doubles/db'

import { queryRegistrationRevision, queryServerBoundary } from './mcp-query-profile'
import { parseQueryRpc } from './mcp-query-rpc'

import type { TeamMcpServer } from '@/lib/mcp/team-servers'

const defaults = {
  context7: config.byos.mexericaMcpContext7Query,
  firecrawl: config.byos.mexericaMcpFirecrawlQuery,
  privateHosts: config.byos.outbound.allowPrivateHosts,
  jwt: config.auth.jwtSecret,
  fixtureKey: process.env.CUSTOM_MCP_BYOK_ENCRYPTION_KEY,
}
const bodyBytes = (input: string) => new TextEncoder().encode(input)
let queryFixtureRow: (collection: string, filter: Record<string, unknown>) => unknown

useDb({
  db: () => ({
    collection: (name: string) => ({
      findOne: (filter: Record<string, unknown>) => Promise.resolve(queryFixtureRow(name, filter)),
    }),
  }),
})

const search = (id = 1) => ({
  jsonrpc: '2.0',
  id,
  method: 'tools/call',
  params: { name: 'firecrawl_search', arguments: { query: 'fixture', limit: 2 } },
})

function official(overrides: Partial<TeamMcpServer> = {}): TeamMcpServer {
  return {
    _id: new ObjectId(),
    teamId: 'test-team',
    name: 'arbitrary label',
    url: 'https://mcp.firecrawl.dev/v2/mcp',
    headers: [],
    createdBy: 'fixture-user',
    createdAt: new Date(0),
    updatedAt: new Date(0),
    ...overrides,
  }
}

function enableFixtureProfile() {
  config.byos.outbound.allowPrivateHosts = false
  config.byos.mexericaMcpFirecrawlQuery = true
  config.auth.jwtSecret = 'fixture-only-session-cipher-source'
}

afterEach(() => {
  config.byos.mexericaMcpContext7Query = defaults.context7
  config.byos.mexericaMcpFirecrawlQuery = defaults.firecrawl
  config.byos.outbound.allowPrivateHosts = defaults.privateHosts
  config.auth.jwtSecret = defaults.jwt
  if (defaults.fixtureKey === undefined) delete process.env.CUSTOM_MCP_BYOK_ENCRYPTION_KEY
  else process.env.CUSTOM_MCP_BYOK_ENCRYPTION_KEY = defaults.fixtureKey
})

test('validates every JSON-RPC item and forwards only canonical allowed messages', () => {
  const payload = [search(1), search(2)]
  const parsed = parseQueryRpc('firecrawl', bodyBytes(JSON.stringify(payload)))

  expect(parsed?.kind).toBe('forward')
  if (parsed?.kind !== 'forward') return
  expect(JSON.parse(new TextDecoder().decode(parsed.body))).toEqual(payload)
  const other = { ...search(2), method: 'resources/read' }

  for (const input of [
    '[ ]',
    JSON.stringify([search(1), other]),
    JSON.stringify([search(1), search(1)]),
    JSON.stringify({ ...search(), method: 'tools/call ' }),
    JSON.stringify({ ...search(), params: { ...search().params, _meta: { requested: true } } }),
    '{"jsonrpc":"2.0","id":1,"method":"ping","m\\u0065thod":"tools/call"}',
    '{"jsonrpc":"2.0","id":1,"method":"tools/call","params":{"name":"firecrawl_search","arguments":{"limit":1,"query":"fixture","qu\\u0065ry":"other"}}}',
    '{"jsonrpc":"2.0","id":1,"method":"tools/call","params":{"name":"firecrawl_search","arguments":{"limit":1,"query":"fixture","__proto__":{}}}}',
  ]) {
    expect(parseQueryRpc('firecrawl', bodyBytes(input))).toBeNull()
  }
  const initialize = {
    jsonrpc: '2.0',
    method: 'initialize',
    id: 1,
    params: {
      protocolVersion: '2025-03-26',
      clientInfo: { name: 'fixture', version: '1' },
      capabilities: { sampling: {} },
    },
  }
  const handshake = parseQueryRpc('firecrawl', bodyBytes(JSON.stringify(initialize)))

  expect(
    handshake?.kind === 'forward' && JSON.parse(new TextDecoder().decode(handshake.body)),
  ).toMatchObject({ params: { capabilities: {} } })
  if (handshake?.kind === 'forward')
    expect(new TextDecoder().decode(handshake.body)).not.toContain('sampling')
})

test('requires the exact official endpoint and a permitted revision without trusting the name', () => {
  config.byos.mexericaMcpFirecrawlQuery = false
  const row = official()

  expect(queryServerBoundary(row).kind).toBe('blocked')
  enableFixtureProfile()
  const before = queryServerBoundary(row)

  expect(before.kind).toBe('query')
  expect(queryServerBoundary({ ...row, name: 'renamed' })).toEqual(before)
  for (const url of [
    'https://mcp.firecrawl.dev/v2/mcp/',
    'https://mcp.firecrawl.dev/v2/mcp?x=1',
    'https://mcp.firecrawl.dev.:443/v2/mcp',
  ]) {
    expect(queryServerBoundary({ ...row, url }).kind).toBe('blocked')
  }
  const changed = {
    ...row,
    url: 'https://example.org/mcp',
    mexericaQueryRevision: queryRegistrationRevision(row, 'https://example.org/mcp'),
  }

  expect(queryServerBoundary(changed).kind).toBe('blocked')
  expect(queryServerBoundary({ ...row, url: changed.url, name: 'firecrawl' }).kind).toBe('legacy')
  expect(
    queryServerBoundary({ ...row, mexericaQueryRevision: changed.mexericaQueryRevision }),
  ).not.toEqual(before)
  config.byos.outbound.allowPrivateHosts = true
  expect(queryServerBoundary(row).kind).toBe('blocked')
})

test('Context7 accepts only the documented authorization header on its exact endpoint', () => {
  enableFixtureProfile()
  config.byos.mexericaMcpContext7Query = true
  process.env.CUSTOM_MCP_BYOK_ENCRYPTION_KEY = 'e'.repeat(64)
  const header = { name: 'Authorization', value: encryptCustomMcpSecret('Bearer fixture-context') }
  const row = official({ url: 'https://mcp.context7.com/mcp', headers: [header] })

  expect(queryServerBoundary(row)).toMatchObject({ kind: 'query', profile: 'context7' })
  expect(queryServerBoundary({ ...row, headers: [] }).kind).toBe('blocked')
  expect(queryServerBoundary({ ...row, headers: [{ ...header, name: 'X-Other' }] }).kind).toBe(
    'blocked',
  )
  expect(queryServerBoundary({ ...row, url: `${row.url}/oauth` }).kind).toBe('blocked')
})

test('hands off only the proxy, and never reads an upstream declaration', async () => {
  enableFixtureProfile()
  const row = official()
  const missing = async (): Promise<never> => {
    throw new Error('must not call provider')
  }
  const args = {
    servers: [row],
    selectedIds: [row._id.toHexString()],
    agentRuntime: 'antigravity',
    reservedBytes: 0,
    checkEgress: missing,
    listDeclaration: missing,
  }

  expect((await assembleConversationMcpServers(args)).servers).toEqual([])
  const out = await assembleConversationMcpServers({
    ...args,
    proxy: { baseUrl: 'https://example.org/mcp-servers', authorization: 'Bearer fixture-runtime' },
  })

  expect(out.notices).toEqual([])
  expect(out.servers).toEqual([
    {
      name: row.name,
      type: 'http',
      url: `https://example.org/mcp-servers/${row._id.toHexString()}`,
      headers: [{ name: 'Authorization', value: 'Bearer fixture-runtime' }],
    },
  ])
})

test('checks live per-bot revision and read authorization before sending any bytes', async () => {
  enableFixtureProfile()
  const row = official()
  const selected = row._id.toHexString()
  const boundary = queryServerBoundary(row)

  if (boundary.kind !== 'query') throw new Error('fixture must use the query boundary')
  let stored = row
  let mode: string | undefined
  let sessionId = 'fixture-bot'
  let nestedBot = false
  let loseSelection = false
  let accessReads = 0
  const calls: { url: string; body: unknown; session: string | null }[] = []

  queryFixtureRow = (name, filter) => {
    if (name === 'team_mcp_servers') return stored
    if (name === 'mexerica_connection_policies') {
      return filter.connection === boundary.connection && filter.botId === 'fixture-bot' && mode
        ? { mode, effects: ['read'], revision: 1 }
        : null
    }

    if (filter.sessionId === 'fixture-task') {
      if (filter.$nor && nestedBot) return null

      return {
        sessionId: 'fixture-task',
        userId: 'fixture-user',
        teamId: 'test-team',
        parentSessionId: 'fixture-bot',
        ...(nestedBot ? { avatar: 'fixture' } : {}),
      }
    }

    return {
      sessionId: filter.sessionId,
      userId: 'fixture-user',
      teamId: 'test-team',
      avatar: 'fixture',
    }
  }
  const app = new Hono()

  app.onError(errorHandler)
  app.use('*', async (c, next) => {
    c.set('teamId' as never, 'test-team')
    c.set('agent' as never, { sessionId, userId: 'fixture-user' })
    await next()
  })
  app.all(
    '/:serverId',
    createTeamMcpProxyHandler({
      getAccess: async () =>
        ({ mcpServerIds: loseSelection && ++accessReads > 1 ? [] : [selected] }) as never,
      fetch: async (url, init) => {
        calls.push({
          url,
          body:
            init?.body instanceof Uint8Array
              ? JSON.parse(new TextDecoder().decode(init.body))
              : null,
          session: new Headers(init?.headers).get('mcp-session-id'),
        })

        return Response.json({}, { headers: { 'mcp-session-id': 'upstream-fixture-session' } })
      },
    }),
  )
  const post = (rpc: unknown, session?: string) =>
    app.request(`/${selected}`, {
      method: 'POST',
      headers: {
        'content-type': 'application/json',
        ...(session ? { 'mcp-session-id': session } : {}),
      },
      body: JSON.stringify(rpc),
    })

  expect((await post(search())).status).toBe(403)
  mode = 'invalid'
  expect((await post(search())).status).toBe(403)
  mode = 'all'
  expect((await post([search(1), { ...search(2), method: 'resources/read' }])).status).toBe(403)
  sessionId = 'other-bot'
  expect((await post(search())).status).toBe(403)
  sessionId = 'fixture-bot'
  expect((await app.request(`/${selected}`)).status).toBe(405)
  expect((await app.request(`/${selected}`, { method: 'DELETE' })).status).toBe(405)
  loseSelection = true
  expect((await post(search())).status).toBe(403)
  loseSelection = false
  expect(calls).toHaveLength(0)
  mode = 'selected'
  const discovery = await post({ jsonrpc: '2.0', id: 1, method: 'tools/list' })

  expect(discovery.status).toBe(200)
  expect(
    ((await discovery.json()) as { result: { tools: { name: string }[] } }).result.tools.map(
      ({ name }) => name,
    ),
  ).toEqual(['firecrawl_search', 'firecrawl_scrape'])
  expect(calls).toHaveLength(0)
  const allowed = await post(search())
  const session = allowed.headers.get('mcp-session-id')

  expect(allowed.status).toBe(200)
  expect(session).not.toBe('upstream-fixture-session')
  expect(calls[0]).toEqual({ url: row.url, body: search(), session: null })
  expect((await post(search(), session ?? undefined)).status).toBe(200)
  expect(calls[1]?.session).toBe('upstream-fixture-session')
  expect((await post(search(), 'upstream-fixture-session')).status).toBe(404)
  sessionId = 'fixture-task'
  expect((await post(search(), session ?? undefined)).status).toBe(404)
  expect((await post(search())).status).toBe(200)
  nestedBot = true
  expect((await post(search())).status).toBe(403)
  sessionId = 'fixture-bot'
  stored = { ...row, mexericaQueryRevision: queryRegistrationRevision(row, row.url) }
  expect((await post(search())).status).toBe(403)
  expect(calls).toHaveLength(3)
})

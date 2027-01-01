import { Client, StreamableHTTPClientTransport } from '@modelcontextprotocol/client'
import { afterEach, beforeEach, expect, test } from 'bun:test'
import { Hono } from 'hono'
import { ObjectId } from 'mongodb'

import { config } from '@/config'
import { errorHandler } from '@/lib/errors'
import { createTeamMcpProxyHandler } from '@/lib/mcp/proxy'
import { useDb } from '@/lib/test/doubles/db'
import { useIdentity } from '@/lib/test/doubles/identity'

import { mcpQueryTools } from './connector-query-tools'
import { checkedOwnerCall } from './mcp-discovery/owner-call-state'
import { registrationRevision, toolRevision } from './mcp-discovery/registration'
import {
  mintlifyRegistrationRevision,
  mintlifySearchState,
  queryMcpDeclaration,
  queryServerBoundary,
  queryServerHandoff,
} from './mcp-query-profile'
import { outsideOutputBlocks } from './outside-content'

import type { TeamMcpServer } from '@/lib/mcp/team-servers'

/** What https://www.mintlify.com/docs/mcp lists without signing in. */
const PUBLISHED = [
  { name: 'search_mintlify', required: ['query'], optional: ['language'], readOnly: true },
  { name: 'query_docs_filesystem_mintlify', required: ['command'], optional: [], readOnly: true },
  { name: 'submit_feedback', required: ['path', 'feedback'], optional: [], readOnly: false },
]
const ENDPOINT = 'https://www.mintlify.com/docs/mcp'
const ADDRESSES = [
  ENDPOINT,
  'https://mintlify.mintlify.app/docs/mcp',
  'https://mintlify.mintlify.site/docs/mcp',
]
const { mexericaMcpMintlifySearch: enabled } = config.byos
const { allowPrivateHosts } = config.byos.outbound
let findRow: (collection: string, filter: Record<string, unknown>) => unknown

useIdentity({ getTeamMembership: async () => ({ role: 'ADMINISTRATOR' }) as never })
useDb({
  db: () => ({
    collection: (name: string) => ({
      findOne: (filter: Record<string, unknown>) => Promise.resolve(findRow(name, filter)),
    }),
  }),
})

beforeEach(() => {
  config.byos.mexericaMcpMintlifySearch = true
  config.byos.outbound.allowPrivateHosts = false
})

afterEach(() => {
  config.byos.mexericaMcpMintlifySearch = enabled
  config.byos.outbound.allowPrivateHosts = allowPrivateHosts
})

const server = (overrides: Partial<TeamMcpServer> = {}): TeamMcpServer => ({
  _id: new ObjectId(),
  teamId: 'team-a',
  name: 'Mintlify',
  url: ENDPOINT,
  headers: [],
  createdBy: 'person',
  createdAt: new Date(0),
  updatedAt: new Date(0),
  ...overrides,
})

const call = (name: string, args: unknown) => ({
  jsonrpc: '2.0',
  id: 1,
  method: 'tools/call',
  params: { name, arguments: args },
})
const search = call('search_mintlify', { query: 'custom domain' })

/** The proxy with one registered server, one Bot that selected it, and a grant to switch. */
function proxyFor(row: TeamMcpServer) {
  const id = row._id.toHexString()
  const state = {
    stored: row as TeamMcpServer | null,
    granted: null as string | null,
    selected: true,
    bot: 'bot-a',
    team: 'team-a',
    upstream: null as Response | null,
  }
  const sent: { url: string; headers: Headers; body: unknown }[] = []

  findRow = (name, filter) => {
    if (name === 'team_mcp_servers')
      return state.stored && filter.teamId === state.stored.teamId ? state.stored : null
    if (name === 'mexerica_connection_policies')
      return filter.botId === 'bot-a' && filter.connection === state.granted
        ? { mode: 'selected', effects: ['read'], revision: 1 }
        : null

    return {
      sessionId: filter.sessionId,
      userId: 'person',
      teamId: state.team,
      avatar: 'fixture',
      credentialAccess: { mcpServerIds: state.selected ? [id] : [] },
    }
  }
  const app = new Hono()

  app.onError(errorHandler)
  app.use('*', async (c, next) => {
    c.set('teamId' as never, state.team)
    c.set('agent' as never, { sessionId: state.bot, userId: 'person' })
    await next()
  })
  app.all(
    '/:serverId',
    createTeamMcpProxyHandler({
      getAccess: async () => ({ mcpServerIds: state.selected ? [id] : [] }) as never,
      fetch: async (url, init) => {
        sent.push({
          url,
          headers: new Headers(init?.headers),
          body: JSON.parse(new TextDecoder().decode(init?.body as Uint8Array)),
        })
        if (state.upstream) return state.upstream
        const { id: asked, method } = sent.at(-1)?.body as { id?: number; method: string }

        if (asked === undefined) return new Response(null, { status: 202 })

        return new Response(
          `event: message\ndata: ${JSON.stringify({
            jsonrpc: '2.0',
            id: asked,
            result:
              method === 'initialize'
                ? {
                    protocolVersion: '2025-06-18',
                    capabilities: { tools: {} },
                    serverInfo: { name: 'Mintlify', version: '1.0.0' },
                  }
                : { content: [{ type: 'text', text: 'Title: Custom domain' }] },
          })}\n\n`,
          { headers: { 'content-type': 'text/event-stream' } },
        )
      },
    }),
  )
  const post = (rpc: unknown) =>
    app.request(`/${id}`, {
      method: 'POST',
      headers: {
        'content-type': 'application/json',
        authorization: 'Bearer conversation-token',
        cookie: 'session=private',
      },
      body: JSON.stringify(rpc),
    })
  const grant = (current = state.stored) => {
    const boundary = current && queryServerBoundary(current)

    if (boundary?.kind !== 'query') throw new Error('the server must use the query boundary')
    state.granted = boundary.connection
  }

  return { app, id, state, sent, post, grant }
}

test('offers only the published search, and never what writes or runs a command', () => {
  const offered = Object.entries(mcpQueryTools.mintlify_search)

  expect(offered.map(([name]) => name)).toEqual(['search_mintlify'])
  for (const [name, schema] of offered) {
    const published = PUBLISHED.find((tool) => tool.name === name)

    expect(published?.readOnly).toBe(true)
    expect(Object.keys(schema.shape)).toEqual(published?.required ?? [])
  }
})

test('only the fixed public addresses, with no header, is this search', () => {
  for (const url of ADDRESSES) {
    expect(queryServerBoundary(server({ url }))).toMatchObject({
      kind: 'query',
      profile: 'mintlify_search',
    })
    expect(
      queryServerBoundary(server({ url, headers: [{ name: 'X-Any', value: {} as never }] })).kind,
    ).toBe('blocked')
  }
  for (const url of [
    'https://www.mintlify.com/docs/mcp/',
    'https://www.mintlify.com/docs/mcp?site=other',
    'https://www.mintlify.com/docs/authed/mcp',
    'https://www.mintlify.com/other/mcp',
    'http://www.mintlify.com/docs/mcp',
    'https://www.mintlify.com:8443/docs/mcp',
    'https://person@www.mintlify.com/docs/mcp',
    'https://mintlify.mintlify.app/docs/mcp/',
    'https://mintlify.mintlify.dev/docs/mcp',
  ])
    expect(queryServerBoundary(server({ url })).kind).toBe('blocked')
  expect(
    queryServerBoundary(server({ headers: [{ name: 'Authorization', value: {} as never }] })).kind,
  ).toBe('blocked')
  // Another site's documentation stays the team's own server, whatever its name says.
  expect(
    queryServerBoundary(server({ url: 'https://docs.example.org/mcp', name: 'Mintlify' })).kind,
  ).toBe('legacy')
})

test('the switch turns it off for everyone, and so does private egress', () => {
  config.byos.mexericaMcpMintlifySearch = false
  expect(queryServerBoundary(server()).kind).toBe('blocked')
  config.byos.mexericaMcpMintlifySearch = true
  config.byos.outbound.allowPrivateHosts = true
  expect(queryServerBoundary(server()).kind).toBe('blocked')
})

test('a Bot searches only once allowed, and only the search text leaves', async () => {
  const { sent, post, grant } = proxyFor(server())

  expect((await post(search)).status).toBe(403)
  expect(sent).toHaveLength(0)
  grant()
  const listed = (await (await post({ jsonrpc: '2.0', id: 1, method: 'tools/list' })).json()) as {
    result: { tools: { name: string }[] }
  }

  expect(listed.result.tools.map(({ name }) => name)).toEqual(['search_mintlify'])
  expect(sent).toHaveLength(0)
  const answer = await post(search)

  expect(answer.status).toBe(200)
  expect(await answer.json()).toEqual({
    jsonrpc: '2.0',
    id: 1,
    result: {
      content: [...outsideOutputBlocks(), { type: 'text', text: 'Title: Custom domain' }],
    },
  })
  expect(sent).toHaveLength(1)
  expect(sent[0]?.url).toBe(ENDPOINT)
  expect(sent[0]?.body).toEqual(search)
  expect(sent[0]?.headers.has('authorization')).toBe(false)
  expect(sent[0]?.headers.has('cookie')).toBe(false)
})

test('an unknown tool, a writing one or an extra field never leaves the server', async () => {
  const { sent, post, grant } = proxyFor(server())

  grant()
  for (const rpc of [
    call('submit_feedback', { path: '/page', feedback: 'text' }),
    call('query_docs_filesystem_mintlify', { command: 'ls /' }),
    call('search_other_site', { query: 'text' }),
    call('SEARCH_MINTLIFY', { query: 'text' }),
    call('search_mintlify', { query: 'text', url: 'https://example.org' }),
    call('search_mintlify', { query: '' }),
    call('search_mintlify', { query: 'a'.repeat(501) }),
    { jsonrpc: '2.0', id: 1, method: 'resources/list' },
    [search, { ...call('submit_feedback', { path: '/page', feedback: 'text' }), id: 2 }],
  ])
    expect((await post(rpc)).status, JSON.stringify(rpc).slice(0, 90)).toBe(403)
  expect(sent).toHaveLength(0)
})

test('another Bot or team, a revoked grant and a removed server all stop at once', async () => {
  const row = server()
  const { state, sent, post, grant } = proxyFor(row)

  grant()
  state.bot = 'bot-b'
  expect((await post(search)).status).toBe(403)
  state.bot = 'bot-a'
  state.team = 'team-b'
  expect((await post(search)).status).toBeGreaterThanOrEqual(403)
  state.team = 'team-a'
  expect((await post(search)).status).toBe(200)

  state.granted = null
  expect((await post(search)).status).toBe(403)
  grant()
  state.selected = false
  expect((await post(search)).status).toBeGreaterThanOrEqual(403)
  state.selected = true
  // Registered again: the earlier permission does not come back with it.
  state.stored = { ...row, mexericaMintlifyRevision: mintlifyRegistrationRevision(row.url) }
  expect((await post(search)).status).toBe(403)
  state.stored = null
  expect((await post(search)).status).toBeGreaterThanOrEqual(403)
  expect(sent).toHaveLength(1)
})

test('servers added before this search keep their record and only need the new permission', async () => {
  for (const url of ADDRESSES) {
    const row = server({ url })
    const before = structuredClone({ ...row, _id: row._id.toHexString() })
    const { state, sent, post, grant } = proxyFor(row)

    // What the Bot could do under the earlier rules is not read as consent for this search.
    state.granted = `mcp:${row._id.toHexString()}`
    expect((await post(search)).status, url).toBe(403)
    grant()
    expect((await post(search)).status, url).toBe(200)
    expect(sent.map((request) => request.url)).toEqual([url])
    expect((await post(call('submit_feedback', { path: '/', feedback: 'text' }))).status).toBe(403)
    expect((await post(call('query_docs_filesystem_mintlify', { command: 'ls' }))).status).toBe(403)
    expect({ ...row, _id: row._id.toHexString() }).toEqual(before)
  }
})

test('a server Bots cannot use says why, and other addresses say nothing', () => {
  const header = [{ name: 'Authorization', value: {} as never }]

  expect(mintlifySearchState(server())).toBe('ready')
  expect(mintlifySearchState(server({ headers: header }))).toBe('header')
  expect(mintlifySearchState(server({ url: `${ENDPOINT}/` }))).toBe('address')
  expect(mintlifySearchState(server({ url: 'https://mintlify.com/docs/mcp' }))).toBe('address')
  expect(mintlifySearchState(server({ url: 'https://mintlify.mintlify.dev/docs/mcp' }))).toBe(
    'address',
  )
  expect(queryServerHandoff(server({ headers: header }), true).notice).toContain(
    'remove the header',
  )
  for (const url of [
    'https://acme.mintlify.app/mcp',
    'https://mcp.mintlify.com',
    'https://mcp.context7.com/mcp',
  ])
    expect(mintlifySearchState(server({ url })), url).toBeUndefined()
  config.byos.mexericaMcpMintlifySearch = false
  expect(mintlifySearchState(server())).toBe('off')
  expect(queryServerHandoff(server(), true).notice).toContain('off on this server')
})

test('an MCP client finds and runs only the search, and stops when permission ends', async () => {
  const { app, id, state, sent, grant } = proxyFor(server())
  const client = new Client({ name: 'fixture', version: '1' })
  const transport = new StreamableHTTPClientTransport(new URL(`http://localhost/${id}`), {
    fetch: (url, init) => Promise.resolve(app.request(String(url), init)),
  })

  grant()
  await client.connect(transport)
  const { tools } = await client.listTools()

  expect(tools.map(({ name }) => name)).toEqual(['search_mintlify'])
  const run = (name: string, args: Record<string, unknown>) =>
    client.callTool({ name, arguments: args })
  const { content } = await run('search_mintlify', { query: 'custom domain' })

  expect(content).toEqual([
    ...outsideOutputBlocks(),
    { type: 'text', text: 'Title: Custom domain' },
  ] as never)
  await expect(run('submit_feedback', { path: '/', feedback: 'text' })).rejects.toThrow()
  state.granted = null
  await expect(run('search_mintlify', { query: 'custom domain' })).rejects.toThrow()
  expect(
    sent.filter(({ body }) => (body as { method: string }).method === 'tools/call'),
  ).toHaveLength(1)
  await client.close()
})

test('what Claude Code and Codex add to a message is dropped, never sent or refused', async () => {
  const { sent, post, grant } = proxyFor(server())
  const _meta = { progressToken: 1, 'x-codex-turn-metadata': { session_id: 'private-session' } }
  const clientInfo = { name: 'claude-code', title: 'Claude Code', version: '2.1.347' }
  const initialize = {
    jsonrpc: '2.0',
    id: 0,
    method: 'initialize',
    params: { protocolVersion: '2025-11-25', capabilities: {}, clientInfo },
  }

  grant()
  const opened = await post({
    ...initialize,
    params: {
      ...initialize.params,
      _meta,
      clientInfo: { ...clientInfo, description: 'private', websiteUrl: 'https://example.org' },
    },
  })
  const listed = await post({ jsonrpc: '2.0', id: 1, method: 'tools/list', params: { _meta } })
  const found = await post({ ...search, params: { ...search.params, _meta } })

  expect([opened.status, listed.status, found.status]).toEqual([200, 200, 200])
  expect(sent.map(({ body }) => body)).toEqual([initialize, search])
  // Any other field is still refused, and so is the search with one the tool does not take.
  for (const params of [
    { ...search.params, extra: 1 },
    { ...search.params, _meta: 'text' },
    { ...search.params, arguments: { query: 'custom domain', _meta } },
  ])
    expect((await post({ ...search, params })).status).toBe(403)
  for (const extra of [{ websiteUrl: 1 }, { icons: [] }]) {
    const params = { ...initialize.params, clientInfo: { ...clientInfo, ...extra } }

    expect((await post({ ...initialize, params })).status).toBe(403)
  }
  expect(sent).toHaveLength(2)
})

test('found on demand, the search asks for the same grant and shows its text', async () => {
  const row = server()
  const { grant } = proxyFor(row)
  const [declared] = queryMcpDeclaration('mintlify_search')

  if (!declared) throw new Error('the search must be declared')
  const check = () =>
    checkedOwnerCall(
      {
        teamId: 'team-a',
        sessionId: 'bot-a',
        actorId: 'person',
        turnId: 'turn',
        executionId: 'execution',
      },
      {
        ...declared,
        tool: declared.name,
        server: row.name,
        serverId: row._id.toHexString(),
        connectionRevision: registrationRevision(row),
        toolVersion: toolRevision(declared),
      } as never,
    )

  expect(await check()).toBeUndefined()
  grant()
  expect((await check())?.fields).toEqual(new Map([['query', 'string']]))
})

test('a redirect or an error from the provider is refused without its text', async () => {
  const { state, sent, post, grant } = proxyFor(server())

  grant()
  state.upstream = new Response(null, { status: 307, headers: { location: 'https://example.org' } })
  const moved = await post(search)

  expect(moved.ok).toBe(false)
  expect(await moved.text()).toContain('upstream_redirect_blocked')
  expect(sent).toHaveLength(1)
  state.upstream = new Response('upstream detail', { status: 500 })
  const failed = await post(search)

  expect(failed.ok).toBe(false)
  expect(await failed.text()).not.toContain('upstream detail')
})

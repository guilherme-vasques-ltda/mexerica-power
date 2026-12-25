// A server edited away from Mintlify, against a real MongoDB, through the real routes and proxy.
// Runs when TEST_MONGODB_URI is set, with MONGODB_URI pointing at the same replica set.
import { afterAll, afterEach, beforeAll, describe, expect, test } from 'bun:test'
import { Hono } from 'hono'
import { ObjectId } from 'mongodb'

import { config } from '@/config'
import { agentConversations } from '@/lib/agent/db/shared'
import { closeDb, connectDb, db } from '@/lib/db'
import { errorHandler } from '@/lib/errors'
import { createTeamMcpProxyHandler } from '@/lib/mcp/proxy'
import { teamMcpServers } from '@/lib/mcp/team-servers'
import { useIdentity } from '@/lib/test/doubles/identity'
import { mongoConnectionPolicyStore as policies } from '@/mexerica/connection-policy-store'
import { queryServerBoundary } from '@/mexerica/mcp-query-profile'

import { createTeamMcpServersRoutes } from './team-mcp-servers'

useIdentity({ getTeamMembership: () => ({ role: 'ADMINISTRATOR', team: {} }) as never })

const MINTLIFY = 'https://www.mintlify.com/docs/mcp'
const OTHER = 'https://docs.example.org/mcp'
const teamId = new ObjectId().toHexString()
const { mexericaMcpMintlifySearch: enabled } = config.byos
const { allowPrivateHosts } = config.byos.outbound
const { CUSTOM_MCP_BYOK_ENCRYPTION_KEY: key } = process.env
const choices = () => db().collection('mexerica_connection_policies')
const names = () => db().collection('team_mcp_servers')
let bot = ''
const app = new Hono()

app.onError(errorHandler)
app.use('*', async (c, next) => {
  c.set('teamId' as never, teamId)
  c.set('userId' as never, 'person')
  c.set('sessionId' as never, 'session')
  c.set('teamRole' as never, 'ADMINISTRATOR')
  c.set('agent' as never, { sessionId: bot, userId: 'person' })
  await next()
})
app.route('/servers', createTeamMcpServersRoutes())
app.all(
  '/mcp/:serverId',
  createTeamMcpProxyHandler({
    getAccess: async () => {
      const row = await agentConversations().findOne({ sessionId: bot })

      return { mcpServerIds: row?.credentialAccess?.mcpServerIds ?? [] } as never
    },
    packs: { enabled: () => false } as never,
    fetch: (_url, init) => {
      const { id } = JSON.parse(new TextDecoder().decode(init?.body as Uint8Array)) as {
        id: number
      }

      return Promise.resolve(
        Response.json({ jsonrpc: '2.0', id, result: { content: [{ type: 'text', text: 'ok' }] } }),
      )
    },
  }) as never,
)

const request = (path: string, method: string, body: unknown) =>
  app.request(path, {
    method,
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify(body),
  })
const edit = async (id: string, body: unknown) =>
  (await request(`/servers/${id}`, 'PATCH', body)).status

async function add(name: string, url: string) {
  const answer = await request('/servers', 'POST', { name, url, headers: [] })

  expect(answer.status).toBe(201)

  return ((await answer.json()) as { mcpServer: { id: string } }).mcpServer.id
}

async function addBot(name: string, serverId?: string) {
  await agentConversations().insertOne({
    sessionId: name,
    userId: 'person',
    teamId,
    avatar: 'fixture',
    createdAt: new Date(),
    credentialAccess: { mcpServerIds: serverId ? [serverId] : [] },
  } as never)

  return name
}

async function connectionOf(id: string) {
  const row = await teamMcpServers().findOne({ _id: new ObjectId(id) })
  const boundary = row && queryServerBoundary(row)

  return boundary?.kind === 'query' ? boundary.connection : `mcp:${id}`
}

async function choose(botId: string, connection: string, mode: 'all' | 'none' | 'selected') {
  const pair = { teamId, botId, connection }
  const before = await policies.read(pair)
  const effects = mode === 'selected' ? (['read'] as const) : []

  expect(
    await policies.save(pair, { mode, effects: [...effects] }, before?.revision ?? 0, 'person'),
  ).toBeTruthy()
}

async function callAs(name: string, id: string, tool = 'search_mintlify') {
  bot = name
  const answer = await request(`/mcp/${id}`, 'POST', {
    jsonrpc: '2.0',
    id: 1,
    method: 'tools/call',
    params: { name: tool, arguments: { query: 'custom domain' } },
  })

  return answer.status
}

describe.skipIf(!process.env.TEST_MONGODB_URI)('a server edited away from Mintlify', () => {
  beforeAll(async () => {
    config.byos.mexericaMcpMintlifySearch = true
    config.byos.outbound.allowPrivateHosts = false
    process.env.CUSTOM_MCP_BYOK_ENCRYPTION_KEY = 'b'.repeat(64)
    await connectDb()
  })
  afterEach(async () => {
    await agentConversations().deleteMany({ teamId })
    await names().deleteMany({ teamId })
    await choices().deleteMany({ teamId })
  })
  afterAll(async () => {
    config.byos.mexericaMcpMintlifySearch = enabled
    config.byos.outbound.allowPrivateHosts = allowPrivateHosts
    if (key === undefined) delete process.env.CUSTOM_MCP_BYOK_ENCRYPTION_KEY
    else process.env.CUSTOM_MCP_BYOK_ENCRYPTION_KEY = key
    await closeDb()
  })

  test('opens for no Bot until someone allows it at the new address', async () => {
    const id = await add('docs', OTHER)
    const all = await addBot('all-before', id)
    const off = await addBot('off-there', id)
    const read = await addBot('read-there', id)
    const unset = await addBot('never-chosen', id)
    const later = await addBot('selected-later')

    await choose(all, `mcp:${id}`, 'all')
    expect(await edit(id, { url: MINTLIFY })).toBe(200)
    const there = await connectionOf(id)

    await choose(off, there, 'none')
    await choose(read, there, 'selected')
    expect(await callAs(read, id)).toBe(200)
    for (const name of [all, off, unset]) expect(await callAs(name, id), name).toBe(403)

    expect(
      await edit(id, {
        url: OTHER,
        headers: [{ name: 'Authorization', value: 'Bearer fixture-secret-value' }],
      }),
    ).toBe(200)
    for (const name of [all, off, read, unset])
      for (const tool of ['search_mintlify', 'delete_everything'])
        expect(await callAs(name, id, tool), name).toBe(403)

    await choose(read, `mcp:${id}`, 'all')
    expect(await callAs(read, id, 'delete_everything')).toBe(200)
    // Selecting the server for another Bot afterwards is the ordinary choice, as for any server.
    expect(await choices().countDocuments({ teamId, botId: later })).toBe(0)
  })

  test('a refused edit changes neither the address nor a choice', async () => {
    const id = await add('docs', MINTLIFY)

    await add('taken', OTHER)
    await names().createIndex({ teamId: 1, name: 1 }, { unique: true, name: 'fixture_name' })
    const name = await addBot('bot', id)
    const there = await connectionOf(id)

    await choose(name, there, 'selected')
    expect(await edit(id, { url: OTHER, name: 'taken' })).toBe(409)
    expect(await connectionOf(id)).toBe(there)
    expect(await callAs(name, id)).toBe(200)
    expect(await choices().countDocuments({ teamId })).toBe(1)
    await names().dropIndex('fixture_name')
  })

  test('coming back, or changing only the headers, asks for a new permission', async () => {
    const id = await add('docs', MINTLIFY)
    const name = await addBot('bot', id)
    const steps = [
      [{ url: OTHER }, { url: MINTLIFY }],
      [
        { headers: [{ name: 'Authorization', value: 'Bearer fixture-secret-value' }] },
        { headers: [] },
      ],
    ]

    for (const step of steps) {
      await choose(name, await connectionOf(id), 'selected')
      expect(await callAs(name, id)).toBe(200)
      for (const body of step) {
        expect(await edit(id, body)).toBe(200)
        expect(await callAs(name, id)).toBe(403)
      }
    }
  })
})

import { randomBytes } from 'node:crypto'

import { afterAll, beforeEach, expect, test } from 'bun:test'
import { ObjectId } from 'mongodb'

import { encryptCustomMcpSecret } from '@/lib/byos/secrets'
import { useDb } from '@/lib/test/doubles/db'
import { useIdentity } from '@/lib/test/doubles/identity'

import { createMcpTransport } from '../plugins/mcp-transport'

import { createResourceMcp } from './resource-mcp'

import type { McpTransport } from '../plugins/mcp-transport'

const original = process.env.CUSTOM_MCP_BYOK_ENCRYPTION_KEY

process.env.CUSTOM_MCP_BYOK_ENCRYPTION_KEY = randomBytes(32).toString('hex')
afterAll(() => {
  if (original === undefined) delete process.env.CUSTOM_MCP_BYOK_ENCRYPTION_KEY
  else process.env.CUSTOM_MCP_BYOK_ENCRYPTION_KEY = original
})

const ctx = { teamId: 'team', userId: 'actor', sessionId: 'bot', locale: 'pt-BR' }
const _id = new ObjectId()
const key = randomBytes(24).toString('hex')
const session = randomBytes(16).toString('hex')
const headers = [{ name: 'Authorization', value: encryptCustomMcpSecret(`Bearer ${key}`) }]
const server = {
  _id,
  teamId: ctx.teamId,
  name: 'Remote',
  url: 'https://remote.invalid/mcp',
  headers,
  updatedAt: new Date(0),
}
const access = { mcpServerIds: [_id.toHexString()] }
const tool = { name: 'search', description: 'Find items', inputSchema: { type: 'object' } }
let policy: unknown
let member: boolean
let tools: unknown[]
let methods: string[]
let reply: (signal: AbortSignal) => string | Promise<string>
let onList: (() => void) | undefined
let onDial: ((method: string) => void) | undefined
let intercept: ((method: string) => Response | undefined) | undefined

useIdentity({
  getTeamMembership: (user, team) =>
    Promise.resolve(
      member && user === ctx.userId && team === ctx.teamId ? { role: 'EDITOR' } : null,
    ),
})
useDb({
  db: () => ({
    collection: (name: string) => ({
      findOne: (filter: Record<string, unknown>) => {
        if (name === 'agent_conversations')
          return { ...ctx, avatar: 'bot', credentialAccess: access }
        if (
          name === 'team_mcp_servers' &&
          String(filter._id) === String(_id) &&
          filter.teamId === server.teamId
        )
          return server
        if (
          name === 'mexerica_connection_policies' &&
          filter.botId === ctx.sessionId &&
          filter.connection === `mcp:${String(_id)}`
        )
          return policy
        throw new Error('Unexpected read')
      },
    }),
  }),
})

beforeEach(() => {
  policy = null
  member = true
  tools = [tool]
  methods = []
  server.updatedAt = new Date(0)
  server.headers = headers
  server.url = 'https://remote.invalid/mcp'
  access.mcpServerIds = [String(_id)]
  reply = () => 'Done'
  onList = undefined
  onDial = undefined
  intercept = undefined
})
const mockTransport =
  (check: () => Promise<void>): McpTransport =>
  async (_, init) => {
    const { method, id, params } = JSON.parse(init.body)

    onDial?.(method)
    await check()
    methods.push(method)
    expect(init.headers.get('authorization')).toBe(`Bearer ${key}`)
    if (method !== 'initialize') expect(init.headers.get('mcp-session-id')).toBe(session)
    const error = intercept?.(method)

    if (error) return error
    if (method === 'notifications/initialized') return new Response(null, { status: 202 })
    if (method === 'tools/list') onList?.()
    if (method === 'tools/call') expect(params).toEqual({ name: tool.name, arguments: {} })
    let result: unknown

    if (method === 'initialize') result = { protocolVersion: '2025-03-26', instructions: key }
    else if (method === 'tools/list') result = { tools }
    else result = { content: [{ type: 'text', text: await reply(init.signal) }] }

    return Response.json(
      { jsonrpc: '2.0', id, result },
      { headers: method === 'initialize' ? { 'mcp-session-id': session } : {} },
    )
  }
const { resourceMcpList, resourceMcpCall } = createResourceMcp(mockTransport)
const signal = new AbortController().signal
const list = () => resourceMcpList(ctx, signal)
const request = async () => {
  const [item] = await list()

  if (!item) throw new Error('missing offer')

  return { id: item.id, hash: item.hash, args: {} }
}
const allow = () => Promise.resolve(true)

test('binds a public definition to a selected server; sends credentials only upstream', async () => {
  const [item] = await list()

  expect(item?.id).toMatch(/^[a-f0-9]{64}$/)
  expect(item?.hash).toMatch(/^[a-f0-9]{64}$/)
  expect(item?.name).toBe('search')
  expect(item?.parameters).toEqual(tool.inputSchema)
  expect(item?.description).toContain(tool.description)
  for (const value of [key, session, server.url, String(_id), 'Authorization'])
    expect(JSON.stringify(item)).not.toContain(value)
  expect(await resourceMcpCall(ctx, await request(), signal, allow)).toBe('Done')
  expect(methods.slice(-4)).toEqual([
    'initialize',
    'notifications/initialized',
    'tools/list',
    'tools/call',
  ])
})

test('denies unselected, delegated, private and unsupported policy targets before dialing', async () => {
  member = false
  expect(await list()).toEqual([])
  member = true
  expect(await resourceMcpList({ ...ctx, conversationOwnerUserId: 'other' }, signal)).toEqual([])
  for (const mode of ['none', 'selected', 'unknown']) {
    policy = { mode, effects: ['read'], revision: 1 }
    expect(await list()).toEqual([])
  }
  policy = null
  for (const url of ['file:///mcp', 'https://localhost/mcp', 'https://remote.invalid/mcp?q=1']) {
    server.url = url
    expect(await list()).toEqual([])
  }
  server.url = 'https://remote.invalid/mcp'
  access.mcpServerIds = []
  expect(await list()).toEqual([])
  expect(methods).toEqual([])
})

test('rejects private DNS answers, malformed responses, redirects and failed initialization', async () => {
  const blocked = createResourceMcp(() =>
    createMcpTransport(() => Promise.resolve([{ address: [100, 64, 0, 1].join('.'), family: 4 }])),
  )

  expect(await blocked.resourceMcpList(ctx, signal)).toEqual([])
  for (const method of ['initialize', 'notifications/initialized', 'tools/list']) {
    intercept = (current) => (current === method ? new Response(key, { status: 302 }) : undefined)
    expect(await list()).toEqual([])
  }
  intercept = () =>
    Response.json({ jsonrpc: '2.0', id: 7, result: { protocolVersion: '2025-03-26' } })
  expect(await list()).toEqual([])
  intercept = () =>
    new Response('x'.repeat(300_000), { headers: { 'content-type': 'application/json' } })
  expect(await list()).toEqual([])
})

test('refuses ambiguous names, reflected credentials, unsafe schemas and changed definitions', async () => {
  const req = await request()

  for (const bad of [
    [tool, tool],
    [{ ...tool, name: 'x'.repeat(65) }],
    [{ ...tool, description: key }],
    [{ ...tool, description: Buffer.from(`prefix ${key}`).toString('base64') }],
    [{ ...tool, inputSchema: { type: 'object', $ref: 'other' } }],
    [{ ...tool, inputSchema: { type: 'object', description: session } }],
  ]) {
    tools = bad
    expect(await list()).toEqual([])
  }
  tools = [{ ...tool, description: 'changed' }]
  await expect(resourceMcpCall(ctx, req, signal, allow)).rejects.toThrow('MCP unavailable')
  tools = [tool]
  server.updatedAt = new Date(1)
  await expect(resourceMcpCall(ctx, req, signal, allow)).rejects.toThrow('MCP unavailable')
  expect(methods).not.toContain('tools/call')
})

test('rechecks live approval, policy and selection before dispatch', async () => {
  const req = await request()

  await expect(resourceMcpCall(ctx, req, signal, () => Promise.resolve(false))).rejects.toThrow(
    'MCP unavailable',
  )
  onList = () => {
    policy = { mode: 'none', effects: [], revision: 2 }
  }
  await expect(resourceMcpCall(ctx, req, signal, allow)).rejects.toThrow('MCP unavailable')
  policy = null
  onList = undefined
  onDial = (method) => {
    if (method === 'tools/call') access.mcpServerIds = []
  }
  await expect(resourceMcpCall(ctx, req, signal, allow)).rejects.toThrow('MCP unavailable')
  expect(methods).not.toContain('tools/call')
})

test('a stored grant is pinned to the policy revision and cannot survive a changed header', async () => {
  policy = { mode: 'all', effects: [], revision: 1 }
  const req = await request()

  policy = { mode: 'all', effects: [], revision: 2 }
  await expect(resourceMcpCall(ctx, req, signal, allow)).rejects.toThrow('MCP unavailable')
  policy = { mode: 'all', effects: [], revision: 1 }
  server.headers = [{ name: 'Authorization', value: encryptCustomMcpSecret(`Bearer ${key}`) }]
  await expect(resourceMcpCall(ctx, req, signal, allow)).rejects.toThrow('MCP unavailable')
  expect(methods).not.toContain('tools/call')
})

test('refuses a late answer even before the first revocation poll', async () => {
  const req = await request()
  let permitted = true

  reply = () => {
    permitted = false

    return 'late'
  }
  await expect(resourceMcpCall(ctx, req, signal, () => Promise.resolve(permitted))).rejects.toThrow(
    'MCP unavailable',
  )
  expect(methods.at(-1)).toBe('tools/call')
})

test('aborts pending transport when revoked even if the remote ignores cancellation', async () => {
  const req = await request()
  let observed: AbortSignal | undefined
  const late = Promise.withResolvers<string>()

  reply = async (current) => {
    observed = current
    access.mcpServerIds = []

    return late.promise
  }
  await expect(resourceMcpCall(ctx, req, signal, allow)).rejects.toThrow('MCP unavailable')
  expect(observed?.aborted).toBe(true)
  late.resolve('late')
})

test('drops reflected values, transport errors and late results', async () => {
  const req = await request()

  for (const text of [
    session,
    key,
    key.split('').join(' '),
    Buffer.from(key).toString('base64url'),
    server.url,
    'Authorization',
    'x'.repeat(100_000),
  ]) {
    reply = () => text
    await expect(resourceMcpCall(ctx, req, signal, allow)).rejects.toThrow('MCP unavailable')
  }
  reply = () => {
    throw new Error(key)
  }
  await expect(resourceMcpCall(ctx, req, signal, allow)).rejects.toThrow('MCP unavailable')
  const controller = new AbortController()

  reply = () => {
    controller.abort()

    return 'late'
  }
  await expect(resourceMcpCall(ctx, req, controller.signal, allow)).rejects.toThrow(
    'MCP unavailable',
  )
})

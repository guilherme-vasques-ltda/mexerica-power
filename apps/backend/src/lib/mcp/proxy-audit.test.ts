// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
import { afterAll, beforeEach, describe, expect, test } from 'bun:test'
import { Hono } from 'hono'
import { ObjectId } from 'mongodb'

import { config } from '@/config'
import { encryptCustomMcpSecret } from '@/lib/byos/secrets'
import { errorHandler } from '@/lib/errors'
import { OutboundBlockedError } from '@/lib/net/safe-outbound'
import { useDb } from '@/lib/test/doubles/db'
import { withOrdinaryCatalogForward } from '@/mexerica/mcp-discovery/forward-scope'
import { auditNativeTools } from '@/mexerica/mcp-call-audit/native'
import { readOrdinaryReply } from '@/mexerica/mcp-discovery/ordinary-reply'

const recorded: Record<string, unknown>[] = []

import { useDownloadHandoffRateLimit } from '@/lib/test/doubles/download-handoff-rate-limit'
import { useNoBotPacks } from '@/lib/test/no-bot-packs'

useDownloadHandoffRateLimit({ consumeQuota: () => Promise.resolve('allowed') })

const { createTeamMcpProxyHandler } = await import('./proxy')

import type { TeamMcpServer } from './team-servers'
import type { EncryptedSecret } from '@/lib/byos/secrets'

process.env.CUSTOM_MCP_BYOK_ENCRYPTION_KEY = 'b'.repeat(64)

const SECRET = 'Bearer upstream-s3cret-value'
const BROKEN: EncryptedSecret = {
  v: 1,
  alg: 'A256GCM',
  keyId: 'nope',
  iv: 'aaaa',
  authTag: 'aaaa',
  ciphertext: 'aaaa',
}

type Doc = Record<string, unknown>
const rows: Doc[] = []

useDb({
  db: () => ({
    collection: (name: string) => ({
      insertOne: async (doc: Doc) => {
        if (name === 'mexerica_mcp_call_audit') recorded.push(doc)
      },
      findOne: async (filter: Doc) =>
        rows.find((doc) =>
          Object.entries(filter).every(([field, want]) => String(doc[field]) === String(want)),
        ) ?? null,
    }),
  }),
})

const allowPrivateHosts = config.byos.outbound.allowPrivateHosts

function serverDoc(overrides: Partial<TeamMcpServer> = {}): TeamMcpServer {
  return {
    _id: new ObjectId(),
    teamId: 'team-1',
    name: 'homelab',
    url: 'https://mcp.example.com/mcp',
    headers: [{ name: 'Authorization', value: encryptCustomMcpSecret(SECRET) }],
    createdBy: 'admin-1',
    createdAt: new Date(0),
    updatedAt: new Date(0),
    ...overrides,
  }
}

function makeApp(options: {
  selectedIds: string[]
  fetch: NonNullable<Parameters<typeof createTeamMcpProxyHandler>[0]>['fetch']
  discovery?: NonNullable<NonNullable<Parameters<typeof createTeamMcpProxyHandler>[0]>['discovery']>
  ordinaryTransport?: NonNullable<
    NonNullable<Parameters<typeof createTeamMcpProxyHandler>[0]>['ordinaryTransport']
  >
}) {
  const app = new Hono()

  app.onError(errorHandler)
  app.use('*', async (c, next) => {
    c.set('teamId' as never, 'team-1')
    c.set('userId' as never, 'admin-1')
    c.set('agent' as never, { userId: 'admin-1', sessionId: 'conv-1' })
    await next()
  })
  const handler = createTeamMcpProxyHandler({
    fetch: options.fetch,
    discovery: options.discovery,
    ordinaryTransport: options.ordinaryTransport,
    getAccess: async () =>
      ({
        mcpServerIds: options.selectedIds,
      }) as never,
  })

  app.post('/mcp-servers/:serverId', handler)
  app.get('/mcp-servers/:serverId', handler)
  app.delete('/mcp-servers/:serverId', handler)

  return app
}

const audit = config.mexericaMcpCallAudit
const wasEnabled = audit.enabled
const hadRedis = config.redis.enabled

beforeEach(() => {
  rows.length = 0
  recorded.length = 0
  audit.enabled = true
  config.redis.enabled = true
  config.byos.outbound.allowPrivateHosts = false
})

afterAll(() => {
  audit.enabled = wasEnabled
  config.redis.enabled = hadRedis
  config.byos.outbound.allowPrivateHosts = allowPrivateHosts
})

const KEY = 'sk-fixture-SECRET-ARGUMENT'
const callBody = JSON.stringify({
  jsonrpc: '2.0',
  id: 'c1',
  method: 'tools/call',
  params: { name: 'list_invoices', arguments: { api_key: KEY } },
})

async function run(upstream: () => Promise<Response> | Response, requestBody = callBody) {
  const server = serverDoc({ name: 'billing' })
  const app = makeApp({
    selectedIds: [server._id.toHexString()],
    fetch: async () => upstream(),
  })

  rows.push(server)
  const res = await app.request(`/mcp-servers/${server._id.toHexString()}`, {
    method: 'POST',
    body: requestBody,
  })

  await res.text()
  await new Promise((resolve) => setTimeout(resolve, 15))

  return server
}

useNoBotPacks()

describe('external servers are not audited', () => {
  const upstream = () =>
    new Response(JSON.stringify({ jsonrpc: '2.0', id: 'c1', result: { content: [] } }), {
      headers: { 'Content-Type': 'application/json' },
    })

  async function call(enabled: boolean) {
    audit.enabled = enabled
    recorded.length = 0
    const server = serverDoc({ name: 'billing' })
    const app = makeApp({ selectedIds: [server._id.toHexString()], fetch: async () => upstream() })

    rows.push(server)
    const res = await app.request(`/mcp-servers/${server._id.toHexString()}`, {
      method: 'POST',
      body: callBody,
    })
    const text = await res.text()

    await new Promise((resolve) => setTimeout(resolve, 15))

    return { status: res.status, text, type: res.headers.get('content-type') }
  }

  test('a tools/call writes nothing and the reply is the same with the flag on or off', async () => {
    const on = await call(true)

    expect(recorded).toHaveLength(0)
    const off = await call(false)

    expect(recorded).toHaveLength(0)
    expect(on).toEqual(off)
  })

  test('the same holds with no shared write limit', async () => {
    config.redis.enabled = false
    await call(true)
    expect(recorded).toHaveLength(0)
  })
})

describe('native tools are still audited', () => {
  test('a native call writes one row without arguments or content', async () => {
    const tools = auditNativeTools(
      {
        search_tasks: async (_args: Record<string, unknown>) => ({
          content: [{ text: 'PRIVATE' }],
        }),
      },
      { teamId: 'team-1', sessionId: 'conv-1', serverKind: 'native', serverId: 'native-tools' },
      {
        enabled: true,
        record: async (input) => {
          recorded.push(input as Doc)
        },
      },
    )

    await tools.search_tasks({ api_key: KEY })
    await new Promise((resolve) => setTimeout(resolve, 15))
    expect(recorded).toHaveLength(1)
    expect(recorded[0]).toMatchObject({
      status: 'ok',
      toolName: 'search_tasks',
      serverKind: 'native',
    })
    expect(JSON.stringify(recorded)).not.toContain('PRIVATE')
    expect(JSON.stringify(recorded)).not.toContain('api_key')
  })
})

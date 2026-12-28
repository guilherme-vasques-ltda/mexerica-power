import { describe, expect, test } from 'bun:test'
import { Hono } from 'hono'
import { ObjectId } from 'mongodb'

import { encryptCustomMcpSecret } from '@/lib/byos/secrets'
import { errorHandler } from '@/lib/errors'
import { cliTokenDenied } from '@/lib/identity/cli-token-access'

import { createMemoryElicitationStore } from './elicitation-store'
import { clearMcpPromptsCacheForTest } from './prompts-client'
import { createMcpExtrasRoutes } from './routes'

import type { TeamMcpServer } from '@/lib/mcp/team-servers'

process.env.CUSTOM_MCP_BYOK_ENCRYPTION_KEY = 'c'.repeat(64)

const TEAM_ID = '64b5f1c2e4b0a1d2c3e4f500'
const SERVER_ID = new ObjectId('64b5f1c2e4b0a1d2c3e4f511')
const OTHER_SERVER_ID = new ObjectId('64b5f1c2e4b0a1d2c3e4f522')

function makeServer(overrides: Partial<TeamMcpServer> = {}): TeamMcpServer {
  return {
    _id: SERVER_ID,
    teamId: TEAM_ID,
    name: 'github',
    url: 'https://mcp.example.com/mcp',
    headers: [{ name: 'Authorization', value: encryptCustomMcpSecret('Bearer secret') }],
    createdBy: 'user-1',
    createdAt: new Date(100),
    updatedAt: new Date(100),
    ...overrides,
  }
}

function makeTestApp(
  options: {
    userId?: string
    sessionId?: string
    cliToken?: unknown
    agentRun?: unknown
    selectedIds?: string[]
    servers?: TeamMcpServer[]
    store?: ReturnType<typeof createMemoryElicitationStore>
    enforcePolicy?: () => Promise<boolean>
    listPrompts?: () => Promise<never[]>
    getPrompt?: () => Promise<{ text: string; omitted: number; truncated: boolean }>
  } = {},
) {
  const store = options.store ?? createMemoryElicitationStore()
  const app = new Hono()

  app.onError(errorHandler)
  app.use('*', async (c, next) => {
    c.set('userId' as never, options.userId ?? 'user-1')
    if (options.sessionId !== undefined) c.set('sessionId' as never, options.sessionId)
    if (options.cliToken !== undefined) c.set('cliToken' as never, options.cliToken)
    if (options.agentRun !== undefined) c.set('agentRun' as never, options.agentRun)
    await next()
  })

  app.route(
    '/agent',
    createMcpExtrasRoutes({
      store,
      resolveScope: async (_c, uid, convId) =>
        convId === 'conv-1' && uid !== 'denied'
          ? {
              teamId: TEAM_ID,
              botId: 'conv-1',
              mcpServerIds: options.selectedIds ?? [SERVER_ID.toHexString()],
            }
          : null,
      findServers: async () => options.servers ?? [makeServer()],
      decryptSecret: (s) => (s ? 'Bearer secret' : ''),
      enforcePolicy: options.enforcePolicy ?? (async () => true),
      listPrompts:
        options.listPrompts ??
        (async () =>
          [
            {
              serverId: SERVER_ID.toHexString(),
              serverName: 'github',
              name: 'review',
              arguments: [{ name: 'pr', required: true }],
            },
          ] as never),
      getPrompt:
        options.getPrompt ??
        (async () => ({ text: 'Expanded prompt text', omitted: 0, truncated: false })),
      now: () => 10_000,
    }),
  )

  return { app, store }
}

describe('mcp-extras routes', () => {
  test('blocks cliToken, agentRun, missing session, and cross-actor elicitation responses', async () => {
    const store = createMemoryElicitationStore()
    const created = await store.create({
      teamId: TEAM_ID,
      sessionId: 'conv-1',
      actorUserId: 'user-1',
      conversationOwnerUserId: 'user-1',
      serverId: SERVER_ID.toHexString(),
      serverName: 'github',
      mode: 'form',
      message: 'Fill repo',
      fields: [{ key: 'repo', type: 'string', label: 'Repo', description: '', required: true }],
      ttlMs: 60_000,
    })

    const noSess = makeTestApp({ store })
    const resNoSess = await noSess.app.request('/agent/conversations/conv-1/mcp-elicitations')

    expect(resNoSess.status).toBe(403)
    expect(resNoSess.headers.get('cache-control')).toBe('no-store')

    const cliApp = makeTestApp({ store, sessionId: 'sess-1', cliToken: { kind: 'personal' } })

    expect((await cliApp.app.request('/agent/conversations/conv-1/mcp-elicitations')).status).toBe(
      403,
    )

    const runApp = makeTestApp({ store, sessionId: 'sess-1', agentRun: { id: 'run-1' } })

    expect((await runApp.app.request('/agent/conversations/conv-1/mcp-elicitations')).status).toBe(
      403,
    )

    const otherUser = makeTestApp({ store, sessionId: 'sess-2', userId: 'user-2' })
    const resOther = await otherUser.app.request(
      `/agent/conversations/conv-1/mcp-elicitations/${created._id}/respond`,
      {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ action: 'accept', content: { repo: 'a' } }),
      },
    )

    expect(resOther.status).toBe(403)

    const owner = makeTestApp({ store, sessionId: 'sess-1', userId: 'user-1' })
    const resBadField = await owner.app.request(
      `/agent/conversations/conv-1/mcp-elicitations/${created._id}/respond`,
      {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ action: 'accept', content: {} }),
      },
    )

    expect(resBadField.status).toBe(400)

    for (const body of ['{"a', '{"\\x":1}']) {
      const malformed = await owner.app.request(
        `/agent/conversations/conv-1/mcp-elicitations/${created._id}/respond`,
        { method: 'POST', headers: { 'content-type': 'application/json' }, body },
      )

      expect(malformed.status).toBe(400)
    }

    const resOk = await owner.app.request(
      `/agent/conversations/conv-1/mcp-elicitations/${created._id}/respond`,
      {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ action: 'accept', content: { repo: 'mexerica', extra: 'drop' } }),
      },
    )

    expect(resOk.status).toBe(200)
    expect((await store.get(TEAM_ID, 'conv-1', created._id))?.content).toEqual({ repo: 'mexerica' })
  })

  test('enforces body size cap, server selection, and connection policy on prompts', async () => {
    clearMcpPromptsCacheForTest()
    let policyCalled = false
    const { app } = makeTestApp({
      sessionId: 'sess-1',
      selectedIds: [SERVER_ID.toHexString()],
      enforcePolicy: async () => {
        policyCalled = true

        return true
      },
    })

    const listRes = await app.request('/agent/conversations/conv-1/mcp-prompts')

    expect(listRes.status).toBe(200)
    expect(listRes.headers.get('cache-control')).toBe('no-store')
    expect(await listRes.json()).toMatchObject({
      version: 1,
      prompts: [{ serverName: 'github', name: 'review' }],
    })

    const unselectedRes = await app.request(
      `/agent/conversations/conv-1/mcp-prompts/${OTHER_SERVER_ID.toHexString()}/review`,
      { method: 'POST', body: JSON.stringify({ arguments: { pr: '1' } }) },
    )

    expect(unselectedRes.status).toBe(403)

    const oversized = await app.request(
      `/agent/conversations/conv-1/mcp-prompts/${SERVER_ID.toHexString()}/review`,
      {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ arguments: { pr: 'a'.repeat(35_000) } }),
      },
    )

    expect(oversized.status).toBe(413)

    const getRes = await app.request(
      `/agent/conversations/conv-1/mcp-prompts/${SERVER_ID.toHexString()}/review`,
      {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ arguments: { pr: '99' } }),
      },
    )

    expect(getRes.status).toBe(200)
    expect(policyCalled).toBe(true)
    expect(await getRes.json()).toMatchObject({
      version: 1,
      text: 'Expanded prompt text',
    })
  })

  test('cliTokenDenied blocks personal, agent, run, and bot tokens on all mcp-extras routes', () => {
    const paths = [
      ['GET', '/agent/conversations/s1/mcp-elicitations'],
      ['POST', '/agent/conversations/s1/mcp-elicitations/e1/respond'],
      ['GET', '/agent/conversations/s1/mcp-prompts'],
      ['POST', '/agent/conversations/s1/mcp-prompts/srv1/prompt1'],
    ] as const

    for (const [method, path] of paths) {
      expect(cliTokenDenied({ kind: 'personal' }, method, path)).not.toBeNull()
      expect(cliTokenDenied({ kind: 'agent' }, method, path)).not.toBeNull()
      expect(cliTokenDenied({ kind: 'run' }, method, path)).not.toBeNull()
      expect(cliTokenDenied({ kind: 'personal', botSessionId: 'b1' }, method, path)).not.toBeNull()
    }
  })
})

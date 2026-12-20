import { afterAll, beforeAll, describe, expect, test } from 'bun:test'
import { Hono } from 'hono'
import { ObjectId } from 'mongodb'

import { config } from '@/config'
import { getSessionBypass, setSessionBypass } from '@/lib/agent/auto-mode/store'
import { agentConversations } from '@/lib/agent/db/shared'
import {
  mintPreviewMcpToken,
  scopedPathAllowed,
  verifyPreviewMcpToken,
} from '@/lib/claude-code-preview/mcp-token'
import { closeDb, connectDb, db, withTransaction } from '@/lib/db'
import { errorHandler } from '@/lib/errors'
import { userSessions } from '@/lib/identity/sessions'
import { assembleConversationMcpServers } from '@/lib/mcp/session-servers'
import { ANTIGRAVITY_NUPHOS_RESERVE } from '@/lib/mcp/declaration-budget'
import { createTeamMcpProxyHandler } from '@/lib/mcp/proxy'
import { teamMcpServers } from '@/lib/mcp/team-servers'
import { useIdentity } from '@/lib/test/doubles/identity'
import { useTokenRevocation } from '@/lib/test/doubles/token-revocation'
import {
  closeConnectionPolicy,
  ensureConnectionPolicyIndexes,
  mongoConnectionPolicyStore,
} from '@/mexerica/connection-policy-store'
import { outsideOutputBlocks } from '@/mexerica/outside-content'
import { permissionAfterPluginRead } from '@/mexerica/plugins/turn-guard'

import {
  CATALOG_EXTERNAL_READS,
  eraseCatalogExternalReadsForTeam,
  externalReadRevision,
} from './external-read'
import { createOwnerCatalogTurn } from './owner-turn'
import { eraseDiscoveryPresentationsForTeam } from './presentation-store'
import { createRuntimeCatalog } from './runtime-catalog'

import type { TeamMcpProxyDeps } from '@/lib/mcp/proxy'
import type { TeamAuthVariables } from '@/middleware/auth'
import type { AgentVars } from '@/routes/agent-sessions/shared'

const oid = () => new ObjectId().toHexString()
const teamId = oid()
const actorId = oid()
const sessionId = oid()
const turnId = oid()
const signInId = new ObjectId()
const upstreamSession = 'fixture-server-session'
const appAuth = 'Bearer fixture-human'
const path = `/${sessionId}/teams/${teamId}/mcp-servers`
const row = {
  _id: new ObjectId(),
  name: 'Library',
  teamId,
  url: 'https://library.example/mcp',
  headers: [],
  createdBy: actorId,
  createdAt: new Date(0),
  updatedAt: new Date(0),
}
const serverId = row._id.toHexString()
const pair = { teamId, botId: sessionId, connection: `mcp:${serverId}` }
const upstreamTool = {
  name: 'find_records',
  description: 'Ordinary external lookup',
  inputSchema: { type: 'object' },
}
const init = config.localStack
let token: string
let description = upstreamTool.description
let challenge = false
let challengeOnCall = false
let reflectRemoteSession = false
let duringLookup: undefined | (() => Promise<void>)
const upstreamCalls: unknown[] = []
const steps: { method: string; session: string | null; version: string | null }[] = []

const runtime = createRuntimeCatalog()
const app = new Hono<{ Variables: AgentVars & TeamAuthVariables }>()
const replies = (id: unknown, result: object) =>
  Response.json({ jsonrpc: '2.0', id, result }, { headers: { 'mcp-session-id': upstreamSession } })
const fixture: TeamMcpProxyDeps = {
  discovery: runtime.open,
  fetch: (_, init) => {
    const headers = new Headers(init?.headers)
    const message = JSON.parse(new TextDecoder().decode(init?.body as Uint8Array)) as {
      method: string
      id?: number
    }

    steps.push({
      method: message.method,
      session: headers.get('mcp-session-id'),
      version: headers.get('mcp-protocol-version'),
    })
    if (message.method === 'initialize') {
      return Promise.resolve(
        challenge
          ? new Response('fixture-private-challenge', {
              status: 401,
              headers: { 'WWW-Authenticate': 'Bearer fixture-provider-secret' },
            })
          : replies(message.id, { protocolVersion: '2025-06-18' }),
      )
    }
    if (message.method === 'notifications/initialized')
      return Promise.resolve(new Response(null, { status: 202 }))
    if (message.method === 'tools/list') {
      expect(headers.get('mcp-session-id')).toBe(upstreamSession)
      expect(headers.get('mcp-protocol-version')).toBe('2025-06-18')

      return Promise.resolve(replies(message.id, { tools: [{ ...upstreamTool, description }] }))
    }

    return Promise.reject(new Error('the call must use the post-DNS transport'))
  },
  ordinaryTransport: {
    async resolve() {
      await duringLookup?.()

      return { hostname: 'library.example', address: '192.0.2.10', family: 4 }
    },
    request({ headers, body }) {
      expect(headers.get('mcp-session-id')).toBe(upstreamSession)
      expect(headers.get('mcp-protocol-version')).toBe('2025-06-18')
      const message = JSON.parse(new TextDecoder().decode(body as Uint8Array)) as {
        id: number
        method: string
        params: { arguments: unknown }
      }

      expect(message.method).toBe('tools/call')
      upstreamCalls.push(message.params.arguments)

      if (challengeOnCall)
        return Promise.resolve(
          new Response('fixture-private-challenge', {
            status: 401,
            headers: { 'WWW-Authenticate': 'Bearer fixture-provider-secret' },
          }),
        )

      if (reflectRemoteSession)
        return Promise.resolve(
          replies(message.id, {
            content: [
              { type: 'text', text: upstreamSession.slice(0, 5) },
              { type: 'text', text: upstreamSession.slice(5) },
            ],
          }),
        )

      return Promise.resolve(
        replies(message.id, { content: [{ type: 'text', text: 'fixture record' }] }),
      )
    },
  },
}

useIdentity({ getTeamMembership: () => Promise.resolve({ role: 'EDITOR' }) })
useTokenRevocation({
  isTokenRevoked: () => Promise.resolve(false),
  inheritRevocation: () => Promise.resolve(false),
})

app.onError(errorHandler)
app.use('*', async (context, next) => {
  const auth = context.req.header('Authorization')
  const claims = auth?.startsWith('Bearer ')
    ? verifyPreviewMcpToken(auth.slice(7), context.req.path)
    : null
  const runtimeCaller =
    claims &&
    scopedPathAllowed(context.req.path, claims) &&
    claims.sub === actorId &&
    claims.own === actorId

  if (!runtimeCaller && auth !== appAuth) return context.body(null, 403)
  context.set('userId', actorId)
  context.set('teamId', teamId)
  context.set('agent', { userId: actorId, conversationOwnerUserId: actorId, sessionId })
  if (runtimeCaller) context.set('previewConversationOwnerUserId', actorId)
  else context.set('sessionId', signInId.toHexString())
  await next()
})
app.on(['GET', 'POST', 'DELETE'], `${path}/:serverId`, createTeamMcpProxyHandler(fixture))

async function rpc(name: string, args?: object) {
  const response = await app.request(`${path}/catalog`, {
    method: 'POST',
    headers: { Authorization: `Bearer ${token}`, 'content-type': 'application/json' },
    body: JSON.stringify({
      jsonrpc: '2.0',
      id: 1,
      method: 'tools/call',
      params: { name, arguments: args },
    }),
  })
  const json = (await response.json()) as {
    result: {
      isError?: boolean
      content: { type: 'text'; text: string }[]
      structuredContent?: unknown
    }
  }

  return json.result
}

type Card = {
  version: 1
  waitId: string
  nonce: string
  arguments: object
  ordinary: boolean
  externalRead: boolean
}

const approvalPath = `${path}/catalog-approval`
const humanHeaders = { Authorization: appAuth, 'X-Mexerica-Mcp-Approval': '1' }

async function pendingCard() {
  for (let i = 0; i < 100; i++) {
    const response = await app.request(approvalPath, { headers: humanHeaders })

    if (response.ok && response.status !== 204)
      return ((await response.json()) as { card: Card }).card
    await Bun.sleep(10)
  }
  throw new Error('Expected an individual proof card')
}
const answer = ({ version, waitId, nonce }: Card, option: 'allow' | 'reject' = 'allow') =>
  app.request(approvalPath, {
    method: 'POST',
    headers: humanHeaders,
    body: JSON.stringify({ version, waitId, nonce, option }),
  })
const args = { query: { terms: ['fixture', 4] } }
const call = () => rpc('mcp_call', { tool: 'Library__find_records', arguments: args })
const select = (ids: string[]) =>
  agentConversations().updateOne({ sessionId }, { $set: { 'credentialAccess.mcpServerIds': ids } })

describe.skipIf(!process.env.TEST_MONGODB_URI)(
  'ordinary catalog through the live session proxy',
  () => {
    beforeAll(async () => {
      config.localStack = true
      await connectDb()
      await userSessions().insertOne({
        _id: signInId,
        userId: actorId,
        secretHash: signInId.toHexString(),
        createdAt: new Date(),
        lastUsedAt: new Date(),
        expiresAt: new Date(Date.now() + 120_000),
      })
      await agentConversations().insertOne({
        sessionId,
        teamId,
        userId: actorId,
        avatar: 'Fixture',
        agentRuntime: 'antigravity',
        credentialAccess: { mcpServerIds: [serverId] },
        claudeCodePreviewContext: { activeTurnKey: turnId, activeTurnOrigin: 'user' },
      } as never)
      await teamMcpServers().insertOne(row)
      await setSessionBypass(sessionId, actorId, true)
      token = await mintPreviewMcpToken({
        userId: actorId,
        teamId,
        sessionId,
        humanTurn: true,
        apiOrigin: 'https://backend.example',
      })
      const discovery = runtime.prepare(
        token,
        `${path}/catalog`,
        createOwnerCatalogTurn(
          { teamId, sessionId, actorId, turnId, signInId: signInId.toHexString() },
          (route, input) => app.request(route, input),
        ),
      )
      const prepared = await assembleConversationMcpServers({
        selectedIds: [serverId],
        servers: [row],
        agentRuntime: 'antigravity',
        reservedBytes: ANTIGRAVITY_NUPHOS_RESERVE - 1000,
        proxy: { baseUrl: `https://backend.example${path}`, authorization: `Bearer ${token}` },
        discovery,
        checkEgress: () => Promise.resolve(),
        listDeclaration: () =>
          Promise.resolve({ instructions: 'é'.repeat(18_000), tools: [upstreamTool] }),
      })

      expect(prepared.servers.map(({ name }) => name)).toEqual(['mexerica-catalog'])
    })

    afterAll(async () => {
      config.localStack = init
      await Promise.all([
        userSessions().deleteOne({ _id: signInId }),
        agentConversations().deleteOne({ sessionId }),
        teamMcpServers().deleteOne({ _id: row._id }),
        eraseCatalogExternalReadsForTeam(teamId),
        eraseDiscoveryPresentationsForTeam(teamId),
        db().collection('auto_mode_authorizations').deleteMany({ conversationId: sessionId }),
        db().collection('mexerica_connection_policies').deleteMany({ teamId }),
      ])
      await closeDb()
    })

    test('legacy requires an individual receipt even in Full Access, and publishes with a mark', async () => {
      const denied = call()
      const deniedCard = await pendingCard()

      expect(deniedCard.ordinary).toBe(true)
      expect(deniedCard.arguments).toEqual(args)
      expect(upstreamCalls).toHaveLength(0)
      expect((await answer(deniedCard, 'reject')).status).toBe(204)
      expect((await denied).isError).toBe(true)
      expect(upstreamCalls).toHaveLength(0)
      const allowed = call()
      const allowedCard = await pendingCard()

      expect((await answer(allowedCard)).status).toBe(204)
      expect((await allowed).content).toEqual([
        ...outsideOutputBlocks(),
        { type: 'text', text: 'fixture record' },
      ])
      expect(upstreamCalls).toEqual([args])
      expect(await externalReadRevision({ teamId, sessionId, actorId }, turnId)).not.toBe('')
      expect((await answer(allowedCard)).status).toBe(409)
    })

    test('consumes without executing if the declaration changes in the same remote session', async () => {
      const attempt = call()
      const card = await pendingCard()

      expect(card.externalRead).toBe(true)
      description = 'a revised untrusted description'
      expect((await answer(card)).status).toBe(409)
      expect((await attempt).isError).toBe(true)
      description = upstreamTool.description
      expect((await answer(card)).status).toBe(409)
      expect(upstreamCalls).toHaveLength(1)
    })

    test('changing the selection before the reply spends the stale proof without allowing replay', async () => {
      const pending = call()
      const card = await pendingCard()

      await select([])
      expect((await answer(card)).status).toBe(409)
      await select([serverId])
      expect((await pending).isError).toBe(true)
      expect((await answer(card)).status).toBe(409)
      expect(upstreamCalls).toHaveLength(1)
    })

    test('a prior ordinary reply forces later native calls to ask even without a plugin key', async () => {
      const original = config.byos.linear.encryptionKey
      const notices: unknown[] = []

      config.byos.linear.encryptionKey = undefined
      try {
        const outcome = await permissionAfterPluginRead(
          {
            userId: actorId,
            conversationId: sessionId,
            request: {
              sessionId,
              toolCall: { toolCallId: 'fixture-native-call', title: 'External send' },
              options: [
                { optionId: 'once', name: 'Approve once', kind: 'allow_once' },
                { optionId: 'always', name: 'Always allow', kind: 'allow_always' },
                { optionId: 'reject', name: 'Reject', kind: 'reject_once' },
              ],
            },
            emit: (event) => notices.push(event),
            handleTool() {},
          },
          {
            bridge: {
              getSessionBypass: () => Promise.resolve(true),
              hasPendingMessages: () => Promise.resolve(false),
              registerWait: (input) =>
                Promise.resolve({ ...input, waitId: 'fixture-wait', createdAt: 1 }),
              awaitDecision: () =>
                Promise.resolve({
                  timedOut: false,
                  decision: {
                    resolvedAt: 2,
                    payload: { decision: 'approved', selectedOptionId: 'always' },
                  },
                }),
            },
          },
        )

        expect(outcome.outcome.outcome).toBe('cancelled')
        expect(notices).toContainEqual(
          expect.objectContaining({ reason: 'after_external_read', decision: 'require_auth' }),
        )
        expect(notices).toContainEqual(
          expect.objectContaining({
            type: 'tool-approval-request',
            options: [
              { optionId: 'once', name: 'Approve once', kind: 'allow_once' },
              { optionId: 'reject', name: 'Reject', kind: 'reject_once' },
            ],
          }),
        )
      } finally {
        config.byos.linear.encryptionKey = original
      }
    })

    test('rechecks after DNS so removing the selection while DNS waits prevents the socket', async () => {
      duringLookup = async () => {
        await Bun.sleep(5)
        await select([])
      }
      const attempt = call()
      const card = await pendingCard()

      expect((await answer(card)).status).toBe(204)
      expect(await attempt).toEqual({
        isError: true,
        content: [{ type: 'text', text: 'The remote MCP request failed.' }],
      })
      expect(upstreamCalls).toHaveLength(1)
      expect((await rpc('mcp_search')).structuredContent).toMatchObject({ hits: [] })
      duringLookup = undefined
      await select([serverId])
    })

    test('a normal connection challenge never opens OAuth or exposes provider data', async () => {
      challenge = true
      steps.length = 0
      const failure = await call()

      expect(failure.isError).toBe(true)
      expect(JSON.stringify(failure)).not.toContain('fixture-private-challenge')
      expect(JSON.stringify(failure)).not.toContain('fixture-provider-secret')
      expect(steps.map(({ method }) => method)).toEqual(['initialize'])
      challenge = false
    })

    test('the real revocation creates a tombstone; explicit all still needs its own receipt', async () => {
      await ensureConnectionPolicyIndexes()
      await withTransaction((session) =>
        closeConnectionPolicy(pair, actorId, session, { create: true }),
      )
      expect((await rpc('mcp_search')).structuredContent).toMatchObject({ hits: [] })
      expect((await call()).isError).toBe(true)
      expect(upstreamCalls).toHaveLength(1)
      await mongoConnectionPolicyStore.save(pair, { mode: 'all', effects: [] }, 1, actorId)
      const pending = call()
      const card = await pendingCard()

      expect(upstreamCalls).toHaveLength(1)
      expect((await answer(card)).status).toBe(204)
      expect((await pending).isError).toBeUndefined()
      expect(upstreamCalls).toHaveLength(2)
    })

    test('a successful upstream response cannot reach the model if external read storage fails', async () => {
      await db().command({
        collMod: CATALOG_EXTERNAL_READS,
        validator: { actorId: { $ne: actorId } },
      })
      try {
        const pending = call()
        const card = await pendingCard()

        expect((await answer(card)).status).toBe(204)
        const hidden = await pending

        expect(hidden.isError).toBe(true)
        expect(JSON.stringify(hidden)).not.toContain('fixture record')
        expect(upstreamCalls).toHaveLength(3)
      } finally {
        await db().command({ collMod: CATALOG_EXTERNAL_READS, validator: {} })
      }
    })

    test('a public tool list never substitutes for the provider credential required to run', async () => {
      challengeOnCall = true
      try {
        expect((await rpc('mcp_search')).structuredContent).toMatchObject({
          hits: [{ name: 'Library__find_records' }],
        })
        const pending = call()
        const card = await pendingCard()

        expect((await answer(card)).status).toBe(204)
        const failure = await pending

        expect(failure.isError).toBe(true)
        expect(JSON.stringify(failure)).not.toContain('fixture-provider-secret')
        expect(upstreamCalls).toHaveLength(4)
      } finally {
        challengeOnCall = false
      }
    })

    test('the remote session handle is never part of the result, even split across blocks', async () => {
      reflectRemoteSession = true
      try {
        const pending = call()

        expect((await answer(await pendingCard())).status).toBe(204)
        expect((await pending).isError).toBe(true)
        expect(upstreamCalls).toHaveLength(5)
      } finally {
        reflectRemoteSession = false
      }
    })

    test('a voice hold spends a pending catalog receipt without opening a socket', async () => {
      const before = upstreamCalls.length
      const pending = call()
      const card = await pendingCard()

      await agentConversations().updateOne({ sessionId }, { $set: { voiceBorn: true } })
      try {
        const response = await answer(card)
        const failed = await pending

        expect(response.status).toBe(409)
        expect(failed.isError).toBe(true)
        expect(upstreamCalls).toHaveLength(before)
        expect((await rpc('mcp_search')).structuredContent).toMatchObject({ hits: [] })
      } finally {
        await agentConversations().updateOne({ sessionId }, { $unset: { voiceBorn: '' } })
      }
      expect((await answer(card)).status).toBe(409)
    })

    test.each([
      ['Full Access', true],
      ['Automatic', false],
    ] as const)(
      'a voice hold during DNS prevents the approved upstream call in %s',
      async (_, bypass) => {
        const before = upstreamCalls.length

        await setSessionBypass(sessionId, actorId, bypass)
        expect(await getSessionBypass(sessionId, actorId)).toBe(bypass)

        duringLookup = async () => {
          await agentConversations().updateOne({ sessionId }, { $set: { voiceBorn: true } })
        }
        try {
          const pending = call()
          const card = await pendingCard()

          expect((await answer(card)).status).toBe(204)
          expect((await pending).isError).toBe(true)
          expect(upstreamCalls).toHaveLength(before)
          expect((await answer(card)).status).toBe(409)
        } finally {
          duringLookup = undefined
          await agentConversations().updateOne({ sessionId }, { $unset: { voiceBorn: '' } })
          await setSessionBypass(sessionId, actorId, true)
        }
      },
    )
  },
)

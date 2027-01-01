// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
import { expect, test } from 'bun:test'

import { mintPreviewMcpToken } from '@/lib/claude-code-preview/mcp-token'
import { isStaleTurnBoundContext } from '@/lib/claude-code-preview/preview-tool-context-resolve'
import { useAgentsIdentity } from '@/lib/test/doubles/agents-identity'
import { useIdentity } from '@/lib/test/doubles/identity'
import { usePreviewToolContextResolve } from '@/lib/test/doubles/preview-tool-context-resolve'
import { usePreviewTools } from '@/lib/test/doubles/preview-tools'
import { useTokenRevocation } from '@/lib/test/doubles/token-revocation'
import { noReservedBots, useReservedBoundary } from '@/lib/test/doubles/reserved-boundary'
import { guardProjectReads } from '@/mexerica/plugins/turn-guard'
import { agentSessions } from '@/routes/agent-sessions'

useReservedBoundary(noReservedBots)

const USER = '64b000000000000000000001'
const TEAM = '64b000000000000000000002'
let activePackageScope: { connections: string[]; turnKey: string } | undefined

useTokenRevocation({ isTokenRevoked: async () => false, inheritRevocation: async () => false })
useAgentsIdentity({
  verifyAgentForActor: async (userId, owner, sessionId) => ({
    userId,
    sessionId,
    conversationOwnerUserId: owner,
    activePackageScope,
  }),
})
useIdentity({
  getTeamMembership: async () => ({ role: 'EDITOR', team: { id: TEAM } }),
})
const resolveCalls: Record<string, unknown>[] = []
const activeSessionTurn: { key?: string; origin?: 'user' | 'trigger' } = {}
const builtContexts: Record<string, unknown>[] = []
let probeCalls = 0

usePreviewToolContextResolve({
  resolvePreviewToolContext: async (args) => {
    resolveCalls.push(args as Record<string, unknown>)

    // Mirror real resolvePreviewToolContext: keep turnKey/turnOrigin from active session state,
    // never overwritten by tokenTurnKey/tokenTurnOrigin.
    return {
      userId: args.userId,
      ...(args.conversationOwnerUserId
        ? { conversationOwnerUserId: args.conversationOwnerUserId }
        : {}),
      teamId: args.teamId,
      sessionId: args.sessionId,
      ...(activeSessionTurn.key ? { turnKey: activeSessionTurn.key } : {}),
      ...(activeSessionTurn.origin ? { turnOrigin: activeSessionTurn.origin } : {}),
      ...(args.tokenTurnKey ? { callerTurnKey: args.tokenTurnKey } : {}),
      ...(args.tokenTurnOrigin ? { callerTurnOrigin: args.tokenTurnOrigin } : {}),
      locale: 'en',
    }
  },
})

// Counts how often the tool modules are built, so the test can see the handshake skip it.
let built = 0

usePreviewTools({
  previewToolModules: async (ctx) => {
    built++
    builtContexts.push(ctx as unknown as Record<string, unknown>)

    return [
      {
        definitions: [
          { name: 'probe', inputSchema: { type: 'object' } },
          { name: 'update_session_checkpoint', inputSchema: { type: 'object' } },
        ],
        handlers: () => ({
          probe: async () => {
            probeCalls++

            return { content: [{ type: 'text', text: 'pong' }] }
          },
          update_session_checkpoint: async () => {
            probeCalls++

            return { content: [{ type: 'text', text: 'checkpoint' }] }
          },
        }),
      },
    ]
  },
})

async function postMcp(
  body: unknown,
  turn?: { turnKey?: string; turnOrigin?: 'user' | 'trigger'; routineConnections?: string[] },
) {
  const token = await mintPreviewMcpToken({
    userId: USER,
    sessionId: 'conv-1',
    teamId: TEAM,
    apiOrigin: 'https://backend.test',
    ...turn,
  })
  const response = await agentSessions.request(`/conv-1/teams/${TEAM}/mcp-tools`, {
    method: 'POST',
    headers: { Authorization: `Bearer ${token}`, 'Content-Type': 'application/json' },
    body: JSON.stringify(body),
  })

  return { status: response.status, body: (await response.json()) as { result?: any; error?: any } }
}

async function rpc(
  method: string,
  params?: unknown,
  turn?: { turnKey?: string; turnOrigin?: 'user' | 'trigger'; routineConnections?: string[] },
) {
  return await postMcp({ jsonrpc: '2.0', id: 1, method, params }, turn)
}

test('a running package routine rejects previous chat grants and expires its own grant', async () => {
  const routine = {
    turnKey: 'package-turn',
    turnOrigin: 'trigger' as const,
    routineConnections: [],
  }

  try {
    activePackageScope = { connections: [], turnKey: routine.turnKey }
    expect((await rpc('initialize', undefined, { turnKey: 'earlier-chat' })).status).toBe(403)
    expect((await rpc('initialize', undefined, routine)).status).toBe(200)
    expect(
      (await rpc('initialize', undefined, { ...routine, routineConnections: ['gmail'] })).status,
    ).toBe(403)
  } finally {
    activePackageScope = undefined
  }
  expect((await rpc('initialize', undefined, routine)).status).toBe(403)
  expect((await rpc('initialize', undefined, { turnKey: 'later-chat' })).status).toBe(200)
})

test('/mcp-tools answers the handshake without building tools, then lists and calls them', async () => {
  built = 0
  const init = await rpc('initialize')

  expect(init.status).toBe(200)
  expect(init.body.result.serverInfo.name).toBe('nuphos-tools')
  expect(built).toBe(0)

  const list = await rpc('tools/list')

  expect(list.body.result.tools.map((tool: { name: string }) => tool.name)).toEqual([
    'probe',
    'update_session_checkpoint',
  ])

  const call = await rpc('tools/call', { name: 'probe', arguments: {} })

  expect(call.body.result.content[0].text).toBe('pong')
  expect(built).toBe(2)
})

test('/mcp-tools forwards immutable token turnKey and turnOrigin and rejects stale turn tokens without overwriting active turn context', async () => {
  resolveCalls.length = 0
  probeCalls = 0
  builtContexts.length = 0
  activeSessionTurn.key = 'turn-1-immutable'
  activeSessionTurn.origin = 'trigger'

  // Active turn 1 succeeds.
  const liveCall = await rpc(
    'tools/call',
    { name: 'probe', arguments: {} },
    { turnKey: 'turn-1-immutable', turnOrigin: 'trigger' },
  )

  expect(liveCall.status).toBe(200)
  expect(probeCalls).toBe(1)
  expect(resolveCalls.at(-1)?.tokenTurnKey).toBe('turn-1-immutable')
  expect(resolveCalls.at(-1)?.tokenTurnOrigin).toBe('trigger')
  expect(builtContexts.at(-1)?.turnKey).toBe('turn-1-immutable')
  expect(builtContexts.at(-1)?.callerTurnKey).toBe('turn-1-immutable')

  // Turn 2 starts on the same session: stale token from turn 1 is rejected with 403
  // before reaching any tool handler, and never overwrites turn 2's turnKey/turnOrigin.
  activeSessionTurn.key = 'turn-2-active'
  activeSessionTurn.origin = 'user'
  const builtBeforeStale = built
  const staleCall = await rpc(
    'tools/call',
    { name: 'probe', arguments: {} },
    { turnKey: 'turn-1-immutable', turnOrigin: 'trigger' },
  )

  expect(staleCall.status).toBe(403)
  expect(probeCalls).toBe(1)
  expect(built).toBe(builtBeforeStale)

  // JSON-RPC batch array containing tools/call with stale turn 1 token is also rejected with 403.
  const staleBatch = await postMcp(
    [
      { jsonrpc: '2.0', id: 1, method: 'tools/list' },
      { jsonrpc: '2.0', id: 2, method: 'tools/call', params: { name: 'probe', arguments: {} } },
    ],
    { turnKey: 'turn-1-immutable', turnOrigin: 'trigger' },
  )

  expect(staleBatch.status).toBe(403)
  expect(probeCalls).toBe(1)
  expect(built).toBe(builtBeforeStale)

  // Matching turn 2 batch with tools/call still succeeds.
  const liveBatch = await postMcp(
    [{ jsonrpc: '2.0', id: 3, method: 'tools/call', params: { name: 'probe', arguments: {} } }],
    { turnKey: 'turn-2-active', turnOrigin: 'user' },
  )

  expect(liveBatch.status).toBe(200)
  expect(probeCalls).toBe(2)

  // Verify guardProjectReads reads the active turnKey (turn-2-active), never the stale callerTurnKey.
  const staleCtx = {
    userId: USER,
    teamId: TEAM,
    sessionId: 'conv-1',
    turnKey: 'turn-2-active',
    turnOrigin: 'user' as const,
    callerTurnKey: 'turn-1-immutable',
    callerTurnOrigin: 'trigger' as const,
    locale: 'en',
  }

  expect(isStaleTurnBoundContext(staleCtx)).toBe(true)
  expect(
    isStaleTurnBoundContext({
      ...staleCtx,
      callerTurnKey: 'turn-2-active',
      callerTurnOrigin: 'user',
    }),
  ).toBe(false)

  const seenTurnKeys: string[] = []
  const guarded = guardProjectReads(
    [
      {
        definitions: [{ name: 'mutating_tool', inputSchema: { type: 'object' } }],
        handlers: () => ({
          mutating_tool: async () => ({ content: [{ type: 'text', text: 'ran' }] }),
        }),
      },
    ],
    staleCtx,
    {
      readInTurn: async (_scope, turnKey) => {
        seenTurnKeys.push(turnKey)

        return turnKey === 'turn-2-active'
      },
      sessionReadAt: async () => undefined,
    },
  )

  await guarded[0]!.handlers(staleCtx).mutating_tool!({})
  expect(seenTurnKeys.every((key) => key === 'turn-2-active')).toBe(true)
})

test('/mcp-tools allows general tools on autonomous turns after clearActiveTurn while still rejecting update_session_checkpoint', async () => {
  probeCalls = 0
  builtContexts.length = 0
  activeSessionTurn.key = undefined
  activeSessionTurn.origin = undefined

  // Autonomous turn reusing the previous turn's token after clearActiveTurn succeeds for normal tools.
  const autonomousCall = await rpc(
    'tools/call',
    { name: 'probe', arguments: {} },
    { turnKey: 'turn-1-completed', turnOrigin: 'user' },
  )

  expect(autonomousCall.status).toBe(200)
  expect(autonomousCall.body.result.content[0].text).toBe('pong')
  expect(probeCalls).toBe(1)
  expect(builtContexts.at(-1)?.turnKey).toBeUndefined()
  expect(builtContexts.at(-1)?.callerTurnKey).toBe('turn-1-completed')

  // Batch with normal tools also succeeds when no interactive turn is active.
  const autonomousBatch = await postMcp(
    [{ jsonrpc: '2.0', id: 2, method: 'tools/call', params: { name: 'probe', arguments: {} } }],
    { turnKey: 'turn-1-completed', turnOrigin: 'user' },
  )

  expect(autonomousBatch.status).toBe(200)
  expect(probeCalls).toBe(2)

  // update_session_checkpoint still requires an active turn (single and batch both rejected with 403).
  const builtBeforeCheckpoint = built
  const checkpointCall = await rpc(
    'tools/call',
    { name: 'update_session_checkpoint', arguments: { status: 'working', summary: 'x' } },
    { turnKey: 'turn-1-completed', turnOrigin: 'user' },
  )

  expect(checkpointCall.status).toBe(403)
  expect(probeCalls).toBe(2)
  expect(built).toBe(builtBeforeCheckpoint)

  const checkpointBatch = await postMcp(
    [
      { jsonrpc: '2.0', id: 3, method: 'tools/call', params: { name: 'probe', arguments: {} } },
      {
        jsonrpc: '2.0',
        id: 4,
        method: 'tools/call',
        params: {
          name: 'update_session_checkpoint',
          arguments: { status: 'working', summary: 'x' },
        },
      },
    ],
    { turnKey: 'turn-1-completed', turnOrigin: 'user' },
  )

  expect(checkpointBatch.status).toBe(403)
  expect(probeCalls).toBe(2)
  expect(built).toBe(builtBeforeCheckpoint)

  expect(
    isStaleTurnBoundContext({
      callerTurnKey: 'turn-1-completed',
      callerTurnOrigin: 'user',
      turnKey: undefined,
      turnOrigin: undefined,
    }),
  ).toBe(false)
  expect(
    isStaleTurnBoundContext(
      {
        callerTurnKey: 'turn-1-completed',
        callerTurnOrigin: 'user',
        turnKey: undefined,
        turnOrigin: undefined,
      },
      { requireActiveTurn: true },
    ),
  ).toBe(true)
})

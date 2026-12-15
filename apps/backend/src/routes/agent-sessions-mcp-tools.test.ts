import { expect, test } from 'bun:test'

import { mintTriggerReadOnlyToken } from '@/lib/claude-code-preview/trigger-read-only-token'
import { useDb } from '@/lib/test/doubles/db'
import { mintPreviewMcpToken } from '@/lib/claude-code-preview/mcp-token'
import { useAgentsIdentity } from '@/lib/test/doubles/agents-identity'
import { useIdentity } from '@/lib/test/doubles/identity'
import { usePreviewToolContextResolve } from '@/lib/test/doubles/preview-tool-context-resolve'
import { usePreviewTools } from '@/lib/test/doubles/preview-tools'
import { useTokenRevocation } from '@/lib/test/doubles/token-revocation'
import { agentSessions } from '@/routes/agent-sessions'

const USER = '64b000000000000000000001'
const TEAM = '64b000000000000000000002'

let turnKey: string | undefined

useDb({
  db: () => ({
    collection: () => ({
      findOne: async () =>
        turnKey
          ? { claudeCodePreviewContext: { activeTurnKey: turnKey, activeTurnReadOnly: true } }
          : null,
    }),
  }),
})
useTokenRevocation({ isTokenRevoked: async () => false, inheritRevocation: async () => false })
useAgentsIdentity({
  verifyAgentForActor: async (userId, owner, sessionId) => ({
    userId,
    sessionId,
    conversationOwnerUserId: owner,
    ...(turnKey ? { turnReadOnly: true as const } : {}),
  }),
})
useIdentity({
  getTeamMembership: async () => ({ role: 'EDITOR', team: { id: TEAM } }),
})
usePreviewToolContextResolve({
  resolvePreviewToolContext: async (args) => ({
    ...args,
    locale: 'en',
    turnReadOnly: Boolean(turnKey),
    turnKey,
  }),
})

// Counts how often the tool modules are built, so the test can see the handshake skip it.
let built = 0

usePreviewTools({
  previewToolModules: async (ctx) => {
    built++
    const name = ctx.turnReadOnly ? 'list_session_resources' : 'probe'

    return [
      {
        definitions: [{ name, inputSchema: { type: 'object' } }],
        handlers: () => ({ [name]: async () => ({ content: [{ type: 'text', text: 'pong' }] }) }),
      },
    ]
  },
})

async function rpc(method: string, params?: unknown) {
  const token = await mintPreviewMcpToken({
    userId: USER,
    sessionId: 'conv-1',
    teamId: TEAM,
    apiOrigin: 'https://backend.test',
  })
  const response = await agentSessions.request(`/conv-1/teams/${TEAM}/mcp-tools`, {
    method: 'POST',
    headers: { Authorization: `Bearer ${token}`, 'Content-Type': 'application/json' },
    body: JSON.stringify({ jsonrpc: '2.0', id: 1, method, params }),
  })

  return { status: response.status, body: (await response.json()) as { result?: any } }
}

test('/mcp-tools answers the handshake without building tools, then lists and calls them', async () => {
  built = 0
  const init = await rpc('initialize')

  expect(init.status).toBe(200)
  expect(init.body.result.serverInfo.name).toBe('nuphos-tools')
  expect(built).toBe(0)

  const list = await rpc('tools/list')

  expect(list.body.result.tools.map((tool: { name: string }) => tool.name)).toEqual(['probe'])

  const call = await rpc('tools/call', { name: 'probe', arguments: {} })

  expect(call.body.result.content[0].text).toBe('pong')
  expect(built).toBe(2)
})

test('only the bound read-only token can call approved tools during a restricted turn', async () => {
  turnKey = 'current'
  const token = await mintTriggerReadOnlyToken({
    userId: USER,
    sessionId: 'conv-1',
    teamId: TEAM,
    turnKey,
  })
  const call = (name: string, endpoint = 'trigger-read-only-mcp') =>
    agentSessions.request(`/conv-1/teams/${TEAM}/${endpoint}`, {
      method: 'POST',
      headers: { Authorization: `Bearer ${token}`, 'Content-Type': 'application/json' },
      body: JSON.stringify({
        jsonrpc: '2.0',
        id: 1,
        method: 'tools/call',
        params: { name, arguments: {} },
      }),
    })

  try {
    expect((await rpc('initialize')).status).toBe(403)
    const allowed = await call('list_session_resources')

    expect(allowed.status).toBe(200)
    expect(await allowed.json()).toMatchObject({
      result: { content: [{ type: 'text', text: 'pong' }] },
    })
    expect((await call('update_task')).status).toBe(403)
    expect((await call('list_session_resources', 'mcp')).status).toBeGreaterThanOrEqual(400)
    turnKey = 'a later turn'
    expect((await call('list_session_resources')).status).toBe(403)
  } finally {
    turnKey = undefined
  }
})

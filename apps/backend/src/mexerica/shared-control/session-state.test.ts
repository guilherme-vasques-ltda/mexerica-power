import { afterEach, beforeEach, expect, test } from 'bun:test'

import { controlRegistry } from '@/lib/claude-code-preview/agent-chat-registry'
import {
  conversationExecutionState,
  probeExecutionState,
} from '@/lib/claude-code-preview/session-execution-state'
import { AppError } from '@/lib/errors'
import { useAgentDb } from '@/lib/test/doubles/agent-db'
import { useRuntimeCatalog } from '@/lib/test/doubles/runtime-catalog'

import type { AgentConversation } from '@/lib/agent/db'

const SESSION = 'sess_173201f5-7973-4186-ae78-e63c2988d1b9'

let runtime: ReturnType<typeof startRuntime>
let refusal: Error | undefined

// Placing a conversation on the runtime writes to the database, which this suite never opens.
useAgentDb({ stampConversationRuntimeInstance: async () => {} })
useRuntimeCatalog({
  developmentRuntimeEndpoint: () => {
    if (refusal) throw refusal

    return endpoint()
  },
})

const endpoint = () => ({
  url: runtime.url,
  authKey: 'operator-fixture',
  runtimeId: 'development-claude-code',
})
const conversation = (teamId = 'team') =>
  ({
    sessionId: 'chat',
    teamId,
    agentRuntime: 'claude-code',
    claudeCodePreview: { runtimeUrl: runtime.url, openabSessionId: SESSION },
  }) as AgentConversation

/** A runtime that notes which connection each call came over. */
function startRuntime() {
  const calls: string[] = []
  const behaviour: { silent?: number; refuses?: number } = {}
  let connections = 0
  const server = Bun.serve<{ connection: number }>({
    port: 0,
    fetch(request, socketServer) {
      if (socketServer.upgrade(request, { data: { connection: ++connections } })) return

      return new Response('upgrade required', { status: 400 })
    },
    websocket: {
      message(ws, data) {
        const frame = JSON.parse(String(data))
        const { connection } = ws.data

        calls.push(`${connection} ${frame.method} ${frame.params?.sessionId ?? ''}`.trim())
        if (frame.method === 'initialize') {
          const _meta = { 'dev.openab/permissionRelay': true, 'dev.openab/sessionAuthority': 2 }

          ws.send(
            JSON.stringify({
              jsonrpc: '2.0',
              id: frame.id,
              result: { protocolVersion: 1, agentCapabilities: { _meta } },
            }),
          )

          return
        }
        if (behaviour.silent === connection) return
        if (behaviour.refuses === connection) {
          ws.send(
            JSON.stringify({
              jsonrpc: '2.0',
              id: frame.id,
              error: { code: -32601, message: 'Method not found' },
            }),
          )

          return
        }
        ws.send(
          JSON.stringify({
            jsonrpc: '2.0',
            id: frame.id,
            result: {
              schemaVersion: 2,
              epoch: 'runtime',
              revision: 1,
              state: 'idle',
              phase: 'idle',
              label: 'Ready',
              tools: [],
              actions: { send: true, cancel: false, steer: false },
            },
          }),
        )
      },
    },
  })

  return { url: `ws://127.0.0.1:${String(server.port)}/acp`, calls, behaviour, server }
}

beforeEach(() => {
  runtime = startRuntime()
  refusal = undefined
})
afterEach(async () => {
  await runtime.server.stop(true)
})

test('the state is asked over the control connection already up, not over a new one', async () => {
  await controlRegistry.acquire('team', endpoint())

  expect((await probeExecutionState(conversation())).actions?.send).toBe(true)
  expect((await conversationExecutionState(conversation())).phase).toBe('idle')
  expect(runtime.calls).toEqual([
    '1 initialize',
    `1 _openab/session/state ${SESSION}`,
    `1 _openab/session/state ${SESSION}`,
  ])
})

test('with none up, the state is asked over a connection of its own', async () => {
  expect((await probeExecutionState(conversation())).phase).toBe('idle')
  expect(runtime.calls).toEqual(['1 initialize', `1 _openab/session/state ${SESSION}`])
})

test('a shared connection that went quiet does not hold the message', async () => {
  runtime.behaviour.silent = 1
  await controlRegistry.acquire('team', endpoint())

  expect((await probeExecutionState(conversation())).actions?.send).toBe(true)
  expect(runtime.calls.slice(2)).toEqual(['2 initialize', `2 _openab/session/state ${SESSION}`])
})

test('a shared connection that dropped is not asked again', async () => {
  const shared = await controlRegistry.acquire('team', endpoint())

  shared.close()
  await new Promise<void>((resolve) => {
    shared.onClosed(resolve)
    setTimeout(resolve, 200)
  })

  expect((await probeExecutionState(conversation())).phase).toBe('idle')
  expect(runtime.calls).toEqual([
    '1 initialize',
    '2 initialize',
    `2 _openab/session/state ${SESSION}`,
  ])
})

test('the refusal of the runtime is its answer, whichever connection carried it', async () => {
  runtime.behaviour.refuses = 1
  await controlRegistry.acquire('team', endpoint())

  await expect(probeExecutionState(conversation())).rejects.toThrow('Method not found')
  expect(await conversationExecutionState(conversation())).toEqual({ state: 'unsupported' })
  expect(runtime.calls.filter((call) => call.startsWith('2'))).toEqual([])
})

test('someone who lost access is refused before the shared connection is used', async () => {
  await controlRegistry.acquire('team', endpoint())
  refusal = new AppError(404, 'runtime_not_found', 'This runtime is no longer available to you.')

  await expect(probeExecutionState(conversation())).rejects.toThrow(refusal.message)
  expect(runtime.calls).toEqual(['1 initialize'])
})

test('one team never asks over the connection of another', async () => {
  await controlRegistry.acquire('other-team', endpoint())

  expect((await probeExecutionState(conversation())).phase).toBe('idle')
  expect(runtime.calls.at(-1)).toBe(`2 _openab/session/state ${SESSION}`)
})

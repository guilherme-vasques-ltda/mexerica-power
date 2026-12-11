import assert from 'node:assert/strict'
import { test } from 'node:test'

import { privateAgentFromSocket, privateSessionMeta } from './private-room-host.ts'

import type { SocketEvent, SocketLike } from '../main/local-runtime/tunnel-streams.ts'

type Sent = { id?: number; method?: string; params?: Record<string, unknown>; result?: unknown }

/** A loopback openab that speaks ACP one JSON frame per WebSocket message. */
function fakeOpenab(): { socket: SocketLike; sent: Sent[]; closed: () => boolean } {
  const listeners = new Map<string, ((event: SocketEvent) => void)[]>()
  const sent: Sent[] = []
  let closed = false
  const emit = (type: string, data?: unknown) => {
    for (const listener of listeners.get(type) ?? []) listener({ data } as SocketEvent)
  }
  const reply = (frame: unknown) => queueMicrotask(() => emit('message', JSON.stringify(frame)))
  const socket: SocketLike = {
    readyState: 1,
    send(data) {
      const frame = JSON.parse(data) as Sent

      sent.push(frame)
      if (frame.method === 'initialize') reply({ jsonrpc: '2.0', id: frame.id, result: {} })
      if (frame.method === 'session/new')
        reply({ jsonrpc: '2.0', id: frame.id, result: { sessionId: 's-1' } })
      if (frame.method !== 'session/prompt') return
      const update = (sessionUpdate: string, text: string) => ({
        jsonrpc: '2.0',
        method: 'session/update',
        params: { sessionId: 's-1', update: { sessionUpdate, content: { type: 'text', text } } },
      })

      reply(update('agent_thought_chunk', 'thinking out loud'))
      reply({ jsonrpc: '2.0', id: 900, method: 'session/request_permission', params: {} })
      reply(update('agent_message_chunk', 'Olá, '))
      reply(update('agent_message_chunk', 'tudo bem.'))
      reply({ jsonrpc: '2.0', id: frame.id, result: { stopReason: 'end_turn' } })
    },
    close() {
      closed = true
    },
    addEventListener(type, listener) {
      listeners.set(type, [...(listeners.get(type) ?? []), listener])
    },
  }

  return { socket, sent, closed: () => closed }
}

test('the agent answers in text over ACP, without its thoughts, and every tool is refused', async () => {
  const openab = fakeOpenab()
  const agent = privateAgentFromSocket(() => ({ provider: 'claude-code', socket: openab.socket }))

  assert.equal(await agent('oi', 'room-1'), 'Olá, tudo bem.')
  assert.deepEqual(
    openab.sent.filter((frame) => frame.method).map((frame) => frame.method),
    ['initialize', 'session/new', 'session/prompt'],
  )
  assert.deepEqual(openab.sent.find((frame) => frame.id === 900)?.result, {
    outcome: { outcome: 'cancelled' },
  })
  const meta = openab.sent.find((frame) => frame.method === 'session/new')?.params?._meta

  assert.deepEqual(meta, privateSessionMeta('claude-code'))
  assert.equal(openab.closed(), true)
})

test('no running agent is an error the host turns into the sealed not-wired text', async () => {
  await assert.rejects(privateAgentFromSocket(() => null)('oi', 'room-1'))
})

test('the no-tools instruction reaches codex in its own field', () => {
  const codex = privateSessionMeta('codex')

  assert.equal(codex['dev.openab/permissionPolicy'], 'relay')
  assert.equal(
    typeof (codex['ai.nuphos/codex'] as Record<string, unknown>).developerInstructions,
    'string',
  )
})

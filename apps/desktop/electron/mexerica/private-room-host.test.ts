import assert from 'node:assert/strict'
import { test } from 'node:test'

import { HOST_NOT_WIRED, PrivateRoomDeviceStream } from './private-room-device.ts'
import {
  PRIVATE_TURN_PROFILE,
  openClaudeRuntime,
  privateAgentFromSocket,
  privateSessionMeta,
} from './private-room-host.ts'
import { openMessage, sealMessage } from './private-room.ts'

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
      assert.equal(typeof data, 'string')
      const frame = JSON.parse(data as string) as Sent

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
  const agent = privateAgentFromSocket(() => ({ socket: openab.socket }))

  assert.equal(await agent('oi', 'room-1'), 'Olá, tudo bem.')
  assert.deepEqual(
    openab.sent.filter((frame) => frame.method).map((frame) => frame.method),
    ['initialize', 'session/new', 'session/prompt'],
  )
  assert.deepEqual(openab.sent.find((frame) => frame.id === 900)?.result, {
    outcome: { outcome: 'cancelled' },
  })
  const meta = openab.sent.find((frame) => frame.method === 'session/new')?.params?._meta

  assert.deepEqual(meta, privateSessionMeta())
  const options = (meta as Record<string, unknown>).claudeCode as {
    options: Record<string, unknown>
  }

  // The hard profile rides the honored path: _meta.claudeCode.options is
  // spread over the SDK options the adapter builds.
  assert.deepEqual(options.options.tools, [])
  assert.deepEqual(options.options.allowedTools, [])
  assert.deepEqual(options.options.settingSources, [])
  assert.equal(options.options.strictMcpConfig, true)
  assert.equal(options.options.persistSession, false)
  assert.ok((options.options.disallowedTools as string[]).includes('Read'))
  assert.ok((options.options.disallowedTools as string[]).includes('Bash'))
  assert.equal(openab.closed(), true)
})

test('no running agent is an error the host turns into the sealed not-wired text', async () => {
  await assert.rejects(privateAgentFromSocket(() => null)('oi', 'room-1'))
})

test('the hard profile is what sessionMeta sends to Claude Code', () => {
  const options = (privateSessionMeta().claudeCode as { options: Record<string, unknown> }).options

  assert.deepEqual(options.tools, PRIVATE_TURN_PROFILE.tools)
  assert.deepEqual(options.disallowedTools, PRIVATE_TURN_PROFILE.disallowedTools)
  assert.equal(options.settingSources, PRIVATE_TURN_PROFILE.settingSources)
  assert.equal(options.strictMcpConfig, true)
  assert.equal(options.persistSession, false)
  assert.equal('permissionMode' in options, false)
})

test('with Codex running and Claude Code stopped, nothing opens and the sealed not-wired text answers', async () => {
  const codexFake = fakeOpenab()
  const asked: string[] = []
  const runtime = (provider: string) => {
    asked.push(provider)

    return provider === 'codex' ? { port: 4242, authKey: 'codex-key' } : null
  }
  const key = Buffer.alloc(32, 0x66)
  const room = '3f2504e0-4f89-41d3-9a97-182210c6f461'
  const packet = sealMessage(key, room, 'pergunta')
  const stream = new PrivateRoomDeviceStream(
    async () => key,
    privateAgentFromSocket(() => openClaudeRuntime(runtime as never)),
  )
  const answers: Record<string, unknown>[] = []

  await new Promise<void>((resolve) => {
    stream.addEventListener('message', ({ data }) => {
      answers.push(JSON.parse(String(data)) as Record<string, unknown>)
    })
    stream.addEventListener('close', () => resolve())
    stream.addEventListener('open', () => {
      stream.send(JSON.stringify({ t: 'private', room, packet }))
    })
  })

  // Only Claude Code was ever asked for; the Codex fake never saw a frame.
  assert.deepEqual(asked, ['claude-code'])
  assert.deepEqual(codexFake.sent, [])
  assert.equal(openMessage(key, room, answers[0]?.packet), HOST_NOT_WIRED)
})

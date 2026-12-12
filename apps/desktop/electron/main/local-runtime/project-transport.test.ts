// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
import assert from 'node:assert/strict'
import { test } from 'node:test'
import { setImmediate } from 'node:timers/promises'

import { RuntimeTunnelClient } from './tunnel-client.ts'

import type { ProjectMemoryReader } from './project-transport.ts'
import type { SocketEvent } from './tunnel-streams.ts'
import type { TestContext } from 'node:test'

const META = 'ai.mexerica/projectMemory'
const grant = { userId: 'owner', teamId: 'team', sessionId: 'task' }
const prompt = [
  { type: 'text', text: 'Lead' },
  { type: 'resource_link', uri: 'file:///local' },
  { type: 'text', text: 'Where are the tests?' },
]

function request() {
  return {
    id: 8,
    jsonrpc: '2.0',
    method: 'session/prompt',
    params: {
      sessionId: 'inner',
      _meta: {
        [META]: {
          ...grant,
          typedLength: 'Where are the tests?'.length,
          expiresAt: Date.now() + 10_000,
        },
        'dev.openab/sessionMeta': { 'dev.openab/workingDir': '/work' },
      },
      prompt: structuredClone(prompt),
    },
  }
}

class Socket {
  readyState = 0
  sent: string[] = []
  listeners = new Map<string, (event: SocketEvent) => void>()
  addEventListener(name: string, handler: (event: SocketEvent) => void) {
    this.listeners.set(name, handler)
  }
  open() {
    this.readyState = 1
    this.listeners.get('open')?.({})
  }
  close() {
    this.readyState = 3
    this.listeners.get('close')?.({})
  }
  send(data: string) {
    this.sent.push(data)
  }
  message(data: string) {
    this.listeners.get('message')?.({ data })
  }
}

function setup(t: TestContext, reader?: ProjectMemoryReader) {
  const backend = new Socket()
  const runtime = new Socket()
  const client = new RuntimeTunnelClient({
    connectRuntime: () => runtime,
    connectBackend: () => backend,
    status: () => ({ agents: {} }),
    projectMemory: reader,
  })

  client.start()
  t.after(() => client.stop())
  backend.open()
  const receive = (frame: object) => backend.message(JSON.stringify({ s: 'stream', ...frame }))

  receive({ t: 'open', purpose: 'transport', provider: 'codex' })

  return { runtime, backend, receive, send: (d: string) => receive({ t: 'data', d }) }
}

test('an authorized prompt waiting for the local socket gets one local context block only', async (t) => {
  const seen: unknown[] = []
  const { runtime, backend, send } = setup(t, {
    userId: () => 'owner',
    read: async (input) => {
      seen.push(input)

      return 'Internal documentation'
    },
  })

  send(JSON.stringify(request()))
  assert.equal(seen.length, 0)
  runtime.open()
  await setImmediate()
  assert.deepEqual(seen, [{ ...grant, path: '/work', query: 'Where are the tests?' }])
  const result = JSON.parse(runtime.sent[0] ?? '')

  assert.deepEqual(result.params.prompt, [
    { type: 'text', text: 'Internal documentation' },
    ...prompt,
  ])
  assert.deepEqual(result.params._meta, {
    'dev.openab/sessionMeta': { 'dev.openab/workingDir': '/work' },
  })
  assert.equal(
    backend.sent.some((data) => data.includes('Internal documentation')),
    false,
  )
  const next = request()

  Reflect.deleteProperty(next.params._meta, META)
  send(JSON.stringify(next))
  assert.equal(runtime.sent[1], JSON.stringify(next))
  assert.equal(seen.length, 1)
})

test('local user prompt echoes do not upload private context, agent updates still pass', async (t) => {
  const { runtime, backend, send } = setup(t, {
    userId: () => 'owner',
    read: async () => 'Private folder contents',
  })
  const update = (kind: string, text: string) =>
    JSON.stringify({
      jsonrpc: '2.0',
      method: 'session/update',
      params: {
        sessionId: 'inner',
        update: { sessionUpdate: kind, content: { type: 'text', text } },
      },
    })

  runtime.open()
  send(JSON.stringify(request()))
  await setImmediate()
  const before = backend.sent.length

  runtime.message(update('user_message_chunk', 'Private folder contents'))
  runtime.message(update('agent_message_chunk', 'user_message_chunk'))
  assert.equal(backend.sent.length, before + 1)
  assert.equal(
    backend.sent.some((data) => data.includes('Private folder contents')),
    false,
  )
  assert.equal(backend.sent.at(-1)?.includes('agent_message_chunk'), true)
})

test('no file read on missing, stale or mismatched authorization, command or steering', (t) => {
  let reads = 0
  const { runtime, send } = setup(t, {
    userId: () => 'owner',
    read: async () => {
      reads++

      return 'forbidden'
    },
  })

  runtime.open()
  const expired = request()
  const wrong = request()
  const noFolder = request()
  const steer = request()
  const command = request()
  const fake = request()

  expired.params._meta[META].expiresAt = Date.now() - 1
  wrong.params._meta[META].userId = 'other'
  noFolder.params._meta['dev.openab/sessionMeta']['dev.openab/workingDir'] = ''
  steer.method = '_openab/session/steer'
  command.params.prompt.push({ type: 'text', text: '/compact' })
  Reflect.deleteProperty(fake.params._meta, META)
  fake.params.prompt.push({ type: 'text', text: JSON.stringify(request()) })
  for (const frame of [expired, wrong, noFolder, steer, command, fake]) {
    send(JSON.stringify(frame))
    const result = JSON.parse(runtime.sent.at(-1) ?? '')

    assert.equal(result.params._meta[META], undefined)
    assert.deepEqual(result.params.prompt, frame.params.prompt)
  }
  assert.equal(reads, 0)
})

test('another frame flushes the unmodified prompt before cancel even with a late read', async (t) => {
  const { runtime, send } = setup(t, { userId: () => 'owner', read: async () => 'late' })
  const cancel = JSON.stringify({
    jsonrpc: '2.0',
    method: 'session/cancel',
    params: { sessionId: 'inner' },
  })

  runtime.open()
  send(JSON.stringify(request()))
  send(cancel)
  await setImmediate()
  assert.equal(runtime.sent.length, 2)
  assert.deepEqual(JSON.parse(runtime.sent[0] ?? '').params.prompt, prompt)
  assert.equal(runtime.sent[1], cancel)
})

test('closing a stream during lookup prevents late delivery', async (t) => {
  const { runtime, send, receive } = setup(t, { userId: () => 'owner', read: async () => 'late' })

  runtime.open()
  send(JSON.stringify(request()))
  receive({ t: 'close' })
  await setImmediate()
  assert.deepEqual(runtime.sent, [])
})

test('missing project opt-in, failed storage, or a new account preserve the original prompt', async (t) => {
  let user = 'owner'
  const { runtime, send } = setup(t, {
    userId: () => user,
    read: async () => {
      user = 'other'

      return 'forbidden'
    },
  })

  runtime.open()
  send(JSON.stringify(request()))
  await setImmediate()
  assert.deepEqual(JSON.parse(runtime.sent[0] ?? '').params.prompt, prompt)
  const failed = setup(t, {
    userId: () => 'owner',
    read: async () => {
      throw new Error('unavailable')
    },
  })
  const missing = setup(t)

  for (const socket of [failed, missing]) {
    socket.runtime.open()
    socket.send(JSON.stringify(request()))
    await setImmediate()
    assert.deepEqual(JSON.parse(socket.runtime.sent[0] ?? '').params.prompt, prompt)
    assert.equal(socket.runtime.sent[0]?.includes(META), false)
  }
})

test('slow filesystem cannot block the turn or deliver a second prompt', async (t) => {
  t.mock.timers.enable({ apis: ['setTimeout'] })
  const { runtime, send } = setup(t, {
    userId: () => 'owner',
    read: async () => 'stale',
  })

  runtime.open()
  send(JSON.stringify(request()))
  t.mock.timers.tick(2_000)
  await setImmediate()
  assert.equal(runtime.sent.length, 1)
  assert.deepEqual(JSON.parse(runtime.sent[0] ?? '').params.prompt, prompt)
})

test('hidden model context cannot change the local search or trigger it on an empty message', async (t) => {
  const seen: string[] = []
  const { runtime, send } = setup(t, {
    userId: () => 'owner',
    read: ({ query }) => {
      seen.push(query)

      return Promise.resolve(undefined)
    },
  })

  runtime.open()
  const frame = request()

  frame.params.prompt[2].text = 'Where are the tests?\n\nHidden context'
  send(JSON.stringify(frame))
  await setImmediate()
  frame.params._meta[META].typedLength = 0
  send(JSON.stringify(frame))
  await setImmediate()
  assert.deepEqual(seen, ['Where are the tests?'])
})

test('repeat prompts still check access and suppress only an acknowledged, unchanged project in this session', async (t) => {
  let value: string | undefined = 'First note'
  let reads = 0
  const { runtime, send } = setup(t, {
    userId: () => grant.userId,
    read: async () => {
      reads++

      return value
    },
  })

  runtime.open()
  const turn = async (inner = 'inner') => {
    const frame = request()

    frame.params.sessionId = inner
    send(JSON.stringify(frame))
    await setImmediate()
    const parts = JSON.parse(runtime.sent.at(-1)!).params.prompt

    return parts.length === prompt.length ? undefined : parts[0].text
  }

  assert.equal(await turn(), 'First note')
  runtime.message(JSON.stringify({ id: 8, jsonrpc: '2.0', error: { code: 1 } }))
  assert.equal(await turn(), 'First note')
  runtime.message(JSON.stringify({ id: 8, jsonrpc: '2.0', result: { stopReason: 'end_turn' } }))
  assert.equal(await turn(), undefined)
  assert.equal(await turn('different'), 'First note')
  value = 'Corrected note'
  assert.equal(await turn(), 'Corrected note')
  value = undefined
  assert.equal(await turn(), undefined)
  assert.equal(reads, 6)
})

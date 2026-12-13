import assert from 'node:assert/strict'
import { EventEmitter, once } from 'node:events'
import { test } from 'node:test'

import { RuntimeTunnelClient } from '../../local-runtime/tunnel-client.ts'

import { config, setup } from './test-host.ts'
import { message, metadata } from './test-transport.ts'

import type { SocketEvent } from '../../local-runtime/tunnel-streams.ts'

const { engineTransport } = await import('./transport.ts')

class Backend extends EventEmitter {
  readyState = 1

  addEventListener(type: string, listener: (event: SocketEvent) => void) {
    this.on(type, listener)
  }

  send(data: string) {
    this.emit('reply', JSON.parse(data))
  }

  async deliver(frame: Record<string, unknown>) {
    const next = once(this, 'reply')

    this.emit('message', { data: JSON.stringify({ s: 'one', ...frame }) })
    const [response] = await next

    return response as { t: string; d: string }
  }

  async request(id: number, method: string, params: Record<string, unknown>) {
    const d = JSON.stringify({ jsonrpc: '2.0', id, method, params })
    const response = await this.deliver({ t: 'data', d })

    return JSON.parse(response.d) as { result?: { sessionId: string }; error?: unknown }
  }

  close() {
    this.readyState = 3
  }
}

test('the tunnel cannot add project memory or open device tools for an engine chat', async (t) => {
  const { host, id } = setup(t)
  const transport = engineTransport(host)
  const backend = new Backend()
  const read = t.mock.fn(async () => 'project text')
  const deviceTool = t.mock.fn(() => new Backend())
  const client = new RuntimeTunnelClient({
    connectBackend: () => backend,
    status: () => ({ agents: {} }),
    projectMemory: { userId: () => 'owner', read },
    connectRuntime: (purpose, _provider, instanceId) => transport.open(purpose, instanceId ?? ''),
    connectTerminal: deviceTool,
    connectFile: deviceTool,
    connectExec: deviceTool,
  })

  t.after(() => {
    client.stop()
    transport.close()
  })
  await host.connect(id, config, crypto.randomUUID())
  client.start()
  backend.emit('open')
  const open = { t: 'open', provider: 'mexerica-engine', instanceId: id }

  for (const purpose of ['terminal', 'file', 'exec'])
    assert.equal((await backend.deliver({ ...open, purpose })).t, 'close')
  assert.equal(deviceTool.mock.callCount(), 0)
  assert.equal((await backend.deliver({ ...open, purpose: 'transport' })).t, 'opened')
  await backend.request(1, 'initialize', { protocolVersion: 1 })
  const meta = metadata({ NUPHOS_TOKEN: crypto.randomUUID() })
  const { result } = await backend.request(2, 'session/new', { _meta: meta })

  assert.ok(result)
  const params = message(result.sessionId, 'chat', { ...meta, 'dev.openab/workingDir': 'project' })
  const grant = {
    userId: 'owner',
    teamId: 'team',
    sessionId: 'bot',
    typedLength: 4,
    expiresAt: Date.now() + 10000,
  }

  const response = await backend.request(3, 'session/prompt', {
    ...params,
    _meta: { ...params._meta, 'ai.mexerica/projectMemory': grant },
  })

  assert.ok(response.error)
  assert.equal(read.mock.callCount(), 0)
})

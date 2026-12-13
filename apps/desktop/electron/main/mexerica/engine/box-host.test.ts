import assert from 'node:assert/strict'
import { randomBytes } from 'node:crypto'
import { test } from 'node:test'

import { boxHost } from './box-host.ts'
import { engineVersion } from './inventory.ts'
import { boxDevice, isBoxHostCredential } from './vps-box.ts'
import { requireBoxConfinement } from './vps.ts'

import type { SocketEvent } from '../../local-runtime/tunnel-client.ts'
import type { TestContext } from 'node:test'

const api = 'https://example.invalid'
const fixture = {
  box: true,
  engineHost: true,
  userId: 'owner',
  deviceId: 'device',
  installationId: 'install-first',
  credential: `mxe_${randomBytes(32).toString('base64url')}`,
  apiUrl: api,
}
const device = boxDevice(fixture, api)

class Wire {
  readyState = 0
  readonly frames: { t: string; s?: string; status?: Record<string, unknown> }[] = []
  private readonly listeners = new Map<string, ((event: SocketEvent) => void)[]>()

  addEventListener(event: string, listener: (value: SocketEvent) => void) {
    this.listeners.set(event, [...(this.listeners.get(event) ?? []), listener])
  }

  send(data: string) {
    this.frames.push(JSON.parse(data) as (typeof this.frames)[number])
  }

  close(_code?: number, _reason?: string) {
    this.readyState = 3
  }

  emit(name: string, event: SocketEvent = {}) {
    if (name === 'open') this.readyState = 1
    if (name === 'close') this.readyState = 3
    for (const listener of this.listeners.get(name) ?? []) listener(event)
  }

  request(s: string, purpose: string, provider = 'mexerica-engine') {
    this.emit('message', {
      data: JSON.stringify({ t: 'open', s, purpose, provider, instanceId: 'engine-one' }),
    })
  }
}

async function flush() {
  await new Promise<void>((resolve) => setImmediate(resolve))
}

function harness(t: TestContext) {
  const state = { now: 100, current: true, stopped: 0, opened: 0 }
  const connections: { wire: Wire; reject: (status: number) => void }[] = []
  const engines: { ready: () => void; stop: AbortSignal; current: () => boolean }[] = []
  const host = boxHost({
    device,
    current: () => state.current,
    now: () => state.now,
    stopped: () => {
      state.stopped++
    },
    dial: (url, headers, reject) => {
      assert.equal(url, `${api}/agent/devices/device/runtime-tunnel`)
      assert.ok(headers.authorization === `Bearer ${device.credential}`)
      const wire = new Wire()

      connections.push({ wire, reject })

      return wire
    },
    engine: (current, notify) => {
      const stop = new AbortController()
      const runtime = new Wire()
      let ready: () => void = assert.fail
      let available = false

      const offered = new Promise<void>((resolve) => {
        ready = resolve
      })

      engines.push({ ready, stop: stop.signal, current })

      return {
        refresh: async () => {
          await offered
          available = current()
          notify()
        },
        status: () =>
          available
            ? {
                mexericaEngine: {
                  box: true,
                  version: 1,
                  build: engineVersion,
                  profiles: [
                    {
                      instanceId: 'engine-one',
                      label: 'Fixture',
                      kind: 'card',
                      model: 'fixture',
                      ready: true,
                    },
                  ],
                },
              }
            : {},
        close: () => {
          stop.abort()
          runtime.close()
        },
        open: () => {
          if (!available) return null
          state.opened++

          return runtime
        },
      }
    },
  })

  t.after(() => host.close())

  return { state, host, connections, engines }
}

test('only the scoped Box credential is eligible and older EngineHost implementations are refused', () => {
  assert.equal(isBoxHostCredential(fixture), true)
  assert.equal(isBoxHostCredential({ box: true, credential: 'worker-fixture' }), false)
  assert.equal(isBoxHostCredential({ ...fixture, engineHost: false }), true)
  for (const value of [
    { ...fixture, box: undefined },
    { ...fixture, engineHost: false },
    { ...fixture, installationId: '' },
    { ...fixture, credential: 'worker-fixture' },
    { ...fixture, apiUrl: 'https://other.invalid' },
  ])
    assert.throws(() => boxDevice(value, api))
  for (const url of ['http://example.invalid', `${api}/elsewhere`, `${api}?query=1`])
    assert.throws(() => boxDevice({ ...fixture, apiUrl: url }, url))
  assert.throws(() => requireBoxConfinement({}))
  assert.doesNotThrow(() => requireBoxConfinement({ boxConfinementVersion: 1 }))
})

test('the dedicated tunnel advertises only the Box engine, with no worker operations', async (t) => {
  const { host, connections, engines, state } = harness(t)

  host.resume()
  const { wire } = connections[0]!

  wire.emit('open')
  wire.request('early', 'transport')
  assert.equal(state.opened, 0)
  engines[0]!.ready()
  await flush()
  const status = wire.frames.findLast((frame) => frame.t === 'status')?.status

  assert.ok(status)
  assert.deepEqual(status.agents, {})
  assert.equal(status.localTerminal, false)
  assert.equal(status.localExec, false)
  assert.equal(status.fileImport, false)
  assert.equal(status.agentInstances, false)
  assert.equal(status.localBrowser, false)
  const report = status.mexericaEngine as Record<string, unknown>

  assert.equal(report.box, true)
  assert.equal('vps' in report, false)
  for (const purpose of ['exec', 'file', 'terminal', 'browser', 'attachments', 'cua', 'instances'])
    wire.request(purpose, purpose, 'opencode')
  wire.request('worker', 'transport', 'opencode')
  assert.equal(state.opened, 0)
  assert.equal(wire.frames.filter(({ t: type }) => type === 'close').length, 9)
  wire.request('engine', 'transport')
  assert.equal(state.opened, 1)
  wire.request('engine-control', 'control')
  assert.equal(state.opened, 2)
})

test('pause closes the epoch, ignores late vault readiness and resume reauthenticates', async (t) => {
  const { host, connections, engines, state } = harness(t)

  host.resume()
  const first = connections[0]!

  first.wire.emit('open')
  host.pause()
  assert.ok(engines[0]?.stop.aborted)
  engines[0]!.ready()
  await flush()
  assert.equal(
    first.wire.frames.some((frame) => frame.status?.mexericaEngine),
    false,
  )
  host.resume()
  const second = connections[1]!

  first.reject(403)
  assert.equal(state.stopped, 0)
  second.wire.emit('open')
  assert.equal(engines[0]?.current(), false)
  assert.equal(engines[1]?.current(), true)
  engines[1]!.ready()
  await flush()
  state.now += 10_000
  second.wire.request('stale', 'transport')
  assert.equal(state.opened, 0)
  host.tick()
  assert.ok(engines[1]?.stop.aborted)
  assert.equal(connections.length, 3)
  assert.equal(connections[2]?.wire.frames.length, 0)
})

test('revocation or changed local binding stops work without a worker fallback', (t) => {
  const { host, connections, engines, state } = harness(t)

  host.resume()
  connections[0]!.wire.emit('open')
  state.current = false
  host.tick()
  assert.equal(state.stopped, 1)
  assert.ok(engines[0]?.stop.aborted)
  state.current = true
  host.resume()
  assert.equal(connections.length, 1)
})

test('a rejected dedicated bearer cannot reconnect or fall back to the worker', (t) => {
  const { host, connections, state } = harness(t)

  host.resume()
  const first = connections[0]!

  first.reject(403)
  assert.equal(first.wire.readyState, 3)
  assert.equal(state.stopped, 1)
  host.resume()
  assert.equal(connections.length, 1)
})

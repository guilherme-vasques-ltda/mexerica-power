import assert from 'node:assert/strict'
import { setImmediate } from 'node:timers/promises'
import { test } from 'node:test'

import { LocalDiagnosticsService } from './service.ts'

import type { LocalDiagnosticsEvent } from '../../src/api/local-diagnostics-types.ts'
import type { ProcessTable } from './process-system.ts'

const shell = { pid: 42109, ppid: 1, birth: 'a', bornAt: 0, cpuMs: 0, name: 'sh' }
const child = { ...shell, pid: 42110, ppid: shell.pid, birth: 'b', name: 'node' }
const outsider = { ...shell, pid: 42111, birth: 'c', name: 'python' }
const table: ProcessTable = new Map([
  [shell.pid, shell],
  [child.pid, child],
  [outsider.pid, outsider],
])
const listeners = [child, outsider].map((row) => ({
  address: '127.0.0.1',
  port: 3000,
  family: 'ipv4' as const,
  pid: row.pid,
  name: row.name,
}))

function fixture() {
  let captures = 0
  const service = new LocalDiagnosticsService({
    system: {
      platform: 'linux',
      readPosix: (pid) => table.get(pid),
      list: () => Promise.resolve(table),
    },
    collect: () => {
      captures++

      return Promise.resolve({ status: 'ok', rows: listeners })
    },
  })
  const owner = {}
  const events: LocalDiagnosticsEvent[] = []
  const stop = service.subscribe(owner, (event) => events.push(event))
  const registered = service.register({
    source: 'terminal',
    pid: shell.pid,
    owner,
    terminalId: 'dock',
  })!

  return { owner, events, registered, service, captures: () => captures, stop }
}

test('conflicts notify their owner and process grants are issued when the inspector opens', async (t) => {
  const f = fixture()
  const other = {}
  const foreign: LocalDiagnosticsEvent[] = []

  t.after(() => f.service.dispose())
  f.service.subscribe(other, (event) => foreign.push(event))
  f.registered.output('listen EADDR')
  f.registered.output('INUSE: address already in use 127.0.0.1:3000\n')
  await setImmediate()
  const state = f.service.state(f.owner)

  assert.equal(f.captures(), 0)
  const {
    listeners: [managed, external],
  } = await f.service.listPorts(f.owner)
  const otherPorts = await f.service.listPorts(other)

  assert.deepEqual(state.conflict, {
    port: 3000,
    address: '127.0.0.1',
    detectedAt: state.conflict?.detectedAt,
  })
  assert.equal(managed?.terminalId, 'dock')
  assert.ok(managed?.processId)
  assert.equal(external?.ownership, 'external')
  assert.equal(external?.processId, undefined)
  assert.equal(otherPorts.listeners[0].processId, undefined)
  assert.equal(
    foreign.some(({ type }) => type === 'port-conflict'),
    false,
  )
  assert.ok(
    f.events.every(
      (event, index) => !index || f.events[index - 1].state.revision < event.state.revision,
    ),
  )
  f.stop()
  f.service.thermalChanged('critical')
  assert.equal(f.events.at(-1)?.type, 'port-conflict')
  f.service.pageGone(f.owner)
  assert.equal(f.service.state(f.owner).conflict, null)
})

test('ownerless exec conflict has no output or process authority and pressure works without a root', async (t) => {
  const service = new LocalDiagnosticsService({
    system: {
      platform: 'linux',
      readPosix: (pid) => table.get(pid),
      list: () => Promise.resolve(table),
    },
    collect: () => Promise.resolve({ status: 'ok', rows: listeners }),
  })
  const owner = {}

  t.after(() => service.dispose())
  service.thermalChanged('critical')
  assert.equal(service.state(owner).pressure.thermal, 'critical')
  const run = service.register({ source: 'exec', pid: child.pid, sessionId: 'opaque-runtime-id' })

  run?.output('bind: address already in use\n', 'stderr')
  run?.dispose()
  await setImmediate()
  const state = service.state(owner)
  const ports = await service.listPorts(owner)

  assert.equal(state.conflict?.port, undefined)
  assert.ok(state.conflict)
  assert.equal(JSON.stringify(state).includes('opaque-runtime-id'), false)
  assert.equal(
    ports.listeners.some(({ canTerminate }) => canTerminate),
    false,
  )
})

test('suspending cancels the single sampler and resume starts another only after it settles', async (t) => {
  t.mock.timers.enable({ apis: ['setTimeout'] })
  const pending: { signal: AbortSignal; resolve: (table: ProcessTable) => void }[] = []
  const service = new LocalDiagnosticsService({
    system: {
      platform: 'linux',
      readPosix: (pid) => table.get(pid),
      list: (signal) => new Promise((resolve) => pending.push({ signal, resolve })),
    },
  })

  t.after(() => service.dispose())
  service.register({ source: 'terminal', pid: shell.pid })
  service.start()
  service.start()
  t.mock.timers.tick(1)
  t.mock.timers.tick(20_000)
  assert.equal(pending.length, 1)
  service.suspend(true)
  assert.equal(pending[0].signal.aborted, true)
  service.suspend(false)
  t.mock.timers.tick(1)
  assert.equal(pending.length, 1)
  pending[0].resolve(table)
  await setImmediate()
  t.mock.timers.tick(5_001)
  assert.equal(pending.length, 2)
  service.dispose()
  assert.equal(pending[1].signal.aborted, true)
  pending[1].resolve(table)
  await setImmediate()
  t.mock.timers.tick(20_000)
  assert.equal(pending.length, 2)
})

test('replacing a conflict cancels its old timer, and expiry pushes a fresh state', (t) => {
  t.mock.timers.enable({ apis: ['setTimeout', 'Date'] })
  const f = fixture()
  const foreign: LocalDiagnosticsEvent[] = []

  t.after(() => f.service.dispose())
  f.service.subscribe({}, (event) => foreign.push(event))
  f.registered.output('listen EADDRINUSE 127.0.0.1:3000\n')
  t.mock.timers.tick(30_000)
  f.registered.output('listen EADDRINUSE 127.0.0.1:3001\n')
  t.mock.timers.tick(29_999)
  assert.equal(f.events.at(-1)?.state.conflict?.port, 3001)
  const revision = f.events.at(-1)?.state.revision ?? 0

  t.mock.timers.tick(30_000)
  assert.equal(f.service.state(f.owner).conflict?.port, 3001)
  t.mock.timers.tick(1)
  assert.equal(f.events.at(-1)?.state.conflict, null)
  assert.equal(f.service.state(f.owner).conflict, null)
  assert.ok((f.events.at(-1)?.state.revision ?? 0) > revision)
  assert.equal(
    foreign.some(({ type }) => type === 'port-conflict'),
    false,
  )
})

test('an exec conflict survives process exit and clears for all subscribers after its TTL', (t) => {
  t.mock.timers.enable({ apis: ['setTimeout'] })
  const f = fixture()
  const global: LocalDiagnosticsEvent[] = []
  const other = {}
  const run = f.service.register({ source: 'exec', pid: outsider.pid })!

  t.after(() => f.service.dispose())
  f.service.subscribe(other, (event) => global.push(event))
  run.output('listen EADDRINUSE 127.0.0.1:3002\n')
  run.dispose()
  assert.equal(f.service.state(other).conflict?.port, 3002)
  t.mock.timers.tick(60_000)
  assert.equal(f.events.at(-1)?.state.conflict, null)
  assert.equal(global.at(-1)?.state.conflict, null)
})

test('Windows samples at 15 seconds while subscribed and still detects sustained CPU', async (t) => {
  t.mock.timers.enable({ apis: ['setTimeout', 'Date'] })
  let captures = 0
  const service = new LocalDiagnosticsService({
    system: {
      platform: 'win32',
      readPosix: (pid) => table.get(pid),
      list: () => {
        const process = { ...child, cpuMs: 15_000 * captures++ }

        return Promise.resolve(
          new Map([
            [shell.pid, shell],
            [child.pid, process],
          ]),
        )
      },
    },
    monotonic: Date.now,
  })
  const owner = {}

  t.after(() => service.dispose())
  service.register({ source: 'terminal', pid: shell.pid, terminalId: 'dock', owner })
  service.start()
  t.mock.timers.tick(60_000)
  assert.equal(captures, 0)
  const stop = service.subscribe(owner, () => undefined)

  t.mock.timers.tick(0)
  await setImmediate()
  assert.equal(captures, 1)
  t.mock.timers.tick(14_999)
  assert.equal(captures, 1)
  t.mock.timers.tick(1)
  await setImmediate()
  assert.equal(captures, 2)
  for (let i = 0; i < 2; i++) {
    t.mock.timers.tick(15_000)
    await setImmediate()
  }
  assert.equal(captures, 4)
  assert.equal(service.state(owner).pressure.cpu[0]?.cpu, 100)
  stop()
  t.mock.timers.tick(60_000)
  assert.equal(captures, 4)
  assert.deepEqual(service.state(owner).pressure.cpu, [])
})

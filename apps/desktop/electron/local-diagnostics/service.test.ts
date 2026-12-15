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
  const signals: [number, string][] = []
  const service = new LocalDiagnosticsService({
    system: {
      platform: 'linux',
      readPosix: (pid) => table.get(pid),
      list: () => Promise.resolve(table),
    },
    collect: () => Promise.resolve({ status: 'ok', rows: listeners }),
    signal: (pid, action) => {
      signals.push([pid, String(action)])

      return true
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

  return { owner, events, registered, service, signals, stop }
}

test('port conflicts correlate occupant, expose controls only to their owner and carry revisions', async (t) => {
  const f = fixture()
  const other = {}
  const foreign: LocalDiagnosticsEvent[] = []

  t.after(() => f.service.dispose())
  f.service.subscribe(other, (event) => foreign.push(event))
  f.registered.output('listen EADDR')
  f.registered.output('INUSE: address already in use 127.0.0.1:3000\n')
  await setImmediate()
  const state = f.service.state(f.owner)
  const [managed, external] = state.conflict?.listeners ?? []
  const otherPorts = await f.service.listPorts(other)

  assert.equal(state.conflict?.port, 3000)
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
  assert.equal(f.events.at(-1)?.type, 'ports-changed')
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

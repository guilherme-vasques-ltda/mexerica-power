import assert from 'node:assert/strict'
import { test } from 'node:test'

import { LocalProcessRegistry } from './process-registry.ts'
import { ancestry } from './process-system.ts'

import type { SystemProcess } from './process-system.ts'

test('registry leases are unique and invalidated only for their own generation', () => {
  const events: boolean[] = []
  const row = { pid: 41001, ppid: 9, birth: 'old', bornAt: 1, cpuMs: 0, name: 'shell' }
  const registry = new LocalProcessRegistry(
    () => row,
    (_root, removed) => events.push(removed),
  )
  const first = registry.register({ pid: row.pid, source: 'terminal' })!

  row.birth = 'new'
  const second = registry.register({ pid: row.pid, source: 'terminal' })!

  assert.notEqual(first.root.id, second.root.id)
  assert.equal(Object.isFrozen(second.root), true)
  first.dispose()
  assert.deepEqual(registry.list(), [second.root])
  registry.dispose()
  second.dispose()
  assert.deepEqual(events, [false, true, false, true])
  assert.equal(registry.register({ pid: row.pid, source: 'terminal' }), undefined)
})

test('ancestry attributes a grandchild, rejects reparenting, cycles and a recycled root PID', () => {
  const root = { pid: 41001, ppid: 1, birth: 'a', bornAt: 1, cpuMs: 0, name: 'sh' }
  const parent = { ...root, pid: 41002, ppid: root.pid, birth: 'b' }
  const child = { ...root, pid: 41003, ppid: parent.pid, birth: 'c' }
  const table = new Map<number, SystemProcess>([
    [root.pid, root],
    [parent.pid, parent],
    [child.pid, child],
  ])
  const read = (pid: number) => table.get(pid)
  const registry = new LocalProcessRegistry(read, () => undefined)
  const registered = registry.register({ pid: root.pid, source: 'terminal', terminalId: 'a-tab' })!

  assert.equal(registry.resolveOwnership(child.pid, read), registered.root)
  parent.ppid = child.pid
  assert.equal([...ancestry(child.pid, read)].length, 2)
  assert.equal(registry.resolveOwnership(child.pid, read), null)
  parent.ppid = 1
  assert.equal(registry.resolveOwnership(child.pid, read), undefined)
  parent.ppid = root.pid
  root.birth = 'recycled'
  assert.equal(registry.resolveOwnership(child.pid, read), null)
})

test('invalid PIDs are rejected before inspecting the host', (t) => {
  const read = t.mock.fn()
  const registry = new LocalProcessRegistry(read, () => undefined)

  for (const pid of [0, 1, -22, 5.5, NaN, Infinity, process.pid]) {
    assert.equal(registry.register({ pid, source: 'exec' }), undefined)
  }
  assert.equal(read.mock.callCount(), 0)
})

test('Windows binds a direct child once, leaving disconnected or recycled identities unverified', () => {
  const registry = new LocalProcessRegistry(
    () => undefined,
    () => undefined,
  )
  const root = registry.register({ pid: 49001, source: 'exec' })!.root
  const row = {
    pid: root.pid,
    ppid: 88,
    birth: 'first',
    bornAt: root.startedAt,
    cpuMs: 0,
    name: 'node',
  }
  const table = new Map([[root.pid, row]])
  const read = (pid: number) => table.get(pid)

  registry.bindWindows(table)
  assert.equal(registry.resolveOwnership(root.pid, read), null)
  row.ppid = process.pid
  registry.bindWindows(table)
  assert.equal(registry.resolveOwnership(root.pid, read), root)
  row.birth = 'second'
  registry.bindWindows(table)
  assert.equal(registry.resolveOwnership(root.pid, read), null)
})

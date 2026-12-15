import assert from 'node:assert/strict'
import { test } from 'node:test'

import { ProcessActions, parseAction } from './process-actions.ts'
import { LocalProcessRegistry } from './process-registry.ts'

import type { LocalProcessAction } from '../../src/api/local-diagnostics-types.ts'
import type { Listener } from './ports.ts'
import type { TerminationDetails } from './process-actions.ts'

const endpoint: Listener = {
  address: '127.0.0.1',
  port: 5173,
  family: 'ipv4',
  pid: 41502,
  name: 'node',
}
const yes = () => Promise.resolve(true)
const no = () => Promise.resolve(false)

function fixture(platform: NodeJS.Platform = 'linux') {
  const owner = {}
  const page = new AbortController()
  const row = {
    pid: 41502,
    ppid: 41501,
    bornAt: 0,
    birth: 'child',
    name: 'node',
    cpuMs: 0,
    stopped: false,
  }
  const shell = { ...row, pid: row.ppid, ppid: process.pid, birth: 'shell', name: 'sh' }
  const table = new Map([
    [shell.pid, shell],
    [row.pid, row],
  ])
  const registry = new LocalProcessRegistry(
    (pid) => table.get(pid),
    () => undefined,
  )
  const registration = registry.register({ pid: shell.pid, source: 'terminal', owner })!
  const signals: [number, string][] = []
  const env = { time: 1_001, occupies: true }
  const actions = new ProcessActions({
    platform,
    now: () => env.time,
    signal: (pid, signal) => signals.push([pid, signal]),
    inspect: () => Promise.resolve(table),
    readPosix: (pid) => table.get(pid),
    owns: (target, root, read) => registry.resolveOwnership(target.pid, read) === root,
    verifyEndpoint: () => Promise.resolve(env.occupies),
    changed: () => undefined,
  })
  const view = actions.describe(owner, { root: registration.root, row })
  const port = actions.describe(owner, { root: registration.root, row, endpoint })
  const act = (
    action: LocalProcessAction,
    processId = view.processId!,
    confirm: (target: TerminationDetails) => Promise<boolean> = yes,
    caller = owner,
  ) => actions.act(caller, { processId, action }, page.signal, confirm)

  return { actions, owner, row, shell, table, signals, view, port, act, env, registration, page }
}

test('opaque grants cannot be forged, altered or used from another window', async () => {
  const f = fixture()
  const { processId } = f.view

  assert.deepEqual(parseAction({ processId, action: 'pause' }), { processId, action: 'pause' })
  assert.equal(parseAction({ processId, action: 'pause', pid: 41502 }), null)
  assert.equal(parseAction({ processId, action: 'SIGKILL' }), null)
  assert.equal(parseAction({ processId: 41502, action: 'pause' }), null)
  assert.deepEqual(await f.act('pause', processId, yes, {}), { ok: false, reason: 'not-owned' })
  assert.deepEqual(await f.act('terminate', 'unregistered'), { ok: false, reason: 'not-found' })
  assert.deepEqual(f.signals, [])
})

test('invalid targets, the Desktop PID, external processes and an idle PTY root cannot be signaled', async () => {
  const f = fixture()

  for (const pid of [0, 1, -2, 2.2, NaN, Infinity, process.pid, f.shell.pid]) {
    const target = f.actions.describe(f.owner, {
      root: f.registration.root,
      row: { ...f.row, pid },
    })

    assert.equal(target.canTerminate, false)
    assert.equal(target.processId, undefined)
  }
  f.table.set(f.row.pid, { ...f.row, ppid: 1 })
  assert.deepEqual(await f.act('pause'), { ok: false, reason: 'stale-process' })
  assert.deepEqual(f.signals, [])
})

test('a live descendant can pause and resume, and cleanup resumes after page or root loss', async () => {
  const f = fixture()

  assert.deepEqual(await f.act('pause'), { ok: true })
  assert.equal(f.actions.pausedFor(f.owner)[0]?.processId, f.view.processId)
  assert.deepEqual(await f.act('resume'), { ok: true })
  await f.act('pause')
  f.table.delete(f.shell.pid)
  f.actions.release(undefined, f.owner)
  f.actions.dispose()
  assert.deepEqual(f.signals, [
    [f.row.pid, 'SIGSTOP'],
    [f.row.pid, 'SIGCONT'],
    [f.row.pid, 'SIGSTOP'],
    [f.row.pid, 'SIGCONT'],
  ])
  assert.deepEqual(f.actions.pausedFor(f.owner), [])
})

test('existing external stops, expired grants, Windows pause and an unverified birth are denied', async () => {
  const f = fixture()

  f.row.stopped = true
  assert.deepEqual(await f.act('pause'), { ok: false, reason: 'failed' })
  f.row.stopped = false
  f.env.time += 30_001
  assert.deepEqual(await f.act('pause'), { ok: false, reason: 'not-found' })
  const windows = fixture('win32')

  assert.equal(windows.view.canPause, false)
  assert.deepEqual(await windows.act('pause'), { ok: false, reason: 'unsupported' })
  const unverified = fixture()

  unverified.table.delete(unverified.row.pid)
  assert.deepEqual(await unverified.act('pause'), { ok: false, reason: 'stale-process' })
  assert.deepEqual([...f.signals, ...windows.signals, ...unverified.signals], [])
})

test('terminate confirms the endpoint scope then revalidates occupancy, identity, and page lifetime', async () => {
  const f = fixture()
  const processId = f.port.processId

  assert.deepEqual(await f.act('terminate', processId, no), { ok: false, reason: 'cancelled' })
  const stale = await f.act('terminate', processId, (details) => {
    assert.deepEqual(details, { name: 'node', pid: f.row.pid, port: 5173, wholeExecution: false })
    f.env.occupies = false

    return yes()
  })

  assert.deepEqual(stale, { ok: false, reason: 'stale-process' })
  f.env.occupies = true
  assert.deepEqual(
    await f.act('terminate', processId, () => {
      f.table.set(f.row.pid, { ...f.row, birth: 'replacement' })

      return yes()
    }),
    { ok: false, reason: 'stale-process' },
  )
  f.table.set(f.row.pid, f.row)
  assert.deepEqual(
    await f.act('terminate', processId, () => {
      f.page.abort()

      return yes()
    }),
    { ok: false, reason: 'cancelled' },
  )
  assert.deepEqual(f.signals, [])
})

test('endpoint actions cannot pause, serialize confirmation, and signal only after approval', async () => {
  const f = fixture()
  const processId = f.port.processId
  let approve!: (confirmed: boolean) => void
  let displayed!: () => void
  const confirmation = new Promise<boolean>((resolve) => {
    approve = resolve
  })
  const showing = new Promise<void>((resolve) => {
    displayed = resolve
  })

  assert.deepEqual(await f.act('pause', processId), { ok: false, reason: 'unsupported' })
  const result = f.act('terminate', processId, () => {
    displayed()

    return confirmation
  })

  await showing
  assert.deepEqual(f.signals, [])
  assert.deepEqual(await f.act('pause'), { ok: false, reason: 'failed' })
  approve(true)
  assert.deepEqual(await result, { ok: true })
  assert.deepEqual(f.signals, [[f.row.pid, 'SIGTERM']])
})

test('cleanup never resumes a reused PID', async () => {
  const f = fixture()

  await f.act('pause')
  f.table.set(f.row.pid, { ...f.row, birth: 'reused' })
  f.actions.dispose()
  assert.deepEqual(f.signals, [[f.row.pid, 'SIGSTOP']])
})

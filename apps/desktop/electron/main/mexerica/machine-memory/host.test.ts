import assert from 'node:assert/strict'
import { mkdtempSync, readFileSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import path from 'node:path'
import test from 'node:test'

import { hostMemoryLimit, refuseNewSession } from './host.ts'
import { memoryLimitFile, readMemoryLimit, writeMemoryLimit } from './prefs.ts'
import { sessionMemory, sessionMemoryReader } from './sessions.ts'

import type { DeviceMetrics } from '../../../../src/api/device-types.ts'

const GB = 1024 ** 3
const newSession = JSON.stringify({ jsonrpc: '2.0', id: 7, method: 'session/new', params: {} })
const limit = { enabled: true, percent: 90 }

test('a new session on a full machine is answered with an error, never sent on', () => {
  const reply = JSON.parse(refuseNewSession(newSession, 93.6, limit) ?? 'null') as {
    id: number
    error: { code: number; data: unknown }
  }

  assert.equal(reply.id, 7)
  assert.equal(reply.error.code, -32000)
  assert.deepEqual(reply.error.data, { reason: 'machine_memory_full', percent: 94, limit: 90 })
})

test('anything else goes through: a prompt, a resume, under the limit, limit off, no reading', () => {
  const prompt = JSON.stringify({
    jsonrpc: '2.0',
    id: 8,
    method: 'session/prompt',
    params: { text: 'session/new' },
  })
  const resume = JSON.stringify({ jsonrpc: '2.0', id: 9, method: 'session/resume' })
  const notice = JSON.stringify({ jsonrpc: '2.0', method: 'session/new' })

  assert.equal(refuseNewSession(prompt, 99, limit), null)
  assert.equal(refuseNewSession(resume, 99, limit), null)
  assert.equal(refuseNewSession(notice, 99, limit), null)
  assert.equal(refuseNewSession(newSession, 90, limit), null)
  assert.equal(refuseNewSession(newSession, 99, { enabled: false, percent: 90 }), null)
  assert.equal(refuseNewSession(newSession, null, limit), null)
  assert.equal(refuseNewSession(Buffer.from(newSession), 99, limit), null)
  assert.equal(refuseNewSession('{"method":"session/new"', 99, limit), null)
})

test('the limit is kept on the machine, with the default when missing or broken', () => {
  const dir = mkdtempSync(path.join(tmpdir(), 'memory-limit-'))

  try {
    assert.deepEqual(readMemoryLimit(dir), limit)
    assert.deepEqual(writeMemoryLimit(dir, { enabled: true, percent: 80 }), {
      enabled: true,
      percent: 80,
    })
    assert.deepEqual(readMemoryLimit(dir), { enabled: true, percent: 80 })
    assert.throws(() => writeMemoryLimit(dir, { enabled: true, percent: 99 }))
    assert.deepEqual(JSON.parse(readFileSync(memoryLimitFile(dir), 'utf8')), {
      enabled: true,
      percent: 80,
    })
  } finally {
    rmSync(dir, { recursive: true, force: true })
  }
})

test('each Bot counts its whole process tree, largest first', () => {
  const processes = [
    { pid: 10, ppid: 1, args: 'openab', rssBytes: 100 },
    { pid: 11, ppid: 10, args: 'claude', rssBytes: 2 * GB },
    { pid: 12, ppid: 11, args: 'node', rssBytes: GB },
    { pid: 20, ppid: 1, args: 'openab', rssBytes: 100 },
    { pid: 21, ppid: 20, args: 'codex', rssBytes: GB },
    { pid: 30, ppid: 1, args: 'other', rssBytes: 8 * GB },
  ]

  assert.deepEqual(
    sessionMemory(processes, [
      { pid: 20, provider: 'codex' },
      { pid: 10, provider: 'claude-code' },
      { pid: 99, provider: 'grok' },
      { provider: 'pi' },
    ]),
    [
      { label: 'claude-code', bytes: 3 * GB + 100 },
      { label: 'codex', bytes: GB + 100 },
    ],
  )
})

test('process lists are read at most every 30 seconds', async () => {
  let reads = 0
  let now = 0
  const read = sessionMemoryReader(
    () => [{ pid: 1, provider: 'codex' }],
    () => {
      reads += 1

      return Promise.resolve([{ pid: 1, ppid: 0, args: 'x', rssBytes: GB }])
    },
    () => now,
  )

  assert.equal(read(), undefined)
  await new Promise((resolve) => setImmediate(resolve))
  assert.deepEqual(read(), [{ label: 'codex', bytes: GB }])
  now = 29_999
  read()
  assert.equal(reads, 1)
  now = 30_000
  read()
  assert.equal(reads, 2)
})

test('the host reports its limit, takes a new one, and refuses from its last reading', async () => {
  const dir = mkdtempSync(path.join(tmpdir(), 'memory-limit-'))
  let changed = 0
  const host = hostMemoryLimit(
    () => dir,
    () => {
      changed += 1
    },
  )
  const forwarded: unknown[] = []
  const [status, instances] = host.wrap(
    () => ({ agents: {} }),
    (request) => {
      forwarded.push(request)

      return Promise.resolve({ ok: true })
    },
  )
  let used = 15 * GB
  const sample = host.sample(
    () =>
      Promise.resolve<DeviceMetrics>({
        sampledAt: new Date().toISOString(),
        cpuPercent: 5,
        memory: { used, total: 16 * GB },
        disk: { used: 1, total: 2 },
      }),
    () => [],
  )

  try {
    assert.deepEqual(status().memoryLimit, limit)
    assert.equal(host.refuse(newSession), null, 'no reading yet')
    await sample()
    assert.ok(host.refuse(newSession))
    used = 12 * GB
    await sample()
    assert.equal(host.refuse(newSession), null)

    assert.deepEqual(await instances({ method: 'memoryLimit', enabled: true, percent: 70 }), {
      enabled: true,
      percent: 70,
    })
    assert.equal(changed, 1)
    assert.deepEqual(status().memoryLimit, { enabled: true, percent: 70 })
    assert.ok(host.refuse(newSession), '12 of 16 GB is above 70%')
    await assert.rejects(instances({ method: 'memoryLimit', enabled: true, percent: 50 }))
    await instances({ method: 'memoryProtection', enabled: true })
    assert.deepEqual(forwarded, [{ method: 'memoryProtection', enabled: true }])
  } finally {
    rmSync(dir, { recursive: true, force: true })
  }
})

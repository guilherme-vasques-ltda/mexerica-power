import assert from 'node:assert/strict'
import test from 'node:test'

import { agentHttpProductEvent } from '../../../electron/agent/stream-errors.ts'

import {
  DEFAULT_MEMORY_LIMIT,
  machineMemoryRefusal,
  memoryBlocked,
  memoryPercent,
  parseMemoryLimit,
} from '../../../shared/mexerica/machine-memory.ts'
import { blockedReason, machineMemory, ramTone, sessionLabel } from './presentation.ts'
import { memoryRefusalToast } from './refusal.ts'

import type { AgentDevice } from '../../api/device-types.ts'

const GB = 1024 ** 3
const device = (over: Partial<AgentDevice> = {}): AgentDevice => ({
  deviceId: 'mac',
  label: 'Mac',
  platform: 'darwin',
  online: true,
  metricsStatus: 'live',
  metrics: {
    sampledAt: new Date().toISOString(),
    cpuPercent: 12,
    memory: { used: 10 * GB, total: 16 * GB },
    disk: { used: 50 * GB, total: 100 * GB },
  },
  ...over,
})

test('a limit is whole and between 70% and 95%', () => {
  assert.deepEqual(parseMemoryLimit({ enabled: true, percent: 85 }), { enabled: true, percent: 85 })
  assert.equal(parseMemoryLimit({ enabled: true, percent: 69 }), null)
  assert.equal(parseMemoryLimit({ enabled: true, percent: 96 }), null)
  assert.equal(parseMemoryLimit({ enabled: true, percent: 80.5 }), null)
  assert.equal(parseMemoryLimit({ percent: 80 }), null)
  assert.deepEqual(DEFAULT_MEMORY_LIMIT, { enabled: true, percent: 90 })
})

test('only above the limit, and only with the limit on, is a machine full', () => {
  assert.equal(memoryBlocked(90, DEFAULT_MEMORY_LIMIT), false)
  assert.equal(memoryBlocked(90.1, DEFAULT_MEMORY_LIMIT), true)
  assert.equal(memoryBlocked(99, { enabled: false, percent: 90 }), false)
  assert.equal(memoryBlocked(null, DEFAULT_MEMORY_LIMIT), false)
  assert.equal(memoryPercent({ used: 1, total: 0 }), null)
  assert.equal(memoryPercent({ used: 3, total: 4 }), 75)
})

test('the meter is neutral below 75%, yellow up to the limit and red above it', () => {
  assert.equal(ramTone(63), 'neutral')
  assert.equal(ramTone(74.9), 'neutral')
  assert.equal(ramTone(75), 'warn')
  assert.equal(ramTone(90), 'warn')
  assert.equal(ramTone(91), 'danger')
  assert.equal(ramTone(81, { enabled: true, percent: 80 }), 'danger')
})

test('an older server sends no limit: the default applies and the app works it out', () => {
  const full = machineMemory(
    device({
      metrics: { ...device().metrics!, memory: { used: 15 * GB, total: 16 * GB } },
    }),
  )

  assert.equal(full?.percent, 94)
  assert.deepEqual(full?.limit, DEFAULT_MEMORY_LIMIT)
  assert.equal(full?.adjustable, false)
  assert.equal(full?.blocked, true)
  assert.equal(machineMemory(device())?.blocked, false)
})

test("a newer server's verdict wins, and a stale reading never blocks", () => {
  const reported = machineMemory(
    device({
      memoryLimit: { enabled: true, percent: 70 },
      memoryLimitAdjustable: true,
      memoryBlocked: false,
    }),
  )
  const stale = machineMemory(
    device({
      metricsStatus: 'stale',
      metrics: { ...device().metrics!, memory: { used: 15 * GB, total: 16 * GB } },
    }),
  )

  assert.equal(reported?.blocked, false)
  assert.equal(reported?.adjustable, true)
  assert.equal(stale?.percent, 94)
  assert.equal(stale?.blocked, false)
  assert.equal(machineMemory(device({ metricsStatus: 'offline' }))?.percent, null)
  assert.equal(machineMemory(undefined), null)
})

test('what uses the most memory is shown by its program name', () => {
  const memory = machineMemory(
    device({ metrics: { ...device().metrics!, sessions: [{ label: 'codex', bytes: GB }] } }),
  )

  assert.deepEqual(memory?.sessions, [{ label: 'codex', bytes: GB }])
  assert.equal(sessionLabel('claude-code'), 'Claude Code')
  assert.equal(sessionLabel('something-else'), 'something-else')
  assert.match(blockedReason({ percent: 94, limit: DEFAULT_MEMORY_LIMIT }), /94/u)
})

test("the server's refusal of a new session on a full machine says why", () => {
  const details = { reason: 'machine_memory_full', percent: 94, limit: 90, runtimeId: 'local_u_d' }
  const event = agentHttpProductEvent({
    code: 'runtime_not_accepting_message',
    message: 'This machine is using 94% of its memory',
    details,
  })

  assert.deepEqual(machineMemoryRefusal(details), { percent: 94, limit: 90 })
  assert.deepEqual(event, {
    type: 'runtime-not-ready',
    message: 'This machine is using 94% of its memory',
    memory: { percent: 94, limit: 90 },
  })
  assert.ok(memoryRefusalToast(event as { memory?: unknown })?.[0].includes('94'))
})

test('a busy runtime keeps its usual refusal', () => {
  const event = agentHttpProductEvent({ code: 'runtime_not_accepting_message', message: 'Busy' })

  assert.deepEqual(event, { type: 'runtime-not-ready', message: 'Busy' })
  assert.equal(memoryRefusalToast(event as { memory?: unknown }), null)
  assert.equal(machineMemoryRefusal({ reason: 'other' }), null)
})

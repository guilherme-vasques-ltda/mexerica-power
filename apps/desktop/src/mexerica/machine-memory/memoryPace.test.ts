import assert from 'node:assert/strict'
import { test } from 'node:test'

import { memoryPollMs } from './memoryPace.ts'

import type { AgentDevice } from '../../api/device-types.ts'

const machine = (used: number, more: object = {}) =>
  ({
    deviceId: 'mac',
    label: 'Mac',
    metricsStatus: 'live',
    metrics: { cpuPercent: 10, memory: { used, total: 100 } },
    ...more,
  }) as unknown as AgentDevice

test('a machine with room is read seldom, one near a limit or being looked at often', () => {
  assert.equal(memoryPollMs(machine(20), false), 30_000)
  assert.equal(memoryPollMs(machine(20), true), 5_000, 'its numbers are open')
  assert.equal(memoryPollMs(machine(99), false), 5_000)
  assert.equal(memoryPollMs(machine(20, { memoryBlocked: true }), false), 5_000)
  assert.equal(
    memoryPollMs(
      machine(20, { metrics: { cpuPercent: 95, memory: { used: 20, total: 100 } } }),
      false,
    ),
    5_000,
  )
})

test('numbers on their way are read often; a machine without them is not', () => {
  for (const metricsStatus of ['waiting', 'stale'])
    assert.equal(memoryPollMs(machine(20, { metricsStatus }), false), 5_000)
  for (const metricsStatus of ['offline', 'unsupported'])
    assert.equal(memoryPollMs(machine(20, { metricsStatus, metrics: null }), false), 30_000)
  assert.equal(memoryPollMs(undefined, false), 30_000)
})

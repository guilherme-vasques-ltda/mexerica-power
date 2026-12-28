import assert from 'node:assert/strict'
import test from 'node:test'

import { runDurationLabel } from './labels.ts'

test('duration uses wall time across offsets and includes queue and approval time', () => {
  const createdAt = '2026-12-20T09:00:00-03:00'
  const endedAt = '2026-12-20T13:05:00Z'

  for (const status of ['failed', 'cancelled', 'completed'] as const) {
    assert.equal(runDurationLabel({ status, createdAt, endedAt }), 'Total time: 1h 5m')
    assert.equal(runDurationLabel({ status, createdAt, endedAt: createdAt }), 'Total time: 0s')
    assert.equal(
      runDurationLabel({ status, createdAt, endedAt: '2026-12-20T12:00:15Z' }),
      'Total time: 15s',
    )
  }
})

test('no clock for an open run or an absent, reversed or invalid date', () => {
  const createdAt = '2026-12-20T12:00:00Z'
  const endedAt = '2026-12-20T13:05:00Z'

  for (const status of ['queued', 'running', 'paused', 'waiting_approval'] as const)
    assert.equal(runDurationLabel({ status, createdAt, endedAt }), '')
  for (const end of [null, '', 'invalid', '2026-12-20T11:59:59Z'])
    assert.equal(runDurationLabel({ status: 'completed', createdAt, endedAt: end }), '')
  assert.equal(runDurationLabel({ status: 'completed', createdAt: 'invalid', endedAt }), '')
})

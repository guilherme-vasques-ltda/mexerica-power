import assert from 'node:assert/strict'
import { test } from 'node:test'

import { formatActivityTime, formatDuration } from './deviceActivity.ts'

test('formatDuration scales from milliseconds to minutes', () => {
  assert.equal(formatDuration(0), '0 ms')
  assert.equal(formatDuration(850), '850 ms')
  assert.equal(formatDuration(2500), '2.5 s')
  assert.equal(formatDuration(42_000), '42 s')
  assert.equal(formatDuration(65_000), '1m 05s')
})

test('formatActivityTime is relative within a day', () => {
  const now = new Date('2026-09-23T12:00:00.000Z')

  assert.equal(formatActivityTime('2026-09-23T11:59:30.000Z', now), 'Just now')
  assert.equal(formatActivityTime('2026-09-23T11:45:00.000Z', now), '15m ago')
  assert.equal(formatActivityTime('2026-09-23T09:00:00.000Z', now), '3h ago')
  assert.notEqual(formatActivityTime('2026-09-20T09:00:00.000Z', now), '')
  assert.equal(formatActivityTime('not a date', now), '')
})

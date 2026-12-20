import assert from 'node:assert/strict'

import test from 'node:test'

import { lifecycleFilterOf, matchesLifecycle } from './contract.ts'
import { datetimeLocalValue, snoozeUntilProblem } from './snooze.ts'

test('a lifecycle falls in one filter: active, snoozed or settled', () => {
  const empty = { settledAt: null, snoozedUntil: null, wokeReason: null }
  const snoozed = { ...empty, snoozedUntil: '2026-12-21T12:00:00Z' }
  const settled = { ...empty, settledAt: '2026-12-20T12:00:00Z' }

  assert.equal(lifecycleFilterOf(empty), 'active')
  assert.equal(lifecycleFilterOf(snoozed), 'snoozed')
  assert.equal(lifecycleFilterOf(settled), 'settled')
  assert.equal(matchesLifecycle(empty, 'active'), true)
  assert.equal(matchesLifecycle(empty, 'snoozed'), false)
  assert.equal(matchesLifecycle(snoozed, 'snoozed'), true)
  assert.equal(matchesLifecycle(settled, 'settled'), true)
  // A task without lifecycle (another source or an older server) stays in Active.
  assert.equal(matchesLifecycle(undefined, 'active'), true)
  assert.equal(matchesLifecycle(undefined, 'settled'), false)
})

test('snooze accepts only a future time up to one year ahead', () => {
  const now = new Date(2026, 11, 20, 10, 0)
  const oneYear = new Date(now)

  oneYear.setFullYear(oneYear.getFullYear() + 1)

  assert.equal(snoozeUntilProblem(new Date(now.getTime() - 1), now), 'past')
  assert.equal(snoozeUntilProblem(now, now), 'past')
  assert.equal(snoozeUntilProblem(new Date(now.getTime() + 3_600_000), now), null)
  assert.equal(snoozeUntilProblem(new Date(oneYear.getTime() + 1), now), 'too-far')
  assert.equal(snoozeUntilProblem(new Date(Number.NaN), now), 'past')
})

test('the datetime field takes local time without seconds', () => {
  assert.equal(datetimeLocalValue(new Date(2026, 0, 5, 9, 7)), '2026-01-05T09:07')
})

import assert from 'node:assert/strict'
import { test } from 'node:test'

import { parseStatusSummary } from './statusSummary.ts'

const summary = {
  asOf: '2026-12-21T12:00:00.000Z',
  windowStart: '2026-12-14T12:00:00.000Z',
  windowDays: 7,
  facts: { questionsWaitingForYou: 0, tasksDone: 3 },
}

test('the facts the server sent are kept as they are', () => {
  assert.deepEqual(parseStatusSummary(summary), {
    asOf: summary.asOf,
    windowStart: summary.windowStart,
    windowDays: 7,
    facts: { questionsWaitingForYou: 0, tasksDone: 3 },
  })
})

test('a missing fact stays unavailable, never zero', () => {
  const parsed = parseStatusSummary({ ...summary, facts: { tasksDone: 2 } })

  assert.deepEqual(parsed?.facts, { tasksDone: 2 })
  assert.equal('questionsWaitingForYou' in (parsed?.facts ?? {}), false)
})

test('an invalid fact is dropped, not coerced to zero', () => {
  for (const value of [-1, 1.5, '2', null, NaN, Infinity]) {
    const parsed = parseStatusSummary({
      ...summary,
      facts: { questionsWaitingForYou: value, tasksDone: value },
    })

    assert.deepEqual(parsed?.facts, {})
  }
})

test('spend and conversations in progress are not facts: a server that sends them is ignored', () => {
  const parsed = parseStatusSummary({
    ...summary,
    facts: { tasksDone: 3, spentUsd: 2.1, runningNow: 4 },
  })

  assert.deepEqual(parsed?.facts, { tasksDone: 3 })
})

test('an unreadable window or answer gives nothing to show', () => {
  assert.equal(parseStatusSummary(null), null)
  assert.equal(parseStatusSummary('summary'), null)
  assert.equal(parseStatusSummary({ ...summary, asOf: 'yesterday' }), null)
  assert.equal(parseStatusSummary({ ...summary, windowStart: undefined }), null)
})

test('missing facts object reads as no facts known', () => {
  assert.deepEqual(parseStatusSummary({ ...summary, facts: undefined })?.facts, {})
})

test('a window other than seven days is not shown under the seven-day label', () => {
  assert.equal(parseStatusSummary({ ...summary, windowDays: 30 }), null)
  assert.equal(parseStatusSummary({ ...summary, windowDays: undefined }), null)
})

import assert from 'node:assert/strict'
import { test } from 'node:test'

import {
  announcesLoops,
  formatTokens,
  orderLoops,
  parseLoop,
  parseLoops,
  topSpenders,
} from './contract.ts'

import type { LoopRow } from './contract.ts'

const row = (over: Partial<LoopRow> = {}): LoopRow => ({
  id: 'l1',
  sessionId: 'bot-1',
  reason: 'merge',
  check: 'merged?',
  status: 'active',
  checks: 1,
  maxChecks: 8,
  nextCheckAt: '2026-12-17T22:00:00.000Z',
  deadlineAt: '2026-12-24T21:00:00.000Z',
  createdAt: '2026-12-17T21:00:00.000Z',
  endedAt: null,
  outcome: null,
  tokensWeek: 100,
  tokensTotal: 100,
  forgotten: false,
  ...over,
})

test('only a server that announces loops: 1 shows them', () => {
  assert.equal(announcesLoops({ botSections: 1, automationCalendar: 1, loops: 1 }), true)
  assert.equal(announcesLoops({ botSections: 1, automationCalendar: 1 }), false)
  assert.equal(announcesLoops({ loops: 2 }), false)
  assert.equal(announcesLoops(null), false)
})

test('reads what the server sends and drops rows it does not understand', () => {
  const good = row()

  assert.deepEqual(parseLoop(good), good)
  assert.equal(parseLoop({ ...good, status: 'sleeping' }), null)
  assert.equal(parseLoop({ ...good, checks: -1 }), null)
  assert.equal(parseLoop({ ...good, nextCheckAt: 'soon' }), null)
  assert.deepEqual(parseLoops({ loops: [good, { id: 1 }], tokensWeek: 100 }), {
    loops: [good],
    tokensWeek: 100,
  })
  assert.equal(parseLoops({ loops: 'x', tokensWeek: 0 }), null)
  assert.equal(parseLoops(null), null)
})

test('the biggest spenders are summed per Bot, most first, and idle Bots are left out', () => {
  const rows = [
    row({ id: 'a', sessionId: 'b1', tokensWeek: 100 }),
    row({ id: 'b', sessionId: 'b2', tokensWeek: 900 }),
    row({ id: 'c', sessionId: 'b1', tokensWeek: 850 }),
    row({ id: 'd', sessionId: 'b3', tokensWeek: 0 }),
  ]

  assert.deepEqual(
    topSpenders(rows).map((entry) => [entry.sessionId, entry.tokensWeek, entry.loops]),
    [
      ['b1', 950, 2],
      ['b2', 900, 1],
    ],
  )
})

test('forgotten loops come first, then the soonest check, then the ended ones', () => {
  const ordered = orderLoops([
    row({ id: 'ended', status: 'resolved', nextCheckAt: null, endedAt: '2026-12-17T21:30:00Z' }),
    row({ id: 'later', nextCheckAt: '2026-12-18T09:00:00.000Z' }),
    row({ id: 'forgotten', forgotten: true, checks: 4, nextCheckAt: '2026-12-19T09:00:00.000Z' }),
    row({ id: 'soon' }),
  ])

  assert.deepEqual(
    ordered.map((entry) => entry.id),
    ['forgotten', 'soon', 'later', 'ended'],
  )
})

test('token counts read short', () => {
  assert.equal(formatTokens(950, 'en-US'), '950')
  assert.equal(formatTokens(12_300, 'en-US'), '12.3K')
})

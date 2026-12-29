import assert from 'node:assert/strict'
import { test } from 'node:test'

import { homeRequest } from '../home/contract.ts'

import { currentGoalDistance, validGoalNumber } from './goal-number.ts'

test('goals use a scoped route and accept a target of zero', () => {
  const team = 'team-1'
  const base = `/teams/${team}/mexerica-home/goals`
  const goalId = 'aaaaaaaaaaaaaaaaaaaaaaaa'

  assert.equal(validGoalNumber('0'), true)
  assert.equal(validGoalNumber(''), false)
  assert.equal(validGoalNumber('1.5'), false)
  assert.equal(validGoalNumber('-5'), false)
  assert.deepEqual(homeRequest(team, { kind: 'goals' }), { path: base, method: 'GET' })
  assert.deepEqual(
    homeRequest(team, {
      kind: 'commandGoal',
      goalId,
      command: { action: 'check', value: 0 },
    }),
    { path: `${base}/${goalId}`, method: 'POST', body: { action: 'check', value: 0 } },
  )
  assert.throws(() =>
    homeRequest(team, { kind: 'commandGoal', goalId: '../other', command: { action: 'remove' } }),
  )
})

test('an interrupted measurement cannot prove success and a confirmed deadline shows its actual result', () => {
  const reading = { value: 5, target: 5, at: '2026-12-30T12:00Z' }
  const row = { remaining: 0, history: [reading], status: 'active' as const }

  assert.equal(currentGoalDistance(row), 0)
  assert.equal(currentGoalDistance({ ...row, status: 'paused' }), null)
  assert.equal(
    currentGoalDistance({ ...row, history: [reading, { ...reading, value: null }] }),
    null,
  )
  assert.equal(currentGoalDistance({ ...row, status: 'expired', deadlineVerified: false }), null)
  assert.equal(currentGoalDistance({ ...row, status: 'expired', deadlineVerified: true }), 0)
  assert.equal(
    currentGoalDistance({ ...row, status: 'expired', deadlineVerified: true, remaining: 2 }),
    2,
  )
})

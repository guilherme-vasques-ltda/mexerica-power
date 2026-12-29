import assert from 'node:assert/strict'
import { test } from 'node:test'

import { homeRequest } from '../home/contract.ts'

import { validGoalNumber } from './goal-number.ts'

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

// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
import assert from 'node:assert/strict'
import test from 'node:test'

import { parseChoice } from './parse-choice.ts'

test('a full choice is read, and an absent reading stays absent', () => {
  const choice = { machine: 'Mac', model: 'sonnet', why: 'rule', usedPercent: 42 }

  assert.deepEqual(parseChoice({ ...choice, sharedWith: ['Mini', 3] }), {
    ...choice,
    sharedWith: ['Mini'],
  })
  assert.deepEqual(parseChoice({ machine: 'Mac', why: 'own' }), {
    machine: 'Mac',
    why: 'own',
    sharedWith: [],
  })
})

test('what this app does not know falls back to the server text', () => {
  for (const value of [
    undefined,
    'rule',
    { why: 'own' },
    { machine: 'Mac', why: 'new-reason' },
    { machine: 'Mac', why: 'fallback' },
  ])
    assert.equal(parseChoice(value), undefined)
  assert.equal(
    parseChoice({ machine: 'Mac', why: 'own', usedPercent: 900 })?.usedPercent,
    undefined,
  )
})

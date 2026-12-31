// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
import assert from 'node:assert/strict'
import test from 'node:test'

import { parseCeiling, parseRoute } from './parse-choice.ts'

const ai = { agent: 'Claude Code', computer: 'Mac' }

test('a full choice is read, and an absent reading stays absent', () => {
  const choice = { ai, model: 'sonnet', why: 'rule', usedPercent: 42 }

  assert.deepEqual(parseRoute({ choice: { ...choice, sharedWith: [ai, 3, {}] } }).choice, {
    ...choice,
    spentTogether: [],
    sharedWith: [ai],
  })
  assert.equal(parseRoute({ choice: { ai, why: 'own' } }).choice?.usedPercent, undefined)
  assert.equal(
    parseRoute({ choice: { ai, why: 'own', usedPercent: 900 } }).choice?.usedPercent,
    undefined,
  )
})

test('what this app does not know falls back to the server text', () => {
  for (const choice of [undefined, 'rule', { why: 'own' }, { ai, why: 'new-reason' }])
    assert.deepEqual(parseRoute({ reason: 'text', choice }), { routingReason: 'text' })
})

test('a ceiling is read only on a step that waits for it', () => {
  const ceiling = { kind: 'spent', receipt: 'r' }

  assert.deepEqual(parseCeiling(ceiling, 'waiting'), { ceiling })
  assert.deepEqual(parseCeiling(ceiling, 'running'), {})
  assert.deepEqual(parseCeiling({ ...ceiling, kind: 'later' }, 'waiting'), {})
  assert.deepEqual(parseCeiling({ kind: 'spent' }, 'waiting'), {})
})

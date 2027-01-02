// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
import assert from 'node:assert/strict'
import { test } from 'node:test'

import { readPlanningAi } from './planning-ai.ts'

test('an older app still shows the Agent AI for a newer fallback reason', () => {
  assert.deepEqual(readPlanningAi({ source: 'agent', fallback: 'limit', label: 'x' }), {
    source: 'agent',
    label: 'x',
  })
  assert.deepEqual(readPlanningAi({ source: 'agent', fallback: 'offline' }), {
    source: 'agent',
    fallback: 'offline',
  })
  assert.equal(readPlanningAi({ source: 'fast', fallback: 'limit', label: 'x' }), undefined)
})

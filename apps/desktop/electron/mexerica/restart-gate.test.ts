import assert from 'node:assert/strict'
import { test } from 'node:test'

import { holdRestart, restartActivityBlocked, restartActivityRevision } from './restart-activity.ts'
import { restartGate } from './restart-gate.ts'

test('a fresh verification is required both before and after policy confirmation', async () => {
  let quiet = true
  let checks = 0
  const gate = restartGate({
    quiet: () => quiet,
    revision: restartActivityRevision,
    check: async () => ++checks === 1,
  })

  assert.equal(await gate.verify(), true)
  assert.equal(await gate.verify(), false)
  quiet = false
  assert.equal(gate.stillIdle(), false)
})

test('a transfer starting even if it finishes during a probe invalidates the attempt', async () => {
  const gate = restartGate({
    quiet: () => !restartActivityBlocked(),
    revision: restartActivityRevision,
    check: async () => {
      const release = holdRestart()

      assert.equal(restartActivityBlocked(), true)
      release()

      return true
    },
  })

  assert.equal(await gate.verify(), false)
  assert.equal(restartActivityBlocked(), false)
  assert.equal(gate.stillIdle(), false)
})

test('a failed or interrupted probe can never be treated as idle', async () => {
  const gate = restartGate({
    quiet: () => true,
    revision: () => 0,
    check: async () => {
      throw new Error('no answer')
    },
  })

  assert.equal(await gate.verify(), false)
})

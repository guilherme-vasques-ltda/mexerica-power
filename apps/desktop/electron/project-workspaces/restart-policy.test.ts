// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
import assert from 'node:assert/strict'
import { test } from 'node:test'

import { closedCircuit, restartPolicy } from './restart-policy.ts'

test('permits three restarts, then opens the circuit on the fourth exit', () => {
  const circuit = closedCircuit()

  assert.equal(restartPolicy(circuit, 1000, 0, false).delay, null)
  for (const [now, wait] of [
    [1000, 1000],
    [3000, 2000],
    [6000, 4000],
  ]) {
    assert.equal(restartPolicy(circuit, now, now - 1000, true).delay, wait)
    circuit.attempts.push(now + wait)
  }
  assert.deepEqual(restartPolicy(circuit, 11_000, 10_000, true), {
    circuit: { attempts: [2000, 5000, 10_000], open: true },
    delay: null,
  })
})

test('expires the 60-second boundary and clears history after a stable run, while open needs manual reset', () => {
  const circuit = { attempts: [1000, 2000, 3000], open: false }

  assert.equal(restartPolicy(circuit, 60_999, 3000, true).circuit.open, true)
  assert.equal(restartPolicy(circuit, 61_000, 3000, true).delay, 4000)
  assert.equal(restartPolicy(circuit, 63_000, 3000, true).delay, 1000)
  assert.equal(restartPolicy({ ...circuit, open: true }, 120_000, 3000, true).circuit.open, true)
  assert.equal(restartPolicy(closedCircuit(), 120_000, 119_000, true).delay, 1000)
})

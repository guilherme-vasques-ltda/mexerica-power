// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
import assert from 'node:assert/strict'
import { test } from 'node:test'

import { planSteps } from './check-changed/plan.mjs'
import { measure, noRoom } from './check-changed/room.mjs'

const GB = 1024 ** 3
const has = (memory, disk) => ({
  memory: { free: memory[0] * GB, total: memory[1] * GB },
  disk: { free: disk[0] * GB, total: disk[1] * GB },
})
const local = {}

test('a shared machine keeps 6 GB of memory and 20 GB of disk', () => {
  assert.equal(noRoom(has([6, 64], [20, 500]), local), null)
  assert.match(noRoom(has([5.9, 64], [20, 500]), local), /^5\.9 GB of memory free, needs 6\.0 GB$/u)
  assert.match(noRoom(has([6, 64], [1.2, 500]), local), /^1\.2 GB of disk free, needs 20\.0 GB$/u)
  assert.match(noRoom(has([1, 64], [1, 500]), local), /memory.*; .*disk/u)
})

test('a small machine can still check its own work', () => {
  assert.equal(noRoom(has([2.5, 4], [10, 30]), local), null)
  assert.match(noRoom(has([2, 4], [10, 30]), local), /memory/u)
})

test('CI is never held, and a Mac is judged by its disk alone', () => {
  assert.equal(noRoom(has([0, 64], [0, 500]), { GITHUB_ACTIONS: 'true' }), null)
  assert.equal(noRoom({ disk: has([0, 0], [50, 500]).disk }, local), null)
  assert.ok(measure().disk.total > 0)
})

test('lint and tests wait for room; the quick guards do not', () => {
  const heavy = planSteps(['apps/backend/src/config/env.ts'])
    .filter((step) => step.heavy)
    .map((step) => step.name)

  assert.deepEqual(heavy, ['lint apps/backend', 'related tests'])
})

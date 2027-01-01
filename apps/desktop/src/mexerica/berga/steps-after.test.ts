import assert from 'node:assert/strict'
import { test } from 'node:test'

import { parseTower } from './parse-tower.ts'
import { bergaRequest } from './request.ts'
import { stepsAfter } from './steps-after.ts'

const step = (index: number, blockedBy?: number[]) => ({
  index,
  botId: 'bot',
  title: String(index),
  status: 'running',
  ...(blockedBy ? { blockedBy } : {}),
})

test('stopping a step counts everything that waits on it, and nothing else', () => {
  const steps = [step(0), step(1, [0]), step(2, [1]), step(3), step(4, [0, 3])]

  assert.deepEqual(
    steps.map((one) => stepsAfter(steps, one)),
    [3, 1, 0, 1, 0],
  )
})

test('a step is stopped by its place, only while the server says it can be', () => {
  const { method, path, body } = bergaRequest('team', { kind: 'stopStep', id: 'r1', index: 2 })

  assert.equal(method, 'POST')
  assert.match(path, /\/requests\/r1\/steps\/stop$/u)
  assert.deepEqual(body, { index: 2 })
  const read = (canStop: boolean, more: object) =>
    parseTower({
      items: [],
      requests: [{ id: 'r1', status: 'running', canStop, steps: [{ ...step(0), ...more }] }],
    }).requests[0]?.steps[0]?.canStop

  assert.equal(read(true, { canStop: true }), true)
  assert.equal(read(false, { canStop: true }), undefined)
  // An older server sends nothing, and the button does not show.
  assert.equal(read(true, {}), undefined)
})

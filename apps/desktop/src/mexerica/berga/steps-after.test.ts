import assert from 'node:assert/strict'
import { test } from 'node:test'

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

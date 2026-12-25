// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
import assert from 'node:assert/strict'
import { test } from 'node:test'

import { QUIET_MS, SHARED_WAIT_MS, createSharedInput } from './shared-input.ts'
import { jumpClock } from '../../../../test-fixtures/clock/jump-clock.ts'

jumpClock()

test('the window is free again once the person has been quiet for a moment', async () => {
  const shared = createSharedInput(() => performance.now())

  assert.equal(await shared.waited(new AbortController().signal), false, 'nobody to wait for')
  shared.touch()
  assert.equal(shared.active(), true)
  const from = performance.now()

  assert.equal(await shared.waited(new AbortController().signal), true)
  assert.ok(performance.now() - from >= QUIET_MS - 50)
  assert.equal(shared.active(), false)
})

test('Pause ends the wait at once', async () => {
  const shared = createSharedInput(() => 0)

  shared.touch()
  const stop = new AbortController()
  const waiting = shared.waited(stop.signal)

  stop.abort()
  assert.equal(await waiting, true)
})

test('a person who never stops ends the wait after the longest time', async (t) => {
  t.mock.timers.enable({ apis: ['setTimeout'] })
  let time = 0
  const answers: boolean[] = []
  const shared = createSharedInput(() => time)

  shared.touch()
  void shared.waited(new AbortController().signal).then((waited) => answers.push(waited))
  while (!answers.length && time < SHARED_WAIT_MS * 2) {
    time += QUIET_MS / 2
    shared.touch()
    t.mock.timers.tick(QUIET_MS / 2)
    await new Promise<void>((resolve) => setImmediate(resolve))
  }
  assert.deepEqual(answers, [true])
  assert.equal(shared.active(), true)
  assert.ok(time >= SHARED_WAIT_MS && time <= SHARED_WAIT_MS + QUIET_MS)
})

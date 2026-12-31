import { expect, test } from 'bun:test'

import { holdLiveCall } from '@/mexerica/voice/live-calls'

import { callsEnding, endCallsForRestart } from './calls'

/** Runs the wait on a fake clock; `each` sees every moment before it passes. */
async function run(graceMs: number, untilMs: number, each: (at: number) => void) {
  let at = 0

  await endCallsForRestart(graceMs, untilMs, {
    now: () => at,
    sleep: (ms) => {
      each(at)
      at += ms

      return Promise.resolve()
    },
  })

  return at
}

// One process stops once, so the order of these tests is the order of a shutdown's own states.
test('a live call goes on, and new ones are taken, until the notice before the end', async () => {
  const release = holdLiveCall('ana', () => {})
  let toldAt: number | undefined

  expect(callsEnding()).toBe(false)
  const over = await run(5_000, 60_000, (at) => {
    if (callsEnding()) toldAt ??= at
    if (toldAt !== undefined && at >= toldAt + 5_000) release()
  })

  expect(toldAt).toBe(55_000)
  expect(over).toBeLessThanOrEqual(61_000)
})

test('with no room to wait the notice comes at once, and a call that stays never holds the stop', async () => {
  const release = holdLiveCall('bia', () => {})

  expect(await run(5_000, 5_000, () => {})).toBe(6_000)
  release()
  expect(await run(5_000, 5_000, () => {})).toBe(0)
})

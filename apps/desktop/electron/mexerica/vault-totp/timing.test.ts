import assert from 'node:assert/strict'
import { test } from 'node:test'

import { codeAtSafeMoment } from './timing.ts'

import type { TotpKey } from '../../vault/totp.ts'

const secret = (): TotpKey => ({
  algorithm: 'SHA1',
  digits: 8,
  period: 30,
  key: Buffer.from('12345678901234567890'),
})

/** A wall clock and a monotonic one that move together unless told otherwise. */
function clocks(wallStart: number) {
  const state = { wall: wallStart, mono: 0, waits: [] as number[], jump: 0 }

  return {
    state,
    clocks: {
      wall: () => state.wall,
      mono: () => state.mono,
      wait: async (ms: number) => {
        state.waits.push(ms)
        state.wall += ms + state.jump
        state.mono += ms
      },
    },
  }
}

test('computes at once with five seconds or more left', async () => {
  const { clocks: c, state } = clocks(59_000 - 30_000 + 1_000)
  const result = await codeAtSafeMoment(secret(), c, { deadlineMono: 60_000, verify: () => true })

  assert.deepEqual(result, { ok: true, code: '94287082', counter: 1n })
  assert.deepEqual(state.waits, [])
})

test('with under five seconds left, waits for the next step once and checks again', async () => {
  const { clocks: c, state } = clocks(56_000)
  let checks = 0
  const result = await codeAtSafeMoment(secret(), c, {
    deadlineMono: 60_000,
    verify: () => {
      checks++

      return true
    },
  })

  assert.equal(result.ok, true)
  assert.equal(result.ok && result.counter, 2n)
  assert.equal(state.waits.length, 1)
  assert.equal(checks, 1)
})

test('expires when the next step comes after the deadline', async () => {
  const { clocks: c } = clocks(56_000)

  assert.deepEqual(
    await codeAtSafeMoment(secret(), c, { deadlineMono: 1_000, verify: () => true }),
    { ok: false, status: 'expired' },
  )
})

test('refuses when the wall clock moved apart from the monotonic one', async () => {
  const { clocks: c, state } = clocks(56_000)

  state.jump = 2_500
  assert.deepEqual(
    await codeAtSafeMoment(secret(), c, { deadlineMono: 60_000, verify: () => true }),
    { ok: false, status: 'unavailable' },
  )
})

test('refuses when the page changed while waiting', async () => {
  const { clocks: c } = clocks(56_000)

  assert.deepEqual(
    await codeAtSafeMoment(secret(), c, { deadlineMono: 60_000, verify: () => false }),
    { ok: false, status: 'denied' },
  )
})

test('zeroes the key it was given', async () => {
  const { clocks: c } = clocks(10_000)
  const s = secret()

  await codeAtSafeMoment(s, c, { deadlineMono: 60_000, verify: () => true })
  assert.ok(s.key.every((byte) => byte === 0))
})

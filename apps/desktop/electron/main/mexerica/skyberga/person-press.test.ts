// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
import assert from 'node:assert/strict'
import { test } from 'node:test'

import { PRESS_MS, createPersonPress } from './person-press.ts'

function rig() {
  const clock = { now: 0 }

  return { clock, press: createPersonPress(() => clock.now) }
}

test('a press answers the request that was waiting, once', async () => {
  const { press } = rig()

  press.about('a')
  press.seen()
  assert.equal(await press.take('a'), true)
  assert.equal(await press.take('a'), false, 'the same press never answers twice')
})

test('without a press nothing is taken, and an old one or one for another request does not count', async () => {
  const { clock, press } = rig()

  press.seen()
  press.about('a')
  assert.equal(await press.take('a'), false, 'pressed before the request')
  press.seen()
  clock.now += PRESS_MS + 1
  assert.equal(await press.take('a'), false, 'too old')
  press.seen()
  press.about('b')
  assert.equal(await press.take('a'), false)
  assert.equal(await press.take('b'), false, 'pressed on the request before')
})

test('the press may arrive just after the page, but not for a request that has gone', async () => {
  const { press } = rig()

  press.about('a')
  const late = press.take('a')

  press.seen()
  assert.equal(await late, true)
  const gone = press.take('a')

  press.about('b')
  press.seen()
  assert.equal(await gone, false)
})

test('a new snapshot of the same request keeps the press', async () => {
  const { press } = rig()

  press.about('a')
  press.seen()
  press.about('a')
  assert.equal(await press.take('a'), true)
})

import assert from 'node:assert/strict'
import { beforeEach, test } from 'node:test'

import { Window } from 'happy-dom'

const dom = new Window()

Object.defineProperty(globalThis, 'window', { configurable: true, value: dom })
Object.defineProperty(globalThis, 'localStorage', { configurable: true, value: dom.localStorage })

const {
  ACTIVITY_DETAIL_KEY,
  DEFAULT_ACTIVITY_DETAIL_LEVEL,
  readActivityDetailLevel,
  setActivityDetailLevel,
} = await import('./preference.ts')

beforeEach(() => {
  dom.localStorage.clear()
  setActivityDetailLevel(DEFAULT_ACTIVITY_DETAIL_LEVEL)
})

test('defaults to showing everything when this device saved nothing', () => {
  dom.localStorage.clear()

  assert.equal(ACTIVITY_DETAIL_KEY, 'mexerica.activityDetail')
  assert.equal(DEFAULT_ACTIVITY_DETAIL_LEVEL, 'everything')
  assert.equal(readActivityDetailLevel(), 'everything')
})

test('saves and reads each of the four levels', () => {
  for (const level of ['hide-successful', 'hide-technical', 'zen', 'everything'] as const) {
    setActivityDetailLevel(level)
    assert.equal(readActivityDetailLevel(), level)
    assert.equal(dom.localStorage.getItem(ACTIVITY_DETAIL_KEY), level)
  }
})

test('an unknown saved value falls back to showing everything', () => {
  dom.localStorage.setItem(ACTIVITY_DETAIL_KEY, 'unexpected')

  assert.equal(readActivityDetailLevel(), 'everything')
})

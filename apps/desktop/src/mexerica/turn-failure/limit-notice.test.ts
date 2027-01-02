import assert from 'node:assert/strict'
import { test } from 'node:test'

import { limitGoesOnText } from './limit-notice.ts'

test('a cut reply that waits for the limit says it goes on when the limit renews', () => {
  assert.match(
    limitGoesOnText('limit_waits')!,
    /goes on from there by itself when the limit renews/,
  )
})

test('a cut reply that moved to another AI says so, not that it waits', () => {
  const said = limitGoesOnText('limit_moved')!

  assert.match(said, /moved to another AI and goes on/)
  assert.doesNotMatch(said, /renews|Try again later/)
})

test('any other notice keeps its own words', () => {
  assert.match(limitGoesOnText('memory_waits')!, /ran out of memory.*goes on from there by itself/u)
  assert.equal(limitGoesOnText(undefined), undefined)
  assert.equal(limitGoesOnText('no_reply'), undefined)
})

import assert from 'node:assert/strict'
import { test } from 'node:test'

import { asksKey, AWAY_MS, briefOf, isReturn, lastWhole } from './rule.ts'

import type { SeenMessage } from './rule.ts'

const LEFT = 1_000_000_000
const BACK = LEFT + AWAY_MS
const message = (id: string, at: number, mine = false, text = ''): SeenMessage => ({
  id,
  at,
  mine,
  text,
})
const asked = message('q', LEFT - 60_000, true, 'Close November')
const before = [asked, message('a1', LEFT - 30_000)]
const after = [...before, message('a2', LEFT + 1_000), message('a3', LEFT + 2_000)]
const arrival = { visit: { at: LEFT, last: 'a1' }, now: BACK }

test('30 minutes away is a return; 29, a clock set back and a first visit are not', () => {
  assert.equal(isReturn({ at: LEFT }, BACK), true)
  assert.equal(isReturn({ at: LEFT }, LEFT + 29 * 60_000), false)
  assert.equal(isReturn({ at: LEFT }, LEFT - 60 * 60_000), false)
  assert.equal(isReturn(undefined, BACK), false)
})

test('nothing changed, nothing is said', () => {
  assert.equal(briefOf(arrival, before, [], false), null)
})

test('what arrived since, after the person’s own request', () => {
  assert.deepEqual(briefOf(arrival, after, [], false), {
    asked: 'Close November',
    fresh: ['a2', 'a3'],
    more: false,
    asks: 0,
  })
})

test('an open question alone is enough, until it is dismissed; another one is news', () => {
  assert.equal(briefOf(arrival, before, ['d1'], false)?.asks, 1)
  const dismissed = { ...arrival, visit: { ...arrival.visit, dismissed: asksKey(['d2', 'd1']) } }

  assert.equal(briefOf(dismissed, before, ['d1', 'd2'], false), null)
  assert.equal(briefOf(dismissed, before, ['d1', 'd3'], false)?.asks, 2)
  assert.equal(briefOf(dismissed, after, ['d1', 'd2'], false)?.asks, 2)
})

test('a message the person wrote since, here or elsewhere, moves the starting point', () => {
  const later = LEFT + 10_000
  const long = { ...arrival, now: later + AWAY_MS }
  const own = [...after, message('q2', later, true, 'And December?'), message('a4', later + 1)]

  assert.deepEqual(briefOf(long, own, [], false)?.fresh, ['a4'])
  assert.equal(briefOf({ ...arrival, now: later + AWAY_MS - 1 }, own, ['d1'], false), null)
  assert.equal(briefOf(arrival, [...after, message('q2', BACK + 1, true)], ['d1'], false), null)
})

test('the last message seen is gone: only later ones count, never a broken place', () => {
  const rewound = { ...arrival, visit: { at: LEFT, last: 'gone' } }

  assert.deepEqual(briefOf(rewound, after, [], false)?.fresh, ['a2', 'a3'])
  assert.equal(briefOf(rewound, before, [], false), null)
})

test('with earlier messages not loaded, the count is a minimum', () => {
  const tail = after.slice(2)

  assert.equal(briefOf(arrival, tail, [], true)?.more, true)
  assert.equal(briefOf(arrival, tail, [], false)?.more, false)
  assert.equal(briefOf(arrival, tail, [], true)?.asked, undefined)
})

test('a secret in the request is hidden and a long one is cut', () => {
  const said = (text: string) =>
    briefOf(arrival, [{ ...asked, text }, ...after.slice(1)], [], false)?.asked ?? ''
  const token = `ghp_${'a1B2'.repeat(9)}`

  assert.ok(!said(`use ${token} please`).includes(token))
  assert.ok(said('word '.repeat(100)).length <= 160)
})

test('a reply still being written was not seen whole', () => {
  assert.equal(lastWhole(after, true), 'a2')
  assert.equal(lastWhole(after, false), 'a3')
  assert.equal(lastWhole([asked], true), 'q')
  assert.equal(lastWhole([], false), undefined)
})

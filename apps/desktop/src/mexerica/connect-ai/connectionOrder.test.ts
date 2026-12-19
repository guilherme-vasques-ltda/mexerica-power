import assert from 'node:assert/strict'
import test from 'node:test'

import { chainOrder, chainWrites, inChain, leaveWrites, moved } from './connectionOrder.ts'

test('the list reads the fallback chain, then the connections in none', () => {
  assert.deepEqual(chainOrder(['a', 'b', 'c', 'd'], { c: 'a', a: 'b' }), ['c', 'a', 'b', 'd'])
  assert.deepEqual(chainOrder(['a', 'b'], {}), ['a', 'b'])
})

test('a fallback outside the list or a loop never hides a row', () => {
  assert.deepEqual(chainOrder(['a', 'b'], { a: 'box-runtime' }), ['a', 'b'])
  assert.deepEqual(chainOrder(['a', 'b', 'c'], { a: 'b', b: 'c', c: 'a' }), ['a', 'b', 'c'])
})

test('moving a row saves only the links that change and ends the chain at the last row', () => {
  const fallbacks = { a: 'b', b: 'c' }
  const order = moved(chainOrder(['a', 'b', 'c'], fallbacks), 2, -1)

  assert.deepEqual(order, ['a', 'c', 'b'])
  assert.deepEqual(chainWrites(order, fallbacks), [
    ['a', 'c'],
    ['c', 'b'],
    ['b', null],
  ])
})

test('the last row keeps a fallback that points outside the list', () => {
  assert.deepEqual(chainWrites(['a', 'b'], { a: 'b', b: 'box-runtime' }), [])
})

test('moving past either end changes nothing', () => {
  assert.deepEqual(moved(['a', 'b'], 0, -1), ['a', 'b'])
  assert.deepEqual(moved(['a', 'b'], 1, 1), ['a', 'b'])
})

test('a chain comes before the connections that are in none, so "the next one" holds', () => {
  assert.deepEqual(chainOrder(['b', 'c', 'a'], { c: 'a' }), ['c', 'a', 'b'])
})

test('the rows in a chain are the ones linked to another listed row', () => {
  assert.deepEqual(
    [...inChain(['a', 'b', 'c', 'd'], { a: 'b', c: 'box-runtime', d: 'd' })],
    ['a', 'b'],
  )
})

test('leaving the chain links the row before to the row after, and clears its own link', () => {
  const fallbacks = { a: 'b', b: 'c', c: 'box-runtime' }

  assert.deepEqual(leaveWrites('b', ['a', 'b', 'c'], fallbacks), [
    ['a', 'c'],
    ['b', null],
  ])
  assert.deepEqual(leaveWrites('c', ['a', 'b', 'c'], fallbacks), [
    ['b', null],
    ['c', null],
  ])
  assert.deepEqual(leaveWrites('a', ['a', 'b'], { a: 'b', b: 'a' }), [
    ['b', null],
    ['a', null],
  ])
})

import assert from 'node:assert/strict'
import { test } from 'node:test'

import { inOrder, movedOrder } from './reorder.ts'

test('dropping a message on another puts it in that place', () => {
  assert.deepEqual(movedOrder(['a', 'b', 'c'], 'c', 'a'), ['c', 'a', 'b'])
  assert.deepEqual(movedOrder(['a', 'b', 'c'], 'a', 'c'), ['b', 'c', 'a'])
  const same = ['a', 'b']

  assert.equal(movedOrder(same, 'a', 'a'), same)
  assert.equal(movedOrder(same, 'x', 'a'), same)
})

test('the server order shows until a local one exists; new messages go after it', () => {
  const items = [{ id: 'a' }, { id: 'b' }, { id: 'n' }]

  assert.equal(inOrder(items, null), items)
  assert.deepEqual(
    inOrder(items, ['b', 'a']).map((item) => item.id),
    ['b', 'a', 'n'],
  )
})

import assert from 'node:assert/strict'
import test from 'node:test'

import { fakeWindow } from './fake-window.ts'
import { badges } from './place.ts'
import { layout, numbered, stamp } from './targets.ts'

test('numbers the buttons in reading order, not the words', () => {
  const list = numbered(fakeWindow(['Ana', 'Bruno']))

  assert.deepEqual(
    list.map(({ role, box }) => [role, box.y]),
    [
      ['AXButton', 40],
      ['AXButton', 55],
    ],
  )
  assert.deepEqual(
    badges(list, 1, { x: 0, y: 0, width: 800, height: 600 }).map(({ text }) => text),
    ['1', '2'],
  )
})

test('a list that moved by a row is not the window that was numbered', () => {
  const before = fakeWindow(['Ana', 'Bruno'])
  const after = fakeWindow(['Bruno', 'Carla'])
  const [first] = numbered(before)

  assert.ok(first)
  // The same buttons in the same places: only the words beside them tell the rows apart.
  assert.notEqual(layout(before, numbered(before)), layout(after, numbered(after)))
  assert.notEqual(stamp(before, first.identity), stamp(after, first.identity))
  assert.equal(stamp(before, first.identity), stamp(fakeWindow(['Ana', 'Bruno']), first.identity))
})

test('a control that is gone has no stamp', () => {
  const [, second] = numbered(fakeWindow(['Ana', 'Bruno']))

  assert.ok(second)
  assert.equal(stamp(fakeWindow(['Ana']), second.identity), null)
})

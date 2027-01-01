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

const at = (x: number, y: number, width = 60, height = 20) => ({ x, y, width, height })
const windowOf = (nodes: { role: string; label?: string; frame: ReturnType<typeof at> }[]) => ({
  ...fakeWindow([]),
  nodes: [
    ...fakeWindow([]).nodes,
    ...nodes.map((one, i) => ({
      ...one,
      index: i + 1,
      parent_index: 0,
      depth: 1,
      element_token: `s1:${String(i + 1)}`,
    })),
  ],
})
/** Each item with its name above (a card) or on the line (a row), and the same button. */
const items = (role: string, names: string[], below: number) =>
  windowOf(
    names.flatMap((name, i) => [
      { role, label: name, frame: at(20, 40 + i * 120, 100) },
      { role: 'AXButton', label: 'Apagar', frame: at(below ? 20 : 300, 40 + i * 120 + below) },
    ]),
  )

for (const [where, role, below] of [
  ['above it', 'AXStaticText', 40],
  ['in a heading on its line', 'AXHeading', 0],
  ['in a picture on its line', 'AXImage', 0],
  ['in a group on its line', 'AXGroup', 0],
] as const) {
  test(`a number does not pass to another item named ${where}`, () => {
    const before = items(role, ['Ana', 'Bruno'], below)
    const after = items(role, ['Bruno', 'Ana'], below)
    const first = numbered(before).find((one) => one.role === 'AXButton')

    assert.ok(first)
    assert.notEqual(stamp(before, first.identity), stamp(after, first.identity))
    assert.notEqual(layout(before, numbered(before)), layout(after, numbered(after)))
  })
}

test('a row with a button of its own in the middle gets no number to click there', () => {
  const list = numbered(
    windowOf([
      { role: 'AXCell', label: 'Ana', frame: at(20, 40, 400, 40) },
      { role: 'AXButton', frame: at(200, 45, 40, 30) },
    ]),
  )

  assert.deepEqual(list, [])
})

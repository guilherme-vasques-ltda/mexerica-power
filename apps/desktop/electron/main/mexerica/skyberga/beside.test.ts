// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
import assert from 'node:assert/strict'
import { test } from 'node:test'

import { aimFor } from './aim.ts'
import { besideOf, redactedBeside, toldApart } from './beside.ts'

import type { Part } from './beside.ts'

const ITEMS = [
  ['Blue shirt', 'March 3'],
  ['Green mug', 'March 21'],
  ['Blue shirt', 'April 2'],
  ['Black cap', 'April 9'],
] as const
const box = (y: number, height = 19, x = 20, width = 100) => ({ x, y, width, height })
const part = (
  index: number,
  parent_index: number | null,
  role: string,
  label: string | undefined,
  frame = box(0),
): Part => ({ index, parent_index, role, label, frame })
const page = [part(0, null, 'AXWindow', 'Shop'), part(1, 0, 'AXWebArea', 'Shop')]
const buttons = (nodes: Part[]) => nodes.filter(({ role }) => role === 'AXButton')
const said = (nodes: Part[]) => buttons(nodes).map((one) => besideOf(nodes, one))
const WANTED = ITEMS.map((texts) => texts.join(' · '))

test('a button in a list, a table or a card of its own says what is in it', () => {
  const list = [...page, part(2, 1, 'AXHeading', 'Orders'), part(3, 2, 'AXStaticText', 'Orders')]
  const table = [...page]

  for (const [name, day] of ITEMS) {
    const group = list.length

    list.push(
      part(group, 1, 'AXGroup', `${name}\n${day}`),
      part(group + 1, group, 'AXStaticText', name),
      part(group + 2, group, 'AXStaticText', day),
      part(group + 3, group, 'AXButton', 'Cancel'),
    )
    const row = table.length

    table.push(
      part(row, 1, 'AXRow', undefined),
      part(row + 1, row, 'AXCell', undefined),
      part(row + 2, row + 1, 'AXStaticText', name),
      part(row + 3, row, 'AXCell', undefined),
      part(row + 4, row + 3, 'AXStaticText', day),
      part(row + 5, row, 'AXCell', undefined),
      part(row + 6, row + 5, 'AXButton', 'Cancel'),
    )
  }
  assert.deepEqual(said(list), WANTED)
  assert.deepEqual(said(table), WANTED)
})

/** As Safari gives a page whose cards are plain boxes: no box, only what is in them. */
function run(first: 'button' | 'texts', inner: number, outer: number) {
  const nodes = [
    ...page,
    part(2, 1, 'AXHeading', 'Orders', box(0)),
    part(3, 2, 'AXStaticText', 'Orders', box(0)),
  ]
  let y = 60
  const add = (role: string, label: string) => {
    nodes.push(part(nodes.length, 1, role, label, box(y)))
    y += 19 + inner
  }

  for (const [name, day] of ITEMS) {
    if (first === 'button') add('AXButton', 'Cancel')
    add('AXStaticText', name)
    add('AXStaticText', day)
    if (first === 'texts') add('AXButton', 'Cancel')
    y += outer - inner
  }

  return nodes
}

test('with no boxes the space says which texts go with each button', () => {
  assert.deepEqual(said(run('texts', 10, 40)), WANTED)
  assert.deepEqual(said(run('button', 10, 40)), WANTED)
})

test('in doubt it says nothing', () => {
  // The same space on both sides: each button could go with either.
  assert.deepEqual(said(run('texts', 12, 12)), [null, null, null, null])
  // Cards side by side, seen as one run.
  const grid = run('texts', 10, 40).map((node, at) => ({ ...node, frame: box(0, 19, at * 100) }))

  assert.deepEqual(said(grid), [null, null, null, null])
  // One button alone, loose in the page.
  const alone = [...page, part(2, 1, 'AXStaticText', 'Hello'), part(3, 1, 'AXButton', 'Delete')]

  assert.deepEqual(said(alone), [null])
})

test('a long card is cut to what the bar shows', () => {
  const nodes = [
    ...page,
    part(2, 1, 'AXGroup', undefined),
    part(3, 2, 'AXStaticText', 'word '.repeat(40)),
    part(4, 2, 'AXButton', 'Delete'),
  ]

  assert.equal(Array.from(said(nodes)[0]!).length, 60)
})

test('items of a list that say nothing are told by their place, which is no target for a question', () => {
  const nodes = [
    ...page,
    part(2, 1, 'AXCell', 'NoteCell'),
    part(3, 1, 'AXCell', 'NoteCell'),
    part(4, 1, 'AXButton', 'More'),
    part(5, 1, 'AXButton', 'More'),
  ]
  const places = nodes.map((node) => redactedBeside(nodes, node))

  assert.deepEqual(places, [null, null, '1', '2', null, null])
  assert.deepEqual(toldApart(nodes, 'AXCell', 'NoteCell › 2'), [nodes[3]])
  assert.deepEqual(toldApart(nodes, 'AXCell', 'NoteCell › 3'), [])
  assert.equal(aimFor({ nodes: nodes as never }, 'AXCell', 'NoteCell › 2'), 'many')
})

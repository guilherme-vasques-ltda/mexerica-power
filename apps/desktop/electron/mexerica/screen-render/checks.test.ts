import assert from 'node:assert/strict'
import { test } from 'node:test'

import { distinct, fontWarnings, layoutWarnings } from './checks.ts'

import type { Snapshot } from './layout.ts'

const screen = { width: 1000, height: 1000 }

/** One text box inside a `DIV` of `parent` bounds, under `HTML` and `BODY`. */
function page(box: number[], parent = [0, 0, 1000, 1000], overflow = 'visible'): Snapshot {
  const strings = ['HTML', 'BODY', 'DIV', '#text', 'hello', 'visible', overflow, '1']

  return {
    strings,
    documents: [
      {
        nodes: { parentIndex: [-1, 0, 1, 2], nodeName: [0, 1, 2, 3] },
        layout: {
          nodeIndex: [0, 1, 2, 3],
          bounds: [[0, 0, 1000, 1000], [0, 0, 1000, 1000], parent, box],
          styles: [
            [5, 5, 5, 7],
            [5, 5, 5, 7],
            [6, 6, 5, 7],
            [5, 5, 5, 7],
          ],
          text: [-1, -1, -1, 4],
        },
        textBoxes: { layoutIndex: [3], bounds: [box] },
      },
    ],
  }
}

const kinds = (snapshot: Snapshot) => layoutWarnings(snapshot, screen).map(({ tipo }) => tipo)

test('text inside the screen and its box warns of nothing', () => {
  assert.deepEqual(kinds(page([10, 10, 200, 50])), [])
})

test('text past the edge of the screen is named', () => {
  assert.deepEqual(kinds(page([900, 10, 200, 50])), ['fora_da_tela'])
  assert.deepEqual(kinds(page([10, 990, 200, 50])), ['fora_da_tela'])
})

test('text past a box that hides what overflows is cut, and only then', () => {
  assert.deepEqual(kinds(page([10, 30, 200, 80], [10, 30, 200, 40], 'hidden')), ['cortado'])
  assert.deepEqual(kinds(page([10, 30, 200, 80], [10, 30, 200, 40])), [])
  // A tight line height overshoots its box by a few pixels without cutting anything.
  assert.deepEqual(kinds(page([10, 26, 200, 48], [10, 30, 200, 40], 'hidden')), [])
})

test('a font of the computer is named, and an emoji is told apart from it', () => {
  const own = { familyName: 'Nunito', isCustomFont: true, glyphCount: 6 }
  const emoji = { familyName: 'Some Serif', isCustomFont: false, glyphCount: 1 }
  const arial = { familyName: 'Arial', isCustomFont: false, glyphCount: 5 }

  assert.deepEqual(
    fontWarnings([
      { text: 'Party 🎉', fonts: [own, emoji] },
      { text: 'Hello', fonts: [arial] },
    ]).map(({ tipo }) => tipo),
    ['emoji', 'fonte_do_computador'],
  )
})

test('the same warning is said once', () => {
  const twice = fontWarnings([
    { text: 'a', fonts: [{ familyName: 'Arial', isCustomFont: false, glyphCount: 1 }] },
    { text: 'b', fonts: [{ familyName: 'Arial', isCustomFont: false, glyphCount: 1 }] },
  ])

  assert.equal(distinct(twice).length, 1)
})

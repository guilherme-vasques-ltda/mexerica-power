// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
import assert from 'node:assert/strict'
import { test } from 'node:test'

import { createMovesAlone } from './moves-alone.ts'

const windowFrame = { x: 0, y: 0, width: 400, height: 300 }
const page = (advert: string, count = 'None', more: string[] = [], windowTitle = 'Shop') => ({
  pid: 1,
  window_id: 2,
  surfaceIdentity: 'one',
  windowTitle,
  windowFrame,
  nodes: [advert, count, ...more].map((label, index) => ({
    index,
    parent_index: null,
    depth: 0,
    role: 'AXStaticText',
    label,
    frame: { x: 0, y: index * 20, width: label.length * 8, height: 20 },
  })),
})

test('a text that changed with nobody acting is no proof, and any other change still is', () => {
  const alone = createMovesAlone()

  alone.idle(page('Shoes'))
  assert.equal(alone.only(page('Shoes'), page('Bag')), false, 'not known yet')
  alone.idle(page('Bag'))
  assert.equal(alone.only(page('Bag'), page('Pan')), true, 'the advert')
  assert.equal(alone.only(page('Bag'), page('Bag')), false, 'nothing changed')
  assert.equal(alone.only(page('Bag'), page('Pan', 'Once')), false, 'the count too')
  assert.equal(alone.only(page('Bag'), page('Bag', 'Once')), false, 'only the count')
  assert.equal(alone.only(page('Bag'), page('Pan', 'None', ['Done'])), false, 'something new')
  assert.equal(alone.only(page('Bag'), page('Pan', 'None', [], 'Cart')), false, 'another page')
})

test('what changes right after an action is not taken for something that moves alone', () => {
  const alone = createMovesAlone()

  alone.idle(page('Shoes', 'None'))
  alone.acted()
  alone.idle(page('Shoes', 'Once'))
  assert.equal(alone.only(page('Shoes', 'Once'), page('Shoes', 'Again')), false)
})

test('another page starts from nothing', () => {
  const alone = createMovesAlone()

  alone.idle(page('Shoes'))
  alone.idle(page('Bag'))
  alone.idle(page('Shoes', 'None', [], 'Cart'))
  assert.equal(
    alone.only(page('Shoes', 'None', [], 'Cart'), page('Bag', 'None', [], 'Cart')),
    false,
  )
})

test('one text that only changed in its place is told apart from anything that came or went', () => {
  const alone = createMovesAlone()

  assert.equal(alone.oneText(page('Shoes'), page('Bag')), true)
  assert.equal(alone.oneText(page('Shoes'), page('Shoes')), false)
  assert.equal(alone.oneText(page('Shoes'), page('Bag', 'None', ['Done'])), false)
  assert.equal(alone.oneText(page('Shoes'), page('Shoes', 'None', [], 'Cart')), false)
  assert.equal(alone.oneText(page('7'), page('77')), true, 'a number that got longer')
  assert.equal(alone.oneText(page('10:41'), page('10:42')), false, 'a clock')
})

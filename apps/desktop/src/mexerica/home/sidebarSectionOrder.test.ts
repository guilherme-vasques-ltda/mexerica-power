import assert from 'node:assert/strict'
import { test } from 'node:test'

import { applyEdit } from './sections.ts'
import { CAPY_BLOCK, MINE_BLOCK, arrangeBlocks } from './sidebarSectionOrder.ts'

test('Capy Captains starts first and My Bots last', () => {
  assert.deepEqual(arrangeBlocks([], ['a', 'b']), [CAPY_BLOCK, 'a', 'b', MINE_BLOCK])
})

test('the saved places hold while the Sessions follow the server order', () => {
  const saved = ['a', CAPY_BLOCK, MINE_BLOCK, 'b']

  assert.deepEqual(arrangeBlocks(saved, ['b', 'a']), ['b', CAPY_BLOCK, MINE_BLOCK, 'a'])
})

test('a new or deleted Session does not lose the saved places', () => {
  const saved = ['a', CAPY_BLOCK, MINE_BLOCK]

  assert.deepEqual(arrangeBlocks(saved, ['a', 'n']), ['a', 'n', CAPY_BLOCK, MINE_BLOCK])
  assert.deepEqual(arrangeBlocks(saved, []), [CAPY_BLOCK, MINE_BLOCK])
})

test('reordering Sessions keeps one the order does not name', () => {
  const sections = ['a', 'b', 'c'].map((id) => ({
    id,
    name: id,
    collapsed: false,
    sessionIds: [],
  }))

  assert.deepEqual(
    applyEdit(sections, { kind: 'order', ids: ['b', 'a'] }).map((section) => section.id),
    ['b', 'a', 'c'],
  )
})

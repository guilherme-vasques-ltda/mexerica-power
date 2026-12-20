import assert from 'node:assert/strict'
import { test } from 'node:test'

import { shownRows } from './model.ts'

const rows = [
  { id: 'a', chat: 'a', cpu: null, memory: 500, name: 'Revisão', bot: 'Suporte' },
  { id: 'b', chat: 'b', cpu: 30, memory: 10, name: 'Release', bot: 'Suporte' },
  { id: 'c', chat: 'c', cpu: 60, memory: null, name: 'Deploy', bot: null },
]

test('sorts on either metric without treating missing data as measured zero', () => {
  assert.deepEqual(
    shownRows(rows, '', 'cpu', 'pt-BR').map(({ id }) => id),
    ['c', 'b', 'a'],
  )
  assert.deepEqual(
    shownRows(rows, '', 'memory', 'pt-BR').map(({ id }) => id),
    ['a', 'b', 'c'],
  )
})

test('finds the task or its Bot without requiring case or accents', () => {
  assert.deepEqual(
    shownRows(rows, 'revisao', 'cpu', 'pt-BR').map(({ id }) => id),
    ['a'],
  )
  assert.deepEqual(
    shownRows(rows, 'SUPORTE', 'cpu', 'pt-BR').map(({ id }) => id),
    ['b', 'a'],
  )
  assert.deepEqual(shownRows(rows, 'missing', 'cpu', 'pt-BR'), [])
})

import assert from 'node:assert/strict'
import { test } from 'node:test'

import { groupTasks } from './groups.ts'

import type { Item } from './contract.ts'

const today = '2027-01-10'
const item = (id: string, fields: Partial<Item> = {}): Item => ({
  id,
  rev: 1,
  title: id,
  completedAt: null,
  priority: 'none',
  listId: 'inbox',
  due: null,
  ...fields,
})
const items = [
  item('unscheduled'),
  item('late', { due: { date: '2027-01-09' } }),
  item('soon', { due: { date: '2027-01-11' } }),
  item('civil', { due: { date: today } }),
  item('important', { due: { date: today }, priority: 'high' }),
  item('timed', {
    due: {
      date: today,
      time: '13:00',
      zone: 'America/Sao_Paulo',
      offset: '-03:00',
      instant: '2027-01-10T16:00:00Z',
    },
  }),
  item('completed', { completedAt: '2027-01-10T16:00:00Z' }),
]

test('Today separates timed, flexible and overdue items without treating undated items as overdue', () => {
  const groups = groupTasks(items, 'today', today, 'America/Sao_Paulo')

  assert.deepEqual(
    groups.map(({ key, items }) => [key, items.map(({ id }) => id)]),
    [
      ['overdue', ['late']],
      ['timed', ['timed']],
      ['flexible', ['important', 'civil']],
    ],
  )
})

test('a date-only task keeps its civil date; a fixed time follows the viewing zone', () => {
  const groups = groupTasks(items, 'today', today, 'Pacific/Auckland')

  assert.deepEqual(
    groups.flatMap((group) => group.items.map(({ id }) => id)),
    ['late', 'important', 'civil'],
  )
  assert.deepEqual(
    groupTasks(items, 'completed', today, 'UTC')[0]?.items.map(({ id }) => id),
    ['completed'],
  )
  assert.deepEqual(
    groupTasks(items, 'undated', today, 'UTC')[0]?.items.map(({ id }) => id),
    ['unscheduled'],
  )
})

import { expect, test } from 'bun:test'

import { overdueCount, remaining } from './policy'

import type { Item, Snapshot } from '../personal-tasks/model'

test('the authorized list is counted by due instant and civil day, with no missing-source zero', () => {
  const item: Item = {
    id: 'x',
    title: 'Check shipment',
    rev: 1,
    listId: 'ship',
    priority: 'none',
    completedAt: null,
    due: { date: '2026-12-28' },
  }
  const data: Snapshot = {
    revision: 1,
    lists: [{ id: 'ship', rev: 1, name: 'Shipments' }],
    items: [
      item,
      { ...item, id: 'archived', archivedAt: '2026-12-01' },
      { ...item, id: 'completed', completedAt: '2026-12-01' },
      { ...item, id: 'elsewhere', listId: 'inbox' },
      { ...item, id: 'appointment', type: 'appointment' },
      { ...item, id: 'today', due: { date: '2026-12-29' } },
      {
        ...item,
        id: 'time',
        due: {
          date: '2026-12-28',
          time: '22:00',
          zone: 'America/Sao_Paulo',
          offset: '-03:00',
          instant: '2026-12-29T01:00:00Z',
        },
      },
    ],
  }
  const now = new Date('2026-12-29T02:00:00Z')

  expect(overdueCount(data, 'ship', now, 'America/Sao_Paulo')).toBe(1)
  expect(overdueCount(data, 'ship', now, 'UTC')).toBe(2)
  expect(overdueCount(data, 'removed', now, 'UTC')).toBeNull()
  expect(remaining(0, 'at_most', 1)).toBe(1)
  expect(remaining(2, 'at_least', 3)).toBe(0)
  expect(remaining(5, 'at_most', 8)).toBe(3)
})

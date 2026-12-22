import assert from 'node:assert/strict'
import { test } from 'node:test'

import { blockEnd, firstTime, localTime, openBlocks } from './reserved.ts'

import type { Block } from './contract.ts'

const block = (id: string, patch: Partial<Block> = {}): Block => ({
  id,
  rev: 1,
  taskId: 'task',
  date: '2026-12-18',
  time: '10:00',
  zone: 'America/Sao_Paulo',
  instant: '2026-12-18T13:00:00.000Z',
  minutes: 90,
  status: 'open',
  ...patch,
})

test('a new one starts at the next full hour, or in the morning of a later deadline', () => {
  const now = new Date(2026, 11, 18, 14, 20)

  assert.deepEqual(firstTime({ due: null }, now), { date: '2026-12-18', time: '15:00' })
  assert.deepEqual(firstTime({ due: { date: '2026-12-10' } }, now), {
    date: '2026-12-18',
    time: '15:00',
  })
  assert.deepEqual(firstTime({ due: { date: '2026-12-21' } }, now), {
    date: '2026-12-21',
    time: '09:00',
  })
  assert.deepEqual(firstTime({ due: null }, new Date(2026, 11, 31, 23, 10)), {
    date: '2027-01-01',
    time: '00:00',
  })
})

test('a task lists only its own time still set aside, soonest first', () => {
  const rows = [
    block('later', { instant: '2026-12-19T13:00:00.000Z' }),
    block('sooner'),
    block('done', { status: 'done' }),
    block('skipped', { status: 'skipped' }),
    block('other', { taskId: 'another' }),
  ]

  assert.deepEqual(
    openBlocks(rows, 'task').map(({ id }) => id),
    ['sooner', 'later'],
  )
  assert.equal(blockEnd(rows[1]).toISOString(), '2026-12-18T14:30:00.000Z')
})

test('time set in another zone is changed in the hours this computer shows', () => {
  assert.deepEqual(localTime(new Date(2026, 11, 9, 8, 5)), { date: '2026-12-09', time: '08:05' })
})

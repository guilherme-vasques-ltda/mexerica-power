import assert from 'node:assert/strict'
import { test } from 'node:test'

import { blockEnd, firstTime, localTime, openBlocks, reservedOn } from './reserved.ts'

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

const at = (instant: string, minutes = 60, patch: Partial<Block> = {}) =>
  block(instant, { instant, minutes, ...patch })
const touches = (blocks: Block[], day: string, zone: string) =>
  [...reservedOn(blocks, day, zone).values()].flat().map(({ instant }) => instant)

test('only open time is indexed by task, soonest first', () => {
  const rows = [
    at('2026-12-18T17:00:00Z'),
    at('2026-12-18T13:00:00Z'),
    at('2026-12-18T14:00:00Z', 60, { status: 'done' }),
    at('2026-12-18T15:00:00Z', 60, { status: 'skipped' }),
    at('2026-12-18T16:00:00Z', 60, { taskId: 'another' }),
  ]
  const found = reservedOn(rows, '2026-12-18', 'America/Sao_Paulo')

  assert.deepEqual(
    [...found].map(([id, blocks]) => [id, blocks.map(({ instant }) => instant)]),
    [
      ['task', ['2026-12-18T13:00:00Z', '2026-12-18T17:00:00Z']],
      ['another', ['2026-12-18T16:00:00Z']],
    ],
  )
})

test('time across midnight belongs to both days, and ending at midnight only to the first', () => {
  const zone = 'America/Sao_Paulo'
  const across = [at('2026-12-19T02:00:00Z', 120)]
  const until = [at('2026-12-19T02:00:00Z', 60)]

  assert.equal(touches(across, '2026-12-18', zone).length, 1)
  assert.equal(touches(across, '2026-12-19', zone).length, 1)
  assert.equal(touches(across, '2026-12-20', zone).length, 0)
  assert.equal(touches(until, '2026-12-18', zone).length, 1)
  assert.equal(touches(until, '2026-12-19', zone).length, 0)
  // The same instant is another civil day somewhere else.
  assert.equal(touches(until, '2026-12-19', 'UTC').length, 1)
  assert.equal(touches(until, '2026-12-18', 'UTC').length, 0)
})

test('a day of 23 or 25 hours is read by its own midnights', () => {
  const zone = 'America/New_York'
  // 2027-03-14 has 23 hours: it ends at 04:00Z. 2027-11-07 has 25: it ends at 05:00Z.
  const spring = [at('2027-03-15T03:30:00Z', 30)]
  const after = [at('2027-03-15T04:00:00Z', 30)]
  const autumn = [at('2027-11-08T04:30:00Z', 30)]

  assert.equal(touches(spring, '2027-03-14', zone).length, 1)
  assert.equal(touches(spring, '2027-03-15', zone).length, 0)
  assert.equal(touches(after, '2027-03-14', zone).length, 0)
  assert.equal(touches(autumn, '2027-11-07', zone).length, 1)
  assert.equal(touches(autumn, '2027-11-08', zone).length, 0)
})

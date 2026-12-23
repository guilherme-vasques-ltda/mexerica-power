import { describe, expect, test } from 'bun:test'

import { MAX_BLOCKS } from './blocks'
import { apply, emptySnapshot, operation } from './model'
import { occurrenceId } from './recurrence'

import type { Block } from './blocks'
import type { Snapshot } from './model'

const now = Date.parse('2026-12-17T12:00:00Z')
const taskId = '58510431-106f-42d6-82f3-e21a93e12cf3'
const other = 'd52261eb-aa42-4ceb-8fbb-5955c2e727df'
const zone = 'America/Sao_Paulo'
const fields = { title: 'Tarefa fictícia', listId: 'inbox', priority: 'none', due: null }
const ids = {
  past: crypto.randomUUID(),
  today: crypto.randomUUID(),
  later: crypto.randomUUID(),
}

function run(snapshot: Snapshot, command: Record<string, unknown>, at = now) {
  return apply(
    snapshot,
    operation.parse({ opId: `${String(at)}-${crypto.randomUUID()}`, ...command }),
    at,
  )
}
const reserve = (
  snapshot: Snapshot,
  id: string,
  date: string,
  extra: Record<string, unknown> = {},
) =>
  run(snapshot, {
    kind: 'block.create',
    id,
    taskId,
    start: { date, time: '14:00', zone },
    minutes: 60,
    ...extra,
  })
const statuses = (snapshot: Snapshot) =>
  Object.fromEntries((snapshot.blocks ?? []).map(({ id, status }) => [id, status]))
const created = (extra: Record<string, unknown> = {}) =>
  run(emptySnapshot(), { kind: 'item.create', id: taskId, fields: { ...fields, ...extra } })

function planned() {
  let state = created()

  state = reserve(state, ids.past, '2026-12-16')
  state = reserve(state, ids.today, '2026-12-17')

  return reserve(state, ids.later, '2026-12-20')
}
const act = (state: Snapshot, kind: string, at = now, id = taskId) =>
  run(state, { kind, id, baseRev: state.items.find((item) => item.id === id)?.rev }, at)

function blockOf(state: Snapshot, id: string): Block {
  const found = state.blocks?.find((block) => block.id === id)

  if (!found) throw new Error(`No block ${id}`)

  return found
}

describe('time set aside for a task', () => {
  test('keeps the hour in the person’s zone and leaves the deadline alone', () => {
    const state = reserve(created(), ids.today, '2026-12-17')

    expect(state.blocks?.[0]).toMatchObject({
      taskId,
      date: '2026-12-17',
      time: '14:00',
      minutes: 60,
      status: 'open',
      instant: '2026-12-17T17:00:00.000Z',
    })
    expect(state.items[0]?.due).toBeNull()
  })

  test('done closes time up to today and frees what was ahead; reopening brings back today only', () => {
    const done = act(planned(), 'item.complete')

    expect(statuses(done)).toEqual({ [ids.past]: 'done', [ids.today]: 'done' })
    expect(statuses(act(done, 'item.reopen', now + 60_000))).toEqual({
      [ids.past]: 'done',
      [ids.today]: 'open',
    })
  })

  test('reopening on another day brings nothing back', () => {
    const done = act(planned(), 'item.complete')

    expect(statuses(act(done, 'item.reopen', now + 86_400_000))).toEqual({
      [ids.past]: 'done',
      [ids.today]: 'done',
    })
  })

  test('“today” is the day in the zone the time was set in, not the server’s', () => {
    const lateEvening = Date.parse('2026-12-18T01:00:00Z')
    const state = act(planned(), 'item.complete', lateEvening)

    expect(statuses(state)).toEqual({ [ids.past]: 'done', [ids.today]: 'done' })
  })

  test('archiving skips open time and deleting the task removes all of it', () => {
    expect(new Set(Object.values(statuses(act(planned(), 'item.archive'))))).toEqual(
      new Set(['skipped']),
    )
    expect(act(planned(), 'item.delete').blocks).toEqual([])
  })

  test('a finished occurrence takes its own time along; the next one keeps its own', () => {
    let state = created({
      due: { date: '2026-12-17' },
      repeat: { every: 'week', interval: 1 },
    })

    state = reserve(state, ids.today, '2026-12-17')
    state = reserve(state, ids.later, '2026-12-24')
    state = act(state, 'item.complete')
    const copy = occurrenceId(taskId, '2026-12-17')

    expect(state.blocks).toMatchObject([
      { id: ids.today, taskId: copy, status: 'done' },
      { id: ids.later, taskId, status: 'open' },
    ])
    expect(statuses(act(state, 'item.reopen', now, copy))[ids.today]).toBe('open')
  })

  test('moves and removes by revision, and refuses a stale one', () => {
    const state = planned()
    const block = blockOf(state, ids.later)
    const move = {
      kind: 'block.move',
      id: ids.later,
      start: { date: '2026-12-21', time: '09:30', zone },
      minutes: 90,
    }
    const moved = run(state, { ...move, baseRev: block.rev })

    expect(moved.blocks?.find(({ id }) => id === ids.later)).toMatchObject({
      date: '2026-12-21',
      time: '09:30',
      minutes: 90,
    })
    expect(() => run(moved, { ...move, baseRev: block.rev })).toThrow()
    expect(() => run(moved, { kind: 'block.delete', id: ids.later, baseRev: 1 })).toThrow()
    expect(
      statuses(run(state, { kind: 'block.delete', id: ids.later, baseRev: block.rev })),
    ).not.toHaveProperty(ids.later)
  })

  test('needs an open task of the same list and leaves closed time as it was', () => {
    const done = act(planned(), 'item.complete')
    const closed = blockOf(done, ids.today)

    expect(() => reserve(done, crypto.randomUUID(), '2026-12-22')).toThrow()
    expect(() => reserve(created(), ids.today, '2026-12-17', { taskId: other })).toThrow()
    expect(() =>
      run(done, {
        kind: 'block.move',
        id: closed.id,
        baseRev: closed.rev,
        start: { date: '2026-12-21', time: '09:30', zone },
        minutes: 30,
      }),
    ).toThrow()
  })

  test('a clock change never asks: a skipped hour moves on, a repeated one takes the first', () => {
    const start = (date: string, time: string) => ({
      start: { date, time, zone: 'America/New_York' },
    })
    const at = (date: string, time: string) =>
      reserve(created(), ids.today, date, start(date, time)).blocks?.[0]?.instant

    expect(at('2027-03-14', '02:30')).toBe('2027-03-14T07:30:00.000Z')
    expect(at('2027-11-07', '01:30')).toBe('2027-11-07T05:30:00.000Z')
    expect(() =>
      reserve(created(), ids.today, '2026-12-17', {
        start: { date: '2026-12-17', time: '10:00', zone: 'Nowhere/City' },
      }),
    ).toThrow()
  })

  test('is bounded, and old finished time makes room', () => {
    const state = reserve(created(), ids.today, '2026-12-17')
    const [block] = state.blocks as [Block]
    const filled = (patch: Partial<Block>) => ({
      ...state,
      blocks: Array.from({ length: MAX_BLOCKS }, () => ({
        ...block,
        ...patch,
        id: crypto.randomUUID(),
      })),
    })

    expect(() => reserve(filled({}), ids.later, '2026-12-20')).toThrow()
    expect(
      reserve(
        filled({ status: 'done', instant: '2026-01-01T12:00:00.000Z' }),
        ids.later,
        '2026-12-20',
      ).blocks,
    ).toHaveLength(1)
    for (const minutes of [0, 4, 1_441, 30.5])
      expect(() => reserve(created(), ids.later, '2026-12-20', { minutes })).toThrow()
  })

  test('a list saved before this existed works as it did', () => {
    expect(act(created(), 'item.complete')).not.toHaveProperty('blocks')
  })
})

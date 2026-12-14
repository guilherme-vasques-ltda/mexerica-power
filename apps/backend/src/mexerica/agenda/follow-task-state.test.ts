import { describe, expect, test } from 'bun:test'

import { followTaskState } from './follow-task-state'

import type { AgendaBlock } from './follow-task-state'

const TODAY = '2026-12-14'
const AT = '2026-12-14T15:00:00.000Z'

const block = (id: string, date: string, extra: Partial<AgendaBlock> = {}): AgendaBlock => ({
  id,
  taskId: 'task-1',
  date,
  status: 'open',
  updatedAt: '2026-12-01T10:00:00.000Z',
  ...extra,
})

describe('a task marked done (MEP-714)', () => {
  test('closes its open blocks up to today and removes the future ones', () => {
    const blocks = [
      block('b-future', '2026-12-16'),
      block('b-past', '2026-12-10'),
      block('b-today', TODAY),
      block('b-skipped', '2026-12-09', { status: 'skipped' }),
      block('b-other', TODAY, { taskId: 'task-2' }),
    ]

    expect(
      followTaskState(blocks, { taskId: 'task-1', from: 'open', to: 'done', at: AT }, TODAY),
    ).toEqual([
      { kind: 'update', id: 'b-past', status: 'done', updatedAt: AT },
      { kind: 'update', id: 'b-today', status: 'done', updatedAt: AT },
      { kind: 'remove', id: 'b-future' },
    ])
  })
})

describe('a task cancelled or archived', () => {
  test('marks every open block skipped, past and future, and leaves closed ones', () => {
    const blocks = [
      block('b1', '2026-12-10'),
      block('b2', '2026-12-20'),
      block('b3', TODAY, { status: 'done' }),
    ]

    for (const to of ['cancelled', 'archived'] as const)
      expect(
        followTaskState(blocks, { taskId: 'task-1', from: 'open', to, at: AT }, TODAY),
      ).toEqual([
        { kind: 'update', id: 'b1', status: 'skipped', updatedAt: AT },
        { kind: 'update', id: 'b2', status: 'skipped', updatedAt: AT },
      ])
  })
})

describe('a task reopened from done', () => {
  const doneAt = '2026-12-14T09:00:00.000Z'

  test('reopens only today’s block that the completion closed', () => {
    const blocks = [
      block('b-today', TODAY, { status: 'done', updatedAt: doneAt }),
      block('b-yesterday', '2026-12-13', { status: 'done', updatedAt: doneAt }),
      block('b-today-earlier', TODAY, { status: 'done', updatedAt: '2026-12-14T08:00:00.000Z' }),
    ]

    expect(
      followTaskState(
        blocks,
        { taskId: 'task-1', from: 'done', to: 'open', at: AT, doneAt },
        TODAY,
      ),
    ).toEqual([{ kind: 'update', id: 'b-today', status: 'open', updatedAt: AT }])
  })

  test('without the completion time nothing comes back', () => {
    const blocks = [block('b-today', TODAY, { status: 'done', updatedAt: doneAt })]

    expect(
      followTaskState(blocks, { taskId: 'task-1', from: 'done', to: 'open', at: AT }, TODAY),
    ).toEqual([])
  })

  test('a reopen from cancelled does not revive skipped blocks', () => {
    const blocks = [block('b', TODAY, { status: 'skipped', updatedAt: doneAt })]

    expect(
      followTaskState(
        blocks,
        { taskId: 'task-1', from: 'cancelled', to: 'open', at: AT, doneAt },
        TODAY,
      ),
    ).toEqual([])
  })
})

describe('the rules stay pure and predictable', () => {
  test('the same input gives the same answer, whatever the block order', () => {
    const blocks = [block('b', '2026-12-10'), block('a', '2026-12-10'), block('c', '2026-12-30')]
    const transition = { taskId: 'task-1', from: 'open', to: 'done', at: AT } as const
    const first = followTaskState(blocks, transition, TODAY)

    expect(followTaskState([...blocks].reverse(), transition, TODAY)).toEqual(first)
    expect(first.map((change) => change.id)).toEqual(['a', 'b', 'c'])
  })

  test('a transition to the same state changes nothing', () => {
    expect(
      followTaskState(
        [block('b', TODAY)],
        { taskId: 'task-1', from: 'done', to: 'done', at: AT },
        TODAY,
      ),
    ).toEqual([])
  })

  test('a day that is not YYYY-MM-DD is refused', () => {
    expect(() =>
      followTaskState([], { taskId: 'task-1', from: 'open', to: 'done', at: AT }, '14/12/2026'),
    ).toThrow()
    expect(() =>
      followTaskState(
        [block('b', '2026-12-1')],
        { taskId: 'task-1', from: 'open', to: 'done', at: AT },
        TODAY,
      ),
    ).toThrow()
  })
})

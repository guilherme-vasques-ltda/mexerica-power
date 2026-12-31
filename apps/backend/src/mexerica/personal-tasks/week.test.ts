// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
import { describe, expect, test } from 'bun:test'

import { createPersonalTasksService } from './store'
import { MAX_PLAN_CHANGES, PLAN_LOG_MS } from './week'

import type { Item, Operation, RecordState } from './model'

const owner = { server: 'synthetic-server', teamId: 'synthetic-team', userId: 'synthetic-user' }
const UTC = { zone: 'UTC', weekStart: 0 }
/** Weeks of these tests start on Sunday 2026-12-13. */
const before = '2026-12-10T12:00:00Z'
const monday = '2026-12-14T12:00:00Z'
const wednesday = '2026-12-16T12:00:00Z'

function harness(start = before) {
  let now = Date.parse(start)
  let state: RecordState | null = null
  const service = createPersonalTasksService(
    {
      read: () => Promise.resolve(structuredClone(state)),
      commit(_owner, _key, revision, next) {
        if (state?.revision !== revision) return Promise.resolve(false)
        state = structuredClone(next)

        return Promise.resolve(true)
      },
    },
    'synthetic-key',
    () => now,
  )
  const opId = () => `${String(now)}-${crypto.randomUUID()}`
  const fields = (date: string | null, extra: object = {}) => ({
    title: 'Synthetic task',
    listId: 'inbox' as const,
    priority: 'none' as const,
    due: date ? { date } : null,
    ...extra,
  })
  const item = (id: string) => (state?.items ?? []).find((entry) => entry.id === id)!
  const apply = (command: Operation) => service.apply(owner, command)
  const change = (
    kind: 'item.complete' | 'item.reopen' | 'item.delete' | 'item.archive' | 'item.unarchive',
    id: string,
  ) => apply({ kind, id, baseRev: item(id).rev, opId: opId() })

  return {
    service,
    apply,
    change,
    item,
    opId,
    fields,
    state: () => state,
    at: (instant: string) => {
      now = Date.parse(instant)
    },
    async create(date: string | null, extra: object = {}) {
      const id = crypto.randomUUID()

      await apply({ kind: 'item.create', id, opId: opId(), fields: fields(date, extra) })

      return id
    },
    edit: (id: string, date: string | null, extra: object = {}) =>
      apply({
        kind: 'item.edit',
        id,
        baseRev: item(id).rev,
        opId: opId(),
        fields: fields(date, extra),
      }),
    week: (view = UTC) => service.week(owner, view),
  }
}

const causes = (rows: { cause: string }[]) => rows.map(({ cause }) => cause)

describe('the plan of the week', () => {
  test('opens at 8, takes 8 in, completes 7 and leaves 9, listing the eight', async () => {
    const app = harness()
    const old: string[] = []

    for (let i = 0; i < 8; i += 1) old.push(await app.create('2026-12-15'))
    app.at(monday)
    const added: string[] = []

    for (let i = 0; i < 8; i += 1) added.push(await app.create('2026-12-18'))
    for (const id of old.slice(0, 7)) await app.change('item.complete', id)
    const week = await app.week()

    expect(week).toMatchObject({
      start: '2026-12-13',
      end: '2026-12-19',
      partial: false,
      opening: 8,
      current: 9,
    })
    expect(week.entries.map(({ taskId }) => taskId)).toEqual(added)
    expect(causes(week.exits)).toEqual(Array(7).fill('complete'))
  })

  test('counts an old task on the Wednesday it is moved in', async () => {
    const app = harness()
    const id = await app.create('2027-01-20')

    app.at(wednesday)
    await app.edit(id, '2026-12-17')
    expect(await app.week()).toMatchObject({
      opening: 0,
      current: 1,
      entries: [{ taskId: id, cause: 'edit', at: '2026-12-16T12:00:00.000Z' }],
      exits: [],
    })
    await app.edit(id, '2026-12-18')
    expect((await app.week()).entries).toHaveLength(1)
    await app.edit(id, null)
    expect(await app.week()).toMatchObject({ current: 0, exits: [{ cause: 'edit' }] })
  })

  test('recomputes everything for another zone, a timed task included', async () => {
    const app = harness()

    await app.create(null)
    app.at(monday)
    // Saturday 23:00 in São Paulo is Sunday 02:00 in UTC: the next week there, this one here.
    await app.create(null, {
      due: { date: '2026-12-19', time: '23:00', zone: 'America/Sao_Paulo' },
    })
    expect(await app.week()).toMatchObject({ current: 0, entries: [] })
    expect(await app.week({ zone: 'America/Sao_Paulo', weekStart: 0 })).toMatchObject({
      current: 1,
      opening: 0,
      entries: [{ cause: 'create' }],
    })
    // Saturday in UTC, already Sunday 20 in Kiritimati: that week sees no change of this one.
    app.at('2026-12-19T23:00:00Z')
    expect(await app.week({ zone: 'Pacific/Kiritimati', weekStart: 0 })).toMatchObject({
      start: '2026-12-20',
      opening: 1,
      entries: [],
    })
  })

  test('takes the first day of the week from the reader', async () => {
    const app = harness()

    app.at('2026-12-13T12:00:00Z')
    await app.create('2026-12-13')
    app.at(monday)
    expect(await app.week({ zone: 'UTC', weekStart: 1 })).toMatchObject({
      start: '2026-12-14',
      end: '2026-12-20',
      opening: 1,
      entries: [],
    })
  })

  test('does not count the same operation twice', async () => {
    const app = harness()

    await app.create(null)
    app.at(monday)
    const command = {
      kind: 'item.create',
      id: crypto.randomUUID(),
      opId: app.opId(),
      fields: app.fields('2026-12-15'),
    } satisfies Operation

    await app.apply(command)
    await app.apply(command)
    expect((await app.week()).entries).toHaveLength(1)
  })

  test('counts completing, reopening and completing again as each happened', async () => {
    const app = harness()
    const id = await app.create('2026-12-15')

    app.at(monday)
    await app.change('item.complete', id)
    await app.change('item.complete', id)
    await app.change('item.reopen', id)
    await app.change('item.complete', id)
    const week = await app.week()

    expect(causes(week.entries)).toEqual(['reopen'])
    expect(causes(week.exits)).toEqual(['complete', 'complete'])
    expect(week).toMatchObject({ opening: 1, current: 0 })
  })

  test('counts archiving, unarchiving and removal, keeping only the id', async () => {
    const app = harness()
    const id = await app.create('2026-12-01', { notes: 'PRIVATE-NOTES' })

    app.at(monday)
    await app.change('item.archive', id)
    await app.change('item.unarchive', id)
    await app.change('item.delete', id)
    const week = await app.week()

    expect(causes(week.entries)).toEqual(['unarchive'])
    expect(causes(week.exits)).toEqual(['archive', 'delete'])
    expect(week).toMatchObject({ opening: 1, current: 0 })
    const log = JSON.stringify(app.state()?.planLog)

    expect(log).not.toContain('PRIVATE-NOTES')
    expect(log).not.toContain('Synthetic task')
  })

  test.each([
    ['day', '2026-12-15', ['repeat']],
    ['week', '2026-12-15', []],
  ] as const)('counts a %s repeat as one completion', async (every, date, entries) => {
    const app = harness()
    const id = await app.create(date, { repeat: { every, interval: 1 } })

    app.at(monday)
    await app.change('item.complete', id)
    const week = await app.week()

    expect(causes(week.exits)).toEqual(['complete'])
    expect(causes(week.entries)).toEqual([...entries])
    expect(week.opening).toBe(1)
    expect(week.current).toBe(entries.length)
  })

  test('counts what a Bot undo puts back', async () => {
    const app = harness()
    const id = await app.create('2026-12-15')

    app.at(monday)
    const kept = app.item(id)

    await app.edit(id, null)
    await app.apply({
      kind: 'item.restore',
      id,
      baseRev: app.item(id).rev,
      opId: app.opId(),
      item: kept,
    })
    const week = await app.week()

    expect(causes(week.entries)).toEqual(['restore'])
    expect(causes(week.exits)).toEqual(['edit'])
    expect(week).toMatchObject({ opening: 1, current: 1 })
  })

  test('keeps one movement of two edits made at once', async () => {
    const app = harness()
    const id = await app.create(null)

    app.at(monday)
    const edit = () => app.edit(id, '2026-12-15')
    const results = await Promise.allSettled([edit(), edit()])

    expect(results.filter(({ status }) => status === 'fulfilled')).toHaveLength(1)
    expect((await app.week()).entries).toHaveLength(1)
    const both = await Promise.all([app.create('2026-12-15'), app.create('2026-12-16')])

    expect((await app.week()).entries.map(({ taskId }) => taskId)).toEqual(
      expect.arrayContaining(both),
    )
    expect((await app.week()).current).toBe(3)
  })

  test('shows only proven movements until a whole week is recorded', async () => {
    const app = harness(monday)

    expect(await app.week()).toMatchObject({ since: null, partial: true, entries: [] })
    const id = await app.create('2026-12-15')
    const week = await app.week()

    expect(week).toMatchObject({ partial: true, since: '2026-12-14T12:00:00.000Z' })
    expect(week.opening).toBeUndefined()
    expect(week.entries.map((row) => row.taskId)).toEqual([id])
    app.at('2026-12-21T12:00:00Z')
    expect(await app.week()).toMatchObject({ partial: false, opening: 1, current: 1 })
  })

  test('forgets old changes, and a flood of them makes the week partial', async () => {
    const app = harness()
    const id = await app.create('2026-12-15')

    app.at(new Date(Date.parse(before) + PLAN_LOG_MS + 1).toISOString())
    await app.create(null)
    await app.change('item.complete', id)
    expect(app.state()?.planLog?.changes).toHaveLength(1)
    const state = app.state()!
    const row = state.planLog?.changes[0]

    if (!state.planLog || !row) throw new Error('no log')
    state.planLog.changes = Array(MAX_PLAN_CHANGES).fill(row)
    await app.create('2027-01-20')
    expect(app.state()?.planLog?.changes).toHaveLength(MAX_PLAN_CHANGES)
    expect(await app.week()).toMatchObject({ partial: true, since: row.at })
  })

  test.each([
    ['the turn of the year', 'UTC', '2026-12-31T12:00:00Z', '2026-12-27', '2027-01-02'],
    [
      'the clocks going forward',
      'America/New_York',
      '2027-03-14T12:00:00Z',
      '2027-03-14',
      '2027-03-20',
    ],
    [
      'the clocks going back',
      'America/New_York',
      '2026-11-01T04:30:00Z',
      '2026-11-01',
      '2026-11-07',
    ],
  ])('keeps the days of the week across %s', async (_, zone, now, start, end) => {
    const app = harness(new Date(Date.parse(now) - 14 * 86_400_000).toISOString())

    await app.create(start)
    app.at(now)
    const id = await app.create(end)

    await app.create(
      new Date(Date.parse(`${end}T00:00:00Z`) + 86_400_000).toISOString().slice(0, 10),
    )
    expect(await app.week({ zone, weekStart: 0 })).toMatchObject({
      start,
      end,
      opening: 1,
      current: 2,
      entries: [{ taskId: id }],
    })
  })

  test.each([1, 2, 3, 4, 5, 6])(
    'agrees with the real list at every step of a random sequence (seed %i)',
    async (seed) => {
      let state = seed
      const random = (limit: number) => {
        state = (state * 48_271) % 2_147_483_647

        return state % limit
      }
      const app = harness('2026-12-06T12:00:00Z')
      const ids: string[] = []
      const date = () =>
        random(5) === 0 ? null : `2026-12-${String(8 + random(20)).padStart(2, '0')}`
      const planned = (end: string) =>
        (app.state()?.items ?? []).filter(
          (entry) => !entry.completedAt && !entry.archivedAt && entry.due && entry.due.date <= end,
        ).length

      for (let i = 0; i < 12; i += 1) ids.push(await app.create(date()))
      app.at('2026-12-13T00:00:00Z')
      const opening = planned('2026-12-19')

      for (let step = 0; step < 150; step += 1) {
        app.at(new Date(Date.parse('2026-12-13T00:00:00Z') + step * 3_600_000).toISOString())
        const live = ids.filter((id) => app.item(id))
        const id = live[random(live.length || 1)]
        const action = random(8)

        if (!id || action === 0) {
          const repeat = random(3) === 0 ? { every: 'day', interval: 1 + random(9) } : null
          const day = date()

          ids.push(await app.create(day, repeat && day ? { repeat } : {}))
        } else if (action === 1) await app.edit(id, app.item(id).repeat ? '2026-12-14' : date())
        else if (action === 2 || action === 3)
          await app.change('item.complete', id).catch((error: unknown) => {
            expect(error).toMatchObject({ code: 'personal_tasks_conflict' })
          })
        else if (action === 4) await app.change('item.reopen', id)
        else if (action === 5) await app.change('item.archive', id)
        else if (action === 6) await app.change('item.unarchive', id)
        else await app.change('item.delete', id)
        const week = await app.week()

        expect(week.opening).toBe(opening)
        expect(week.current).toBe(planned('2026-12-19'))
        expect(opening + week.entries.length - week.exits.length).toBe(week.current)
      }
    },
  )
})

import { describe, expect, test } from 'bun:test'

import { apply, emptySnapshot, operation } from './model'
import { nextDay, occurrenceId } from './recurrence'

import type { Operation, Snapshot } from './model'

const now = Date.parse('2026-12-17T12:00:00Z')
const itemId = '58510431-106f-42d6-82f3-e21a93e12cf3'
const opId = () => `${String(now)}-${crypto.randomUUID()}`
const base = { title: 'Pagar conta fictícia', listId: 'inbox', priority: 'normal' } as const

function run(snapshot: Snapshot, command: Record<string, unknown>) {
  const parsed = operation.parse({ opId: opId(), ...command }) as Operation

  return apply(snapshot, parsed, now)
}
const item = (snapshot: Snapshot, id = itemId) => snapshot.items.find((entry) => entry.id === id)
const create = (fields: Record<string, unknown>) =>
  run(emptySnapshot(), { kind: 'item.create', id: itemId, fields: { ...base, ...fields } })

describe('civil recurrence', () => {
  test('monthly keeps the day 31 anchor through short months', () => {
    const repeat = { every: 'month', interval: 1, day: 31 } as const

    expect(nextDay('2027-01-31', repeat)).toBe('2027-02-28')
    expect(nextDay('2027-02-28', repeat)).toBe('2027-03-31')
    expect(nextDay('2028-01-31', repeat)).toBe('2028-02-29')
    expect(nextDay('2027-12-15', { every: 'month', interval: 1 })).toBe('2028-01-15')
  })

  test('daily and weekly steps stay on civil days', () => {
    expect(nextDay('2026-12-31', { every: 'day', interval: 1 })).toBe('2027-01-01')
    expect(nextDay('2026-12-28', { every: 'week', interval: 2 })).toBe('2027-01-11')
  })

  test('occurrence ids are stable and UUID shaped', () => {
    const id = occurrenceId(itemId, '2026-12-17')

    expect(id).toBe(occurrenceId(itemId, '2026-12-17'))
    expect(id).not.toBe(occurrenceId(itemId, '2026-12-18'))
    expect(id).toMatch(/^[0-9a-f]{8}-[0-9a-f]{4}-5[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/u)
  })
})

describe('repeating tasks', () => {
  test('completing keeps one open row, records the done occurrence and advances', () => {
    let state = create({ due: { date: '2027-01-31' }, repeat: { every: 'month', interval: 1 } })

    state = run(state, { kind: 'item.complete', id: itemId, baseRev: 1 })
    expect(item(state)?.due).toEqual({ date: '2027-02-28' })
    expect(item(state)?.completedAt).toBeNull()
    const done = item(state, occurrenceId(itemId, '2027-01-31'))

    expect(done?.completedAt).not.toBeNull()
    expect(done?.seriesId).toBe(itemId)
    expect(done?.repeat).toBeUndefined()

    state = run(state, { kind: 'item.complete', id: itemId, baseRev: state.revision })
    expect(item(state)?.due).toEqual({ date: '2027-03-31' })
    expect(state.items.filter((entry) => entry.completedAt)).toHaveLength(2)
  })

  test('reopening a done occurrence neither duplicates nor removes the edited next one', () => {
    let state = create({ due: { date: '2027-01-10' }, repeat: { every: 'week', interval: 1 } })

    state = run(state, { kind: 'item.complete', id: itemId, baseRev: 1 })
    state = run(state, {
      kind: 'item.edit',
      id: itemId,
      baseRev: state.revision,
      fields: { ...base, title: 'Editada', due: { date: '2027-01-18' } },
    })
    const doneId = occurrenceId(itemId, '2027-01-10')

    state = run(state, { kind: 'item.reopen', id: doneId, baseRev: item(state, doneId)?.rev })
    expect(state.items).toHaveLength(2)
    expect(item(state)?.title).toBe('Editada')
    expect(item(state)?.repeat).toEqual({ every: 'week', interval: 1 })
    expect(item(state, doneId)?.completedAt).toBeNull()
  })

  test('the last occurrence before until completes the row itself', () => {
    let state = create({
      due: { date: '2027-01-10' },
      repeat: { every: 'day', interval: 1, until: '2027-01-10' },
    })

    state = run(state, { kind: 'item.complete', id: itemId, baseRev: 1 })
    expect(state.items).toHaveLength(1)
    expect(item(state)?.completedAt).not.toBeNull()
  })

  test('a repeat needs a date', () => {
    expect(() => create({ due: null, repeat: { every: 'day', interval: 1 } })).toThrow()
  })

  test('a skipped local hour moves forward by the gap; a repeated hour takes its first instant', () => {
    let state = create({
      due: { date: '2027-03-13', time: '02:30', zone: 'America/New_York' },
      repeat: { every: 'day', interval: 1 },
    })

    state = run(state, { kind: 'item.complete', id: itemId, baseRev: 1 })
    expect(item(state)?.due).toMatchObject({ date: '2027-03-14', time: '02:30' })
    expect((item(state)?.due as { instant: string }).instant).toBe('2027-03-14T07:30:00.000Z')

    let fall = create({
      due: { date: '2027-11-06', time: '01:30', zone: 'America/New_York' },
      repeat: { every: 'day', interval: 1 },
    })

    fall = run(fall, { kind: 'item.complete', id: itemId, baseRev: 1 })
    expect((item(fall)?.due as { instant: string }).instant).toBe('2027-11-07T05:30:00.000Z')
  })

  test('a weekly timed series keeps the wall time across a zone change', () => {
    let state = create({
      due: { date: '2027-03-08', time: '09:00', zone: 'America/New_York' },
      repeat: { every: 'week', interval: 1 },
    })

    state = run(state, { kind: 'item.complete', id: itemId, baseRev: 1 })
    expect(item(state)?.due).toMatchObject({ date: '2027-03-15', time: '09:00', offset: '-04:00' })
  })
})

describe('details and compatibility', () => {
  test('an older client edit keeps type, area and repeat it does not know', () => {
    let state = create({
      due: { date: '2027-01-10' },
      type: 'appointment',
      area: 'work',
      repeat: { every: 'day', interval: 1 },
    })

    state = run(state, {
      kind: 'item.edit',
      id: itemId,
      baseRev: 1,
      fields: { ...base, title: 'Cliente antigo', due: { date: '2027-01-12' } },
    })
    expect(item(state)).toMatchObject({
      title: 'Cliente antigo',
      type: 'appointment',
      area: 'work',
      repeat: { every: 'day', interval: 1 },
    })
  })

  test('an older client cannot drop the date of a repeating task', () => {
    const state = create({ due: { date: '2027-01-10' }, repeat: { every: 'day', interval: 1 } })

    expect(() =>
      run(state, { kind: 'item.edit', id: itemId, baseRev: 1, fields: { ...base, due: null } }),
    ).toThrow()
  })

  test('unknown fields are still rejected', () => {
    expect(() => create({ due: null, sharedWith: 'someone' })).toThrow()
  })

  test('archive hides without deleting and can be undone', () => {
    let state = create({ due: null })

    state = run(state, { kind: 'item.archive', id: itemId, baseRev: 1 })
    expect(item(state)?.archivedAt).toBe(new Date(now).toISOString())
    state = run(state, { kind: 'item.unarchive', id: itemId, baseRev: state.revision })
    expect(item(state)?.archivedAt).toBeNull()
    expect(state.items).toHaveLength(1)
  })

  test('archive keeps optimistic revisions', () => {
    const state = create({ due: null })

    expect(() => run(state, { kind: 'item.archive', id: itemId, baseRev: 7 })).toThrow()
  })
})

describe('monthly anchor through edits', () => {
  const monthly = { every: 'month', interval: 1 } as const
  const complete = (state: Snapshot) =>
    run(state, { kind: 'item.complete', id: itemId, baseRev: item(state)?.rev })
  const edit = (state: Snapshot, extra: Record<string, unknown>) =>
    run(state, {
      kind: 'item.edit',
      id: itemId,
      baseRev: item(state)?.rev,
      fields: { ...base, due: item(state)?.due, ...extra },
    })

  test.each([
    ['older client (no repeat field)', {}],
    ['current client (same repeat sent back)', { repeat: monthly }],
  ])('%s editing only notes keeps 31/01 → 28/02 → 31/03', (_, extra) => {
    let state = create({ due: { date: '2027-01-31' }, repeat: monthly })

    state = complete(state)
    expect(item(state)?.due).toEqual({ date: '2027-02-28' })
    state = edit(state, { notes: 'Só a nota mudou', ...extra })
    expect(item(state)?.repeat).toEqual({ ...monthly, day: 31 })
    state = complete(state)
    expect(item(state)?.due).toEqual({ date: '2027-03-31' })
  })

  test.each([
    ['leap February', '2028-01-31', '2028-02-29', '2028-03-31'],
    ['30-day month', '2027-03-31', '2027-04-30', '2027-05-31'],
    ['day 30 through February', '2027-01-30', '2027-02-28', '2027-03-30'],
  ])('%s keeps the anchor after an edit', (_, first, short, back) => {
    let state = create({ due: { date: first }, repeat: monthly })

    state = complete(state)
    expect(item(state)?.due).toEqual({ date: short })
    state = edit(state, { title: 'Título novo' })
    state = complete(state)
    expect(item(state)?.due).toEqual({ date: back })
  })

  test('an explicit new date sets a new anchor', () => {
    let state = create({ due: { date: '2027-01-31' }, repeat: monthly })

    state = complete(state)
    state = edit(state, { due: { date: '2027-02-15' }, repeat: monthly })
    expect(item(state)?.repeat).toEqual({ ...monthly, day: 15 })
    state = complete(state)
    expect(item(state)?.due).toEqual({ date: '2027-03-15' })
  })

  test('an older client moving the date also sets a new anchor', () => {
    let state = create({ due: { date: '2027-01-31' }, repeat: monthly })

    state = complete(state)
    state = edit(state, { due: { date: '2027-02-20' } })
    state = complete(state)
    expect(item(state)?.due).toEqual({ date: '2027-03-20' })
  })

  test('an explicit new frequency restarts the anchor at the current date', () => {
    let state = create({ due: { date: '2027-01-31' }, repeat: monthly })

    state = complete(state)
    state = edit(state, { repeat: { every: 'month', interval: 2 } })
    expect(item(state)?.repeat).toEqual({ every: 'month', interval: 2, day: 28 })
    state = complete(state)
    expect(item(state)?.due).toEqual({ date: '2027-04-28' })
  })

  test('changing only the end date keeps the anchor', () => {
    let state = create({ due: { date: '2027-01-31' }, repeat: monthly })

    state = complete(state)
    state = edit(state, { repeat: { ...monthly, until: '2027-12-31' } })
    expect(item(state)?.repeat).toEqual({ ...monthly, until: '2027-12-31', day: 31 })
  })
})

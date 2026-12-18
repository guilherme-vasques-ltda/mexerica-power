import { describe, expect, test } from 'bun:test'

import { apply, emptySnapshot, fields, MAX_PEOPLE, operation, validMonthDay } from './model'

import type { Fields, Snapshot } from './model'

const op = () => `${String(Date.now())}-${crypto.randomUUID()}`
const person = (name = 'Pessoa A'): Fields => ({
  name,
  relation: '',
  notes: '',
  dates: [],
  routines: [],
})
const date = (month: number, day: number, year: number | null) => ({
  id: crypto.randomUUID(),
  label: 'Aniversário',
  month,
  day,
  year,
})

describe('personal people model', () => {
  test('refuses impossible dates and accepts leap days only where they exist', () => {
    const valid = (month: number, day: number, year: number | null) =>
      fields.safeParse({ ...person(), dates: [date(month, day, year)] }).success

    expect(valid(2, 30, null)).toBe(false)
    expect(valid(4, 31, 2020)).toBe(false)
    expect(valid(13, 1, null)).toBe(false)
    expect(valid(2, 29, 2027)).toBe(false)
    expect(valid(2, 29, 1900)).toBe(false)
    expect(valid(2, 29, 2000)).toBe(true)
    expect(valid(2, 29, 2028)).toBe(true)
    expect(valid(2, 29, null)).toBe(true)
    expect(validMonthDay(12, 31, 2026)).toBe(true)
  })

  test('validates routines and rejects repeated row ids', () => {
    const routine = {
      id: crypto.randomUUID(),
      label: 'Ligar',
      unit: 'week',
      every: 2,
      start: '2026-12-17',
      lastDone: null,
      paused: false,
    }

    expect(fields.safeParse({ ...person(), routines: [routine] }).success).toBe(true)
    expect(fields.safeParse({ ...person(), routines: [routine, routine] }).success).toBe(false)
    expect(
      fields.safeParse({ ...person(), routines: [{ ...routine, start: '2026-02-30' }] }).success,
    ).toBe(false)
    expect(fields.safeParse({ ...person(), routines: [{ ...routine, every: 0 }] }).success).toBe(
      false,
    )
    expect(fields.safeParse({ ...person(), name: '   ' }).success).toBe(false)
    expect(
      operation.safeParse({
        kind: 'person.create',
        id: crypto.randomUUID(),
        opId: op(),
        fields: person(),
        extra: 1,
      }).success,
    ).toBe(false)
  })

  test('keeps people with the same name apart by id and checks the revision', () => {
    const first = crypto.randomUUID()
    const second = crypto.randomUUID()
    let snapshot: Snapshot = emptySnapshot()

    snapshot = apply(snapshot, { kind: 'person.create', id: first, opId: op(), fields: person() })
    snapshot = apply(snapshot, { kind: 'person.create', id: second, opId: op(), fields: person() })
    expect(snapshot.people.map(({ id }) => id)).toEqual([first, second])
    expect(() =>
      apply(snapshot, {
        kind: 'person.edit',
        id: first,
        opId: op(),
        baseRev: 2,
        fields: person('B'),
      }),
    ).toThrow('This person has changed')
    snapshot = apply(snapshot, {
      kind: 'person.edit',
      id: first,
      opId: op(),
      baseRev: 1,
      fields: person('B'),
    })
    expect(snapshot.people.find(({ id }) => id === first)).toMatchObject({ name: 'B', rev: 3 })
    snapshot = apply(snapshot, { kind: 'person.delete', id: second, opId: op(), baseRev: 2 })
    expect(snapshot.people.map(({ id }) => id)).toEqual([first])
    expect(() =>
      apply(snapshot, { kind: 'person.delete', id: second, opId: op(), baseRev: 2 }),
    ).toThrow('Not found')
  })

  test('stops at the pilot limit', () => {
    const full: Snapshot = {
      revision: 1,
      people: Array.from({ length: MAX_PEOPLE }, () => ({
        ...person(),
        id: crypto.randomUUID(),
        rev: 1,
      })),
    }

    expect(() =>
      apply(full, { kind: 'person.create', id: crypto.randomUUID(), opId: op(), fields: person() }),
    ).toThrow('limit')
  })

  test('a contact is optional, and an edit that does not send it keeps the saved one', () => {
    const id = crypto.randomUUID()
    const created = apply(emptySnapshot(), {
      kind: 'person.create',
      id,
      opId: op(),
      fields: { ...person(), contact: 'pessoa.a@example.test' },
    })

    expect(fields.safeParse(person()).success).toBe(true)
    expect(fields.safeParse({ ...person(), contact: 'x'.repeat(201) }).success).toBe(false)
    const older = apply(created, {
      kind: 'person.edit',
      id,
      opId: op(),
      baseRev: 1,
      fields: person('Pessoa A editada'),
    })

    expect(older.people[0]).toMatchObject({
      name: 'Pessoa A editada',
      contact: 'pessoa.a@example.test',
    })
    const cleared = apply(older, {
      kind: 'person.edit',
      id,
      opId: op(),
      baseRev: 2,
      fields: { ...person('Pessoa A editada'), contact: '' },
    })

    expect(cleared.people[0]?.contact).toBe('')
  })
})

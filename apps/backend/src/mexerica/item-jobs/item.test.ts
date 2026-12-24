import { expect, test } from 'bun:test'

import { MAX_TRIES, itemId, itemSchema, planItem } from './item'

import type { TriggerItem } from './item'

const now = new Date('2026-12-22T12:00:00Z')
const row = (over: Partial<TriggerItem> = {}): TriggerItem => ({
  _id: 'x',
  triggerId: 't',
  sessionId: 's',
  userId: 'u',
  teamId: 'e',
  key: 'order:1',
  version: 'v1',
  state: 'opened',
  jobId: 'job',
  serial: 1,
  tries: 1,
  run: { id: 'r', at: now, outcome: 'new' },
  seenAt: now,
  deleteAt: now,
  ...over,
})

test('an unknown item is new, the same version is skipped and another version is redone', () => {
  expect(planItem(null, 'v1', undefined, now)).toEqual({ do: 'open', as: 'new', tries: 0 })
  expect(planItem(row(), 'v1', undefined, now)).toEqual({ do: 'skip' })
  expect(planItem(row(), 'v2', undefined, now)).toEqual({ do: 'open', as: 'redone', tries: 0 })
})

test('a version that is missing on either side never redoes an item', () => {
  expect(planItem(row(), undefined, undefined, now)).toEqual({ do: 'skip' })
  expect(planItem(row({ version: undefined }), 'v1', undefined, now)).toEqual({ do: 'skip' })
})

test('a job that never started is tried again up to the limit, and the person can always ask', () => {
  const unstarted = { state: 'failed', unstarted: true } as const

  expect(planItem(row(unstarted), 'v1', undefined, now)).toEqual({
    do: 'open',
    as: 'redone',
    tries: 1,
  })
  expect(planItem(row({ state: 'failed' }), 'v1', 'done', now)).toEqual({ do: 'skip' })
  const spent = row({ ...unstarted, tries: MAX_TRIES })

  expect(planItem(spent, 'v1', undefined, now)).toEqual({ do: 'skip', gaveUp: true })
  expect(planItem(spent, 'v2', undefined, now)).toMatchObject({ do: 'open', tries: 0 })
  expect(planItem({ ...spent, redo: true }, 'v1', undefined, now)).toMatchObject({
    do: 'open',
    tries: 0,
  })
})

test('a job that failed after it may have begun waits for the person, whatever the version', () => {
  const waits = { do: 'skip', gaveUp: true } as const

  for (const version of ['v1', 'v2', undefined]) {
    expect(planItem(row({ state: 'failed' }), version, undefined, now)).toEqual(waits)
    expect(planItem(row(), version, 'failed', now)).toEqual(waits)
    // The job says it ran, so it did.
    expect(planItem(row({ state: 'failed', unstarted: true }), version, 'failed', now)).toEqual(
      waits,
    )
  }
  expect(planItem(row({ state: 'failed', redo: true }), 'v1', undefined, now)).toMatchObject({
    do: 'open',
    tries: 0,
  })
})

test('a job that waits for the person is not opened twice', () => {
  expect(planItem(row(), 'v1', 'blocked', now)).toEqual({ do: 'skip' })
  expect(planItem(row(), 'v1', 'waiting', now)).toEqual({ do: 'skip' })
})

test('an opening is left alone while it is held, and finished after', () => {
  const held = row({ state: 'opening', leaseUntil: new Date(now.getTime() + 1000) })

  expect(planItem(held, 'v1', undefined, now)).toEqual({ do: 'skip' })
  expect(planItem({ ...held, leaseUntil: now }, 'v1', undefined, now)).toEqual({ do: 'resume' })
  expect(planItem({ ...held, leaseUntil: now }, 'v2', undefined, now)).toEqual({ do: 'resume' })
})

test('the same key in two automations is two items, and an empty key is refused', () => {
  expect(itemId('a', 'order:1')).not.toBe(itemId('b', 'order:1'))
  expect(itemSchema.safeParse({ key: '  ' }).success).toBe(false)
  expect(itemSchema.safeParse({ key: 'a', title: 'x' }).success).toBe(false)
})

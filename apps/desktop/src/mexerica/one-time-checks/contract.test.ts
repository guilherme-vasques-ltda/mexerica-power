import assert from 'node:assert/strict'
import { test } from 'node:test'

import {
  announcesChecks,
  canCancel,
  checkInput,
  orderChecks,
  parseChecks,
  suggestedTime,
} from './contract.ts'

import type { CheckDraft, CheckRow } from './contract.ts'

const wire = {
  id: 'a'.repeat(24),
  sessionId: 's1',
  createdBy: 'owner',
  label: 'Loja',
  kind: 'http',
  http: {
    url: 'https://loja.example/',
    method: 'GET',
    expectStatus: 200,
    expectBodyContains: null,
  },
  dueAt: '2026-12-22T12:00:00.000Z',
  status: 'scheduled',
  outcome: null,
  createdAt: '2026-12-22T11:00:00.000Z',
}

test('only a server that announces scheduledChecks: 1 shows them', () => {
  assert.equal(announcesChecks({ loops: 1, scheduledChecks: 1 }), true)
  for (const value of [{ loops: 1 }, { scheduledChecks: 2 }, null, 'x'])
    assert.equal(announcesChecks(value), false)
})

test('rows this app does not understand are left out', () => {
  assert.equal(parseChecks({ checks: [wire] })?.length, 1)
  assert.equal(parseChecks({ checks: [{ ...wire, status: 'new' }, null, 7] })?.length, 0)
  assert.equal(parseChecks({ checks: [{ ...wire, kind: 'exec', http: null }] })?.length, 1)
  assert.equal(parseChecks({ nope: 1 }), null)
})

test('a proposal that does not show its address is never offered', () => {
  assert.deepEqual(parseChecks({ checks: [{ ...wire, status: 'proposed', http: null }] }), [])
})

test('only what has not run can be cancelled', () => {
  assert.equal(canCancel({ status: 'proposed' }), true)
  assert.equal(canCancel({ status: 'scheduled' }), true)
  for (const status of ['running', 'done', 'uncertain', 'cancelled'] as const)
    assert.equal(canCancel({ status }), false)
})

test('proposals come first, then the soonest, then the latest that ended', () => {
  const row = (id: string, status: CheckRow['status'], day: number) =>
    ({ id, status, dueAt: `2026-12-${String(day)}T00:00:00Z` }) as CheckRow
  const rows = [
    row('old', 'done', 10),
    row('late', 'scheduled', 25),
    row('new', 'done', 12),
    row('soon', 'scheduled', 23),
    row('ask', 'proposed', 26),
  ]

  assert.deepEqual(
    orderChecks(rows).map((one) => one.id),
    ['ask', 'soon', 'late', 'new', 'old'],
  )
})

test('the form asks for a name, a safe address, a future time and the consent', () => {
  const now = new Date('2026-12-22T10:00:00')
  const draft: CheckDraft = {
    sessionId: 's1',
    label: ' Loja ',
    url: 'https://loja.example/a',
    at: '2026-12-22T11:00',
    contains: '',
    consent: true,
  }
  const problem = (over: Partial<CheckDraft>) => checkInput({ ...draft, ...over }, now)

  assert.deepEqual(problem({}), {
    value: {
      sessionId: 's1',
      label: 'Loja',
      dueAt: new Date('2026-12-22T11:00').toISOString(),
      check: { kind: 'http', url: 'https://loja.example/a' },
      ownerConsent: true,
    },
  })
  assert.deepEqual(problem({ label: ' ' }), { problem: 'missing' })
  for (const url of ['', 'loja', 'http://loja.example', 'https://a:b@loja.example'])
    assert.deepEqual(problem({ url }), { problem: 'url' })
  for (const at of ['2026-12-22T09:00', 'T11:00'])
    assert.deepEqual(problem({ at }), { problem: 'time' })
  assert.deepEqual(problem({ consent: false }), { problem: 'consent' })
})

test('the suggested time is a full hour that is still ahead once the form is filled in', () => {
  const suggested = (hour: number, minute: number, second = 0) =>
    suggestedTime(new Date(2026, 11, 31, hour, minute, second))

  assert.equal(suggested(9, 0), '2026-12-31T10:00')
  assert.equal(suggested(9, 54, 59), '2026-12-31T10:00')
  assert.equal(suggested(9, 55), '2026-12-31T11:00')
  assert.equal(suggested(9, 59, 58), '2026-12-31T11:00')
  assert.equal(suggested(22, 59, 58), '2027-01-01T00:00')
})

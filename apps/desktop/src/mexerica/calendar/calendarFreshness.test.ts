import assert from 'node:assert/strict'
import { test } from 'node:test'

import { parseGoogleCalendarEvents } from '../../../shared/mexerica/google-calendar.ts'

import { mergeReading, pruneReading, viewReading } from './calendarFreshness.ts'

import type {
  GoogleCalendarEvent,
  GoogleCalendarSource,
  GoogleCalendarState,
} from '../../../shared/mexerica/google-calendar.ts'

const READ = '2026-12-31T12:00:00.000Z'
const event = (id: string, accountId = 'ana'): GoogleCalendarEvent => ({
  id,
  source: 'google',
  accountId,
  calendarId: 'c',
  calendarName: 'C',
  title: id,
  start: `2026-12-31T1${id.length % 10}:00:00.000Z`,
  end: '2026-12-31T20:00:00.000Z',
  allDay: false,
  location: null,
  attendees: [],
  recurring: false,
  canEdit: false,
  htmlLink: null,
})
const source = (
  id: string,
  status: GoogleCalendarSource['status'],
  extra: Partial<GoogleCalendarSource> = {},
): GoogleCalendarSource => ({ kind: 'google', id, name: id, status, ...extra })
const account = (id: string, status: 'active' | 'reconnect' = 'active') => ({
  id,
  email: `${id}@example.test`,
  label: id,
  status,
  hiddenCalendarIds: [],
  createdAt: READ,
})
const state = (...accounts: ReturnType<typeof account>[]): GoogleCalendarState => ({
  google: { available: true },
  feeds: { available: false },
  accounts,
  feedList: [],
})
const idle = { waiting: false, failed: false }
const ids = (events: GoogleCalendarEvent[]) => events.map((item) => item.id).sort()
const states = (sources: { id: string; state: string }[]) =>
  Object.fromEntries(sources.map((item) => [item.id, item.state]))

const first = mergeReading(undefined, {
  events: [event('old'), event('other', 'work')],
  sources: [
    source('ana', 'complete', { readAt: READ }),
    source('work', 'complete', { readAt: READ }),
  ],
})

test('one source fails and the other finishes: the failed one keeps its events and time', () => {
  const next = mergeReading(first, {
    events: [event('new', 'work')],
    sources: [
      source('ana', 'unavailable', { reason: 'rate_limited' }),
      source('work', 'complete', { readAt: '2026-12-31T12:05:00.000Z' }),
    ],
  })

  assert.deepEqual(ids(next.events), ['new', 'old'])
  assert.deepEqual(states(next.sources), { ana: 'stale', work: 'complete' })
  assert.equal(next.sources[0]?.readAt, READ)

  const again = mergeReading(next, {
    events: [],
    sources: [source('ana', 'unavailable', { reason: 'failed' })],
  })

  assert.deepEqual(ids(again.events), ['old'])
  assert.equal(again.sources[0]?.readAt, READ)
})

test('a partial answer is marked and never brings old events back', () => {
  const next = mergeReading(first, {
    events: [event('new')],
    sources: [source('ana', 'partial', { readAt: READ })],
  })

  assert.deepEqual(ids(next.events), ['new'])
  assert.deepEqual(states(next.sources), { ana: 'partial' })
})

test('with no earlier reading of this window, a failed source was not read', () => {
  const next = mergeReading(undefined, {
    events: [],
    sources: [source('ana', 'unavailable', { reason: 'failed' })],
  })

  assert.deepEqual(states(next.sources), { ana: 'unread' })
  assert.equal(next.sources[0]?.readAt, undefined)
})

test('a partial source with a reason was not read at all', () => {
  const answer = (reason: GoogleCalendarSource['reason']) => ({
    events: [],
    sources: [source('ana', 'partial', { reason })],
  })
  const kept = mergeReading(first, answer('rate_limited'))

  assert.deepEqual(ids(kept.events), ['old'])
  assert.deepEqual(states(kept.sources), { ana: 'stale' })
  assert.equal(kept.sources[0]?.readAt, READ)
  assert.deepEqual(states(mergeReading(undefined, answer('failed')).sources), { ana: 'unread' })

  const cleared = mergeReading(first, answer('reconnect'))

  assert.deepEqual(ids(cleared.events), [])
  assert.deepEqual(states(cleared.sources), { ana: 'reconnect' })
})

test('reconnect drops the kept events, as told by the answer or by the account list', () => {
  const answered = mergeReading(first, {
    events: [],
    sources: [source('ana', 'unavailable', { reason: 'reconnect' })],
  })

  assert.deepEqual(ids(answered.events), [])
  assert.deepEqual(states(answered.sources), { ana: 'reconnect' })

  const accounts = state(account('ana', 'reconnect'), account('work'))
  const pruned = pruneReading(first, accounts)!

  assert.deepEqual(ids(pruned.events), ['other'])
  const view = viewReading(first, accounts, idle)

  assert.deepEqual(ids(view.events), ['other'])
  assert.deepEqual(states(view.sources), { ana: 'reconnect', work: 'complete' })
  // The server leaves such an account out of its answer.
  const listed = viewReading(pruned, accounts, idle)

  assert.deepEqual(states(listed.sources), { ana: 'reconnect', work: 'complete' })
})

test('a revoked account is removed from what was kept', () => {
  const pruned = pruneReading(first, state(account('work')))!

  assert.deepEqual(ids(pruned.events), ['other'])
  assert.deepEqual(states(pruned.sources), { work: 'complete' })
  assert.equal(pruneReading(pruned, state(account('work'))), null)
  assert.equal(pruneReading(pruned, undefined), null)
})

test('an active account or a link the answer leaves out was not read', () => {
  const accounts: GoogleCalendarState = {
    ...state(account('ana'), account('work'), account('new')),
    feeds: { available: true },
    feedList: [
      {
        id: 'gym',
        name: 'Gym',
        urlHint: 'x',
        status: 'ok',
        lastCheckedAt: null,
        createdAt: READ,
      },
    ],
  }
  const view = viewReading(first, accounts, idle)

  assert.deepEqual(states(view.sources), {
    ana: 'complete',
    work: 'complete',
    new: 'unread',
    gym: 'unread',
  })
})

test('before the window answers it is being read; if the read fails it was not read', () => {
  const accounts = state(account('ana'))

  assert.deepEqual(
    states(viewReading(undefined, accounts, { waiting: true, failed: false }).sources),
    { ana: 'reading' },
  )
  assert.deepEqual(
    states(viewReading(undefined, accounts, { waiting: false, failed: true }).sources),
    { ana: 'unread' },
  )
})

test('when the whole read fails, what was complete or partial is out of date', () => {
  const view = viewReading(first, state(account('ana'), account('work')), {
    waiting: false,
    failed: true,
  })

  assert.deepEqual(states(view.sources), { ana: 'stale', work: 'stale' })
  assert.equal(view.sources[0]?.readAt, READ)
  assert.equal(view.events.length, 2)
})

test('a server without readAt keeps the states and only loses the time', () => {
  const old = parseGoogleCalendarEvents({
    events: [],
    sources: [{ kind: 'google', id: 'ana', name: 'ana', status: 'complete' }],
  })!
  const before = mergeReading(undefined, old)
  const after = mergeReading(before, {
    events: [],
    sources: [source('ana', 'unavailable')],
  })

  assert.deepEqual(before.sources, [{ kind: 'google', id: 'ana', name: 'ana', state: 'complete' }])
  assert.deepEqual(after.sources, [{ kind: 'google', id: 'ana', name: 'ana', state: 'stale' }])
})

test('the new fields are optional and a strange shape is ignored', () => {
  const row = { kind: 'google', id: 'a', name: 'a', status: 'complete' }
  const parsed = parseGoogleCalendarEvents({
    events: [],
    sources: [
      { ...row, readAt: READ, reason: 'rate_limited' },
      { ...row, readAt: 'yesterday', reason: 'other' },
      { ...row, readAt: 12, reason: {} },
    ],
  })!

  assert.deepEqual(parsed.sources, [{ ...row, readAt: READ, reason: 'rate_limited' }, row, row])
})

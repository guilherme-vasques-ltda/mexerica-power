// Changes to Google events on their way, with Google simulated and the clock in the test's hands.
import assert from 'node:assert/strict'
import test from 'node:test'

import { mergeReading } from './calendarFreshness.ts'
import { googleOccurrences } from './calendarGoogle.ts'
import { saveKey, nextMoment, withSaves } from './savingState.ts'
import { createSaveStore } from './savingStore.ts'

import type {
  GoogleCalendarEvent,
  GoogleCalendarEventInput,
  GoogleCalendarEventRef,
  GoogleCalendarEvents,
} from '../../../shared/mexerica/google-calendar.ts'
import type { CalendarReading, ShownEvent } from './savingState.ts'

const scope = { teamId: 'team', userId: 'ana' }
const event = (change: Partial<GoogleCalendarEvent> = {}): GoogleCalendarEvent => ({
  id: 'series_1',
  source: 'google',
  accountId: 'a',
  calendarId: 'c',
  calendarName: 'Team',
  title: 'Weekly',
  start: '2030-05-02T10:00:00Z',
  end: '2030-05-02T11:00:00Z',
  allDay: false,
  location: null,
  attendees: [
    { email: 'bia@example.test', self: false, organizer: false, responseStatus: 'needsAction' },
  ],
  recurring: true,
  canEdit: true,
  htmlLink: null,
  version: 'v1',
  ...change,
})
const move = { start: '2030-05-02T14:00:00Z', end: '2030-05-02T15:00:00Z', allDay: false }
const moved = (change: Partial<GoogleCalendarEvent> = {}) =>
  event({ start: move.start, end: move.end, version: 'v2', ...change })
const key = saveKey(event())

const answer = (
  events: GoogleCalendarEvent[],
  status: 'complete' | 'partial' | 'unavailable' = 'complete',
): GoogleCalendarEvents => ({
  events,
  sources: [{ kind: 'google', id: 'a', name: 'Work', status }],
})

/** A reading on screen that started now. */
const reading = (events: GoogleCalendarEvent[], status = 'complete'): CalendarReading => {
  const read =
    status === 'complete' || status === 'partial'
      ? { at: nextMoment(), complete: status === 'complete' }
      : undefined

  return { events, sources: [{ kind: 'google', id: 'a', read }] }
}

const settle = () => new Promise((resolve) => setImmediate(resolve))

const refusal = (code: string) => Object.assign(new Error(code), { code, refused: true })
const silence = () => new Error('timed out')

function setup() {
  const writes: { ref: GoogleCalendarEventRef; input: GoogleCalendarEventInput }[] = []
  const reads: { teamId: string; from: string }[] = []
  const timers: { ms: number; work: () => void; off: boolean }[] = []
  const said: string[] = []
  const server = {
    write: (): Promise<GoogleCalendarEvent> => Promise.resolve(moved()),
    read: (): Promise<GoogleCalendarEvents> => Promise.resolve(answer([event()])),
  }
  const store = createSaveStore({
    write: (_teamId, ref, input) => {
      writes.push({ ref, input })

      return server.write()
    },
    read: (teamId, from) => {
      reads.push({ teamId, from })

      return server.read()
    },
    failure: (error) => error as { code?: string; refused: boolean },
    later: (work, ms) => {
      const timer = { ms, work, off: false }

      timers.push(timer)

      return () => {
        timer.off = true
      }
    },
    saved: () => said.push('saved'),
    refused: () => said.push('refused'),
    unread: () => said.push('unread'),
    settled: () => {},
  })
  const tick = async () => {
    const timer = timers.find((item) => !item.off)

    assert.ok(timer, 'a read is scheduled')
    timer.off = true
    timer.work()
    await settle()
  }
  const entry = () => store.entries(scope).get(key)
  const shown = (on: CalendarReading) => withSaves(on, store.entries(scope))
  const times = (events: ShownEvent[]) =>
    events.map((item) => [item.start, item.save?.phase, item.save?.side])

  return { store, server, writes, reads, timers, said, tick, entry, shown, times }
}

test('one occurrence of a series moves: its id, its version and only the new times', async () => {
  const { store, writes, entry, shown, times } = setup()
  const other = event({ id: 'series_2', start: '2030-05-09T10:00:00Z' })
  const before = reading([event(), other])
  const done = store.save(scope, event(), move)

  assert.deepEqual(times(shown(before)), [
    [move.start, 'saving', 'asked'],
    [other.start, undefined, undefined],
  ])
  await done
  assert.deepEqual(writes, [
    { ref: { accountId: 'a', calendarId: 'c', eventId: 'series_1', version: 'v1' }, input: move },
  ])
  assert.equal(entry()?.phase, 'saved')
})

test('a reading that started before the write never brings the old time back', async () => {
  const { store, shown, times } = setup()
  const early = reading([event()])

  await store.save(scope, event(), move)
  assert.deepEqual(times(shown(early)), [[move.start, undefined, undefined]])
  // A later one that did not read the account, or read part of it without the event, neither.
  assert.equal(shown(reading([event()], 'stale'))[0].start, move.start)
  assert.equal(shown(reading([], 'partial'))[0].start, move.start)
  assert.equal(shown(reading([], 'unread'))[0].start, move.start)
  // A later one that read it wins, whether it has a newer change or nothing.
  const newer = moved({ start: '2030-05-02T16:00:00Z' })

  assert.equal(shown(reading([newer]))[0].start, newer.start)
  assert.equal(shown(reading([moved()], 'partial'))[0].version, 'v2')
  assert.deepEqual(shown(reading([])), [])
})

test('a read-only event is never written', async () => {
  const { store, writes, entry } = setup()

  await store.save(scope, event({ canEdit: false }), move)
  await store.save(scope, event({ source: 'feed' }), move)
  assert.equal(writes.length, 0)
  assert.equal(entry(), undefined)
})

test('a refusal puts the event back at Google’s time, marked, and nothing is read', async () => {
  const { store, server, reads, said, shown, times } = setup()

  server.write = () => Promise.reject(refusal('google_calendar_forbidden'))
  await store.save(scope, event(), move)
  assert.deepEqual(times(shown(reading([event()]))), [[event().start, 'refused', 'google']])
  assert.deepEqual(said, ['refused'])
  assert.equal(reads.length, 0)
})

test('no answer, but the write arrived: it is saved after one read', async () => {
  const { store, server, writes, reads, timers, said, entry } = setup()

  server.write = () => Promise.reject(silence())
  server.read = async () => answer([moved()])
  await store.save(scope, event(), move)
  assert.equal(entry()?.phase, 'saved')
  assert.deepEqual([writes.length, reads.length, timers.length], [1, 1, 0])
  assert.deepEqual(said, ['saved'])
})

test('no answer and nothing arrived: read at once, at 15 s and 45 s, never written again', async () => {
  const { store, server, writes, reads, timers, tick, entry, shown, times } = setup()

  server.write = () => Promise.reject(silence())
  await store.save(scope, event(), move)
  assert.equal(entry()?.phase, 'checking')
  assert.deepEqual(times(shown(reading([event()]))), [
    [event().start, 'checking', 'google'],
    [move.start, 'checking', 'asked'],
  ])
  await tick()
  await tick()
  assert.deepEqual(
    timers.map(({ ms }) => ms),
    [15_000, 30_000],
  )
  assert.equal(entry()?.phase, 'unconfirmed')
  assert.deepEqual([writes.length, reads.length], [1, 3])
  assert.deepEqual(times(shown(reading([event()]))), [
    [event().start, 'unconfirmed', 'google'],
    [move.start, 'unconfirmed', 'asked'],
  ])
  const keys = googleOccurrences(
    shown(reading([event()])),
    new Date('2030-05-01'),
    new Date('2030-05-04'),
  ).map((row) => row.key)

  assert.equal(new Set(keys).size, 2)
})

test('a write that arrives between the first and the second read is saved', async () => {
  const { store, server, writes, tick, entry } = setup()

  server.write = () => Promise.reject(silence())
  await store.save(scope, event(), move)
  server.read = async () => answer([moved()])
  await tick()
  assert.equal(entry()?.phase, 'saved')
  assert.equal(writes.length, 1)
})

test('a read that fails or is partial without the event never says saved or free', async () => {
  for (const read of [
    async () => answer([], 'unavailable'),
    async () => answer([], 'partial'),
    async () => answer([]),
    async () => {
      throw silence()
    },
  ]) {
    const { store, server, writes, tick, entry, shown, times } = setup()

    server.write = () => Promise.reject(silence())
    server.read = read
    await store.save(scope, event(), move)
    await tick()
    await tick()
    assert.equal(entry()?.phase, 'unconfirmed')
    assert.equal(writes.length, 1)
    assert.deepEqual(times(shown(reading([], 'partial'))), [
      [event().start, 'unconfirmed', 'google'],
      [move.start, 'unconfirmed', 'asked'],
    ])
  }
})

test('a later reading of the calendar settles what had no answer', async () => {
  const { store, server, tick, entry } = setup()

  server.write = () => Promise.reject(silence())
  await store.save(scope, event(), move)
  await tick()
  await tick()
  store.observe(scope, reading([moved()], 'stale'))
  assert.equal(entry()?.phase, 'unconfirmed')
  store.observe(scope, reading([moved()]))
  assert.equal(entry()?.phase, 'saved')
})

test('another window changed the event first: theirs holds and nothing is written over it', async () => {
  const { store, server, writes, shown, times } = setup()
  const theirs = event({ start: '2030-05-02T12:00:00Z', version: 'v9' })

  server.write = () => Promise.reject(refusal('google_calendar_event_changed'))
  server.read = async () => answer([theirs])
  await store.save(scope, event(), move)
  assert.equal(writes.length, 1)
  assert.deepEqual(times(shown(reading([theirs]))), [[theirs.start, 'changed', 'google']])
})

test('a guest answered in the middle: written once over the new version', async () => {
  const { store, server, writes, entry } = setup()
  const replied = event({
    version: 'v5',
    attendees: [
      { email: 'bia@example.test', self: false, organizer: false, responseStatus: 'accepted' },
    ],
  })

  server.read = async () => answer([replied])
  server.write = () =>
    writes.length === 1
      ? Promise.reject(refusal('google_calendar_event_changed'))
      : Promise.resolve(moved())
  await store.save(scope, event(), move)
  assert.deepEqual(
    writes.map(({ ref }) => ref.version),
    ['v1', 'v5'],
  )
  assert.equal(entry()?.phase, 'saved')

  // Refused again, it stops there.
  const again = setup()

  again.server.read = async () => answer([replied])
  again.server.write = () => Promise.reject(refusal('google_calendar_event_changed'))
  await again.store.save(scope, event(), move)
  assert.equal(again.writes.length, 2)
  assert.equal(again.entry()?.phase, 'changed')
})

test('a server from before versions: nothing is sent with the change, and a conflict stops', async () => {
  const { store, server, writes, entry } = setup()
  const old = event({ version: undefined })

  await store.save(scope, old, move)
  assert.ok(!('version' in writes[0].ref))

  server.write = () => Promise.reject(refusal('google_calendar_event_changed'))
  server.read = async () => answer([old])
  store.discard(scope, key)
  await store.save(scope, old, move)
  assert.equal(writes.length, 2)
  assert.equal(entry()?.phase, 'changed')
})

test('only the description changed: a newer version counts, and without one it is unconfirmed', async () => {
  const note = { description: 'Agenda for the day' }

  for (const [version, phase] of [
    ['v2', 'saved'],
    [undefined, 'unconfirmed'],
  ] as const) {
    const { store, server, tick, entry } = setup()

    server.write = () => Promise.reject(silence())
    server.read = async () => answer([event({ version })])
    await store.save(scope, event({ version: version && 'v1' }), note)
    if (!version) {
      await tick()
      await tick()
    }
    assert.equal(entry()?.phase, phase)
  }
})

test('the answer of an older operation is ignored after a newer one', async () => {
  const { store, server, writes, entry, said } = setup()
  let answerFirst = (_value: GoogleCalendarEvent) => {}

  server.write = () =>
    new Promise((resolve) => {
      answerFirst = resolve
    })
  const first = store.save(scope, event(), move)

  // While it is on its way no second change starts.
  await store.save(scope, event(), { title: 'Other' })
  assert.equal(writes.length, 1)
  const late = answerFirst

  store.discard(scope, key)
  server.write = () => new Promise(() => {})
  void store.save(scope, event(), { title: 'Newer' })
  late(moved())
  await first
  assert.equal(entry()?.phase, 'saving')
  assert.equal(entry()?.input.title, 'Newer')
  assert.deepEqual(said, [])
})

async function unconfirmed() {
  const world = setup()

  world.server.write = () => Promise.reject(silence())
  await world.store.save(scope, event(), move)
  await world.tick()
  await world.tick()
  world.server.write = () => Promise.resolve(moved())

  return world
}

test('try again reads first: already as asked, it is saved without writing', async () => {
  const { store, server, writes, entry } = await unconfirmed()

  server.read = async () => answer([moved()])
  await store.retry(scope, key)
  assert.equal(entry()?.phase, 'saved')
  assert.equal(writes.length, 1)
})

test('try again writes over the version read while the event is still the old one', async () => {
  const { store, server, writes, entry } = await unconfirmed()

  server.read = async () => answer([event({ version: 'v3' })])
  await store.retry(scope, key)
  assert.deepEqual(
    writes.map(({ ref }) => ref.version),
    ['v1', 'v3'],
  )
  assert.equal(entry()?.phase, 'saved')
})

test('try again that cannot read writes nothing and says so', async () => {
  const { store, server, writes, said, entry } = await unconfirmed()

  server.read = async () => answer([], 'unavailable')
  await store.retry(scope, key)
  assert.equal(entry()?.phase, 'unconfirmed')
  assert.equal(writes.length, 1)
  assert.deepEqual(said, ['unread'])
})

test('try again shows a change made elsewhere, and writes over it only the next time', async () => {
  const { store, server, writes, entry } = await unconfirmed()
  const theirs = event({ start: '2030-05-02T12:00:00Z', version: 'v9' })

  server.read = async () => answer([theirs])
  await store.retry(scope, key)
  assert.equal(entry()?.phase, 'changed')
  assert.equal(writes.length, 1)
  await store.retry(scope, key)
  assert.equal(writes.length, 2)
  assert.equal(writes[1].ref.version, 'v9')
})

test('an event moves across midnight, out of the week and between all-day days', async () => {
  const { store, server, shown, reads } = setup()
  const late = { start: '2030-05-12T23:30:00-03:00', end: '2030-05-13T00:30:00-03:00' }
  const on = (from: Date, to: Date) =>
    googleOccurrences(shown(reading([event()])), from, to).map((row) => row.start.getTime())

  server.write = () => new Promise(() => {})
  void store.save(scope, event(), late)
  assert.deepEqual(on(new Date('2030-05-01'), new Date('2030-05-06')), [])
  assert.deepEqual(on(new Date('2030-05-12'), new Date('2030-05-14')), [Date.parse(late.start)])

  store.discard(scope, key)
  const day = event({ allDay: true, start: '2030-05-02', end: '2030-05-03' })

  server.write = () => Promise.reject(silence())
  server.read = async () =>
    answer([event({ allDay: true, start: '2030-05-20', end: '2030-05-21', version: 'v2' })])
  await store.save(scope, day, { start: '2030-05-20', end: '2030-05-21', allDay: true })
  assert.equal(store.entries(scope).get(key)?.phase, 'saved')
  // The window read is around the day asked for, on this computer's clock.
  assert.equal(reads.at(-1)?.from, new Date(2030, 4, 19).toISOString())
})

test('another team, another person and a removed account never see the change', async () => {
  const { store, server, timers, entry } = setup()

  server.write = () => Promise.reject(silence())
  await store.save(scope, event(), move)
  assert.equal(store.entries({ teamId: 'other', userId: 'ana' }).size, 0)
  assert.equal(store.entries({ teamId: 'team', userId: 'bob' }).size, 0)
  store.keepAccounts(scope, new Set(['a']))
  assert.ok(entry())
  store.keepAccounts(scope, new Set())
  assert.equal(entry(), undefined)
  assert.ok(timers.every((timer) => timer.off))
})

/** Readings of one window as the screen keeps them: a failed one carries the last good events. */
function window() {
  let kept: ReturnType<typeof mergeReading> | undefined

  return (fresh: GoogleCalendarEvents) => {
    kept = mergeReading(kept, fresh, nextMoment())

    return kept
  }
}
const failed = answer([], 'unavailable')
const theirs = moved({ start: '2030-05-02T12:00:00Z', version: 'v3' })

test('a kept reading is as old as its read: a failure never brings the saved time back', async () => {
  const { store, shown } = setup()
  const read = window()

  await store.save(scope, event(), move)
  assert.equal(shown(read(answer([theirs])))[0].start, theirs.start)
  const stale = read(failed)

  assert.equal(stale.sources[0].state, 'stale')
  assert.deepEqual(
    shown(stale).map((item) => item.start),
    [theirs.start],
  )

  // Kept from before the change, it is still old.
  const other = setup()
  const early = window()

  early(answer([event()]))
  await other.store.save(scope, event(), move)
  assert.equal(other.shown(early(failed))[0].start, move.start)

  // A complete read without the event, carried by a failure, does not show it again.
  const gone = window()

  gone(answer([]))
  assert.deepEqual(store.entries(scope).get(key)?.phase, 'saved')
  assert.deepEqual(shown(gone(failed)), [])
})

test('the newest version seen holds in a window that was never read', async () => {
  const { store, shown } = setup()

  await store.save(scope, event(), move)
  store.observe(scope, window()(answer([theirs])))
  assert.equal(shown(window()(failed))[0].start, theirs.start)
})

test('a kept reading settles what had no answer only with what it read after', async () => {
  const { store, server, tick, entry } = setup()
  const early = window()
  const before = early(answer([moved()]))

  server.write = () => Promise.reject(silence())
  await store.save(scope, event(), move)
  await tick()
  await tick()
  store.observe(scope, before)
  store.observe(scope, early(failed))
  assert.equal(entry()?.phase, 'unconfirmed')
  const later = window()

  later(answer([moved()]))
  store.observe(scope, later(failed))
  assert.equal(entry()?.phase, 'saved')
})

test('a calendar with a reason was not read, even when the server calls it partial', async () => {
  const { store, server, writes, said, tick, entry } = setup()
  const unread: GoogleCalendarEvents = {
    events: [moved()],
    sources: [{ kind: 'google', id: 'a', name: 'Work', status: 'partial', reason: 'rate_limited' }],
  }

  server.write = () => Promise.reject(silence())
  server.read = async () => unread
  await store.save(scope, event(), move)
  await tick()
  await tick()
  assert.equal(entry()?.phase, 'unconfirmed')
  await store.retry(scope, key)
  assert.equal(entry()?.phase, 'unconfirmed')
  assert.equal(writes.length, 1)
  assert.deepEqual(said, ['unread'])
})

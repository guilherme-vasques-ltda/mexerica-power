// A change store with Google simulated and the clock in the test's hands.
import assert from 'node:assert/strict'

import { nextMoment, saveKey, withSaves } from './savingState.ts'
import { createSaveStore } from './savingStore.ts'

import type { SaveFailure } from './savingStore.ts'

import type {
  GoogleCalendarEvent,
  GoogleCalendarEventInput,
  GoogleCalendarEventRef,
  GoogleCalendarEvents,
} from '../../../shared/mexerica/google-calendar.ts'
import type { CalendarReading, ShownEvent } from './savingState.ts'

export const scope = { teamId: 'team', userId: 'ana' }
export const event = (change: Partial<GoogleCalendarEvent> = {}): GoogleCalendarEvent => ({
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
export const move = { start: '2030-05-02T14:00:00Z', end: '2030-05-02T15:00:00Z', allDay: false }
export const moved = (change: Partial<GoogleCalendarEvent> = {}) =>
  event({ start: move.start, end: move.end, version: 'v2', ...change })
export const key = saveKey(event())

export const answer = (
  events: GoogleCalendarEvent[],
  status: 'complete' | 'partial' | 'unavailable' = 'complete',
): GoogleCalendarEvents => ({
  events,
  sources: [{ kind: 'google', id: 'a', name: 'Work', status }],
})

/** A reading on screen that started now. */
export const reading = (events: GoogleCalendarEvent[], status = 'complete'): CalendarReading => {
  const read =
    status === 'complete' || status === 'partial'
      ? { at: nextMoment(), complete: status === 'complete' }
      : undefined

  return { events, sources: [{ kind: 'google', id: 'a', read }] }
}

const settle = () => new Promise((resolve) => setImmediate(resolve))

export const refusal = (code: string) => Object.assign(new Error(code), { code, refused: true })
/** A conflict, with the event as it is now when the server sends it. */
export const conflict = (current?: GoogleCalendarEvent) => () =>
  Promise.reject(Object.assign(refusal('google_calendar_event_changed'), { event: current }))
export const silence = () => new Error('timed out')

export function setup() {
  const writes: { ref: GoogleCalendarEventRef; input: GoogleCalendarEventInput }[] = []
  const reads: { teamId: string; from: string }[] = []
  const timers: { ms: number; work: () => void; off: boolean }[] = []
  const said: string[] = []
  const noticed: string[] = []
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
    failure: (error) => error as SaveFailure,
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
    gone: () => said.push('gone'),
    attention: (phase) => noticed.push(phase),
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

  return { store, server, writes, reads, timers, said, noticed, tick, entry, shown, times }
}

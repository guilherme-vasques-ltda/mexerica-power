import assert from 'node:assert/strict'
import { test } from 'node:test'

import { eventKindLabel, eventName, isAllDay, isGoogleEvent } from './calendarData.ts'
import {
  googleFilterSources,
  googleOccurrences,
  googleSourceKey,
  googleWindow,
  hasCalendars,
} from './calendarGoogle.ts'
import { calendarSources } from './calendarSources.ts'

import type {
  GoogleCalendarEvent,
  GoogleCalendarState,
} from '../../../shared/mexerica/google-calendar.ts'

const event = (over: Partial<GoogleCalendarEvent> = {}): GoogleCalendarEvent => ({
  id: 'ev1',
  source: 'google',
  accountId: 'acc1',
  calendarId: 'primary',
  calendarName: 'Pessoal',
  title: 'Dentista',
  start: new Date(2026, 11, 18, 10, 0).toISOString(),
  end: new Date(2026, 11, 18, 11, 0).toISOString(),
  allDay: false,
  location: null,
  attendees: [],
  recurring: false,
  canEdit: true,
  htmlLink: null,
  ...over,
})

const feedEvent = event({
  id: 'fe1',
  source: 'feed',
  accountId: undefined,
  calendarId: undefined,
  feedId: 'f1',
  calendarName: 'Feriados nacionais',
  title: 'Natal',
  start: '2026-12-25',
  end: '2026-12-26',
  allDay: true,
  canEdit: false,
})

const day = (date: number) => [new Date(2026, 11, date), new Date(2026, 11, date + 1)] as const

test('a Google event lands on its day, under its account, with its own name and calendar', () => {
  const [row] = googleOccurrences([event()], ...day(18))

  assert.ok(isGoogleEvent(row))
  assert.equal(eventName(row), 'Dentista')
  assert.equal(eventKindLabel(row), 'Pessoal')
  assert.equal(row.color, 'google:acc1')
  assert.equal(isAllDay(row), false)
  assert.deepEqual(googleOccurrences([event()], ...day(19)), [])
})

test('an all-day event shows on every day it covers, never on the day it ends', () => {
  const twoDays = event({ start: '2026-12-20', end: '2026-12-22', allDay: true })

  assert.equal(googleOccurrences([twoDays], ...day(20)).length, 1)
  assert.equal(googleOccurrences([twoDays], ...day(21)).length, 1)
  assert.equal(googleOccurrences([twoDays], ...day(22)).length, 0)
  const [row] = googleOccurrences([twoDays], ...day(21))

  assert.ok(isAllDay(row))
  assert.notEqual(row.key, googleOccurrences([twoDays], ...day(20))[0].key)
})

test('an event the app cannot place is left out', () => {
  assert.deepEqual(googleOccurrences([event({ start: 'soon' })], ...day(18)), [])
})

test('accounts and links each get their own filter, next to the Bots and the person', () => {
  const calendars = googleFilterSources(
    [event(), event({ id: 'ev2' }), feedEvent],
    [
      { kind: 'google', id: 'acc1', name: 'ana@example.com', status: 'complete' },
      { kind: 'google', id: 'acc2', name: 'Trabalho', status: 'unavailable' },
    ],
  )

  assert.deepEqual(
    calendars.map(({ key, kind, name, count }) => [key, kind, name, count]),
    [
      ['google:acc1', 'google', 'ana@example.com', 2],
      ['feed:f1', 'feed', 'Feriados nacionais', 1],
      ['google:acc2', 'google', 'Trabalho', 0],
    ],
  )
  assert.equal(googleSourceKey(feedEvent), 'feed:f1')
  assert.equal(calendarSources([], new Map(), () => false).sources.length, 0)
})

test('the window covers the days on screen and never passes what the server lists', () => {
  const week = Array.from({ length: 7 }, (_, index) => new Date(2026, 11, 14 + index))
  const span = googleWindow(week)

  assert.equal(span?.from, new Date(2026, 11, 14).toISOString())
  assert.equal(span?.to, new Date(2026, 11, 21).toISOString())
  const long = Array.from({ length: 90 }, (_, index) => new Date(2026, 0, 1 + index))
  const capped = googleWindow(long)

  assert.equal(
    Date.parse(capped?.to ?? '') - Date.parse(capped?.from ?? ''),
    62 * 24 * 60 * 60 * 1000,
  )
  assert.equal(googleWindow([]), null)
})

const state = (over: Partial<GoogleCalendarState> = {}): GoogleCalendarState => ({
  google: { available: true },
  feeds: { available: false },
  accounts: [],
  feedList: [],
  ...over,
})

test('a server from before calendars, or one with nothing connected, offers no layer', () => {
  assert.equal(hasCalendars(null), false)
  assert.equal(hasCalendars(undefined), false)
  assert.equal(hasCalendars(state()), false)
  const feed = {
    id: 'f1',
    name: 'Feriados',
    urlHint: 'example.com/…ics',
    status: 'ok' as const,
    lastCheckedAt: null,
    createdAt: '2026-12-01T00:00:00Z',
  }

  assert.equal(hasCalendars(state({ feedList: [feed] })), false)
  assert.equal(hasCalendars(state({ feeds: { available: true }, feedList: [feed] })), true)
  assert.equal(
    hasCalendars(
      state({
        accounts: [
          {
            id: 'acc1',
            email: 'ana@example.com',
            label: null,
            status: 'active',
            hiddenCalendarIds: [],
            createdAt: '2026-12-01T00:00:00Z',
          },
        ],
      }),
    ),
    true,
  )
})

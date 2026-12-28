import assert from 'node:assert/strict'
import { test } from 'node:test'

import {
  canChange,
  formFrom,
  formInput,
  formOf,
  nextHourOn,
  parseGuests,
  warnsGuests,
  withOffset,
} from './googleEventForm.ts'

import type { GoogleCalendarEvent } from '../../../shared/mexerica/google-calendar.ts'

const ZONE = 'America/Sao_Paulo'

const saved = (over: Partial<GoogleCalendarEvent> = {}): GoogleCalendarEvent => ({
  id: 'ev1',
  source: 'google',
  accountId: 'acc1',
  calendarId: 'primary',
  calendarName: 'Pessoal',
  title: 'Reunião',
  start: withOffset(new Date(2026, 11, 18, 10, 0)),
  end: withOffset(new Date(2026, 11, 18, 11, 0)),
  allDay: false,
  location: 'Sala 2',
  attendees: [
    { email: 'ana@example.com', self: true, organizer: true, responseStatus: 'accepted' },
    { email: 'bia@example.com', self: false, organizer: false, responseStatus: 'needsAction' },
  ],
  recurring: false,
  canEdit: true,
  htmlLink: null,
  ...over,
})

test('a new event sends every field, its time with the offset and the zone', () => {
  const form = {
    ...formFrom(nextHourOn(new Date(2026, 11, 18), new Date(2026, 11, 1, 9))),
    title: ' Dentista ',
  }
  const input = formInput(form, ZONE)

  assert.equal(input?.title, 'Dentista')
  assert.equal(input?.start, withOffset(new Date(2026, 11, 18, 10)))
  assert.equal(input?.end, withOffset(new Date(2026, 11, 18, 11)))
  assert.equal(input?.allDay, false)
  assert.equal(input?.timeZone, ZONE)
  assert.equal(input?.location, '')
  assert.equal(input?.attendees, undefined)
  assert.equal(warnsGuests(undefined, form.guests), false)
})

test('a new all-day event ends the day after its last day, as Google counts it', () => {
  const form = {
    ...formFrom(nextHourOn(new Date(2026, 11, 24))),
    title: 'Viagem',
    allDay: true,
    startDate: '2026-12-24',
    endDate: '2026-12-26',
  }

  assert.deepEqual(
    { ...formInput(form, ZONE) },
    { title: 'Viagem', start: '2026-12-24', end: '2026-12-27', allDay: true, location: '' },
  )
})

test('no title, or an end before the start, cannot be saved', () => {
  const form = {
    ...formFrom(nextHourOn(new Date(2026, 11, 18), new Date(2026, 11, 18, 10))),
    title: 'x',
  }

  assert.equal(formInput({ ...form, title: '  ' }, ZONE), null)
  assert.equal(formInput({ ...form, endTime: form.startTime }, ZONE), null)
  assert.equal(formInput({ ...form, endDate: '2026-12-17' }, ZONE), null)
})

test('an edit sends only what changed', () => {
  const event = saved()
  const form = formOf(event)

  assert.deepEqual(formOf(event).guests, ['bia@example.com'])
  assert.deepEqual(formInput(form, ZONE, event), {})
  assert.deepEqual(formInput({ ...form, title: 'Revisão' }, ZONE, event), { title: 'Revisão' })
  assert.deepEqual(formInput({ ...form, location: '' }, ZONE, event), { location: '' })
  assert.deepEqual(formInput({ ...form, description: ' Pauta ' }, ZONE, event), {
    description: 'Pauta',
  })
})

test('moving an event sends its new start, end and zone', () => {
  const event = saved()
  const moved = formInput(
    { ...formOf(event), startDate: '2026-12-19', endDate: '2026-12-19' },
    ZONE,
    event,
  )

  assert.deepEqual(moved, {
    start: withOffset(new Date(2026, 11, 19, 10)),
    end: withOffset(new Date(2026, 11, 19, 11)),
    allDay: false,
    timeZone: ZONE,
  })
})

test('inviting and removing guests sends the full list of the other guests', () => {
  const event = saved()
  const form = formOf(event)

  assert.deepEqual(
    formInput({ ...form, guests: ['bia@example.com', 'caio@example.com'] }, ZONE, event),
    {
      attendees: ['bia@example.com', 'caio@example.com'],
    },
  )
  assert.deepEqual(formInput({ ...form, guests: [] }, ZONE, event), { attendees: [] })
  assert.deepEqual(formInput({ ...form, guests: ['bia@example.com'] }, ZONE, event), {})
})

test('the person is told Google notifies the guests before a save or delete that reaches them', () => {
  const event = saved()
  const alone = saved({ attendees: [event.attendees[0]] })

  assert.equal(warnsGuests(event), true)
  assert.equal(warnsGuests(event, []), true)
  assert.equal(warnsGuests(alone), false)
  assert.equal(warnsGuests(alone, ['caio@example.com']), true)
  assert.equal(warnsGuests(undefined, ['caio@example.com']), true)
})

test('guests are typed as addresses, each once', () => {
  assert.deepEqual(parseGuests('Caio@Example.com, dani@example.com;caio@example.com'), [
    'caio@example.com',
    'dani@example.com',
  ])
  assert.equal(parseGuests('caio@example.com, not-an-address'), null)
})

test('a calendar link, or an event Google does not let the person change, opens read only', () => {
  assert.equal(canChange(saved()), true)
  assert.equal(canChange(saved({ canEdit: false })), false)
  assert.equal(canChange(saved({ source: 'feed', canEdit: true })), false)
})

// What the app sends with a change to an event, and what it keeps of a refused one.
import assert from 'node:assert/strict'
import { mock, test } from 'node:test'

import { isSafeRequestRoute } from '../atlas/request-path.ts'

const routes: string[] = []
let refuse: { status: number; code: string; details?: unknown } | null = null
const event = {
  id: 'ev1',
  source: 'google',
  accountId: 'acc1',
  calendarId: 'c',
  calendarName: 'Ana',
  title: 'Review',
  start: '2030-05-02T10:00:00Z',
  end: '2030-05-02T11:00:00Z',
  allDay: false,
  attendees: [],
  version: '"7"',
}
const marked = (error: object) => new Error(`__ATLAS_API_ERROR__${JSON.stringify(error)}`)

mock.module('../atlas/client.ts', {
  namedExports: {
    call: async (...args: unknown[]) => {
      const [, route, , options] = args as [
        string,
        string,
        unknown,
        { retry?: boolean; onHttpError?: (status: number) => void },
      ]

      assert.equal(options.retry, false, 'a change is never sent twice')
      routes.push(route)
      if (!refuse) return event
      options.onHttpError?.(refuse.status)
      throw marked({ message: 'no', code: refuse.code, details: refuse.details })
    },
  },
})
mock.module('../account-request.ts', { namedExports: { signedIn: async () => ({}) } })

const { updateGoogleCalendarEvent } = await import('./google-calendar-data.ts')
const ref = { accountId: 'acc1', calendarId: 'c', eventId: 'ev1' }

test('the version goes in the query, only when the event has one', async () => {
  const saved = await updateGoogleCalendarEvent('team', { ...ref, version: '"6"' }, {})

  await updateGoogleCalendarEvent('team', ref, {})
  assert.equal(saved.version, '"7"')
  assert.match(routes[0], /\/events\/ev1\?ifVersion=%226%22$/u)
  assert.match(routes[1], /\/events\/ev1$/u)
  assert.ok(routes.every(isSafeRequestRoute))
})

test('only a 4xx answer is kept as a refusal', async () => {
  for (const [status, code, kept] of [
    [403, 'google_calendar_forbidden', true],
    [409, 'google_calendar_event_changed', true],
    [502, 'google_calendar_failed', false],
  ] as const) {
    refuse = { status, code }
    await assert.rejects(updateGoogleCalendarEvent('team', ref, {}), (error: Error) => {
      assert.equal(error.message.includes(`"status":${String(status)}`), kept)
      assert.ok(error.message.includes(code))

      return true
    })
  }
})

test('a conflict keeps the event the server sent, checked, with the status', async () => {
  const sent = async (details: unknown) => {
    refuse = { status: 409, code: 'google_calendar_event_changed', details }
    const error = await updateGoogleCalendarEvent('team', ref, {}).catch((e: Error) => e)

    return JSON.parse((error as Error).message.split('__ATLAS_API_ERROR__')[1]).details
  }
  const kept = await sent({ event })

  assert.equal(kept.status, 409)
  assert.equal(kept.event.version, '"7"')
  assert.deepEqual(await sent({ event: { id: 'ev1' } }), { status: 409 })
  assert.deepEqual(await sent(undefined), { status: 409 })
})

import assert from 'node:assert/strict'
import { mock, test } from 'node:test'

const calls: { method: string; route: string; body?: unknown }[] = []
let reply = (_route: string, _method: string): unknown => ({})

mock.module('../atlas/client.ts', {
  namedExports: {
    call: async (...args: unknown[]) => {
      const [method, route, body] = args as [string, string, unknown]

      calls.push({ method, route, body })

      return reply(route, method)
    },
  },
})

let session = new AbortController()

mock.module('../account-request.ts', {
  namedExports: {
    signedIn: async () => ({ token: 't', api: 'https://api.test', signal: session.signal }),
  },
})

const flow = {
  ...(await import('./google-calendar.ts')),
  ...(await import('./google-calendar-data.ts')),
}
const { appLink } = await import('../../../backend/src/mexerica/app-link.ts')

const atlasError = (code: string, message = 'x') =>
  new Error(`__ATLAS_API_ERROR__${JSON.stringify({ code, message })}`)
const account = {
  id: 'acc1',
  email: 'ana@example.com',
  label: null,
  status: 'active',
  hiddenCalendarIds: [],
  createdAt: '2026-12-01T00:00:00.000Z',
}
const event = {
  id: 'ev1',
  source: 'google',
  accountId: 'acc1',
  calendarId: 'primary',
  calendarName: 'Ana',
  title: 'Reunião',
  start: '2026-12-18T10:00:00-03:00',
  end: '2026-12-18T11:00:00-03:00',
  allDay: false,
  location: null,
  attendees: [],
  recurring: false,
  canEdit: true,
  htmlLink: null,
}
const feed = {
  id: 'f1',
  name: 'Feriados',
  urlHint: 'calendar.google.com/…a1b2',
  status: 'pending',
  lastCheckedAt: null,
  createdAt: '2026-12-01T00:00:00.000Z',
}
const AUTHORIZE = 'https://accounts.google.com/o/oauth2/v2/auth?client_id=fixture'
const back = (query: string) => `${appLink('google-calendar-callback')}?${query}`

test('happy path: start keeps the initiator here, the return completes with it', async () => {
  session = new AbortController()
  calls.length = 0
  reply = (route) =>
    route.endsWith('/start') ? { authorizeUrl: AUTHORIZE, expiresAt: 'x' } : account

  assert.equal(await flow.startGoogleCalendar('team1'), AUTHORIZE)
  const start = calls[0]
  const { initiator } = start.body as { initiator: string }

  assert.equal(start.route, '/teams/team1/google-calendar/start')
  assert.match(initiator, /^[A-Za-z0-9_-]{32,128}$/u)
  assert.equal(flow.isGoogleCalendarUrl(back('state=s&code=c')), true)
  const result = await flow.completeGoogleCalendarUrl(back('state=s&code=c'))

  assert.deepEqual(calls[1], {
    method: 'POST',
    route: '/teams/team1/google-calendar/complete',
    body: { state: 's', code: 'c', initiator },
  })
  assert.ok(result && 'account' in result)
  assert.equal(result.teamId, 'team1')
  assert.equal(result.account.email, 'ana@example.com')
  const again = await flow.completeGoogleCalendarUrl(back('state=s&code=c'))

  assert.deepEqual(again, { error: 'google_calendar_not_found' })
  assert.equal(calls.length, 2)
})

test('each sign-in draws a new initiator', async () => {
  session = new AbortController()
  calls.length = 0
  reply = () => ({ authorizeUrl: AUTHORIZE })
  await flow.startGoogleCalendar('team1')
  await flow.startGoogleCalendar('team1')
  const [a, b] = calls.map(({ body }) => body as { initiator: string })

  assert.notEqual(a.initiator, b.initiator)
})

test('a return this instance did not start never reaches the server', async () => {
  session = new AbortController()
  reply = () => ({ authorizeUrl: AUTHORIZE })
  await flow.startGoogleCalendar('team1')
  await flow.completeGoogleCalendarUrl(back('error=access_denied'))
  calls.length = 0
  const result = await flow.completeGoogleCalendarUrl(back('state=s&code=c'))

  assert.deepEqual(result, { error: 'google_calendar_not_found' })
  assert.equal(calls.length, 0)
  assert.equal(flow.isGoogleCalendarUrl(`${appLink('official-mcp-callback')}?state=s`), false)
  assert.equal(
    await flow.completeGoogleCalendarUrl('https://evil.example/google-calendar-callback'),
    null,
  )
})

test('an error return or a refused completion ends the sign-in with its code', async () => {
  session = new AbortController()
  reply = () => ({ authorizeUrl: AUTHORIZE })
  await flow.startGoogleCalendar('team1')
  const denied = await flow.completeGoogleCalendarUrl(back('error=access_denied'))

  assert.deepEqual(denied, { teamId: 'team1', error: 'access_denied' })
  await flow.startGoogleCalendar('team1')
  reply = () => {
    throw atlasError('google_calendar_wrong_scopes')
  }
  const refused = await flow.completeGoogleCalendarUrl(back('state=s&code=c'))

  assert.deepEqual(refused, { teamId: 'team1', error: 'google_calendar_wrong_scopes' })
})

test('a sign-in from an account that signed out is dropped', async () => {
  session = new AbortController()
  reply = () => ({ authorizeUrl: AUTHORIZE })
  await flow.startGoogleCalendar('team1')
  session.abort()
  calls.length = 0
  const result = await flow.completeGoogleCalendarUrl(back('state=s&code=c'))

  assert.deepEqual(result, { error: 'google_calendar_not_found' })
  assert.equal(calls.length, 0)
})

test('a start answer off accounts.google.com is refused', async () => {
  session = new AbortController()
  reply = () => ({ authorizeUrl: 'https://accounts.google.com.evil.example/auth' })
  await assert.rejects(flow.startGoogleCalendar('team1'))
  reply = () => ({ authorizeUrl: 'http://accounts.google.com/auth' })
  await assert.rejects(flow.startGoogleCalendar('team1'))
})

test('an older server (404) lists nothing; another failure still throws', async () => {
  reply = () => {
    throw atlasError('not_found', 'Route GET /teams/team1/google-calendar not found')
  }
  assert.equal(await flow.listGoogleCalendar('team1'), null)
  reply = () => {
    throw atlasError('internal_error')
  }
  await assert.rejects(flow.listGoogleCalendar('team1'))
  reply = () => ({ version: 1, google: { available: true }, accounts: [account] })
  const state = await flow.listGoogleCalendar('team1')

  assert.equal(state?.accounts[0].id, 'acc1')
  assert.equal(state?.feeds.available, false)
})

test('disconnect passes revoked=false on', async () => {
  calls.length = 0
  reply = () => ({ revoked: false })
  assert.deepEqual(await flow.disconnectGoogleCalendar('team1', 'acc1'), { revoked: false })
  assert.deepEqual(calls[0], {
    method: 'DELETE',
    route: '/teams/team1/google-calendar/accounts/acc1',
    body: undefined,
  })
})

test('the account change sends only what changed', async () => {
  calls.length = 0
  reply = () => ({ ...account, label: 'Trabalho' })
  const updated = await flow.updateGoogleCalendarAccount('team1', 'acc1', { label: 'Trabalho' })

  assert.equal(updated.label, 'Trabalho')
  assert.deepEqual(calls[0].body, { label: 'Trabalho' })
  await flow.updateGoogleCalendarAccount('team1', 'acc1', { hiddenCalendarIds: ['c2'] })
  assert.deepEqual(calls[1].body, { hiddenCalendarIds: ['c2'] })
  reply = () => ({ nope: true })
  await assert.rejects(flow.updateGoogleCalendarAccount('team1', 'acc1', { label: null }))
})

test('calendars and events read the routes of the contract, ids escaped', async () => {
  calls.length = 0
  reply = () => ({
    calendars: [
      { id: 'a@b', name: 'Ana', color: null, primary: true, accessRole: 'owner', hidden: false },
    ],
  })
  const calendars = await flow.listGoogleCalendarCalendars('team1', 'acc1')

  assert.equal(calendars[0].id, 'a@b')
  assert.equal(calls[0].route, '/teams/team1/google-calendar/accounts/acc1/calendars')
  reply = () => ({ events: [event], sources: [] })
  const listed = await flow.listGoogleCalendarEvents(
    'team1',
    '2026-12-01T00:00:00.000Z',
    '2026-12-31T00:00:00.000Z',
  )

  assert.equal(listed.events[0].id, 'ev1')
  assert.equal(
    calls[1].route,
    '/teams/team1/google-calendar/events?from=2026-12-01T00%3A00%3A00.000Z&to=2026-12-31T00%3A00%3A00.000Z',
  )
})

test('event writes go to the account and calendar of the event', async () => {
  calls.length = 0
  reply = () => event
  const ref = { accountId: 'acc1', calendarId: 'a@b' }

  await flow.createGoogleCalendarEvent('team1', ref, { title: 'X', attendees: ['bia@example.com'] })
  await flow.updateGoogleCalendarEvent('team1', { ...ref, eventId: 'ev/1' }, { title: 'Y' })
  reply = () => ({ deleted: true })
  await flow.deleteGoogleCalendarEvent('team1', { ...ref, eventId: 'ev1' })
  assert.deepEqual(
    calls.map(({ method, route }) => `${method} ${route}`),
    [
      'POST /teams/team1/google-calendar/accounts/acc1/calendars/a%40b/events',
      'PATCH /teams/team1/google-calendar/accounts/acc1/calendars/a%40b/events/ev%2F1',
      'DELETE /teams/team1/google-calendar/accounts/acc1/calendars/a%40b/events/ev1',
    ],
  )
  assert.deepEqual(calls[0].body, { title: 'X', attendees: ['bia@example.com'] })
  await assert.rejects(flow.deleteGoogleCalendarEvent('team1', ref))
})

test('calendar links: add, rename and remove', async () => {
  calls.length = 0
  reply = () => feed
  const added = await flow.addGoogleCalendarFeed('team1', {
    name: 'Feriados',
    url: 'webcal://example.com/a.ics',
  })

  assert.equal(added.urlHint, 'calendar.google.com/…a1b2')
  await flow.renameGoogleCalendarFeed('team1', 'f1', 'Folgas')
  reply = () => ({ deleted: true })
  await flow.removeGoogleCalendarFeed('team1', 'f1')
  assert.deepEqual(
    calls.map(({ method, route, body }) => [method, route, body]),
    [
      [
        'POST',
        '/teams/team1/google-calendar/feeds',
        { name: 'Feriados', url: 'webcal://example.com/a.ics' },
      ],
      ['PATCH', '/teams/team1/google-calendar/feeds/f1', { name: 'Folgas' }],
      ['DELETE', '/teams/team1/google-calendar/feeds/f1', undefined],
    ],
  )
  reply = () => {
    throw atlasError('feed_private_address')
  }
  await assert.rejects(flow.addGoogleCalendarFeed('team1', { name: 'x', url: 'https://x.test' }))
})

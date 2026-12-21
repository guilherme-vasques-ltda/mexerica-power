import assert from 'node:assert/strict'
import { test } from 'node:test'

import {
  feedError,
  googleCalendarAgentAction,
  googleCalendarError,
  googleCalendarMissing,
  googleCalendarVisibilityIsPreference,
  isFeedUrl,
  isGoogleAuthorizeUrl,
  parseGoogleCalendarCalendars,
  parseGoogleCalendarEvents,
  parseGoogleCalendarState,
} from '../../../shared/mexerica/google-calendar.ts'

const account = {
  id: 'acc1',
  email: 'ana@example.com',
  label: 'Pessoal',
  status: 'active',
  hiddenCalendarIds: ['c2'],
  createdAt: '2026-12-01T00:00:00.000Z',
}
const feed = {
  id: 'f1',
  name: 'Feriados',
  urlHint: 'calendar.google.com/…a1b2',
  status: 'ok',
  lastCheckedAt: '2026-12-02T00:00:00.000Z',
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
  attendees: [
    { email: 'bia@example.com', self: false, organizer: false, responseStatus: 'accepted' },
  ],
  recurring: false,
  canEdit: true,
  htmlLink: null,
}

test('a full reply reads accounts and links', () => {
  const state = parseGoogleCalendarState({
    version: 1,
    google: { available: true },
    feeds: { available: true },
    accounts: [account, { ...account, id: 'acc2', status: 'reconnect', label: null }],
    feedList: [feed],
  })

  assert.equal(state?.google.available, true)
  assert.equal(state?.feeds.available, true)
  assert.deepEqual(
    state?.accounts.map(({ id, status, label }) => [id, status, label]),
    [
      ['acc1', 'active', 'Pessoal'],
      ['acc2', 'reconnect', null],
    ],
  )
  assert.equal(state?.feedList[0].urlHint, 'calendar.google.com/…a1b2')
})

test('a server with phases 1-3 only (no feeds) reads as links not available', () => {
  const state = parseGoogleCalendarState({
    version: 1,
    google: { available: false },
    accounts: [],
  })

  assert.deepEqual(state, {
    google: { available: false },
    feeds: { available: false },
    accounts: [],
    feedList: [],
  })
  const hidden = parseGoogleCalendarState({
    version: 1,
    google: { available: true },
    feeds: { available: false },
    accounts: [],
    feedList: [feed],
  })

  assert.deepEqual(hidden?.feedList, [])
  const noList = parseGoogleCalendarState({
    version: 1,
    google: { available: true },
    feeds: { available: true },
    accounts: [],
  })

  assert.deepEqual(noList?.feedList, [])
})

test('version 1 advertises the separate Bot authorization only with a recognized status', () => {
  const state = parseGoogleCalendarState({
    version: 1,
    google: { available: true, agentAuthorizationAvailable: true },
    accounts: [
      ...['not_connected', 'pending', 'active', 'closing'].map((agentStatus) => ({
        ...account,
        id: agentStatus,
        agentStatus,
      })),
      { ...account, agentStatus: 'unknown' },
      account,
    ],
  })

  assert.equal(state?.google.agentAuthorizationAvailable, true)
  assert.deepEqual(
    state?.accounts.map((item) => item.agentStatus),
    ['not_connected', 'pending', 'active', 'closing', undefined, undefined],
  )
  assert.equal(
    parseGoogleCalendarState({
      version: 1,
      google: { available: true, agentAuthorizationAvailable: 'true' },
      accounts: [account],
    })?.google.agentAuthorizationAvailable,
    undefined,
  )
})

test('only a new authorization needs the capability and an active manual connection', () => {
  assert.equal(googleCalendarAgentAction({ status: 'active' }, true), null)
  assert.equal(
    googleCalendarAgentAction({ status: 'active', agentStatus: 'not_connected' }, false),
    null,
  )
  assert.equal(
    googleCalendarAgentAction({ status: 'reconnect', agentStatus: 'not_connected' }, true),
    null,
  )
  assert.equal(
    googleCalendarAgentAction({ status: 'active', agentStatus: 'not_connected' }, true),
    'authorize',
  )
  for (const available of [true, false]) {
    assert.equal(
      googleCalendarAgentAction({ status: 'active', agentStatus: 'pending' }, available),
      'cancel',
    )
    assert.equal(
      googleCalendarAgentAction({ status: 'reconnect', agentStatus: 'active' }, available),
      'revoke',
    )
    assert.equal(
      googleCalendarAgentAction({ status: 'active', agentStatus: 'closing' }, available),
      'closing',
    )
  }
})

test('opted-in visibility is a future preference until Bot access is authorized', () => {
  for (const status of [undefined, 'not_connected', 'pending', 'closing'] as const) {
    assert.equal(googleCalendarVisibilityIsPreference(true, status), true)
    assert.equal(googleCalendarVisibilityIsPreference(false, status), false)
  }
  assert.equal(googleCalendarVisibilityIsPreference(true, 'active'), false)
})

test('missing fields drop the row; another shape is no state', () => {
  const state = parseGoogleCalendarState({
    version: 1,
    google: { available: true },
    feeds: { available: true },
    accounts: [{ ...account, email: undefined }, { ...account, hiddenCalendarIds: 'c2' }, account],
    feedList: [
      { ...feed, urlHint: undefined },
      { ...feed, status: 'broken' },
    ],
  })

  assert.equal(state?.accounts.length, 1)
  assert.equal(state?.feedList.length, 0)
  assert.equal(parseGoogleCalendarState({ version: 2, google: {}, accounts: [] }), null)
  assert.equal(parseGoogleCalendarState({ version: 1, accounts: [] }), null)
  assert.equal(parseGoogleCalendarState(null), null)
})

test('calendars and events keep the rows that match the contract', () => {
  const calendars = parseGoogleCalendarCalendars({
    calendars: [
      { id: 'c1', name: 'Ana', color: '#fff', primary: true, accessRole: 'owner', hidden: false },
      { id: 'c2', name: 'X', color: null, primary: false, accessRole: 'admin', hidden: false },
    ],
  })

  assert.deepEqual(
    calendars?.map(({ id }) => id),
    ['c1'],
  )
  assert.equal(parseGoogleCalendarCalendars({}), null)
  const listed = parseGoogleCalendarEvents({
    events: [
      event,
      { ...event, id: 'ev2', source: 'feed', feedId: 'f1', canEdit: true, accountId: undefined },
      { ...event, title: undefined },
    ],
    sources: [
      { kind: 'google', id: 'acc1', name: 'ana@example.com', status: 'complete' },
      { kind: 'feed', id: 'f1', name: 'Feriados', status: 'unavailable' },
      { kind: 'google', id: 'acc2', name: 'Trabalho', status: 'partial' },
      { kind: 'other', id: 'x', name: 'x', status: 'complete' },
    ],
  })

  assert.deepEqual(
    listed?.events.map(({ id, canEdit }) => [id, canEdit]),
    [
      ['ev1', true],
      ['ev2', false],
    ],
  )
  assert.equal(listed?.events[0].attendees[0].email, 'bia@example.com')
  assert.deepEqual(
    listed?.sources.map(({ status }) => status),
    ['complete', 'unavailable', 'partial'],
  )
  assert.equal(parseGoogleCalendarEvents({ sources: [] }), null)
})

test('only a 404 from an older server hides the screen', () => {
  assert.equal(googleCalendarMissing({ code: 'route_not_found', message: 'x' }), true)
  assert.equal(
    googleCalendarMissing({
      code: 'not_found',
      message: 'Route GET /teams/t/google-calendar not found',
    }),
    true,
  )
  assert.equal(googleCalendarMissing({ code: 'not_found', message: 'Account not found' }), false)
  assert.equal(googleCalendarMissing({ code: 'internal_error', message: 'x' }), false)
  assert.equal(googleCalendarMissing({ message: 'fetch failed' }), false)
})

test('only an https page on accounts.google.com opens', () => {
  assert.equal(isGoogleAuthorizeUrl('https://accounts.google.com/o/oauth2/v2/auth?x=1'), true)
  assert.equal(isGoogleAuthorizeUrl('http://accounts.google.com/o/oauth2/v2/auth'), false)
  assert.equal(isGoogleAuthorizeUrl('https://accounts.google.com.evil.example/a'), false)
  assert.equal(isGoogleAuthorizeUrl('https://evil.example/accounts.google.com'), false)
  assert.equal(isGoogleAuthorizeUrl('https://user:pw@accounts.google.com/a'), false)
  assert.equal(isGoogleAuthorizeUrl('https://accounts.google.com:8443/a'), false)
  assert.equal(isGoogleAuthorizeUrl('https://www.google.com/a'), false)
  assert.equal(isGoogleAuthorizeUrl(42), false)
})

test('a calendar link is https or webcal, never http', () => {
  assert.equal(isFeedUrl('https://calendar.google.com/calendar/ical/x/basic.ics'), true)
  assert.equal(isFeedUrl(' webcal://example.com/cal.ics '), true)
  assert.equal(isFeedUrl('http://example.com/cal.ics'), false)
  assert.equal(isFeedUrl('ftp://example.com/cal.ics'), false)
  assert.equal(isFeedUrl('not a link'), false)
})

test('errors map to what the person is told', () => {
  assert.equal(googleCalendarError('access_denied'), 'cancelled')
  assert.equal(googleCalendarError('google_calendar_not_ready'), 'expired')
  assert.equal(googleCalendarError('google_calendar_not_found'), 'expired')
  assert.equal(googleCalendarError('google_calendar_unavailable'), 'unavailable')
  assert.equal(googleCalendarError('google_calendar_wrong_scopes'), 'wrong_scopes')
  assert.equal(googleCalendarError('anything_else'), 'failed')
  assert.equal(googleCalendarError(undefined), 'failed')
  assert.equal(feedError('feed_url_invalid'), 'invalid')
  assert.equal(feedError('feed_private_address'), 'private_address')
  assert.equal(feedError('feed_unreachable'), 'unreachable')
  assert.equal(feedError('feed_too_large'), 'too_large')
  assert.equal(feedError('feed_not_calendar'), 'not_calendar')
  assert.equal(feedError('feed_limit'), 'limit')
  assert.equal(feedError('other'), 'failed')
})

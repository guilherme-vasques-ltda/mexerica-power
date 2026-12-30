import assert from 'node:assert/strict'
import test from 'node:test'

import { createCalendarReader } from './calendar.mjs'

const main = 'personal/calendar='
const work = 'work'
const calendarPath = '/v1.0/me/calendars'
const mainPath = `${calendarPath}/${encodeURIComponent(main)}/calendarView`
const workPath = `${calendarPath}/${work}/calendarView`
const fakeCredential = {
  accountId: 'synthetic-account',
  kind: 'delegated-calendar',
  scopes: ['Calendars.ReadBasic'],
  accessToken: 'synthetic-token',
}
const selectedRange = {
  calendarIds: [main],
  start: '2026-03-08T00:00:00-05:00',
  end: '2026-03-09T00:00:00-04:00',
}
const date = (dateTime) => ({ dateTime, timeZone: 'UTC' })
const occupied = (id, start, end, changes) => ({
  id,
  start: date(start),
  end: date(end),
  isCancelled: false,
  isAllDay: false,
  showAs: 'busy',
  ...changes,
})
const morning = (id, changes) =>
  occupied(id, '2026-03-08T13:00:00.0000000', '2026-03-08T14:00:00.0000000', changes)
const page = (value, next) => Response.json({ value, '@odata.nextLink': next })
const nextPage = (path, query = '$skiptoken=two') => `https://graph.microsoft.com${path}?${query}`

function fixture(respond, changes) {
  const calls = []
  const reader = createCalendarReader({
    accountId: fakeCredential.accountId,
    credential: fakeCredential,
    selectedCalendarIds: [main, work],
    ...changes,
    fetchPage: async (url, options) => {
      calls.push({ url, options })

      return respond(url, options)
    },
  })

  return { reader, calls }
}

test('lists all calendar pages and returns only IDs and names for selection', async () => {
  const { reader, calls } = fixture((url) => {
    if (url.searchParams.has('$skiptoken')) return page([{ id: work, name: 'Work' }])

    return page([{ id: main, name: 'Personal', owner: 'unused' }], nextPage(calendarPath))
  })

  assert.deepEqual(await reader.listCalendars(), {
    state: 'complete',
    rows: [
      { id: main, name: 'Personal' },
      { id: work, name: 'Work' },
    ],
  })
  assert.equal(calls[0].url.searchParams.get('$select'), 'id,name')
  assert.deepEqual(
    calls.map(({ url }) => url.pathname),
    [calendarPath, calendarPath],
  )
})

test('queries exact DST bounds, uses expanded occurrences and compares half-open windows', async () => {
  const { reader, calls } = fixture((url) => {
    if (url.pathname === workPath) return page([])
    if (url.searchParams.has('$skiptoken')) {
      return page([
        occupied('starts-at-end', '2026-03-09T04:00:00', '2026-03-09T05:00:00'),
        occupied('zero-length', '2026-03-08T12:00:00', '2026-03-08T12:00:00'),
        occupied('all-day', '2026-03-08T05:00:00', '2026-03-09T04:00:00', { isAllDay: true }),
      ])
    }

    return page(
      [
        occupied('ends-at-start', '2026-03-08T04:00:00', '2026-03-08T05:00:00'),
        morning('cancelled', { isCancelled: true }),
        morning('free', { showAs: 'free' }),
        morning('occurrence', { type: 'occurrence', subject: 'not returned' }),
        morning('exception', { type: 'exception', showAs: 'tentative' }),
      ],
      nextPage(mainPath),
    )
  })
  const result = await reader.availability({ ...selectedRange, calendarIds: [main, work, main] })

  assert.deepEqual(result, {
    state: 'complete',
    conflicts: [
      {
        calendarId: main,
        id: 'occurrence',
        start: '2026-03-08T13:00:00.000Z',
        end: '2026-03-08T14:00:00.000Z',
        isAllDay: false,
        showAs: 'busy',
      },
      {
        calendarId: main,
        id: 'exception',
        start: '2026-03-08T13:00:00.000Z',
        end: '2026-03-08T14:00:00.000Z',
        isAllDay: false,
        showAs: 'tentative',
      },
      {
        calendarId: main,
        id: 'all-day',
        start: '2026-03-08T05:00:00.000Z',
        end: '2026-03-09T04:00:00.000Z',
        isAllDay: true,
        showAs: 'busy',
      },
    ],
  })
  assert.deepEqual(
    calls.map(({ url }) => url.pathname),
    [mainPath, mainPath, workPath],
  )
  for (const { url, options } of calls) {
    assert.equal(url.origin, 'https://graph.microsoft.com')
    assert.equal(options.method, 'GET')
    assert.equal(options.redirect, 'error')
    assert.equal(options.headers.Authorization, 'Bearer synthetic-token')
    assert.equal(options.headers.Prefer, 'outlook.timezone="UTC"')
  }
  assert.equal(calls[0].url.searchParams.get('startDateTime'), selectedRange.start)
  assert.equal(calls[0].url.searchParams.get('endDateTime'), selectedRange.end)
  assert.equal(calls[0].url.searchParams.get('$select'), 'id,start,end,isAllDay,isCancelled,showAs')
})

test('rejects credential, selection and interval mismatches before fetching', async () => {
  for (const credential of [
    { ...fakeCredential, accountId: 'different-account' },
    { ...fakeCredential, scopes: ['Mail.Read'] },
    { ...fakeCredential, kind: 'delegated-mail' },
  ]) {
    const { reader, calls } = fixture(() => page([]), { credential })

    assert.deepEqual(await reader.availability(selectedRange), {
      state: 'incomplete',
      reason: 'permission_denied',
    })
    assert.equal((await reader.listCalendars()).state, 'incomplete')
    assert.equal(calls.length, 0)
  }
  const { reader, calls } = fixture(() => page([]))

  assert.equal(
    (await reader.availability({ ...selectedRange, calendarIds: [main, 'other'] })).reason,
    'invalid_selection',
  )
  assert.equal(
    (await reader.availability({ ...selectedRange, calendarIds: [] })).reason,
    'invalid_selection',
  )
  assert.equal(
    (await reader.availability({ ...selectedRange, end: selectedRange.start })).reason,
    'invalid_range',
  )
  assert.equal(
    (await reader.availability({ ...selectedRange, start: '2026-03-08T01:00:00' })).reason,
    'invalid_range',
  )
  assert.equal(calls.length, 0)
})

test('rejects impossible civil dates in requests before fetching and accepts leap day', async () => {
  const { reader, calls } = fixture(() => page([]))

  for (const [start, end] of [
    ['2026-02-30T00:00:00-05:00', '2026-03-03T00:00:00-05:00'],
    ['2026-02-28T00:00:00Z', '2026-02-29T00:00:00Z'],
    ['2026-04-30T00:00:00Z', '2026-04-31T00:00:00Z'],
    ['2100-02-29T00:00:00Z', '2100-03-02T00:00:00Z'],
  ]) {
    assert.deepEqual(await reader.availability({ ...selectedRange, start, end }), {
      state: 'incomplete',
      reason: 'invalid_range',
    })
  }
  assert.equal(calls.length, 0)
  assert.deepEqual(
    await reader.availability({
      ...selectedRange,
      start: '2028-02-29T00:00:00-05:00',
      end: '2028-03-01T00:00:00-05:00',
    }),
    { state: 'complete', conflicts: [] },
  )
  assert.equal(calls.length, 1)
})

test('an impossible civil date in a returned appointment leaves availability incomplete', async () => {
  const { reader } = fixture(() =>
    page([occupied('invalid-date', '2026-02-30T13:00:00.0000000', '2026-03-03T14:00:00.0000000')]),
  )

  assert.deepEqual(
    await reader.availability({
      ...selectedRange,
      start: '2026-03-01T00:00:00Z',
      end: '2026-03-04T00:00:00Z',
    }),
    { state: 'incomplete', reason: 'invalid_response' },
  )
})

test('reports no availability after a refused, malformed, failed or incomplete page', async () => {
  for (const [response, reason] of [
    [() => new Response(null, { status: 403 }), 'permission_denied'],
    [() => new Response(null, { status: 429 }), 'request_failed'],
    [() => Response.json({}), 'invalid_response'],
    [
      () => {
        throw new Error('synthetic transport error')
      },
      'request_failed',
    ],
  ]) {
    const { reader } = fixture((url) =>
      url.searchParams.has('$skiptoken')
        ? response()
        : page([morning('known')], nextPage(mainPath)),
    )

    assert.deepEqual(await reader.availability(selectedRange), { state: 'incomplete', reason })
  }
  const { reader } = fixture(() => page([morning('unknown', { showAs: 'unknown' })]))

  assert.deepEqual(await reader.availability(selectedRange), {
    state: 'incomplete',
    reason: 'invalid_response',
  })
})

test('only a complete read of every selected agenda can report a free interval', async () => {
  const free = fixture(() => page([morning('free', { showAs: 'free' })]))

  assert.deepEqual(
    await free.reader.availability({ ...selectedRange, calendarIds: [main, work] }),
    {
      state: 'complete',
      conflicts: [],
    },
  )
  assert.equal(free.calls.length, 2)

  const refused = fixture((url) =>
    url.pathname === workPath ? new Response(null, { status: 403 }) : page([]),
  )

  assert.deepEqual(
    await refused.reader.availability({ ...selectedRange, calendarIds: [main, work] }),
    {
      state: 'incomplete',
      reason: 'permission_denied',
    },
  )
})

test('rejects pagination outside the exact Graph calendar endpoint and stops on cycles or page limit', async () => {
  for (const next of [
    `https://different.example${mainPath}?$skiptoken=two`,
    nextPage('/v1.0/me/messages'),
    nextPage(workPath),
    nextPage(mainPath, 'startDateTime=2025-12-30T00:00:00Z'),
    nextPage(mainPath, '$select=subject'),
    'not a URL',
  ]) {
    const { reader, calls } = fixture(() => page([], next))

    assert.deepEqual(await reader.availability(selectedRange), {
      state: 'incomplete',
      reason: 'pagination',
    })
    assert.equal(calls.length, 1)
  }
  const cycle = fixture(() => page([], nextPage(mainPath)))

  assert.equal((await cycle.reader.availability(selectedRange)).reason, 'pagination')
  assert.equal(cycle.calls.length, 2)

  let pageNumber = 0
  const many = fixture(() => page([], nextPage(mainPath, `$skiptoken=${++pageNumber}`)))

  assert.equal((await many.reader.availability(selectedRange)).reason, 'pagination')
  assert.equal(many.calls.length, 20)
})
